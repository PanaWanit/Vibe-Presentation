// Part 5, last topic: diffusion and flow matching, from noise to data.
//   cv-diff-one   one sample: a dot walks from a Normal draw to a data point, and the image it stands for is
//                 computed per pixel with the same schedule (img/astronaut.jpg, credit in img/NOTICE.md)
//   cv-diff-many  many samples moved together through the exact field of a 2D toy target, diffusion beside flow matching
//
// One piece of maths serves both: every method here writes a noisy point as
//     x_t = a(t) * data + b(t) * noise          t = 0 is pure noise, t = 1 is data
//   flow matching (linear path)     a = t,              b = 1 - t
//   diffusion (variance preserving) a = sin(pi t / 2),  b = cos(pi t / 2)   so a^2 = alpha-bar (cosine schedule), a^2 + b^2 = 1
// (Diffusion papers count time the other way, from T down to 0; it is drawn reversed here so both run left to right.)
// Nothing is trained. The "model" is the exact conditional expectation E[data | x_t]:
//   - cv-diff-one: for one known target (the photo / one data point), so E[data | x_t] is that target;
//   - cv-diff-many: for a mixture of Gaussians, where it has the closed form in denoise() below.
// The photo is drawn with drawImage, so those views go into the PDF export as images, not vectors.
import { demo, view2D, slider, segmented, button, stat, css, fmt, fmtInt, mulberry32, gaussian } from '../core.js';

const N = 256, NN = N * N, CH = NN * 3;
const TAU = Math.PI * 2;

/* ---- schedules and samplers ---- */
const SCHEDULE = {
  flow: (t) => [t, 1 - t],
  vp: (t) => [Math.sin((Math.PI * t) / 2), Math.cos((Math.PI * t) / 2)],
};
const METHODS = {
  ddpm: { schedule: 'vp', random: true, name: 'Diffusion (DDPM)' },
  ddim: { schedule: 'vp', random: false, name: 'Diffusion (DDIM)' },
  flow: { schedule: 'flow', random: false, name: 'Flow matching' },
};
/**
 * DDPM only: the chain starts at a small positive alpha-bar (angle VP_FLOOR, alpha-bar = sin^2 = 0.006), as real DDPM
 * schedules do. With alpha-bar exactly 0 the first ancestral step has c2 = 0 and throws the starting draw away; with
 * the floor it keeps 73 % of it (at 50 steps). The pure Normal draw is still what the chain starts from.
 */
const VP_FLOOR = 0.08;
/** [a, b] the sampler works at, step k of n; the data end is exact (no sin(pi/2) rounding). */
function level(method, k, n) {
  if (k >= n) return [1, 0];
  if (METHODS[method].random) { const th = VP_FLOOR + (Math.PI / 2 - VP_FLOOR) * Math.max(0, k / n); return [Math.sin(th), Math.cos(th)]; }
  if (k <= 0) return [0, 1];
  return SCHEDULE[METHODS[method].schedule](k / n);
}
/** [a, b] for display: as level(), but step 0 is what is really on screen there, the pure noise draw. */
function weights(method, k, n) { return k <= 0 ? [0, 1] : level(method, k, n); }
/**
 * DDPM ancestral step from level (a, b) to the cleaner level (a2, b2): the Gaussian posterior q(x_next | x, data)
 * with the data replaced by its estimate. Returns {c1, c2, sd}: x_next = c1 * dataHat + c2 * x + sd * fresh noise.
 * In alpha-bar terms (ab = a^2): alpha = ab / ab2, beta = 1 - alpha, mean = sqrt(ab2) beta / (1 - ab) dataHat
 * + sqrt(alpha) (1 - ab2) / (1 - ab) x, variance = (1 - ab2) / (1 - ab) beta.
 */
function ddpmStep(a, b, a2, b2) {
  const alpha = (a * a) / (a2 * a2), beta = 1 - alpha, d = b * b;
  return { c1: (a2 * beta) / d, c2: (Math.sqrt(alpha) * b2 * b2) / d, sd: Math.sqrt(Math.max(0, ((b2 * b2) / d) * beta)) };
}

/* ---- the 2D toy target: two moons, built as a mixture of small isotropic Gaussians ---- */
const MIX = (() => {
  const per = 26, scale = 1.4, mx = [], my = [];
  for (let i = 0; i < per; i++) {
    const th = (Math.PI * i) / (per - 1);
    mx.push((Math.cos(th) - 0.5) * scale); my.push((Math.sin(th) - 0.25) * scale);               // upper moon
    mx.push((1 - Math.cos(th) - 0.5) * scale); my.push((0.5 - Math.sin(th) - 0.25) * scale);     // lower moon
  }
  return { K: mx.length, mx: Float64Array.from(mx), my: Float64Array.from(my), s: 0.14, s2: 0.14 * 0.14 };
})();
const expo = new Float64Array(MIX.K);
/**
 * Exact denoiser for the mixture target at level (a, b): given x = a * data + b * noise, returns
 * [E[data | x] (2), E[noise | x] (2)]. p_t is the mixture sum_k N(a m_k, v I) / K with v = a^2 s^2 + b^2; with
 * responsibilities r_k and mBar = sum_k r_k m_k:  E[data | x] = mBar + (a s^2 / v)(x - a mBar),  E[noise | x] = (b / v)(x - a mBar).
 * (Check: a E[data | x] + b E[noise | x] = x.)
 */
