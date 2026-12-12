// A word-level LSTM small enough to read: one layer, one-hot input, a softmax over the vocabulary.
// No imports and nothing at top level but definitions, so node can load it too (the weights in
// 65_lstm_weights.js were made with train() below and are checked against this same forward pass).
// The scenes (65_lstm.js) call cell() and softmax(); pick() is the original sampler and train() the record of where the weights came from.

// A toy language with real odds in it. Sentences agree for two words in the middle ("on the") and then differ:
// a cat ends on the mat three times in four, a dog on the rug three times in four. So the right distribution
// for the last word depends on the animal, four words back. That is the memory the slide points at.
export const COUNTS = [
  ['the cat sat on the mat .', 3], ['the cat sat on the rug .', 1], ['the cat ate the fish .', 2],
  ['the dog sat on the rug .', 3], ['the dog sat on the mat .', 1], ['the dog ate the bone .', 2],
];
export const CORPUS = COUNTS.flatMap(([s, n]) => new Array(n).fill(s));
export const VOCAB = [...new Set(CORPUS.join(' ').split(' '))];

const sigmoid = (v) => 1 / (1 + Math.exp(-v));

// same generator as mulberry32 in js/core.js (copied so this file stays import-free)
export function rng32(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sizes of the flat parameter arrays. Gate rows in wx / wh / b are stacked in the order i, f, o, g. */
export const shapes = (H, V) => ({ wx: 4 * H * V, wh: 4 * H * H, b: 4 * H, wy: V * H, by: V });

/**
 * One LSTM step. m: {H, V, wx, wh, b, wy, by}; x: token index; prev: {h, c} or null for the zero state.
 * Returns the gates (i, f, o), the candidate g, the new cell state c and hidden state h, and the logits y.
 */
export function cell(m, x, prev) {
  const { H, V } = m, hp = prev ? prev.h : new Array(H).fill(0), cp = prev ? prev.c : new Array(H).fill(0);
  const z = new Array(4 * H);
  for (let r = 0; r < 4 * H; r++) {
    let s = m.wx[r * V + x] + m.b[r];
    for (let k = 0; k < H; k++) s += m.wh[r * H + k] * hp[k];
    z[r] = s;
  }
  const i = [], f = [], o = [], g = [], c = [], h = [];
  for (let k = 0; k < H; k++) {
    i[k] = sigmoid(z[k]); f[k] = sigmoid(z[H + k]); o[k] = sigmoid(z[2 * H + k]); g[k] = Math.tanh(z[3 * H + k]);
    c[k] = f[k] * cp[k] + i[k] * g[k];
    h[k] = o[k] * Math.tanh(c[k]);
  }
  const y = [];
  for (let v = 0; v < V; v++) {
    let s = m.by[v];
    for (let k = 0; k < H; k++) s += m.wy[v * H + k] * h[k];
    y[v] = s;
  }
  return { i, f, o, g, c, h, y, hp, cp, x };
}

/** Softmax of logits at a temperature (T <= 0 is treated as 1: the plain distribution). */
export function softmax(y, T = 1) {
  const t = T > 0 ? T : 1, top = Math.max(...y), e = y.map((v) => Math.exp((v - top) / t)), sum = e.reduce((a, v) => a + v, 0);
  return e.map((v) => v / sum);
}

/** Choose the next token: the most likely one at T = 0, otherwise a draw from softmax(y / T) using u in [0, 1). */
export function pick(y, T, u) {
  if (!(T > 0)) return { p: softmax(y, 1), token: y.indexOf(Math.max(...y)) };
  const p = softmax(y, T);
  let acc = 0, token = p.length - 1;
  for (let v = 0; v < p.length; v++) { acc += p[v]; if (u < acc) { token = v; break; } }
  return { p, token };
}

/**
 * Train on every ordered pair of corpus sentences (so the model also learns what follows a full stop) with
 * back-propagation through time and Adam. Returns the model with weights rounded to `digits` decimals.
 */
export function train({ hidden = 8, epochs = 60, rate = 0.02, seed = 7, digits = 3 } = {}) {
  const H = hidden, V = VOCAB.length, sh = shapes(H, V), rnd = rng32(seed);
  const m = { H, V }, grad = {}, m1 = {}, m2 = {};
  for (const [k, n] of Object.entries(sh)) {
    m[k] = Array.from({ length: n }, () => (k === 'b' || k === 'by' ? 0 : (rnd() * 2 - 1) * 0.3));
    grad[k] = new Float64Array(n); m1[k] = new Float64Array(n); m2[k] = new Float64Array(n);
  }
  for (let k = 0; k < H; k++) m.b[H + k] = 1;   // forget gates start open
  const ids = CORPUS.map((s) => s.split(' ').map((w) => VOCAB.indexOf(w)));
  const seqs = [];
  for (const a of ids) for (const b of ids) seqs.push([...a, ...b]);
  let step = 0, loss = 0;
  for (let epoch = 0; epoch < epochs; epoch++) {
    loss = 0;
    for (let q = seqs.length - 1; q > 0; q--) { const j = Math.floor(rnd() * (q + 1)); [seqs[q], seqs[j]] = [seqs[j], seqs[q]]; }
    for (const seq of seqs) {
      for (const k in grad) grad[k].fill(0);
      const run = [];
      let st = null;
      for (let t = 0; t < seq.length - 1; t++) { st = cell(m, seq[t], st); run.push(st); }
      let dhNext = new Array(H).fill(0), dcNext = new Array(H).fill(0);
      for (let t = run.length - 1; t >= 0; t--) {
        const s = run[t], p = softmax(s.y), want = seq[t + 1];
        loss -= Math.log(p[want]);
        const dh = dhNext.slice();
        for (let v = 0; v < V; v++) {
          const dy = p[v] - (v === want ? 1 : 0);
          grad.by[v] += dy;
          for (let k = 0; k < H; k++) { grad.wy[v * H + k] += dy * s.h[k]; dh[k] += m.wy[v * H + k] * dy; }
        }
        const dz = new Array(4 * H);
        dcNext = dcNext.slice();
        for (let k = 0; k < H; k++) {
          const tc = Math.tanh(s.c[k]), dc = dh[k] * s.o[k] * (1 - tc * tc) + dcNext[k];
          dz[k] = dc * s.g[k] * s.i[k] * (1 - s.i[k]);
          dz[H + k] = dc * s.cp[k] * s.f[k] * (1 - s.f[k]);
          dz[2 * H + k] = dh[k] * tc * s.o[k] * (1 - s.o[k]);
          dz[3 * H + k] = dc * s.i[k] * (1 - s.g[k] * s.g[k]);
          dcNext[k] = dc * s.f[k];
        }
        dhNext = new Array(H).fill(0);
        for (let r = 0; r < 4 * H; r++) {
          grad.wx[r * V + s.x] += dz[r]; grad.b[r] += dz[r];
          for (let k = 0; k < H; k++) { grad.wh[r * H + k] += dz[r] * s.hp[k]; dhNext[k] += m.wh[r * H + k] * dz[r]; }
        }
      }
      step += 1;
      for (const k in grad) {
        const w = m[k], gk = grad[k], a = m1[k], b = m2[k];
        for (let n = 0; n < w.length; n++) {
          const gv = Math.max(-5, Math.min(5, gk[n]));
          a[n] = 0.9 * a[n] + 0.1 * gv; b[n] = 0.999 * b[n] + 0.001 * gv * gv;
          w[n] -= (rate * (a[n] / (1 - 0.9 ** step))) / (Math.sqrt(b[n] / (1 - 0.999 ** step)) + 1e-8);
        }
      }
    }
  }
  const k10 = 10 ** digits;
  for (const k in sh) m[k] = m[k].map((v) => Math.round(v * k10) / k10 + 0);
  return { model: m, loss: loss / seqs.reduce((n, q) => n + q.length - 1, 0) };
}
