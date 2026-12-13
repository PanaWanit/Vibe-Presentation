// Scenes "nlp-attn-idea", "nlp-attn-matrix" and "nlp-attn-mask": scaled dot-product self-attention on one toy model.
//   Q = X·W_Q, K = X·W_K, V = X·W_V,  S = Q·Kᵀ / √d_k (+ causal mask),  A = softmax of each row of S,  Z = A·V
// The model is a TOY: five tokens, d = 4, d_k = 3, one head, no position signal. The embeddings X and the three
// weight matrices are set by hand (not trained) so the pattern can be read: the pronoun's query matches the noun's key.
// Everything drawn (Q, K, V, S, A, Z, every worked sum) is computed here from X and the W's; nothing else is typed in.
import { demo, view2D, slider, segmented, checkbox, button, stat, css, rgb, heatRgb, fmt } from '../core.js';

const TOKENS = ['the', 'cat', 'sat', 'because', 'it'];
// toy embedding, one row per token; columns are hand-set features: noun, verb, pronoun, function word
const X = [
  [0.1, 0.0, 0.0, 0.9],
  [1.0, 0.1, 0.0, 0.2],
  [0.1, 1.0, 0.0, 0.1],
  [0.0, 0.2, 0.0, 1.0],
  [0.3, 0.0, 1.0, 0.1],
];
const W_Q = [[0.4, 1.6, 0.0], [1.8, 0.2, 0.0], [2.4, -0.4, 0.2], [0.0, 0.2, 1.0]];    // d × d_k: what each feature asks for
const W_K = [[1.6, 0.0, 0.0], [-0.2, 1.6, 0.2], [-0.8, 0.0, 0.4], [-0.2, -0.2, 1.2]];  // d × d_k: what each feature offers
const W_V = [[1.0, 0.0, 0.2], [0.0, 1.0, -0.2], [0.6, 0.0, 0.4], [-0.2, 0.1, 0.8]];    // d × d_v: what each feature passes on
const N = TOKENS.length, D = X[0].length, DK = W_Q[0].length, DV = W_V[0].length;

const matmul = (A, B) => A.map((row) => B[0].map((_, c) => row.reduce((s, v, k) => s + v * B[k][c], 0)));
const transpose = (A) => A[0].map((_, c) => A.map((row) => row[c]));
const dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0);
function softmax(row) {
  const m = Math.max(...row), e = row.map((v) => Math.exp(v - m)), t = e.reduce((a, b) => a + b, 0);   // exp(-Infinity) is 0
  return e.map((v) => v / t);
}
/** The whole layer. causal: a token may not look at the tokens after it (their scores become -Infinity before the softmax). */
function attention(causal, n = N) {                           // n: run it on the first n tokens only
  const Xn = X.slice(0, n), Q = matmul(Xn, W_Q), K = matmul(Xn, W_K), V = matmul(Xn, W_V), root = Math.sqrt(DK);
  const S = matmul(Q, transpose(K)).map((row, i) => row.map((v, j) => (causal && j > i ? -Infinity : v / root)));
  const A = S.map(softmax);
  return { Q, K, KT: transpose(K), V, S, A, Z: matmul(A, V), root };
}
const MODEL = { false: attention(false), true: attention(true) };

/* ---------- drawing helpers shared by both slides ---------- */
const fonts = () => {
  const st = getComputedStyle(document.documentElement);
  return { body: getComputedStyle(document.body).fontFamily, mono: st.getPropertyValue('--font-outlier').trim() || 'monospace' };
};
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** Text colour that reads on a cell filled with `fill` ([r,g,b] 0..1) at `alpha` over the paper, in either theme. */
function inkOn(fill, alpha) {
  const paper = rgb('--color-paper'), ink = rgb('--color-ink');
  const l = lum(fill.map((v, k) => v * alpha + paper[k] * (1 - alpha)));
  return Math.abs(l - lum(ink)) >= Math.abs(l - lum(paper)) ? css('--color-ink') : css('--color-paper');
}
const rgba = ([r, g, b], a) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
const num = (v, digits = 2) => (v === -Infinity ? '−∞' : fmt(v, digits).replace('-', '−'));
const maxAbs = (M) => Math.max(...M.flat().filter(Number.isFinite).map(Math.abs), 1e-9);

/**
 * One line of text with subscripts: "W_Q", "q_it", "d_k" (the word after _ is set lower and smaller; _{two words} for more).
 * Returns the width drawn. align: 'left' | 'center' | 'right'.
 */
function rich(ctx, str, x, y, { size = 12, color, font, weight = '', align = 'left', draw = true } = {}) {
  const parts = [];
  const re = /_(\{[^}]*\}|[A-Za-z0-9]+)/g;
  let last = 0, m;
  while ((m = re.exec(str))) {
    if (m.index > last) parts.push([str.slice(last, m.index), false]);
    parts.push([m[1].replace(/[{}]/g, ''), true]);
    last = re.lastIndex;
  }
  if (last < str.length) parts.push([str.slice(last), false]);
  const fontOf = (sub) => `${weight} ${sub ? size * 0.72 : size}px ${font}`;
  let total = 0;
  for (const [t, sub] of parts) { ctx.font = fontOf(sub); total += ctx.measureText(t).width; }
  if (!draw) return total;
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = color;
  for (const [t, sub] of parts) {
    ctx.font = fontOf(sub);
    ctx.fillText(t, cx, y + (sub ? size * 0.3 : 0));
    cx += ctx.measureText(t).width;
  }
  return total;
}