function denoise(x, y, a, b, out) {
  const { K, mx, my, s2 } = MIX, v = a * a * s2 + b * b;
  let best = -Infinity;
  for (let k = 0; k < K; k++) {
    const dx = x - a * mx[k], dy = y - a * my[k], e = -(dx * dx + dy * dy) / (2 * v);
    expo[k] = e; if (e > best) best = e;
  }
  let sum = 0, bx = 0, by = 0;
  for (let k = 0; k < K; k++) { const r = Math.exp(expo[k] - best); sum += r; bx += r * mx[k]; by += r * my[k]; }
  bx /= sum; by /= sum;
  const rx = x - a * bx, ry = y - a * by, g = (a * s2) / v, h = b / v;
  out[0] = bx + g * rx; out[1] = by + g * ry; out[2] = h * rx; out[3] = h * ry;
  return out;
}
/** Density of p_t at (x, y): the target (a = 1, b = 0), the Normal (a = 0, b = 1), or anything between. */
function density(x, y, a = 1, b = 0) {
  const { K, mx, my, s2 } = MIX, v = a * a * s2 + b * b;
  let sum = 0;
  for (let k = 0; k < K; k++) { const dx = x - a * mx[k], dy = y - a * my[k]; sum += Math.exp(-(dx * dx + dy * dy) / (2 * v)); }
  return sum / (K * TAU * v);
}
/** The x-marginal of p_t. */
function marginalX(x, a, b) {
  const { K, mx, s2 } = MIX, v = a * a * s2 + b * b;
  let sum = 0;
  for (let k = 0; k < K; k++) { const dx = x - a * mx[k]; sum += Math.exp(-(dx * dx) / (2 * v)); }
  return sum / (K * Math.sqrt(TAU * v));
}
function drawTarget(rng) {
  const k = Math.min(MIX.K - 1, Math.floor(rng() * MIX.K));
  return [MIX.mx[k] + MIX.s * gaussian(rng), MIX.my[k] + MIX.s * gaussian(rng)];
}
/** "On the data" means: target density at least the level that 99 % of true data draws reach (measured once, 4000 draws). */
let onDataLevel = 0;
function onData(x, y) {
  if (!onDataLevel) {
    const rng = mulberry32(99), d = [];
    for (let i = 0; i < 4000; i++) { const p = drawTarget(rng); d.push(density(p[0], p[1])); }
    d.sort((p, q) => p - q);
    onDataLevel = d[Math.floor(d.length * 0.01)];
  }
  return density(x, y) >= onDataLevel;
}
const tmp4 = new Float64Array(4);
/** The mean of one sampler step from (x, y) at step k of n (what the arrows show; DDPM adds sd * noise on top). */
function stepMean(method, x, y, k, n, out) {
  const [a, b] = level(method, k, n), [a2, b2] = level(method, k + 1, n);
  denoise(x, y, a, b, tmp4);
  if (METHODS[method].random) {
    const { c1, c2, sd } = ddpmStep(a, b, a2, b2);
    out[0] = c1 * tmp4[0] + c2 * x; out[1] = c1 * tmp4[1] + c2 * y; out[2] = sd;
  } else {
    // DDIM update; with the flow schedule it is exactly one Euler step of dx/dt = E[data - noise | x]
    out[0] = a2 * tmp4[0] + b2 * tmp4[2]; out[1] = a2 * tmp4[1] + b2 * tmp4[3]; out[2] = 0;
  }
  return out;
}
/** Move `count` points (x0: flat pairs) through n steps. Returns n + 1 frames of flat pairs. */
function simulate(method, x0, n, seed = 1) {
  const count = x0.length / 2, frames = [Float32Array.from(x0)], rng = mulberry32(seed), m = new Float64Array(3);
  for (let k = 0; k < n; k++) {
    const prev = frames[k], next = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      stepMean(method, prev[i * 2], prev[i * 2 + 1], k, n, m);
      next[i * 2] = m[0] + (m[2] ? m[2] * gaussian(rng) : 0);
      next[i * 2 + 1] = m[1] + (m[2] ? m[2] * gaussian(rng) : 0);
    }
    frames.push(next);
  }
  return frames;
}
function normalPoints(count, seed) {
  const rng = mulberry32(seed), out = new Float32Array(count * 2);
  for (let i = 0; i < out.length; i++) out[i] = gaussian(rng);
  return out;
}

/* ---- drawing helpers ---- */
const setFont = (ctx, px, weight = 400) => { ctx.font = `${weight} ${px}px ${getComputedStyle(document.body).fontFamily}`; };
/** World-to-canvas map for the plane: x in [-X, X], y in [-Y, Y], same scale both ways, inside the given box. */
function planeMap(x, y, w, h, X = 3.1, Y = 2.5) {
  const s = Math.min(w / (2 * X), h / (2 * Y)), cx = x + w / 2, cy = y + h / 2;
  return { s, X, Y, px: (u) => cx + u * s, py: (v) => cy - v * s, left: cx - X * s, top: cy - Y * s, width: 2 * X * s, height: 2 * Y * s };
}
/** A short label on a paper-coloured plate. (x, y) is its top-left corner, or top-centre with centre = true. */
function tag(ctx, text, x, y, color, { centre = false, size = 12 } = {}) {
  setFont(ctx, size, 500);
  const tw = ctx.measureText(text).width + 10, left = centre ? x - tw / 2 : x;
  ctx.fillStyle = css('--color-paper', 0.85); ctx.fillRect(left, y, tw, size + 6);
  ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 5, y + (size + 6) / 2 + 0.5);
}
/** The Normal as its 1 and 2 sigma rings. */
function drawNormal(ctx, m) {
  ctx.save();
  ctx.fillStyle = css('--color-ink', 0.035);
  for (const r of [2, 1]) { ctx.beginPath(); ctx.arc(m.px(0), m.py(0), r * m.s, 0, TAU); ctx.fill(); }
  ctx.strokeStyle = css('--color-ink', 0.4); ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
  for (const r of [1, 2]) { ctx.beginPath(); ctx.arc(m.px(0), m.py(0), r * m.s, 0, TAU); ctx.stroke(); }
  ctx.restore();
}
/** The mixture target as soft overlapping discs (vector, so it survives the PDF export). */
function drawMoons(ctx, m) {
  ctx.save();
  for (const [r, alpha] of [[2.4, 0.05], [1.6, 0.07], [0.9, 0.1]]) {
    ctx.fillStyle = css('--heat-3', alpha);
    for (let k = 0; k < MIX.K; k++) { ctx.beginPath(); ctx.arc(m.px(MIX.mx[k]), m.py(MIX.my[k]), r * MIX.s * m.s, 0, TAU); ctx.fill(); }
  }
  ctx.restore();
}
/* ---- LaTeX to MathML: the browser typesets the formulas as real text, no library and no images ---- */
const TEX_LETTER = { alpha: 'α', beta: 'β', varepsilon: 'ε', epsilon: 'ϵ', sigma: 'σ', pi: 'π', theta: 'θ', mu: 'μ' };
const TEX_SIGN = { cdot: '⋅', times: '×', sim: '∼', approx: '≈', to: '→', le: '≤', ge: '≥' };
const TEX_SPACE = { ',': 0.17, ';': 0.28, quad: 1, qquad: 2 };
const TEX_NAME = new Set(['sin', 'cos', 'exp', 'log']);
const escapeXml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/**
 * The subset used on these slides: letters, numbers, signs, _ and ^ (with {groups}), \hat, \frac / \tfrac, \text{..},
 * \mathcal{N}, \Delta, Greek letters, \sin / \cos, \cdot, \sim, and the spaces \, \; \quad. Returns a <math> string.
 */
