// Scenes "nlp-attn-idea" and "nlp-attn-matrix": scaled dot-product self-attention on one toy model.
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
function attention(causal) {
  const Q = matmul(X, W_Q), K = matmul(X, W_K), V = matmul(X, W_V), root = Math.sqrt(DK);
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
 * ghost: only the dashed outline (not computed yet). dim(r, c) -> 0..1 fades a cell's fill (its number stays readable).
 */
function grid(ctx, M, x, y, cw, ch, { kind = 'signed', scale = 1, digits = 2, ghost = false, mono, body = mono, dim = null, blocked = null, size = 11 } = {}) {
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
    ctx.fillStyle = rgba(fill, alpha); ctx.fillRect(cx + 1, cy + 1, cw - 2, ch - 2);
    ctx.fillStyle = ink; ctx.font = v === -Infinity ? `${size + 3}px ${body}` : `${size}px ${mono}`;   // a masked pair: grey cell, −∞ or 0
    ctx.fillText(num(v, digits), cx + cw / 2, cy + ch / 2 + 0.5);
  }
}
const frame = (ctx, x, y, w, h, color, width = 2) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.strokeRect(x, y, w, h); };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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
/* Slide 2: the same computation for all words at once, as matrices     */
/* ================================================================== */
demo('nlp-attn-matrix', ({ root, views, controls, readouts }) => {
  const STAGES = 5;                                            // 1 X · 2 Q K V · 3 scores S · 4 softmax A · 5 output Z
  let stage = 1, causal = false;
  let pin = { i: TOKENS.indexOf('it'), j: TOKENS.indexOf('cat') }, hover = null;
  let regions = [];                                            // hit areas of the drawn matrices, rebuilt on every draw

  const sPair = stat(readouts, { label: 'Query → key' });
  const sS = stat(readouts, { label: 'Score S' });
  const sA = stat(readouts, { label: 'Weight A', hot: true });
  const sSum = stat(readouts, { label: 'Row of A sums to' });

  const view = view2D(views[0], (ctx, w, h) => {
    const { body, mono } = fonts();
    const m = MODEL[causal], { i, j } = hover || pin;
    const ink = css('--color-ink'), muted = css('--color-muted'), accent = css('--color-accent'), hot = css('--heat-5');
    regions = [];

    // geometry: token labels, then X | Q | S | A | Z in one band of five rows; W's, Kᵀ and V in the band above
    ctx.font = `700 12px ${body}`;
    const padL = 10, padR = 10, LW = Math.ceil(Math.max(...TOKENS.map((t) => ctx.measureText(t).width))) + 12, gap = clamp((w - 800) * 0.08, 14, 24);
    const cw = clamp((w - padL - padR - LW - 4 * gap) / (D + DK + N + N + DV), 24, 50);
    const fTop = 36, fH = 34, capH = 82, headH = 32;
    const ch = clamp((h - fTop - fH - capH - 2 * headH - 14) / (2 * N), 15, 36);
    // digits as large as a cell allows: the widest number ("−0.00") must fit with a little air
    const fit = (sample, width) => { let s = 14; ctx.font = `${s}px ${mono}`; while (s > 9 && ctx.measureText(sample).width > width - 5) { s -= 0.5; ctx.font = `${s}px ${mono}`; } return s; };
    const size = fit('−0.00', cw), lab = cw >= 38 ? 12 : 10;   // lab: token names above Kᵀ and A
    const xX = padL + LW, xQ = xX + D * cw + gap, xS = xQ + DK * cw + gap, xA = xS + N * cw + gap, xZ = xA + N * cw + gap;
    const yTop = fTop + fH + headH, yMain = yTop + N * ch + headH + 6, yCap = yMain + N * ch + 16;

    const title = (name, shape, x, y, on, ghost) => {
      const c = ghost ? muted : on ? hot : ink;
      const tw = rich(ctx, name, x, y, { size: 13, color: c, font: body, weight: '600' });
      rich(ctx, shape, x + tw + 7, y + 1, { size: 11, color: muted, font: mono });
    };
    const reg = (x, y, rows, cols, cwid, pick) => regions.push({ x, y, w: cols * cwid, h: rows * ch, cw: cwid, rows, cols, pick });
    const on = (...stages) => stages.includes(stage);

    /* formula, with the part being computed lit */
    {
      const fy = fTop + fH / 2 - 2, fs = 17;
      const piece = (t, lit, x) => rich(ctx, t, x, fy, { size: fs, color: lit ? accent : ink, font: body, weight: lit ? '700' : '500' });
      const parts = [
        ['Attention(', false], ['Q, K, V', stage === 2], [') = ', false],
        ['softmax', stage === 4], ['( ', stage === 4], ['Q·Kᵀ ⁄ √d_k', stage === 3],
        ...(causal ? [[' + M', stage === 3]] : []), [' )', stage === 4], [' · V', stage === 5],
      ];
      let x = padL + 2;
      for (const [t, lit] of parts) x += piece(t, lit, x);
      const proj = 'Q = X·W_Q    K = X·W_K    V = X·W_V';
      rich(ctx, proj, w - padR - 2, fy, { size: 14, color: stage === 2 ? accent : muted, font: body, weight: stage === 2 ? '700' : '500', align: 'right' });
    }

    /* token labels for the five rows */
    TOKENS.forEach((t, r) => {
      ctx.fillStyle = r === i ? hot : ink; ctx.font = `${r === i ? '700' : '500'} 12px ${body}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(t, xX - 8, yMain + r * ch + ch / 2);
    });
    reg(padL, yMain, N, 1, LW, (r) => ({ i: r }));

    /* X */
    title('X', `${N}×${D}`, xX, yMain - 12, on(1, 2), false);
    grid(ctx, X, xX, yMain, cw, ch, { scale: maxAbs(X), mono, size });
    reg(xX, yMain, N, D, cw, (r) => ({ i: r }));
    if (on(1)) {                                               // the hand-set meaning of the four columns, only while X is the subject
      ['noun', 'verb', 'pron', 'func'].forEach((t, c) => { ctx.fillStyle = muted; ctx.font = `11px ${body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, xX + c * cw + cw / 2, yMain + N * ch + 8); });
    }

    /* W_Q, W_K, W_V: above X and Q */
    {
      const span = xQ + DK * cw - padL, wgap = 14, wcw = Math.min(cw, (span - 2 * wgap) / (3 * DK)), wy = yTop + (N - D) * ch, ghost = stage < 2;
      const scale = Math.max(maxAbs(W_Q), maxAbs(W_K), maxAbs(W_V));
      [['W_Q', W_Q], ['W_K', W_K], ['W_V', W_V]].forEach(([name, W], k) => {
        const x = padL + k * (DK * wcw + wgap);
        title(name, `${D}×${W[0].length}`, x, wy - 12, on(2), ghost);
        grid(ctx, W, x, wy, wcw, ch, { scale, digits: 1, mono, ghost, size: Math.min(size, fit('−0.0', wcw)) });
      });
    }

    /* Q (left of S) and Kᵀ (above S): cell (i, j) of S is row i of Q times column j of Kᵀ */
    title('Q', `${N}×${DK}`, xQ, yMain - 12, on(2, 3), stage < 2);
    grid(ctx, m.Q, xQ, yMain, cw, ch, { scale: Math.max(maxAbs(m.Q), maxAbs(m.K)), mono, body, ghost: stage < 2, size });
    reg(xQ, yMain, N, DK, cw, (r) => ({ i: r }));
    const yK = yTop + (N - DK) * ch;
    title('Kᵀ', `${DK}×${N}`, xS, yK - 26, on(2, 3), stage < 2);
    const keyLit = (c) => (stage === 2 ? c === i : stage >= 3 && c === j);   // step 2 follows one token through all three projections
    TOKENS.forEach((t, c) => {
      ctx.fillStyle = keyLit(c) ? hot : muted; ctx.font = `${keyLit(c) ? '700' : '500'} ${lab}px ${body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(t, xS + c * cw + cw / 2, yK - 9);
    });
    grid(ctx, m.KT, xS, yK, cw, ch, { scale: Math.max(maxAbs(m.Q), maxAbs(m.K)), mono, body, ghost: stage < 2, size });
    reg(xS, yK, DK, N, cw, (r, c) => ({ j: c }));

    /* S */
    title(causal ? 'S = Q·Kᵀ ⁄ √d_k + M' : 'S = Q·Kᵀ ⁄ √d_k', `${N}×${N}`, xS, yMain - 12, on(3, 4), stage < 3);
    grid(ctx, m.S, xS, yMain, cw, ch, { scale: maxAbs(m.S), mono, body, ghost: stage < 3, size });
    reg(xS, yMain, N, N, cw, (r, c) => ({ i: r, j: c }));

    /* A */
    title('A = softmax(S)', `${N}×${N}`, xA, yMain - 26, on(4, 5), stage < 4);
    TOKENS.forEach((t, c) => {
      ctx.fillStyle = c === j && stage >= 4 ? hot : muted; ctx.font = `${c === j && stage >= 4 ? '700' : '500'} ${lab}px ${body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(t, xA + c * cw + cw / 2, yMain - 9);
    });
    grid(ctx, m.A, xA, yMain, cw, ch, { kind: 'prob', mono, body, ghost: stage < 4, size, blocked: (r, c) => causal && c > r });
    reg(xA, yMain, N, N, cw, (r, c) => ({ i: r, j: c }));

    /* V (above Z) and Z */
    const scaleV = Math.max(maxAbs(m.V), maxAbs(m.Z)), aRow = m.A[i], aMax = Math.max(...aRow);
    title('V', `${N}×${DV}`, xZ, yTop - 12, on(2, 5), stage < 2);
    grid(ctx, m.V, xZ, yTop, cw, ch, { scale: scaleV, mono, body, ghost: stage < 2, size, dim: stage === 5 ? (r) => 0.3 + 0.7 * (aRow[r] / aMax) : null });
    reg(xZ, yTop, N, DV, cw, (r) => ({ j: r }));
    if (stage >= 2) TOKENS.forEach((t, r) => {                 // V's rows are tokens too; at the last stage each shows its weight
      const lit = stage === 5 ? aRow[r] > 0.3 : stage === 2 ? r === i : r === j;
      ctx.fillStyle = lit ? hot : muted; ctx.font = `${lit ? '700' : '500'} 12px ${stage === 5 ? mono : body}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(stage === 5 ? `${num(aRow[r])} × ${t}` : t, xZ - 8, yTop + r * ch + ch / 2);
    });
    title('Z = A·V', `${N}×${DV}`, xZ, yMain - 12, on(5), stage < 5);
    grid(ctx, m.Z, xZ, yMain, cw, ch, { scale: scaleV, mono, body, ghost: stage < 5, size });
    reg(xZ, yMain, N, DV, cw, (r) => ({ i: r }));

    /* flow arrows in the gaps of the main band */
    const arrow = (x0, x1, lit) => {
      const y = yMain + (N * ch) / 2;
      ctx.strokeStyle = ctx.fillStyle = lit ? accent : css('--color-muted', 0.7); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x0 + 4, y); ctx.lineTo(x1 - 8, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x1 - 3, y); ctx.lineTo(x1 - 10, y - 4); ctx.lineTo(x1 - 10, y + 4); ctx.closePath(); ctx.fill();
    };
    arrow(xX + D * cw, xQ, on(2)); arrow(xS + N * cw, xA, on(4)); arrow(xA + N * cw, xZ, on(5));

    /* what the selected cell is made of */
    const masked = causal && j > i;
    if (stage === 1) frame(ctx, xX, yMain + i * ch, D * cw, ch, accent);
    if (stage === 2) {
      frame(ctx, xX, yMain + i * ch, D * cw, ch, accent); frame(ctx, xQ, yMain + i * ch, DK * cw, ch, accent);
      frame(ctx, xS + i * cw, yK, cw, DK * ch, accent); frame(ctx, xZ, yTop + i * ch, DV * cw, ch, accent);
    }
    if (stage === 3) {
      if (!masked) { frame(ctx, xQ, yMain + i * ch, DK * cw, ch, accent); frame(ctx, xS + j * cw, yK, cw, DK * ch, accent); }   // a masked score is not a dot product
      frame(ctx, xS + j * cw, yMain + i * ch, cw, ch, accent, 2.5);
    }
    if (stage >= 4 && !masked) {                                // the pair behind the selected weight stays marked: row i of Q, column j of Kᵀ
      const soft = css('--color-accent', 0.75);
      frame(ctx, xQ, yMain + i * ch, DK * cw, ch, soft, 1.5); frame(ctx, xS + j * cw, yK, cw, DK * ch, soft, 1.5);
    }
    if (stage >= 4) frame(ctx, xS + j * cw, yMain + i * ch, cw, ch, accent, 2);
    if (stage === 4) {
      frame(ctx, xS, yMain + i * ch, N * cw, ch, css('--color-accent', 0.6), 1.5); frame(ctx, xA, yMain + i * ch, N * cw, ch, css('--color-accent', 0.6), 1.5);
      frame(ctx, xA + j * cw, yMain + i * ch, cw, ch, accent, 2.5);
    }
    if (stage === 5) {
      frame(ctx, xA, yMain + i * ch, N * cw, ch, css('--color-accent', 0.6), 1.5); frame(ctx, xA + j * cw, yMain + i * ch, cw, ch, accent, 2.5);
      frame(ctx, xZ, yMain + i * ch, DV * cw, ch, accent, 2.5);
      frame(ctx, xZ, yTop, DV * cw, N * ch, css('--color-accent', 0.6), 1.5);
    }

    /* caption: what this stage does, then the worked numbers for the selected cell */
    const ti = TOKENS[i], tj = TOKENS[j], vec = (v) => `[${v.map((u) => num(u)).join('  ')}]`;
    const head = [
      'Each token is one row of X: its embedding (toy: four hand-set features).',
      'Three projections of the same X (learned in a real model, hand-set here): query, key, value.',
      masked ? 'Causal mask: a token may not look ahead, so M makes that score −∞.'
        : `Score of a pair = (query row) · (key column) / √d_k${causal ? '.  M adds −∞ where the key comes later.' : '.'}`,
      'Softmax on each row: scores become weights that sum to 1.',
      'Each output row is a weighted mix of the value rows.',
    ][stage - 1];
    const work = [
      `x_${ti} = ${vec(X[i])}`,
      `q_${ti} = x_${ti}·W_Q = ${vec(m.Q[i])}      k_${ti} = x_${ti}·W_K = ${vec(m.K[i])}      v_${ti} = x_${ti}·W_V = ${vec(m.V[i])}`,
      masked ? `S[${ti}, ${tj}] = −∞   (“${tj}” comes after “${ti}”)`
        : `S[${ti}, ${tj}] = q_${ti}·k_${tj} / √${DK} = (${m.Q[i].map((u, k) => `${num(u)}×${num(m.K[j][k])}`).join(' + ')}) / ${num(m.root)} = ${num(m.S[i][j])}`,
      masked ? `A[${ti}, ${tj}] = exp(−∞) / (…) = 0`
        : `A[${ti}, ${tj}] = exp(${num(m.S[i][j])}) / (${m.S[i].filter(Number.isFinite).map((u) => `exp(${num(u)})`).join(' + ')}) = ${num(m.A[i][j])}`,
      `z_${ti} = ${aRow.map((u, k) => (u > 0 ? `${num(u)}·v_${TOKENS[k]}` : null)).filter(Boolean).join(' + ')} = ${vec(m.Z[i])}`,
    ][stage - 1];
    rich(ctx, head, padL + 2, yCap + 12, { size: 15, color: ink, font: body, weight: '500' });
    let ws = 14;
    while (ws > 9 && rich(ctx, work, 0, 0, { size: ws, font: mono, draw: false }) > w - padL - padR - 4) ws -= 0.5;
    rich(ctx, work, padL + 2, yCap + 38, { size: ws, color: hot, font: mono, weight: '600' });
    // what this toy leaves out of a real attention layer
    rich(ctx, 'toy: hand-set X and W, one head, no position signal.   Real layer: h heads in parallel, Concat(Z_1 … Z_h)·W_O, then + X (residual).',
      padL + 2, yCap + 61, { size: 13, color: muted, font: body });
  }, { label: 'Self-attention as matrices (toy numbers, all computed here)' });

  function update() {
    const m = MODEL[causal], { i, j } = hover || pin;
    sPair.set(`${TOKENS[i]} → ${TOKENS[j]}`);
    sS.set(stage >= 3 ? (Number.isFinite(m.S[i][j]) ? num(m.S[i][j]) : 'masked') : '–');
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

  const LAST = STAGES, PACE = 1700;                             // ms per stage while playing
  const NAMES = ['X', 'Q, K, V', 'scores S', 'softmax A', 'output Z'];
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
  checkbox(controls, { label: 'Causal mask (no looking ahead)', onChange: (v) => {
    causal = v;
    // the last token already sees everything before it, so the mask leaves its row as it was: show a row that changes
    if (v && pin.i === N - 1) { pin = { i: TOKENS.indexOf('sat'), j: TOKENS.indexOf('cat') }; who.value = pin.i; }
    update();
  } });
  go(5);                                                       // open on the finished picture; Play all starts again from step 1
});