/**
 * A matrix as a grid of coloured cells with their numbers.
 * kind 'signed': orange for positive, grey for negative, stronger = larger |value| (scaled to `scale`).
 * kind 'prob': the heat ramp, 0..1. A value of -Infinity (masked) or `blocked(r, c)` is drawn as a grey cell.
 * ghost: only the dashed outline (not computed yet). bare: cells without their numbers (a thumbnail). dim(r, c) -> 0..1 fades a cell's fill (its number stays readable).
 */
function grid(ctx, M, x, y, cw, ch, { kind = 'signed', scale = 1, digits = 2, ghost = false, mono, body = mono, dim = null, blocked = null, size = 11, bare = false } = {}) {
  const rows = M.length, cols = M[0].length;
  if (ghost) {
    ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = css('--color-muted', 0.55); ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cols * cw - 1, rows * ch - 1); ctx.restore();
    return;
  }
  const pos = rgb('--heat-4'), neg = rgb('--color-ink');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const v = M[r][c], cx = x + c * cw, cy = y + r * ch, fade = dim ? dim(r, c) : 1;
    const off = v === -Infinity || (blocked && blocked(r, c));
    let fill, alpha, ink;
    if (off) { fill = rgb('--color-paper-3'); alpha = 1; ink = css('--color-muted'); }
    else if (kind === 'prob') { fill = heatRgb(0.04 + 0.82 * v); alpha = fade; ink = inkOn(fill, alpha); }
    else { const t = Math.min(1, Math.abs(v) / scale); fill = v < 0 ? neg : pos; alpha = (v < 0 ? 0.06 + 0.34 * t : 0.08 + 0.72 * t) * fade; ink = fade < 0.75 ? css('--color-muted') : inkOn(fill, alpha); }
    const inset = bare ? 0.5 : 1;
    ctx.fillStyle = rgba(fill, alpha); ctx.fillRect(cx + inset, cy + inset, cw - 2 * inset, ch - 2 * inset);
    if (bare) continue;
    ctx.fillStyle = ink; ctx.font = v === -Infinity ? `${size + 3}px ${body}` : `${size}px ${mono}`;   // a masked pair: grey cell, −∞ or 0
    ctx.fillText(num(v, digits), cx + cw / 2, cy + ch / 2 + 0.5);
  }
}
const frame = (ctx, x, y, w, h, color, width = 2) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.strokeRect(x, y, w, h); };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** Digit size for a cell `width` wide: as large as lets the widest number (`sample`) fit with a little air. */
function fitSize(ctx, mono, sample, width) {
  let s = 15; ctx.font = `${s}px ${mono}`;
  while (s > 9 && ctx.measureText(sample).width > width - 5) { s -= 0.5; ctx.font = `${s}px ${mono}`; }
  return s;
}