function tex(source) {
  const tokens = source.match(/\\text\{[^}]*\}|\\[a-zA-Z]+|\\.|[0-9]+(?:\.[0-9]+)?|\s+|./g) ?? [];
  let at = 0;
  const row = (nodes) => (nodes.length === 1 ? nodes[0] : `<mrow>${nodes.join('')}</mrow>`);
  function atom() {
    let tk = tokens[at++];
    while (tk !== undefined && /^\s+$/.test(tk)) tk = tokens[at++];
    if (tk === undefined) return '<mrow></mrow>';
    if (tk === '{') { const inner = sequence('}'); at++; return row(inner); }
    if (tk.startsWith('\\text{')) return `<mtext>${escapeXml(tk.slice(6, -1))}</mtext>`;
    if (tk[0] === '\\') {
      const name = tk.slice(1);
      if (name === 'hat') return `<mover accent="true">${atom()}<mo stretchy="false">^</mo></mover>`;
      if (name === 'frac' || name === 'tfrac') { const top = atom(), under = atom(); return `<mfrac>${top}${under}</mfrac>`; }
      if (name === 'mathcal') { atom(); return '<mi mathvariant="normal">𝒩</mi>'; }   // only \mathcal{N} is needed
      if (name === 'Delta') return '<mi mathvariant="normal">Δ</mi>';
      if (name in TEX_LETTER) return `<mi>${TEX_LETTER[name]}</mi>`;
      if (name in TEX_SIGN) return `<mo>${TEX_SIGN[name]}</mo>`;
      if (name in TEX_SPACE) return `<mspace width="${TEX_SPACE[name]}em"></mspace>`;
      if (TEX_NAME.has(name)) return `<mrow><mi mathvariant="normal">${name}</mi><mo>&#x2061;</mo></mrow>`;
      throw new Error(`tex(): unknown command ${tk}`);
    }
    if (/^[0-9]/.test(tk)) return `<mn>${tk}</mn>`;
    if (/^[a-zA-Z]$/.test(tk)) return `<mi>${tk}</mi>`;
    if (tk === '(' || tk === ')') return `<mo stretchy="false">${tk}</mo>`;
    return `<mo>${tk === '-' ? '−' : escapeXml(tk)}</mo>`;
  }
  function sequence(end) {
    const out = [];
    for (;;) {
      while (at < tokens.length && /^\s+$/.test(tokens[at])) at++;
      if (at >= tokens.length || tokens[at] === end) return out;
      let node = atom(), sub = '', sup = '';
      while (tokens[at] === '_' || tokens[at] === '^') { if (tokens[at++] === '_') sub = atom(); else sup = atom(); }
      if (sub && sup) node = `<msubsup>${node}${sub}${sup}</msubsup>`;
      else if (sub) node = `<msub>${node}${sub}</msub>`;
      else if (sup) node = `<msup>${node}${sup}</msup>`;
      out.push(node);
    }
  }
  return `<math>${sequence().join('')}</math>`;
}
/** A sentence with $..$ maths in it, as HTML. */
const prose = (text) => text.split('$').map((part, i) => (i % 2 ? tex(part) : escapeXml(part))).join('');
/**
 * Let the audience move a card around its slide. Its place is kept as fractions of the slide, so it follows the
 * locked stage as that scales; `home()` gives the resting place as {x, y}, the card's centre-bottom, in slide px.
 * Double-click puts it back. Returns place(), to call when the layout changes.
 */
function draggable(card, slide, home) {
  let dx = 0, dy = 0, grab = null;
  function place() {
    const box = slide.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const at = home(box), half = card.offsetWidth / 2, tall = card.offsetHeight;
    const x = Math.max(half, Math.min(box.width - half, at.x + dx * box.width)), y = Math.max(tall, Math.min(box.height, at.y + dy * box.height));
    dx = (x - at.x) / box.width; dy = (y - at.y) / box.height;       // what is kept is where the card really is
    card.style.left = `${(x / box.width) * 100}%`; card.style.top = `${(y / box.height) * 100}%`;
  }
  card.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const box = slide.getBoundingClientRect();
    grab = { x: e.clientX, y: e.clientY, dx, dy, w: box.width, h: box.height };
    card.setPointerCapture(e.pointerId); card.classList.add('is-dragging'); e.preventDefault();
  });
  card.addEventListener('pointermove', (e) => {
    if (!grab) return;
    dx = grab.dx + (e.clientX - grab.x) / grab.w; dy = grab.dy + (e.clientY - grab.y) / grab.h;
    place();
  });
  const drop = () => { grab = null; card.classList.remove('is-dragging'); };
  card.addEventListener('pointerup', drop); card.addEventListener('pointercancel', drop);
  card.addEventListener('dblclick', () => { dx = dy = 0; place(); });
  new ResizeObserver(place).observe(slide);
  return place;
}
function dot(ctx, x, y, r, fill, ring = css('--color-paper')) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = ring; ctx.stroke();
}
/** Step slider + "Play all" (the js/extra/30_code.js pattern). Stops by itself when the slide is left. */
function player(root, controls, { label, min, max, pace, format, show }) {
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (v) => { pick.value = v; show(v); };
  const last = () => parseFloat(pick.input.max);
  const pick = slider(controls, { label, min, max, step: 1, value: max, format, onInput: (v) => { stop(); show(v); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(min);
    const tick = () => {
      if (!root.offsetParent || pick.value >= last()) { stop(); return; }   // the slide left the screen, or the walk ended
      go(pick.value + 1);
      timer = setTimeout(tick, pace());
    };
    timer = setTimeout(tick, pace());
  } });
  return { go, stop, slider: pick };
}

/* ---- the photo as numbers in [-1, 1] ---- */
let photo = null;
/** Resolves once with {x: Float32Array(3 * N * N) in [-1, 1], bytes: the RGBA bytes} read from the panel's hidden <img>. */
function loadPhoto(root) {
  return (photo ??= new Promise((resolve) => {
    const img = root.querySelector('img.cv-src');
    const read = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = N;
      const c = canvas.getContext('2d', { willReadFrequently: true });
      c.drawImage(img, 0, 0, N, N);
      const bytes = c.getImageData(0, 0, N, N).data, x = new Float32Array(CH);
      for (let i = 0; i < NN; i++) for (let ch = 0; ch < 3; ch++) x[i * 3 + ch] = bytes[i * 4 + ch] / 127.5 - 1;
      resolve({ x, bytes });
    };
    if (img.complete && img.naturalWidth) read(); else img.addEventListener('load', read, { once: true });
  }));
}
/** Fill with N(0, 1) draws, two per Box-Muller pair. */
function fillNormal(out, rng) {
  for (let i = 0; i < out.length; i += 2) {
    let u = 0; while (u === 0) u = rng();
    const r = Math.sqrt(-2 * Math.log(u)), th = TAU * rng();
    out[i] = r * Math.cos(th); out[i + 1] = r * Math.sin(th);
  }
  return out;
}
/** Float image in [-1, 1] -> RGBA bytes (clipped, as any display does), and its PSNR against the photo's bytes. */
function toBytes(x, ref) {
  const rgba = new Uint8ClampedArray(NN * 4);
  let err = 0;
  for (let i = 0; i < NN; i++) {
    for (let ch = 0; ch < 3; ch++) {
      const v = (x[i * 3 + ch] + 1) * 127.5; rgba[i * 4 + ch] = v;
      const d = rgba[i * 4 + ch] - ref[i * 4 + ch]; err += d * d;
    }
    rgba[i * 4 + 3] = 255;
  }
  const mse = err / CH;
  return { rgba, psnr: mse <= 0 ? Infinity : 10 * Math.log10((255 * 255) / mse) };
}
function offscreen() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  return canvas;
}
const put = (canvas, rgba) => canvas.getContext('2d').putImageData(new ImageData(rgba, N, N), 0, 0);