/* ================================================================== */
/* Slide 1: one word asks (query), every word answers (key, value)     */
/* ================================================================== */
demo('nlp-attn-idea', ({ views, controls, readouts }) => {
  const m = MODEL.false;                                       // no mask here: every word may look at every word
  let ask = TOKENS.indexOf('it');

  const sTop = stat(readouts, { label: 'Looks most at' });
  const sW = stat(readouts, { label: 'Its weight', hot: true });
  const sSum = stat(readouts, { label: 'Weights sum to' });

  const view = view2D(views[0], (ctx, w, h) => {
    const { body, mono } = fonts();
    const ink = css('--color-ink'), muted = css('--color-muted'), accent = css('--color-accent'), hot = css('--heat-5');
    const gut = clamp(w * 0.25, 120, 190), colW = (w - gut - 14) / N, cx = (j) => gut + colW * (j + 0.5);
    const cw = Math.min(40, (colW - 8) / DK), ch = clamp(h * 0.052, 18, 24), vw = cw * DK;
    const a = m.A[ask], s = m.S[ask], q = m.Q[ask], z = m.Z[ask];
    const scaleK = Math.max(maxAbs(m.K), maxAbs(m.Q)), scaleV = Math.max(maxAbs(m.V), maxAbs(m.Z));

    // bands, bottom up, so the arcs take whatever height is left at the top
    const noteY = h - 12, outY = noteY - 16 - ch, valY = outY - 46 - ch, barH = clamp(h * 0.14, 26, 76), barY = valY - 30 - barH;
    const matchY = barY - 22, keyY = matchY - 26 - ch, qY = keyY - 16 - ch, chipH = 30, chipY = qY - 14 - chipH, arcTop = 46;

    const rowLabel = (y, head, sub) => {
      rich(ctx, head, 12, sub ? y - 7 : y, { size: 13, color: ink, font: body, weight: '600' });
      if (sub) rich(ctx, sub, 12, y + 8, { size: 11, color: muted, font: body });
    };

    // arcs: the asking word looks at every word; thicker = more attention
    for (let j = 0; j < N; j++) {
      const x0 = cx(ask), x1 = cx(j), y0 = chipY - 3, wgt = a[j];
      ctx.strokeStyle = css('--color-accent', 0.45 + 0.55 * wgt); ctx.lineWidth = 1.5 + 11.5 * wgt; ctx.lineCap = 'round';
      ctx.beginPath();
      if (j === ask) { ctx.arc(x0, y0 - 9, 9, Math.PI * 0.5, Math.PI * 2.5); }
      else {
        const lift = Math.min(chipY - arcTop - 16, 26 + Math.abs(x1 - x0) * 0.22);
        ctx.moveTo(x0, y0); ctx.bezierCurveTo(x0, y0 - lift * 1.3, x1, y0 - lift * 1.3, x1, y0);
      }
      ctx.stroke();
      if (j === ask) continue;                                 // its own share is on the bar below
      // the share is written where the arc lands, on the side away from the asking word, so it reads as that word's share
      const side = x1 > x0 ? 1 : -1, big = wgt > 0.3;
      ctx.fillStyle = big ? hot : muted; ctx.font = `${big ? '600 ' : ''}13px ${mono}`; ctx.textAlign = side > 0 ? 'left' : 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(`${fmt(wgt * 100, 0)}%`, x1 + side * (8 + 6 * wgt), y0 - 11);
    }
    ctx.lineCap = 'butt';

    // the words
    rowLabel(chipY + chipH / 2, 'words');
    TOKENS.forEach((t, j) => {
      const me = j === ask, bw = Math.min(colW - 10, 92);
      ctx.fillStyle = me ? accent : css('--color-paper-2'); ctx.fillRect(cx(j) - bw / 2, chipY, bw, chipH);
      frame(ctx, cx(j) - bw / 2 + 0.5, chipY + 0.5, bw - 1, chipH - 1, css('--color-muted', 0.6), 1);
      ctx.fillStyle = me ? css('--color-accent-ink') : ink; ctx.font = `600 14px ${body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(t, cx(j), chipY + chipH / 2 + 0.5);
    });

    // query: only the asking word's
    rowLabel(qY + ch / 2, `query of “${TOKENS[ask]}”`, 'what it is looking for');
    grid(ctx, [q], cx(ask) - vw / 2, qY, cw, ch, { scale: scaleK, mono });
    frame(ctx, cx(ask) - vw / 2, qY, vw, ch, accent);

    // keys: one per word
    rowLabel(keyY + ch / 2, 'key', 'what each word offers');
    for (let j = 0; j < N; j++) grid(ctx, [m.K[j]], cx(j) - vw / 2, keyY, cw, ch, { scale: scaleK, mono });

    // match = query · key / √d_k, then softmax over the row
    rowLabel(matchY, `match = query · key ÷ √${DK}`);
    const best = a.indexOf(Math.max(...a));
    for (let j = 0; j < N; j++) {
      ctx.fillStyle = j === best ? hot : ink; ctx.font = `${j === best ? '600 ' : ''}14px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(num(s[j]), cx(j), matchY);
    }
    rowLabel(barY + barH / 2, 'attention weight', 'softmax of the matches');
    ctx.strokeStyle = css('--color-muted', 0.5); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(gut, barY + barH + 0.5); ctx.lineTo(w - 14, barY + barH + 0.5); ctx.stroke();
    for (let j = 0; j < N; j++) {
      const bw = Math.min(colW * 0.5, 56), bh = Math.max(1, a[j] * barH);
      ctx.fillStyle = css('--color-accent', 0.3 + 0.7 * a[j]); ctx.fillRect(cx(j) - bw / 2, barY + barH - bh, bw, bh);
      ctx.fillStyle = j === best ? hot : muted; ctx.font = `${j === best ? '600 ' : ''}12px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`× ${num(a[j])}`, cx(j), barY + barH + 12);
    }

    // values, mixed by the weights into the output
    rowLabel(valY + ch / 2, 'value', 'what each word passes on');
    const ox = gut + (w - gut - 14) / 2;
    for (let j = 0; j < N; j++) {
      grid(ctx, [m.V[j]], cx(j) - vw / 2, valY, cw, ch, { scale: scaleV, mono, dim: () => 0.3 + 0.7 * Math.min(1, a[j] / a[best]) });
      ctx.strokeStyle = css('--color-accent', 0.45 + 0.55 * a[j]); ctx.lineWidth = 1.5 + 9.5 * a[j];
      ctx.beginPath(); ctx.moveTo(cx(j), valY + ch + 3); ctx.bezierCurveTo(cx(j), valY + ch + 26, ox, outY - 26, ox, outY - 3); ctx.stroke();
    }
    rowLabel(outY + ch / 2, `new “${TOKENS[ask]}”`, 'sum of weight × value');
    grid(ctx, [z], ox - vw / 2, outY, cw, ch, { scale: scaleV, mono });
    frame(ctx, ox - vw / 2, outY, vw, ch, accent);

    ctx.fillStyle = muted; ctx.font = `11px ${body}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText('toy model: hand-set weights, one head, no position signal', w - 14, noteY);
  }, { label: 'One word asks, every word answers (toy weights)' });

  function update() {
    const a = m.A[ask], best = a.indexOf(Math.max(...a));
    sTop.set(TOKENS[best]); sW.set(`${fmt(a[best] * 100, 0)}%`); sSum.set(fmt(a.reduce((p, v) => p + v, 0), 2));
    view.redraw();
  }
  segmented(controls, { label: 'Asking word', options: TOKENS.map((t, i) => ({ value: i, label: t })), value: ask, onChange: (v) => { ask = v; update(); } });
  update();
});

/* ================================================================== */
/* Slide 2: the same computation for all words at once, one product per step */
/* ================================================================== */
demo('nlp-attn-matrix', ({ root, views, controls, readouts }) => {
  const STAGES = 5;                                            // 1 X · 2 Q (K, V) · 3 scores S · 4 softmax A · 5 output Z
  const m = MODEL.false;                                       // no mask here; the next slide is about the mask
  let stage = 1;
  let pin = { i: TOKENS.indexOf('it'), j: TOKENS.indexOf('cat') }, hover = null;
  let regions = [];                                            // hit areas of the drawn matrices, rebuilt on every draw

  const sPair = stat(readouts, { label: 'Query → key' });
  const sS = stat(readouts, { label: 'Score S' });
  const sA = stat(readouts, { label: 'Weight A', hot: true });
  const sSum = stat(readouts, { label: 'Row of A sums to' });

  const scaleQK = Math.max(maxAbs(m.Q), maxAbs(m.K)), scaleV = Math.max(maxAbs(m.V), maxAbs(m.Z));
  const scaleW = Math.max(maxAbs(W_Q), maxAbs(W_K), maxAbs(W_V));
  // the whole chain as thumbnails; `at` is the step that computes each one
  const CHAIN = [
    { name: 'X', M: X, at: 1, opt: { scale: maxAbs(X) } }, { name: 'Q', M: m.Q, at: 2, opt: { scale: scaleQK } },
    { name: 'K', M: m.K, at: 2, opt: { scale: scaleQK } }, { name: 'V', M: m.V, at: 2, opt: { scale: scaleV } },
    { name: 'S', M: m.S, at: 3, opt: { scale: maxAbs(m.S) } }, { name: 'A', M: m.A, at: 4, opt: { kind: 'prob' } },
    { name: 'Z', M: m.Z, at: 5, opt: { scale: scaleV } },
  ];

  const view = view2D(views[0], (ctx, w, h) => {
    const { body, mono } = fonts();
    const { i, j } = hover || pin;
    const ink = css('--color-ink'), muted = css('--color-muted'), accent = css('--color-accent'), hot = css('--heat-5');
    const soft = css('--color-accent', 0.6);
    const padL = 12, padR = 12, ti = TOKENS[i], tj = TOKENS[j];
    regions = [];

    /* formula, with the part being computed lit */
    {
      const fy = 50, fs = 17;
      const parts = [
        ['Attention(', false], ['Q, K, V', stage === 2], [') = ', false],
        ['softmax', stage === 4], ['( ', stage === 4], ['Q·Kᵀ ⁄ √d_k', stage === 3], [' )', stage === 4], [' · V', stage === 5],
      ];
      let x = padL + 2;
      for (const [t, lit] of parts) x += rich(ctx, t, x, fy, { size: fs, color: lit ? accent : ink, font: body, weight: lit ? '700' : '500' });
    }

    /* the chain so far, as small pictures without numbers: where this step sits */
    {
      const c = 6, gap = 18, total = CHAIN.reduce((s, t) => s + t.M[0].length * c, 0) + gap * (CHAIN.length - 1);
      let x = w - padR - total;
      const y = 30;
      for (const t of CHAIN) {
        const tw = t.M[0].length * c, done = t.at <= stage, now = t.at === stage;
        grid(ctx, t.M, x, y, c, c, { ...t.opt, bare: true, ghost: !done, mono });
        if (now) frame(ctx, x - 2.5, y - 2.5, tw + 5, N * c + 5, accent, 1.5);
        rich(ctx, t.name, x + tw / 2, y + N * c + 11, { size: 11, color: now ? accent : muted, font: body, weight: now ? '700' : '500', align: 'center' });
        x += tw + gap;
      }
    }

    /* this step's product, as large as the view allows */
    const vec = (v) => `[${v.map((u) => num(u)).join('  ')}]`;
    const aRow = m.A[i], aMax = Math.max(...aRow);
    const names = TOKENS, feats = ['noun', 'verb', 'pronoun', 'function'], featsShort = ['noun', 'verb', 'pron', 'func'];
    const mat = (key, name, M, o = {}) => ({ key, name, M, ...o });
    const op = (text, wide = 46, sub = '') => ({ op: text, wide, sub });
    const parts = [
      [mat('X', 'X', X, { rows: names, cols: 'feats', scale: maxAbs(X), pick: (r) => ({ i: r }) })],
      [mat('X', 'X', X, { rows: names, cols: 'feats', scale: maxAbs(X), pick: (r) => ({ i: r }) }), op('·'),
        mat('W', 'W_Q', W_Q, { scale: scaleW, digits: 1 }), op('='), mat('Q', 'Q', m.Q, { scale: scaleQK, pick: (r) => ({ i: r }) }), { also: true, wide: 190 }],
      [mat('Q', 'Q', m.Q, { rows: names, scale: scaleQK, pick: (r) => ({ i: r }) }), op('·'),
        mat('KT', 'Kᵀ', m.KT, { cols: names, colHot: j, scale: scaleQK, pick: (r, c) => ({ j: c }) }), op('=', 62, `÷ √${DK}`),
        mat('S', 'S', m.S, { cols: names, colHot: j, scale: maxAbs(m.S), pick: (r, c) => ({ i: r, j: c }) })],
      [mat('S', 'S', m.S, { rows: names, cols: names, colHot: j, scale: maxAbs(m.S), pick: (r, c) => ({ i: r, j: c }) }), op('→', 96, 'softmax, row by row'),
        mat('A', 'A', m.A, { cols: names, colHot: j, kind: 'prob', pick: (r, c) => ({ i: r, j: c }) })],
      [mat('A', 'A', m.A, { rows: names, cols: names, colHot: j, kind: 'prob', pick: (r, c) => ({ i: r, j: c }) }), op('·'),
        mat('V', 'V', m.V, { rows: names.map((t, r) => `${num(aRow[r])} × ${t}`), rowMono: true, rowHot: (r) => aRow[r] > 0.3, scale: scaleV,
          dim: (r) => 0.3 + 0.7 * (aRow[r] / aMax), pick: (r) => ({ j: r }) }), op('='),
        mat('Z', 'Z', m.Z, { scale: scaleV, pick: (r) => ({ i: r }) })],
    ][stage - 1];

    const rowFont = (p) => `12px ${p.rowMono ? mono : body}`;
    for (const p of parts) if (p.rows) { ctx.font = `700 ${rowFont(p)}`; p.lw = Math.ceil(Math.max(...p.rows.map((t) => ctx.measureText(t).width))) + 14; }
    const units = parts.reduce((s, p) => s + (p.M ? p.M[0].length : 0), 0);
    const fixed = parts.reduce((s, p) => s + (p.wide || 0) + (p.lw || 0), 0);
    const yBand = 84, yCap = h - 64, headH = 44;
    const cw = clamp((w - padL - padR - fixed) / units, 24, 74);
    const ch = clamp((yCap - yBand - headH) / N, 18, 56);
    const size = fitSize(ctx, mono, '−0.00', cw);
    const yBody = yBand + headH + Math.max(0, (yCap - yBand - headH - N * ch) / 2);
    const at = {};
    let x = padL + Math.max(0, (w - padL - padR - fixed - units * cw) / 2);
    for (const p of parts) {
      if (p.op) {
        const cy = yBody + (N * ch) / 2;
        if (p.op === '→') {
          ctx.strokeStyle = ctx.fillStyle = accent; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(x + 12, cy); ctx.lineTo(x + p.wide - 18, cy); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x + p.wide - 10, cy); ctx.lineTo(x + p.wide - 19, cy - 5); ctx.lineTo(x + p.wide - 19, cy + 5); ctx.closePath(); ctx.fill();
        } else rich(ctx, p.op, x + p.wide / 2, cy, { size: 24, color: ink, font: body, weight: '500', align: 'center' });
        if (p.sub) {                                           // two short lines at most
          const words = p.sub.split(', ');
          words.forEach((t, k) => rich(ctx, t, x + p.wide / 2, cy + 24 + k * 15, { size: 12, color: muted, font: body, align: 'center' }));
        }
        x += p.wide; continue;
      }
      if (p.also) {                                            // K and V come from the same X, with their own weights
        const c = clamp(ch * 0.36, 8, 15), gw = DK * c, gx = x + 34, gy = yBody + (N * ch - N * c) / 2 + 4;
        [['K = X·W_K', m.K, scaleQK], ['V = X·W_V', m.V, scaleV]].forEach(([t, M, scale], k) => {
          const bx = gx + k * (gw + 44);
          rich(ctx, t, bx + gw / 2, gy - 12, { size: 12, color: ink, font: body, weight: '600', align: 'center' });
          grid(ctx, M, bx, gy, c, c, { scale, bare: true, mono });
        });
        rich(ctx, 'same X, other weights', gx + gw + 22, gy + N * c + 14, { size: 11, color: muted, font: body, align: 'center' });
        x += p.wide; continue;
      }
      const rows = p.M.length, cols = p.M[0].length, y = yBody + ((N - rows) * ch) / 2;
      if (p.rows) {
        p.rows.forEach((t, r) => {
          const lit = p.rowHot ? p.rowHot(r) : r === i;
          ctx.fillStyle = lit ? hot : ink; ctx.font = `${lit ? '700' : '500'} ${rowFont(p)}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
          ctx.fillText(t, x + p.lw - 8, y + r * ch + ch / 2);
        });
        if (!p.rowHot) regions.push({ x, y, w: p.lw, h: rows * ch, cw: p.lw, rows, cols: 1, pick: (r) => ({ i: r }) });
        x += p.lw;
      }
      const cols_ = p.cols === 'feats' ? (cw >= 58 ? feats : featsShort) : p.cols;
      const tw = rich(ctx, p.name, x, y - (cols_ ? 31 : 14), { size: 15, color: ink, font: body, weight: '600' });
      rich(ctx, `${rows}×${cols}`, x + tw + 7, y - (cols_ ? 30 : 13), { size: 11, color: muted, font: mono });
      if (cols_) cols_.forEach((t, c) => {
        const lit = p.colHot === c;
        ctx.fillStyle = lit ? hot : muted; ctx.font = `${lit ? '700' : '500'} ${cw >= 44 ? 12 : 10}px ${body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(t, x + c * cw + cw / 2, y - 10);
      });
      grid(ctx, p.M, x, y, cw, ch, { kind: p.kind, scale: p.scale, digits: p.digits, dim: p.dim, mono, body, size });
      if (p.pick) regions.push({ x, y, w: cols * cw, h: rows * ch, cw, rows, cols, pick: p.pick });
      at[p.key] = { x, y };
      x += cols * cw;
    }

    /* what the selected cell is made of */
    const rowBox = (k, r, n, color, width) => frame(ctx, at[k].x, at[k].y + r * ch, n * cw, ch, color, width);
    const cell = (k, r, c, width = 2.5) => frame(ctx, at[k].x + c * cw, at[k].y + r * ch, cw, ch, accent, width);
    if (stage === 1) rowBox('X', i, D, accent, 2.5);
    if (stage === 2) { rowBox('X', i, D, accent, 2); rowBox('Q', i, DK, accent, 2.5); }
    if (stage === 3) { rowBox('Q', i, DK, accent, 2); frame(ctx, at.KT.x + j * cw, at.KT.y, cw, DK * ch, accent, 2); cell('S', i, j); }
    if (stage === 4) { rowBox('S', i, N, soft, 1.5); rowBox('A', i, N, soft, 1.5); cell('S', i, j, 2); cell('A', i, j); }
    if (stage === 5) { rowBox('A', i, N, accent, 2); frame(ctx, at.V.x, at.V.y, DV * cw, N * ch, soft, 1.5); rowBox('Z', i, DV, accent, 2.5); }

    /* caption: what this step does, then the worked numbers for the selected cell */
    const head = [
      'Each token is one row of X: its embedding (toy: four hand-set features).',
      'One projection of X gives every token its query. Keys and values: the same, with W_K and W_V.',
      'Score of a pair = (query row) · (key column) ⁄ √d_k.',
      'Softmax on each row: scores become weights that sum to 1.',
      'Each output row is a weighted mix of the value rows.',
    ][stage - 1];
    const work = [
      `x_${ti} = ${vec(X[i])}`,
      `q_${ti} = x_${ti}·W_Q = ${vec(m.Q[i])}`,
      `S[${ti}, ${tj}] = q_${ti}·k_${tj} / √${DK} = (${m.Q[i].map((u, k) => `${num(u)}×${num(m.K[j][k])}`).join(' + ')}) / ${num(m.root)} = ${num(m.S[i][j])}`,
      `A[${ti}, ${tj}] = exp(${num(m.S[i][j])}) / (${m.S[i].map((u) => `exp(${num(u)})`).join(' + ')}) = ${num(m.A[i][j])}`,
      `z_${ti} = ${aRow.map((u, k) => `${num(u)}·v_${TOKENS[k]}`).join(' + ')} = ${vec(m.Z[i])}`,
    ][stage - 1];
    rich(ctx, head, padL + 2, yCap + 16, { size: 15, color: ink, font: body, weight: '500' });
    let ws = 14;
    while (ws > 9 && rich(ctx, work, 0, 0, { size: ws, font: mono, draw: false }) > w - padL - padR - 4) ws -= 0.5;
    rich(ctx, work, padL + 2, yCap + 44, { size: ws, color: hot, font: mono, weight: '600' });
  }, { label: 'Self-attention as matrices, one product per step (toy numbers, all computed here)' });

  function update() {
    const { i, j } = hover || pin;
    sPair.set(`${TOKENS[i]} → ${TOKENS[j]}`);
    sS.set(stage >= 3 ? num(m.S[i][j]) : '–');
    sA.set(stage >= 4 ? num(m.A[i][j]) : '–');
    sSum.set(stage >= 4 ? fmt(m.A[i].reduce((p, v) => p + v, 0), 2) : '–');
    view.redraw();
  }

  // hover a cell to inspect it, click to keep it; leaving the view goes back to the kept one
  const at = (x, y) => {
    for (const r of regions) {
      if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) continue;
      return { ...pin, ...r.pick(Math.floor((y - r.y) / (r.h / r.rows)), Math.floor((x - r.x) / r.cw)) };
    }
    return null;
  };
  view.onPointer(({ x, y, type }) => {
    const hit = type === 'leave' ? null : at(x, y);
    if (type === 'down' && hit) { pin = hit; who.value = pin.i; }
    if ((hit?.i) === (hover?.i) && (hit?.j) === (hover?.j) && type !== 'down') return;
    hover = hit; update();
  });

  const LAST = STAGES, PACE = 1900;                             // ms per step while playing
  const NAMES = ['X', 'Q = X·W', 'scores S', 'softmax A', 'output Z'];
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (k) => { pick.value = k; stage = k; update(); };
  const pick = slider(controls, { label: 'Step', min: 1, max: LAST, step: 1, value: 1, format: (v) => `${fmt(v, 0)} of ${LAST}: ${NAMES[v - 1]}`, onInput: (v) => { stop(); stage = v; update(); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    if (pick.value >= LAST) go(1);
    const tick = () => { if (!root.offsetParent || pick.value >= LAST) { stop(); return; } go(pick.value + 1); timer = setTimeout(tick, PACE); };
    timer = setTimeout(tick, PACE);
  } });
  const who = segmented(controls, { label: 'Query token (row)', options: TOKENS.map((t, k) => ({ value: k, label: t })), value: pin.i, onChange: (v) => { pin = { ...pin, i: v }; update(); } });
  go(1);
});

/* ================================================================== */
/* Slide 3: the causal mask while a decoder writes text, one word at a time */
/* ================================================================== */
demo('nlp-attn-mask', ({ root, views, controls, readouts }) => {
  let n = 3, causal = true;                                    // n words written so far
  // the layer run on the first k words only, with and without the mask
  const PREFIX = { true: [], false: [] };
  for (let k = 1; k <= N; k++) { PREFIX.true[k] = attention(true, k); PREFIX.false[k] = attention(false, k); }
  /** Largest change in any earlier row of A when word k arrives (a column that did not exist yet counts as 0). */
  function drift(mask, k) {
    if (k < 2) return null;
    const a = PREFIX[mask][k - 1].A, b = PREFIX[mask][k].A;
    let d = 0;
    for (let i = 0; i < k - 1; i++) for (let j = 0; j < k; j++) d = Math.max(d, Math.abs(b[i][j] - (a[i][j] ?? 0)));
    return d;
  }
  const sFull = Math.max(...PREFIX.false.slice(1).map((p) => maxAbs(p.S)));

  const sNew = stat(readouts, { label: 'Newest word' });
  const sSee = stat(readouts, { label: 'Its row looks at' });
  const sDrift = stat(readouts, { label: 'Earlier rows changed by', hot: true });

  const view = view2D(views[0], (ctx, w, h) => {
    const { body, mono } = fonts();
    const m = PREFIX[causal][n], last = n - 1, tok = TOKENS[last];
    const ink = css('--color-ink'), muted = css('--color-muted'), accent = css('--color-accent'), hot = css('--heat-5');

    /* bands, top down: arcs, the words, forward arcs (no mask only), the two matrices, the caption */
    const arcH = clamp(h * 0.12, 34, 64), chipH = 30, fwdH = clamp(h * 0.075, 26, 38), headH = 46, capH = 76;
    const chipY = 42 + arcH, yG0 = chipY + chipH + fwdH + headH;
    const ch = clamp((h - yG0 - capH) / N, 17, 50);
    const yG = yG0, yCap = yG + N * ch + 12;

    /* the text so far, then the slot the next word will fill */
    const bandL = 14, colW = (w - 28) / (N + 1), cx = (k) => bandL + colW * (k + 0.5), bw = Math.min(colW - 18, 108);
    // the newest word looks back: thicker = more attention
    for (let j = 0; j < n; j++) {
      const x0 = cx(last), x1 = cx(j), y0 = chipY - 3, wgt = m.A[last][j];
      ctx.strokeStyle = css('--color-accent', 0.45 + 0.55 * wgt); ctx.lineWidth = 1.5 + 9.5 * wgt; ctx.lineCap = 'round';
      ctx.beginPath();
      if (j === last) ctx.arc(x0, y0 - 8, 8, Math.PI * 0.5, Math.PI * 2.5);
      else { const lift = Math.min(arcH - 12, 20 + Math.abs(x1 - x0) * 0.16); ctx.moveTo(x0, y0); ctx.bezierCurveTo(x0, y0 - lift * 1.3, x1, y0 - lift * 1.3, x1, y0); }
      ctx.stroke();
      ctx.fillStyle = wgt > 0.3 ? hot : muted; ctx.font = `${wgt > 0.3 ? '600 ' : ''}12px ${mono}`; ctx.textBaseline = 'middle';
      ctx.textAlign = j === last ? 'left' : 'right';
      ctx.fillText(`${fmt(wgt * 100, 0)}%`, j === last ? x0 + 14 : x1 - 8 - 5 * wgt, y0 - 10);
    }
    // without the mask the earlier words look forward at the new one too
    if (!causal) for (let i = 0; i < last; i++) {
      const x0 = cx(i), x1 = cx(last), y0 = chipY + chipH + 3, wgt = m.A[i][last], lift = Math.min(fwdH - 10, 12 + Math.abs(x1 - x0) * 0.07);
      ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = css('--heat-5', 0.5 + 0.5 * wgt); ctx.lineWidth = 1.5 + 6 * wgt;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.bezierCurveTo(x0, y0 + lift * 1.3, x1, y0 + lift * 1.3, x1, y0); ctx.stroke(); ctx.restore();
      ctx.fillStyle = hot; ctx.font = `600 12px ${mono}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(`${fmt(wgt * 100, 0)}%`, x0 - 7, y0 + 9);
    }
    ctx.lineCap = 'butt';
    for (let k = 0; k <= Math.min(n, N); k++) {
      const x = cx(k) - bw / 2, next = k === n;
      if (next) {
        ctx.save(); ctx.setLineDash([5, 4]); frame(ctx, x + 0.5, chipY + 0.5, bw - 1, chipH - 1, css('--color-muted', 0.8), 1.5); ctx.restore();
        ctx.fillStyle = muted; ctx.font = `600 15px ${body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', cx(k), chipY + chipH / 2 + 0.5);
        rich(ctx, `next word, from z_${tok}`, cx(k), chipY + chipH + 13, { size: 11, color: muted, font: body, align: 'center' });
        // the newest word's output is what the next word is picked from
        const ax0 = cx(last) + bw / 2 + 5, ax1 = x - 5, ay = chipY + chipH / 2;
        ctx.strokeStyle = ctx.fillStyle = accent; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(ax0, ay); ctx.lineTo(ax1 - 6, ay); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ax1, ay); ctx.lineTo(ax1 - 7, ay - 4); ctx.lineTo(ax1 - 7, ay + 4); ctx.closePath(); ctx.fill();
        continue;
      }
      const me = k === last;
      ctx.fillStyle = me ? accent : css('--color-paper-2'); ctx.fillRect(x, chipY, bw, chipH);
      frame(ctx, x + 0.5, chipY + 0.5, bw - 1, chipH - 1, css('--color-muted', 0.6), 1);
      ctx.fillStyle = me ? css('--color-accent-ink') : ink; ctx.font = `600 14px ${body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(TOKENS[k], cx(k), chipY + chipH / 2 + 0.5);
    }

    /* scores and weights: one row per word written; the grid is as large as the finished sentence */
    ctx.font = `700 12px ${body}`;
    const LW = Math.ceil(Math.max(...TOKENS.map((t) => ctx.measureText(t).width))) + 14, mid = 84, noteW = 104;
    const cw = clamp((w - 28 - LW - mid - noteW) / (2 * N), 26, 62), size = fitSize(ctx, mono, '−0.00', cw);
    const xS = Math.max(14, (w - LW - 2 * N * cw - mid - noteW) / 2) + LW, xA = xS + N * cw + mid;
    const title = (name, x) => rich(ctx, name, x, yG - 31, { size: 14, color: ink, font: body, weight: '600' });
    title(causal ? 'Scores S + mask M' : 'Scores S (no mask)', xS); title('Weights A = softmax(S)', xA);
    for (const x of [xS, xA]) {
      grid(ctx, MODEL.true.A, x, yG, cw, ch, { ghost: true });
      for (let c = 0; c < n; c++) {
        ctx.fillStyle = c === last ? hot : muted; ctx.font = `${c === last ? '700' : '500'} ${cw >= 44 ? 12 : 10}px ${body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(TOKENS[c], x + c * cw + cw / 2, yG - 10);
      }
    }
    grid(ctx, m.S, xS, yG, cw, ch, { scale: sFull, mono, body, size });
    grid(ctx, m.A, xA, yG, cw, ch, { kind: 'prob', mono, body, size, blocked: (r, c) => causal && c > r });
    for (let r = 0; r < n; r++) {
      const me = r === last, cy = yG + r * ch + ch / 2;
      ctx.fillStyle = me ? hot : ink; ctx.font = `${me ? '700' : '500'} 12px ${body}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(TOKENS[r], xS - 8, cy);
      // what happened to this row when the newest word arrived
      const note = me ? 'new row' : causal ? 'unchanged' : 'changed';
      ctx.fillStyle = me ? accent : causal ? muted : hot; ctx.font = `${me || !causal ? '700' : '500'} 12px ${body}`; ctx.textAlign = 'left';
      ctx.fillText(note, xA + N * cw + 10, cy);
    }
    {                                                          // softmax arrow between the two
      const y = yG + (N * ch) / 2, x0 = xS + N * cw + 12, x1 = xA - 12;
      ctx.strokeStyle = ctx.fillStyle = css('--color-muted', 0.8); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1 - 7, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x1 - 8, y - 4); ctx.lineTo(x1 - 8, y + 4); ctx.closePath(); ctx.fill();
      rich(ctx, 'softmax', (x0 + x1) / 2, y - 11, { size: 11, color: muted, font: body, align: 'center' });
    }
    for (const x of [xS, xA]) {
      if (!causal && n > 1) frame(ctx, x + last * cw, yG, cw, last * ch, hot, 2);   // earlier words reading the new one
      frame(ctx, x, yG + last * ch, n * cw, ch, accent, 2.5);
    }

    /* caption */
    const prev = TOKENS[last - 1];
    const head = n === 1 ? `“${tok}” is the first word: it can only look at itself.`
      : causal ? `New row “${tok}” looks back at ${n} words. The ${n - 1} ${n === 2 ? 'row' : 'rows'} above ${n === 2 ? 'is' : 'are'} exactly as before.`
        : `No mask: earlier words also read “${tok}”, so ${n === 2 ? 'the row above changes' : `all ${n - 1} rows above change`} with every new word.`;
    const work = n === 1 ? `A[${tok}, ${tok}] = ${num(m.A[0][0])}`
      : causal ? `S[${prev}, ${tok}] = −∞   so   A[${prev}, ${tok}] = exp(−∞) / (…) = ${num(m.A[last - 1][last])}`
        : `A[${prev}, ${tok}] = ${num(m.A[last - 1][last])}:   “${prev}” reads a word written after it`;
    rich(ctx, head, 16, yCap + 12, { size: 15, color: ink, font: body, weight: '500' });
    rich(ctx, work, 16, yCap + 36, { size: 14, color: hot, font: mono, weight: '600' });
    rich(ctx, 'Training runs all rows in one pass; the mask gives each row the view it has while writing.', 16, yCap + 59, { size: 12, color: muted, font: body });
  }, { label: 'A decoder writing one word at a time (toy: fixed sentence, hand-set weights, no output head)' });

  function update() {
    const d = drift(causal, n);
    sNew.set(TOKENS[n - 1]);
    sSee.set(`${n} of ${N}`, n === 1 ? ' word' : ' words');
    sDrift.set(d === null ? '–' : d === 0 ? '0' : `up to ${num(d)}`);
    view.redraw();
  }

  const PACE = 1500;                                            // ms per word while playing
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Write the sentence'; };
  const go = (k) => { pick.value = k; n = k; update(); };
  const pick = slider(controls, { label: 'Words so far', min: 1, max: N, step: 1, value: n, format: (v) => `${fmt(v, 0)}: ${TOKENS.slice(0, v).join(' ')}`, onInput: (v) => { stop(); n = v; update(); } });
  const play = button(controls, { label: 'Write the sentence', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(1);
    const tick = () => { if (!root.offsetParent || pick.value >= N) { stop(); return; } go(pick.value + 1); timer = setTimeout(tick, PACE); };
    timer = setTimeout(tick, PACE);
  } });
  checkbox(controls, { label: 'Causal mask', checked: true, onChange: (v) => { causal = v; update(); } });
  update();
});