/* ---- 5.5 one sample: the dot and the image it stands for ---- */
demo('cv-diff-one', ({ root, views, controls, readouts }) => {
  const STEPS = 50;
  let data = null, method = 'ddim', seed = 3, k = STEPS;
  let x0 = [0, 0], x1 = [0, 0], path = [];          // the dot: its noise draw, its data point, its position at every step
  const noise = new Float32Array(CH);               // the image's noise draw: one N(0, 1) number per pixel and channel
  let chain = null;                                 // DDPM image chain: {frames: [{rgba, psnr}], x, rng}, grown on demand
  const now = offscreen(), start = offscreen();     // the image at step k, and at step 0
  let shown = null;

  const sT = stat(readouts, { label: 'Progress t (0 = noise, 1 = data)' });
  const sA = stat(readouts, { label: 'Weight of photo' });
  const sB = stat(readouts, { label: 'Weight of noise' });
  const sP = stat(readouts, { label: 'PSNR to photo', hot: true });

  /** The dot's walk. The oracle knows the one target x1, so the deterministic samplers land exactly on a x1 + b x0. */
  function walk() {
    path = [];
    const rng = mulberry32(seed * 977 + 13);
    let p = x0;
    for (let j = 0; j <= STEPS; j++) {
      const [a, b] = level(method, j, STEPS);
      if (!METHODS[method].random) p = [a * x1[0] + b * x0[0], a * x1[1] + b * x0[1]];
      else if (j > 0) {
        const [pa, pb] = level(method, j - 1, STEPS), { c1, c2, sd } = ddpmStep(pa, pb, a, b);
        p = [c1 * x1[0] + c2 * p[0] + sd * gaussian(rng), c1 * x1[1] + c2 * p[1] + sd * gaussian(rng)];
      }
      path.push(p);
    }
  }
  /** The image at step j: the same update as the dot, on every pixel. */
  function frameAt(j) {
    if (!METHODS[method].random) {
      const [a, b] = weights(method, j, STEPS), x = new Float32Array(CH), img = data.x;
      for (let i = 0; i < CH; i++) x[i] = a * img[i] + b * noise[i];
      return toBytes(x, data.bytes);
    }
    chain ??= { frames: [toBytes(noise, data.bytes)], x: Float32Array.from(noise), rng: mulberry32(seed * 131 + 7) };
    while (chain.frames.length <= j) {
      const at = chain.frames.length, [pa, pb] = level(method, at - 1, STEPS), [a, b] = level(method, at, STEPS);
      const { c1, c2, sd } = ddpmStep(pa, pb, a, b), x = chain.x, img = data.x, rng = chain.rng;
      if (sd === 0) for (let i = 0; i < CH; i++) x[i] = c1 * img[i] + c2 * x[i];
      else for (let i = 0; i < CH; i += 2) {
        let u = 0; while (u === 0) u = rng();
        const r = sd * Math.sqrt(-2 * Math.log(u)), th = TAU * rng();
        x[i] = c1 * img[i] + c2 * x[i] + r * Math.cos(th);
        x[i + 1] = c1 * img[i + 1] + c2 * x[i + 1] + r * Math.sin(th);
      }
      chain.frames.push(toBytes(x, data.bytes));
    }
    return chain.frames[j];
  }
  function fresh() {   // a new noise draw and a new data point
    const rng = mulberry32(seed * 7919 + 1);
    // keep pairs that show the two routes apart: start and target both off-centre and about a right angle apart
    // as seen from the origin, so the DDIM arc bulges clearly away from the straight flow line
    let r0 = 0, r1 = 0, angle = 0;
    do {
      x0 = [gaussian(rng), gaussian(rng)]; x1 = drawTarget(rng);
      r0 = Math.hypot(x0[0], x0[1]); r1 = Math.hypot(x1[0], x1[1]);
      angle = (Math.acos(Math.max(-1, Math.min(1, (x0[0] * x1[0] + x0[1] * x1[1]) / (r0 * r1 || 1)))) * 180) / Math.PI;
    } while (r0 < 1.1 || r0 > 2.1 || r1 < 1.1 || angle < 70 || angle > 110);
    fillNormal(noise, mulberry32(seed * 31 + 5));
    restart();
  }
  function restart() { chain = null; walk(); if (data) put(start, toBytes(noise, data.bytes).rgba); update(); }

  const SIDE = 62;
  /** Where a thumbnail sits next to point p: pushed off the trail, kept inside the plane. */
  function thumbAt(m, p, dir, w, h) {
    let x = m.px(p[0]) + dir[0] * (SIDE * 0.5 + 14) - SIDE / 2, y = m.py(p[1]) - dir[1] * (SIDE * 0.5 + 14) - SIDE / 2;
    x = Math.max(6, Math.min(w - SIDE - 6, x)); y = Math.max(44, Math.min(h - SIDE - 30, y));
    return [x, y];
  }
  function thumb(ctx, canvas, at, p, m) {
    const cx = at[0] + SIDE / 2, cy = at[1] + SIDE / 2;
    ctx.strokeStyle = css('--color-ink', 0.5); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(m.px(p[0]), m.py(p[1])); ctx.lineTo(cx, cy); ctx.stroke();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(canvas, at[0], at[1], SIDE, SIDE);
    ctx.strokeStyle = css('--color-ink', 0.7); ctx.lineWidth = 1.5; ctx.strokeRect(at[0], at[1], SIDE, SIDE);
  }
  const plane = view2D(views[0], (ctx, w, h) => {
    const m = planeMap(8, 40, w - 16, h - 40 - 30, 2.9, 2.5);
    drawNormal(ctx, m); drawMoons(ctx, m);
    tag(ctx, 'noise: Normal, rings at 1σ and 2σ', m.px(0), m.py(2) - 22, css('--color-muted'), { centre: true, size: 11 });
    {
      // two free corners beside the moons; use the one farther from this sample's start and target
      const far = (c) => Math.min(Math.hypot(c[0] - x0[0], c[1] - x0[1]), Math.hypot(c[0] - x1[0], c[1] - x1[1]));
      const spot = [[-2.05, -0.8], [2.05, 1.0]].sort((p, q) => far(q) - far(p))[0];
      tag(ctx, 'data (2D toy)', m.px(spot[0]), m.py(spot[1]), css('--color-muted'), { centre: true, size: 11 });
    }
    if (!path.length) return;
    // both deterministic routes, faint, under the active trail: the flow line and the DDIM arc
    ctx.save();
    ctx.strokeStyle = css('--color-ink', 0.45); ctx.setLineDash([3, 4]); ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.moveTo(m.px(x0[0]), m.py(x0[1])); ctx.lineTo(m.px(x1[0]), m.py(x1[1])); ctx.stroke();
    ctx.beginPath();
    for (let j = 0; j <= STEPS; j++) {
      const [a, b] = weights('ddim', j, STEPS), ax = m.px(a * x1[0] + b * x0[0]), ay = m.py(a * x1[1] + b * x0[1]);
      if (j) ctx.lineTo(ax, ay); else ctx.moveTo(ax, ay);
    }
    ctx.stroke();
    ctx.restore();
    // trail up to step k (a DDPM walk can wander off the plane: keep it out of the label and the key)
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 38, w, h - 38 - 28); ctx.clip();
    ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = METHODS[method].random ? 1.75 : 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (METHODS[method].random) {
      // a random walk: older steps fade, so the recent drift toward the data stays readable
      for (let j = 1; j <= k; j++) {
        ctx.globalAlpha = 0.22 + 0.78 * Math.pow(j / k, 3);
        ctx.beginPath(); ctx.moveTo(m.px(path[j - 1][0]), m.py(path[j - 1][1])); ctx.lineTo(m.px(path[j][0]), m.py(path[j][1])); ctx.stroke();
      }
    } else {
      ctx.beginPath();
      for (let j = 0; j <= k; j++) { const p = path[j]; if (j) ctx.lineTo(m.px(p[0]), m.py(p[1])); else ctx.moveTo(m.px(p[0]), m.py(p[1])); }
      ctx.stroke();
    }
    ctx.restore();
    const here = path[k], len = Math.hypot(x1[0] - x0[0], x1[1] - x0[1]) || 1;
    const along = [(x1[0] - x0[0]) / len, (x1[1] - x0[1]) / len];
    let side = [-along[1], along[0]];
    if (side[1] < 0) side = [-side[0], -side[1]];     // the moving thumbnail rides above the trail
    if (data) {
      thumb(ctx, start, thumbAt(m, x0, [-along[0], -along[1]], w, h), x0, m);
      if (k > 0) thumb(ctx, now, thumbAt(m, here, side, w, h), here, m);
    }
    {
      // labels: the arc's on its outer side, the line's on its inner side (the arc always bulges away from the origin)
      const sx = x0[0] + x1[0], sy = x0[1] + x1[1], sl = Math.hypot(sx, sy) || 1, ox = sx / sl, oy = -sy / sl;
      const place = (text, wx, wy, push, on) => {   // the whole plate sits on its own side of the path
        setFont(ctx, 11, 500);
        const half = ctx.measureText(text).width / 2 + 5, sign = Math.sign(push);
        const cx = Math.max(half + 4, Math.min(w - half - 4, m.px(wx) + ox * (push + sign * half))), cy = Math.max(52, Math.min(h - 52, m.py(wy) + oy * (push + sign * 9)));
        tag(ctx, text, cx, cy - 9, on ? css('--color-ink') : css('--color-muted'), { centre: true, size: 11 });
      };
      place('flow: straight line', sx / 2, sy / 2, -8, method === 'flow');
      place('DDIM: arc', sx * Math.SQRT1_2, sy * Math.SQRT1_2, 8, method === 'ddim');
    }
    // target ring (and why the dot knows where to go), start mark, the dot
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(m.px(x1[0]), m.py(x1[1]), 7, 0, TAU); ctx.stroke();
    {
      const text = 'oracle: this target is given in advance';
      const below = along[1] <= 0.5 && m.py(x1[1]) + 12 + 17 < h - 32;   // on the far side from the arriving path
      tag(ctx, text, Math.max(118, Math.min(w - 118, m.px(x1[0]))), below ? m.py(x1[1]) + 12 : m.py(x1[1]) - 12 - 17, css('--color-ink-2'), { centre: true, size: 11 });
    }
    dot(ctx, m.px(x0[0]), m.py(x0[1]), 4, css('--color-ink'));
    dot(ctx, m.px(here[0]), m.py(here[1]), 6.5, css('--color-accent'));
    // key
    setFont(ctx, 12); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const ky = h - 14;
    let kx = 14;
    const key = (text, mark) => { mark(kx + 6, ky); ctx.fillStyle = css('--color-ink-2'); ctx.fillText(text, kx + 18, ky + 0.5); kx += 18 + ctx.measureText(text).width + 18; };
    key('start: noise, picked for a clear arc', (x, y) => dot(ctx, x, y, 4, css('--color-ink')));
    key('the sample now', (x, y) => dot(ctx, x, y, 5.5, css('--color-accent')));
    key('its data point', (x, y) => { ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 5.5, 0, TAU); ctx.stroke(); });
  }, { label: 'Image space as a 2D toy: one dot stands for one whole image' });

  // The update each sampler runs (stepMean / ddpmStep above), in the scene's own symbols, and why its path has that shape.
  // Written in LaTeX, typeset by the browser as MathML in a card the audience can drag (double-click: back in place).
  const STEP_RULE = 'x_{k+1} = a_{k+1}\\hat{x} + b_{k+1}\\hat{\\varepsilon}';
  const RULES = [
    { id: 'ddpm', name: 'DDPM', rule: 'x_{k+1} = c_1\\hat{x} + c_2 x_k + \\sigma_k z, \\quad z \\sim \\mathcal{N}(0, I)', why: 'fresh $z$ each step, so the path jitters' },
    { id: 'ddim', name: 'DDIM', rule: `${STEP_RULE}, \\quad a = \\sin\\tfrac{\\pi t}{2},\\; b = \\cos\\tfrac{\\pi t}{2}`, why: 'no new noise; $a^2 + b^2 = 1$, so the path is a quarter circle' },
    { id: 'flow', name: 'Flow', rule: `${STEP_RULE}, \\quad a = t,\\; b = 1 - t`, why: '$= x_k + \\Delta t\\,(\\hat{x} - \\hat{\\varepsilon})$: constant velocity, so a straight line' },
  ];
  const card = document.createElement('div');
  card.className = 'eq-card';
  card.title = 'Drag to move; double-click to put back';
  card.innerHTML = `<div class="eq-now"></div>
    <div class="eq-legend">${prose('$\\hat{x}$, $\\hat{\\varepsilon}$: the model’s guess of photo and noise (exact here); $t = k / \\text{steps}$')}</div>
    ${RULES.map((r) => `<div class="eq-row" data-id="${r.id}"><span class="eq-name">${r.name}</span><div><div class="eq-rule">${tex(r.rule)}</div><div class="eq-why">${prose(r.why)}${r.id === 'ddpm' ? '<span class="eq-live"></span>' : ''}</div></div></div>`).join('')}`;
  root.append(card);
  const eqNow = card.querySelector('.eq-now'), eqLive = card.querySelector('.eq-live');
  const placeCard = draggable(card, root, (box) => {   // resting place: centred at the bottom of the photo's view
    const v = views[1].getBoundingClientRect();
    return { x: v.left - box.left + v.width / 2, y: v.bottom - box.top - v.height * 0.015 };
  });
  /** The card's live parts: the mix on screen, which sampler is lit, and the DDPM coefficients of the step that made this image. */
  function paintCard() {
    const [a, b] = weights(method, k, STEPS);
    eqNow.innerHTML = tex(`x_k = ${fmt(a, 2)}\\,\\text{photo} + ${fmt(b, 2)}\\,\\text{noise}`);
    for (const row of card.querySelectorAll('.eq-row')) row.classList.toggle('is-on', row.dataset.id === method);
    // step k - 1 to k, as walk() uses them (at k = 0: the first step); always laid out, so the card keeps its width
    const at = Math.max(1, k), [pa, pb] = level('ddpm', at - 1, STEPS), [na, nb] = level('ddpm', at, STEPS), { c1, c2, sd } = ddpmStep(pa, pb, na, nb);
    eqLive.innerHTML = prose(`; now $c_1 = ${fmt(c1, 2)},\\; c_2 = ${fmt(c2, 2)},\\; \\sigma_k = ${fmt(sd, 2)}$`);
  }
  const picture = view2D(views[1], (ctx, w, h) => {
    setFont(ctx, 13); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (!data || !shown) { ctx.fillStyle = css('--color-muted'); ctx.fillText('Loading the photo…', w / 2, h / 2); return; }
    // the photo leaves room for the card's resting place, measured from the card itself
    const room = views[1].clientHeight ? (card.offsetHeight / views[1].clientHeight) * h : 0;
    const top = 40, bottom = room + 18, side = Math.max(10, Math.min(w - 32, h - top - bottom)), x = (w - side) / 2, y = top + (h - top - bottom - side) / 2;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(now, x, y, side, side);
    ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 2; ctx.strokeRect(x, y, side, side);
  }, { label: 'The dot’s image, every pixel moved by the same rule (oracle for this one photo)' });

  function update() {
    if (data) {
      shown = frameAt(k);
      put(now, shown.rgba);
      const [a, b] = weights(method, k, STEPS);
      sT.set(fmt(k / STEPS, 2));
      sA.set(fmt(a, 2)); sB.set(fmt(b, 2));
      sP.set(isFinite(shown.psnr) ? fmt(shown.psnr, 1) : 'exact', isFinite(shown.psnr) ? ' dB' : '');
    }
    paintCard(); placeCard();
    plane.redraw(); picture.redraw();
  }

  segmented(controls, { label: 'Sampler', options: [{ value: 'ddpm', label: 'Diffusion: DDPM' }, { value: 'ddim', label: 'Diffusion: DDIM' }, { value: 'flow', label: 'Flow matching' }], value: method,
    onChange: (v) => { method = v; restart(); } });
  const steps = player(root, controls, { label: 'Step', min: 0, max: STEPS, pace: () => 70, format: (v) => `${fmt(v, 0)} of ${STEPS}`, show: (v) => { k = v; update(); } });
  button(controls, { label: 'New sample', onClick: () => { seed += 1; steps.stop(); fresh(); } });
  fresh();
  loadPhoto(root).then((p) => { data = p; restart(); });
});

/* ---- 5.6 many samples through the exact field ---- */
demo('cv-diff-many', ({ root, views, controls, readouts }) => {
  const MANY = 1000;
  let count = 50, steps = 50, k = steps, sampler = 'ddim', seed = 1;
  let x0 = null, runs = { left: null, right: null };
  const methodOf = (which) => (which === 'left' ? sampler : 'flow');

  const sOnL = stat(readouts, { label: 'Diffusion now: in 99 % data region' });
  const sOnR = stat(readouts, { label: 'Flow now: in 99 % data region' });
  const sEndL = stat(readouts, { label: `Diffusion, end: ${fmtInt(MANY)} samples` });
  const sEndR = stat(readouts, { label: `Flow, end: ${fmtInt(MANY)} samples` });
  /** Share of MANY fresh Normal draws that end inside the data region after all `steps` steps (kept per setting). */
  const endShares = new Map();
  function endShare(method) {
    const key = `${method}|${steps}`;
    if (!endShares.has(key)) {
      const p = simulate(method, normalPoints(MANY, 4242), steps, 77)[steps];
      let on = 0;
      for (let i = 0; i < MANY; i++) on += onData(p[i * 2], p[i * 2 + 1]) ? 1 : 0;
      endShares.set(key, (on / MANY) * 100);
    }
    return endShares.get(key);
  }

  function rebuild() {
    x0 = normalPoints(count, seed * 101 + 3);
    runs = { left: simulate(sampler, x0, steps, seed * 17 + 1), right: simulate('flow', x0, steps, seed * 17 + 2) };
  }
  const BINS = 30, GRID = 40, mean3 = new Float64Array(3);
  function draw(which) {
    return (ctx, w, h) => {
      const frames = runs[which]; if (!frames) return;
      const method = methodOf(which), [a, b] = level(method, k, steps), pts = frames[k], strip = 44;
      const m = planeMap(8, 40 + strip + 4, w - 16, h - 40 - strip - 4 - 42, 3.1, 2.3);
      // exact density of p_t, each frame scaled to its own peak
      const cw = m.width / GRID, rows = Math.round(m.height / cw), vals = new Float64Array(GRID * rows);
      let peak = 0;
      for (let j = 0; j < rows; j++) for (let i = 0; i < GRID; i++) {
        const v = density(-m.X + ((i + 0.5) / GRID) * 2 * m.X, m.Y - ((j + 0.5) / rows) * 2 * m.Y, a, b);
        vals[j * GRID + i] = v; if (v > peak) peak = v;
      }
      const ch = m.height / rows;
      for (let j = 0; j < rows; j++) for (let i = 0; i < GRID; i++) {
        const t = vals[j * GRID + i] / peak;
        if (t < 0.03) continue;
        ctx.fillStyle = css('--color-ink', 0.26 * t);
        ctx.fillRect(m.left + i * cw, m.top + j * ch, cw + 0.5, ch + 0.5);
      }
      ctx.strokeStyle = css('--color-ink', 0.2); ctx.lineWidth = 1; ctx.strokeRect(m.left + 0.5, m.top + 0.5, m.width - 1, m.height - 1);
      // arrows: the mean step a point there would take now. Same length everywhere so the field always reads;
      // darker = faster, relative to the fastest arrow of this frame
      if (k < steps) {
        const nx = 13, ny = 9, cell = m.width / nx, len = cell * 0.5, list = [];
        let fastest = 0;
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
          const x = -m.X + ((i + 0.5) / nx) * 2 * m.X, y = -m.Y + ((j + 0.5) / ny) * 2 * m.Y;
          stepMean(method, x, y, k, steps, mean3);
          const vx = mean3[0] - x, vy = mean3[1] - y, speed = Math.hypot(vx, vy);
          if (speed < 1e-9) continue;
          list.push([m.px(x), m.py(y), vx / speed, -vy / speed, speed]); if (speed > fastest) fastest = speed;
        }
        for (const [cx, cy, ux, uy, speed] of list) {
          const ink = css('--color-ink', 0.16 + 0.5 * (speed / fastest));
          ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = 1;
          const x1 = cx - (ux * len) / 2, y1 = cy - (uy * len) / 2, x2 = x1 + ux * len, y2 = y1 + uy * len;
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - ux * 5 - uy * 2.5, y2 - uy * 5 + ux * 2.5); ctx.lineTo(x2 - ux * 5 + uy * 2.5, y2 - uy * 5 - ux * 2.5); ctx.closePath(); ctx.fill();
        }
      }
      // trails, then the samples
      ctx.save();
      ctx.beginPath(); ctx.rect(m.left, m.top, m.width, m.height); ctx.clip();
      const n = pts.length / 2;
      // trails: whole paths for the deterministic samplers; DDPM's random walk only keeps a short tail, or it hides everything
      const tail = METHODS[method].random ? Math.max(1, Math.round(steps / 10)) : k, trails = Math.min(n, 120);
      ctx.strokeStyle = css('--color-ink-2', trails > 60 ? 0.28 : 0.5); ctx.lineWidth = 1; ctx.lineJoin = 'round';
      for (let i = 0; i < trails; i++) {
        ctx.beginPath();
        for (let j = Math.max(0, k - tail); j <= k; j++) { const f = frames[j], px = m.px(f[i * 2]), py = m.py(f[i * 2 + 1]); if (j > Math.max(0, k - tail)) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
        ctx.stroke();
      }
      const r = n > 150 ? 2.2 : 3.5;
      for (let i = 0; i < n; i++) dot(ctx, m.px(pts[i * 2]), m.py(pts[i * 2 + 1]), r, css('--color-accent'), css('--color-ink'));
      ctx.restore();
      // x-marginal above the plane: bars count the samples, the line is the exact p_t
      const sy0 = 40 + strip, bw = m.width / BINS, counts = new Float64Array(BINS);
      for (let i = 0; i < n; i++) { const bin = Math.floor(((pts[i * 2] + m.X) / (2 * m.X)) * BINS); if (bin >= 0 && bin < BINS) counts[bin]++; }
      const curve = [];
      let top = 0;
      for (let i = 0; i <= 90; i++) { const x = -m.X + (i / 90) * 2 * m.X, v = marginalX(x, a, b); curve.push([x, v]); if (v > top) top = v; }
      top *= 1.7;
      ctx.fillStyle = css('--color-accent', 0.55);
      for (let i = 0; i < BINS; i++) {
        const dens = counts[i] / (n * ((2 * m.X) / BINS)), bh = Math.min(1, dens / top) * (strip - 4);
        if (bh > 0) ctx.fillRect(m.left + i * bw + 0.5, sy0 - bh, bw - 1, bh);
      }
      ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.beginPath();
      curve.forEach(([x, v], i) => { const px = m.px(x), py = sy0 - (v / top) * (strip - 4); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      ctx.stroke();
      // caption
      setFont(ctx, 12); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = css('--color-muted');
      ctx.fillText(`${k < steps ? 'arrows: mean step now (darker = faster)  ·  ' : ''}top: x spread, bars = samples`, m.left + 4, m.top + m.height + 30);
      ctx.fillStyle = css('--color-ink-2');
      ctx.fillText(`step ${fmtInt(k)} of ${fmtInt(steps)}  ·  shade and top line: exact density, t = ${fmt(k / steps, 2)}`, m.left + 4, m.top + m.height + 13);
    };
  }
  const left = view2D(views[0], draw('left'), { label: 'Diffusion' });
  const right = view2D(views[1], draw('right'), { label: 'Flow matching, Euler steps: the cloud shrinks, then spreads' });
  const leftLabel = views[0].querySelector('.view__label');

  function update() {
    if (!runs.left) rebuild();
    leftLabel.textContent = sampler === 'ddpm' ? 'Diffusion, DDPM sampler: fresh noise every step' : 'Diffusion, DDIM sampler: the cloud keeps its size';
    const share = (frames) => { const p = frames[k]; let on = 0; for (let i = 0; i < count; i++) on += onData(p[i * 2], p[i * 2 + 1]) ? 1 : 0; return (on / count) * 100; };
    sOnL.set(fmt(share(runs.left), 0), ' %'); sOnR.set(fmt(share(runs.right), 0), ' %');
    sEndL.set(fmt(endShare(sampler), 0), ' % in region'); sEndR.set(fmt(endShare('flow'), 0), ' % in region');
    left.redraw(); right.redraw();
  }
  // new runs: show them finished, with the Step slider spanning the new number of steps
  function fresh() {
    player_.stop(); rebuild();
    player_.slider.input.max = steps; k = steps; player_.slider.value = steps;
    update();
  }

  slider(controls, { label: 'Samples', min: 10, max: 500, step: 10, value: count, format: (v) => fmtInt(v), onInput: (v) => { count = v; fresh(); } });
  slider(controls, { label: 'Sampler steps', min: 2, max: 100, step: 1, value: steps, format: (v) => fmtInt(v), onInput: (v) => { steps = v; fresh(); } });
  const player_ = player(root, controls, { label: 'Step', min: 0, max: steps, pace: () => Math.max(40, Math.min(400, 3500 / steps)) * (k >= steps * 0.6 ? 2.2 : 1), format: (v) => `${fmt(v, 0)} of ${fmtInt(steps)}`, show: (v) => { k = v; update(); } });
  segmented(controls, { label: 'Diffusion sampler', options: [{ value: 'ddpm', label: 'DDPM' }, { value: 'ddim', label: 'DDIM' }], value: sampler, onChange: (v) => { sampler = v; fresh(); } });
  button(controls, { label: 'New noise', onClick: () => { seed += 1; fresh(); } });
  update();
});
