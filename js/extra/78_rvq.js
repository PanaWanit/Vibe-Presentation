// Speech part, last topic: vector quantisation, residual VQ and a toy audio codec. Five scenes:
//   sp-rvq-vq      one codebook on 2-D points: cells, a point snapping to its codeword, table size and error per bit
//   sp-rvq-stages  residual VQ stage by stage: data space on the left, the current stage's residual space on the right
//   sp-rvq-bits    equal bits: error and table size of one codebook against a stack of small ones
//   sp-rvq-frame   one frame of the voice clip down the stack: residual and codeword per stage, the stored indices, the decoder's sum
//   sp-rvq-codec   a toy codec on the voice clip: log-mel frames -> RVQ tokens -> sum of codewords (-> Griffin-Lim to play)
// All codebooks are trained in the page (k-means, seeded; js/extra/78_rvq_core.js) and every number shown is measured:
// the 2-D errors on held-out points from the same generator, the codec's on the clip its codebooks were fitted to.
import { demo, view2D, plot, slider, segmented, button, stat, css, heatRgb, heatCss, fmt, fmtInt } from '../core.js';
import * as C from './78_rvq_core.js';

/* ------------------------------------------------------------------ */
/* shared helpers                                                       */
/* ------------------------------------------------------------------ */
/** Step slider + "Play all" (the js/extra/30_code.js pattern). show(v) renders step v. */
function player(controls, { label, min, max, value = max, pace, format, show }) {
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (v) => { pick.value = v; show(v); };
  const pick = slider(controls, { label, min, max, step: 1, value, format, onInput: (v) => { stop(); show(v); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(min);
    const tick = () => { if (pick.value >= max) { stop(); return; } go(pick.value + 1); timer = setTimeout(tick, pace); };
    timer = setTimeout(tick, pace);
  } });
  return { go, stop, slider: pick };
}
/** Run fn when the slide stops being the one on screen (deck drops .is-current; a scrolling page moves it away). */
function onLeave(root, fn) {
  new MutationObserver(() => { if (!root.classList.contains('is-current')) fn(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  new IntersectionObserver((entries) => { if (entries.some((e) => !e.isIntersecting)) fn(); }).observe(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden) fn(); });
}
const db = (mse) => 10 * Math.log10(mse);
/** One point's squared error in dB, on the same scale as the mean squared errors (signal power = 1 = 0 dB). */
const distDb = (d) => `${fmt(20 * Math.log10(Math.max(d, 1e-4)), 1)} dB`;
const bitWord = (b) => `${fmt(b, 0)} bit${b === 1 ? '' : 's'}`;
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** 1.2 × 10²⁴ for numbers too long to print. */
const sig2 = (v) => { const u = 10 ** (Math.floor(Math.log10(v)) - 1); return Math.round(v / u) * u; };   // 2 significant figures
function sci(v) {
  const e = Math.floor(Math.log10(v));
  return `${fmt(v / 10 ** e, 1)} × 10${String(e).split('').map((ch) => SUP[+ch]).join('')}`;
}
function dot(ctx, x, y, r, fill, ring) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (ring) { ctx.lineWidth = 1.5; ctx.strokeStyle = ring; ctx.stroke(); }
}
function arrow(ctx, x0, y0, x1, y1, color, width = 2, dash = []) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 0.5) return;
  const ux = (x1 - x0) / len, uy = (y1 - y0) / len, head = Math.min(9, len * 0.45);
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - ux * head * 0.8, y1 - uy * head * 0.8); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 - ux * head - uy * head * 0.45, y1 - uy * head + ux * head * 0.45); ctx.lineTo(x1 - ux * head + uy * head * 0.45, y1 - uy * head - ux * head * 0.45); ctx.closePath(); ctx.fill();
  ctx.restore();
}
/** Text with a paper-coloured halo so it stays readable over dots and lines. */
function label(ctx, str, x, y, { color = css('--color-ink'), align = 'left', base = 'middle', bold = false, size = 12 } = {}) {
  ctx.save();
  ctx.font = `${bold ? '600 ' : ''}${size}px ${ctx.font.replace(/^.*?px\s*/, '')}`;
  ctx.textAlign = align; ctx.textBaseline = base; ctx.lineJoin = 'round';
  ctx.lineWidth = 4; ctx.strokeStyle = css('--color-paper', 0.85); ctx.strokeText(str, x, y);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
  ctx.restore();
}
const waiting = (ctx, w, h, str) => { ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(str, w / 2, h / 2); };

/* ------------------------------------------------------------------ */
/* the 2-D toy: trained once, in small jobs so the page never stalls, shared by the first three scenes          */
/* ------------------------------------------------------------------ */
const TOY = { NT: 65536, NE: 16384, SHOW: 700, MAXB: 12, ITERS: 12, data: null, vq: [], rvq: {}, done: false };
const toyWatchers = new Set();
let toyStarted = false;
const trainN = (K) => Math.min(TOY.NT, Math.max(16384, 16 * K));   // at least 16 training points per codeword
function toyTrain(watch) {
  toyWatchers.add(watch);
  if (toyStarted) { watch(); return; }
  toyStarted = true;
  const vqJob = (b) => () => { const K = 1 << b, cb = C.kmeans2(TOY.data.train, trainN(K), K, TOY.ITERS, 100 + b); TOY.vq[b] = { K, cb, mse: C.vqMse2(cb, K, TOY.data.test, TOY.NE) }; };
  // stage 1 of an RVQ with K codewords per stage is the plain K-codeword codebook, so the two curves start together
  const rvqJob = (kb) => () => { const K = 1 << kb, books = C.rvqTrain2(TOY.data.train, trainN(K), K, Math.floor(TOY.MAXB / kb), TOY.ITERS, 500 + kb, TOY.vq[kb].cb); TOY.rvq[kb] = { K, books, mse: C.rvqMse2(books, K, TOY.data.test, TOY.NE) }; };
  const jobs = [() => { TOY.data = C.toyData(TOY.NT, TOY.NE); }];
  for (let b = 1; b <= 10; b++) jobs.push(vqJob(b));
  jobs.push(rvqJob(3), vqJob(11), vqJob(12), rvqJob(2), rvqJob(4), () => { TOY.done = true; });
  const next = () => { jobs.shift()(); toyWatchers.forEach((f) => f()); if (jobs.length) setTimeout(next, 0); };
  setTimeout(next, 0);
}
/** Square data window -> canvas mapping that keeps the aspect ratio. */
function frame(w, h, cx, cy, half, pad = { l: 14, r: 14, t: 34, b: 30 }) {
  const s = Math.min((w - pad.l - pad.r), (h - pad.t - pad.b)) / (2 * half);
  const ox = pad.l + (w - pad.l - pad.r) / 2, oy = pad.t + (h - pad.t - pad.b) / 2;
  return { s, X: (x) => ox + (x - cx) * s, Y: (y) => oy - (y - cy) * s, ix: (px) => cx + (px - ox) / s, iy: (py) => cy - (py - oy) / s };
}
function extent(pts, n) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, pts[2 * i]); x1 = Math.max(x1, pts[2 * i]); y0 = Math.min(y0, pts[2 * i + 1]); y1 = Math.max(y1, pts[2 * i + 1]); }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, half: Math.max(x1 - x0, y1 - y0) / 2 * 1.06 };
}
function cloud(ctx, F, pts, n, color, r = 1.5) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const x = F.X(pts[2 * i]), y = F.Y(pts[2 * i + 1]); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 2 * Math.PI); }
  ctx.fill();
}
function polygon(ctx, F, poly) {
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(F.X(x), F.Y(y)) : ctx.moveTo(F.X(x), F.Y(y))));
  ctx.closePath();
}
const stageCss = (s, a = 1) => css(['--heat-5', '--heat-3', '--heat-4', '--heat-6'][s % 4], a);

/* ------------------------------------------------------------------ */
/* 7.8  one codebook                                                     */
/* ------------------------------------------------------------------ */
demo('sp-rvq-vq', ({ root, views, controls, readouts }) => {
  const MAX = 10;
  let bits = 4, probe = null, ext = null;
  const cells = [];                                  // cells[b]: Voronoi polygons of the 2^b codebook, built when first shown
  const sBits = stat(readouts, { label: 'Bits per point' });
  const sK = stat(readouts, { label: 'Codewords stored', hot: true });
  const sErr = stat(readouts, { label: 'Error left (held-out points)' });
  const sStep = stat(readouts, { label: 'One more bit' });

  const ready = () => TOY.vq[bits];
  const box = () => [ext.cx - 4 * ext.half, ext.cx + 4 * ext.half, ext.cy - 4 * ext.half, ext.cy + 4 * ext.half];

  const map = view2D(views[0], (ctx, w, h) => {
    if (!ready()) { waiting(ctx, w, h, 'Training the codebook…'); return; }
    const { K, cb } = TOY.vq[bits], F = frame(w, h, ext.cx, ext.cy, ext.half);
    cloud(ctx, F, TOY.data.test, TOY.SHOW, css('--color-muted', 0.45));
    cells[bits] ??= Array.from({ length: K }, (_, k) => C.voronoiCell(cb, K, k, box()));
    const k = C.nearest2(cb, K, probe[0], probe[1]);
    ctx.beginPath(); polygon(ctx, F, cells[bits][k]); ctx.fillStyle = css('--heat-4', 0.3); ctx.fill();
    ctx.beginPath(); for (const poly of cells[bits]) polygon(ctx, F, poly);
    ctx.lineWidth = 1; ctx.strokeStyle = css('--color-ink', bits > 7 ? 0.18 : 0.3); ctx.stroke();
    const r = bits <= 5 ? 4 : bits <= 7 ? 2.6 : bits <= 8 ? 1.8 : 1.2;
    cloud(ctx, F, cb, K, css('--heat-5'), r);
    const px = F.X(probe[0]), py = F.Y(probe[1]), qx = F.X(cb[2 * k]), qy = F.Y(cb[2 * k + 1]);
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(qx, qy); ctx.stroke();
    dot(ctx, qx, qy, Math.max(r + 2, 5), css('--heat-5'), css('--color-ink'));
    dot(ctx, px, py, 5, css('--color-ink'), css('--color-paper'));
    const right = px < w - 150;
    label(ctx, 'x', px + (right ? 9 : -9), py - 9, { bold: true, size: 14, align: right ? 'left' : 'right' });
    const err = Math.hypot(probe[0] - cb[2 * k], probe[1] - cb[2 * k + 1]);
    label(ctx, `sent: index ${k} (${bitWord(bits)})  →  decoder draws that codeword; this point's error: ${distDb(err)}`, 14, h - 14, { color: css('--color-ink-2') });
    label(ctx, 'move the pointer to move x', w - 14, 20, { align: 'right', color: css('--color-muted') });
  }, { label: 'One codebook: K cells, one codeword each' });

  const chart = view2D(views[1], (ctx, w, h) => {
    if (!TOY.vq[1]) { waiting(ctx, w, h, 'Training…'); return; }
    const top = 40, half = (h - top) / 2, xs = { x: [0, MAX + 1], xTicks: MAX + 1, xFormat: (v) => (v < 1 || v > MAX ? '' : fmt(v, 0)) };
    const have = []; for (let b = 1; b <= MAX; b++) if (TOY.vq[b]) have.push(b);
    ctx.save(); ctx.translate(0, top);
    const p1 = plot(ctx, w, half, { ...xs, y: [0, 1 << MAX], yTicks: 4, yFormat: (v) => fmtInt(v), pad: { l: 50, r: 14, t: 22, b: 24 } });
    p1.bars(have.map((b) => [b, 1 << b]), { color: (i) => (have[i] === bits ? css('--heat-4') : css('--color-ink', 0.3)), bw: 0.7 });
    label(ctx, 'Codewords to store and search: K = 2^bits', 54, 8, { bold: true });
    if (bits <= MAX - 2) label(ctx, fmtInt(1 << bits), p1.sx(bits), p1.sy(1 << bits) - 9, { align: 'center', color: css('--heat-5'), bold: true });
    ctx.translate(0, half);
    const p2 = plot(ctx, w, half, { ...xs, y: [-36, 0], yTicks: 4, yFormat: (v) => fmt(v, 0), xLabel: 'bits per point', pad: { l: 50, r: 14, t: 22, b: 34 } });
    const pts = have.map((b) => [b, db(TOY.vq[b].mse)]);
    p2.line(pts, { color: css('--color-ink', 0.55), width: 2 });
    p2.dots(pts.filter(([b]) => b !== bits), { color: css('--color-ink-2'), r: 3, ring: false });
    if (ready()) p2.dots([[bits, db(TOY.vq[bits].mse)]], { color: css('--heat-4'), r: 6 });
    label(ctx, 'Error left, dB (0 dB = as large as the signal)', 54, 8, { bold: true });
    ctx.restore();
  }, { label: 'What each bit costs and buys' });

  function update() {
    if (!TOY.data) return;
    ext ??= extent(TOY.data.test, TOY.SHOW);
    probe ??= [TOY.data.test[2 * 11], TOY.data.test[2 * 11 + 1]];
    sBits.set(fmt(bits, 0));
    sK.set(fmtInt(1 << bits));
    if (ready()) sErr.set(fmt(db(TOY.vq[bits].mse), 1), ' dB'); else sErr.set('…');   // still training: no stale number
    const a = TOY.vq[bits], b = TOY.vq[bits + 1];
    if (a && b) sStep.set(fmt(db(b.mse) - db(a.mse), 1), ' dB for twice the table'); else sStep.set('…');
    map.redraw(); chart.redraw();
  }
  const steps = player(controls, { label: 'Codebook size', min: 1, max: MAX, value: bits, pace: 900, format: (v) => `${fmtInt(1 << v)} codewords = ${bitWord(v)}`, show: (v) => { bits = v; update(); } });
  map.onPointer(({ x, y, type }) => {
    if (!ext || type === 'leave') return;
    const { width, height } = map.size(), F = frame(width, height, ext.cx, ext.cy, ext.half);
    probe = [F.ix(x), F.iy(y)];
    map.redraw();
  });
  onLeave(root, steps.stop);
  toyTrain(update);
});

/* ------------------------------------------------------------------ */
/* 7.9  residual VQ, stage by stage                                      */
/* ------------------------------------------------------------------ */
demo('sp-rvq-stages', ({ root, views, controls, readouts }) => {
  const KB = 3, K = 1 << KB, NS = Math.floor(TOY.MAXB / KB);
  let stage = 1, pick = 11, ext = null, resid = null, halves = null;
  const sBits = stat(readouts, { label: 'Bits sent' });
  const sErr = stat(readouts, { label: 'Error left (held-out points)', hot: true });
  const sRvq = stat(readouts, { label: 'Codewords stored' });
  const sOne = stat(readouts, { label: 'One codebook, same bits' });
  const model = () => TOY.rvq[KB];

  /** residual clouds of the points on screen, the zoom of each stage and the cells of each stage codebook */
  function prepare() {
    if (resid || !model()) return;
    const n = TOY.SHOW, { books } = model();
    resid = [Float32Array.from(TOY.data.test.subarray(0, 2 * n))];
    for (let s = 0; s < NS; s++) {
      const r = Float32Array.from(resid[s]);
      for (let i = 0; i < n; i++) { const k = C.nearest2(books[s], K, r[2 * i], r[2 * i + 1]); r[2 * i] -= books[s][2 * k]; r[2 * i + 1] -= books[s][2 * k + 1]; }
      resid.push(r);
    }
    // each stage's window: wide enough for 98 % of the residuals on screen. k-means parks a codeword or two on far
    // outliers; those are drawn as markers on the edge of the frame, so they do not shrink the picture.
    halves = resid.slice(0, NS).map((r) => {
      const big = [];
      for (let i = 0; i < n; i++) big.push(Math.max(Math.abs(r[2 * i]), Math.abs(r[2 * i + 1])));
      big.sort((a, b) => a - b);
      return big[Math.floor(0.98 * (n - 1))] * 1.15;
    });
  }
  const cellsOf = (s, H) => { const cb = model().books[s]; return Array.from({ length: K }, (_, k) => C.voronoiCell(cb, K, k, [-H, H, -H, H])); };
  const inside = (pts, n, H) => { const out = []; for (let i = 0; i < n; i++) if (Math.abs(pts[2 * i]) <= H && Math.abs(pts[2 * i + 1]) <= H) out.push(pts[2 * i], pts[2 * i + 1]); return out; };
  const point = () => [TOY.data.test[2 * pick], TOY.data.test[2 * pick + 1]];

  const space = view2D(views[0], (ctx, w, h) => {
    if (!resid) { waiting(ctx, w, h, 'Training the stage codebooks…'); return; }
    const F = frame(w, h, ext.cx, ext.cy, ext.half), [x, y] = point(), enc = C.rvqEncode2(model().books, K, x, y);
    cloud(ctx, F, TOY.data.test, TOY.SHOW, css('--color-muted', 0.4));
    const prev = stage > 1 ? enc.sum[stage - 2] : [0, 0], cbs = model().books[stage - 1], ks = enc.idx[stage - 1];
    const H = Math.max(halves[stage - 1], 1.12 * Math.max(Math.abs(x - prev[0]), Math.abs(y - prev[1]), Math.abs(cbs[2 * ks]), Math.abs(cbs[2 * ks + 1])));
    // the window the right-hand view is looking through
    ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = css('--color-ink', 0.5); ctx.lineWidth = 1;
    ctx.strokeRect(F.X(prev[0] - H), F.Y(prev[1] + H), 2 * H * F.s, 2 * H * F.s); ctx.restore();
    const far = F.X(prev[0]) > w / 2;                  // keep the caption inside the view
    if (stage > 1) label(ctx, 'enlarged on the right', far ? Math.min(w - 8, F.X(prev[0] + H)) : Math.max(8, F.X(prev[0] - H)), F.Y(prev[1] + H) - 9, { color: css('--color-muted'), align: far ? 'right' : 'left' });
    // the running sum: 0 -> c1 -> c1 + c2 -> ...
    let from = [0, 0];
    dot(ctx, F.X(0), F.Y(0), 3, css('--color-muted'));
    for (let s = 0; s < stage; s++) { arrow(ctx, F.X(from[0]), F.Y(from[1]), F.X(enc.sum[s][0]), F.Y(enc.sum[s][1]), stageCss(s), 2.5); from = enc.sum[s]; }
    const ex = F.X(from[0]), ey = F.Y(from[1]), px = F.X(x), py = F.Y(y);
    ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(px, py); ctx.stroke(); ctx.restore();
    dot(ctx, ex, ey, 5, css('--color-paper'), stageCss(stage - 1));
    dot(ctx, px, py, 5, css('--color-ink'), css('--color-paper'));
    const right = px < w - 120;
    label(ctx, 'x', px + (right ? 9 : -9), py - 10, { bold: true, size: 14, align: right ? 'left' : 'right' });
    label(ctx, 'mean', F.X(0) + 7, F.Y(0) + 11, { color: css('--color-muted') });
    label(ctx, `sent: [${enc.idx.slice(0, stage).join(', ')}]  →  decoder adds ${stage} codeword${stage > 1 ? 's' : ''}; this point's error: ${distDb(Math.hypot(x - from[0], y - from[1]))}`, 14, h - 14, { color: css('--color-ink-2') });
    label(ctx, 'move the pointer to pick a point', w - 14, 20, { align: 'right', color: css('--color-muted') });
  }, { label: 'Data space: the sum walks to x' });

  const zoom = view2D(views[1], (ctx, w, h) => {
    if (!resid) { waiting(ctx, w, h, 'Training…'); return; }
    const s = stage - 1, cb = model().books[s], [x, y] = point(), enc = C.rvqEncode2(model().books, K, x, y);
    const prev = s ? enc.sum[s - 1] : [0, 0], rx = x - prev[0], ry = y - prev[1], k = enc.idx[s];
    // the stage's window, widened if this point or its codeword would fall outside; cells end at the window's edge
    const H = Math.max(halves[s], 1.12 * Math.max(Math.abs(rx), Math.abs(ry), Math.abs(cb[2 * k]), Math.abs(cb[2 * k + 1])));
    const F = frame(w, h, 0, 0, H), cells = cellsOf(s, H), seen = inside(resid[s], TOY.SHOW, H);
    cloud(ctx, F, seen, seen.length / 2, css('--color-muted', 0.4));
    ctx.beginPath(); polygon(ctx, F, cells[k]); ctx.fillStyle = stageCss(s, 0.22); ctx.fill();
    ctx.beginPath(); for (const poly of cells) if (poly.length > 2) polygon(ctx, F, poly);
    ctx.lineWidth = 1; ctx.strokeStyle = css('--color-ink', 0.3); ctx.stroke();
    ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = css('--color-ink', 0.5); ctx.lineWidth = 1; ctx.strokeRect(F.X(-H), F.Y(H), 2 * H * F.s, 2 * H * F.s); ctx.restore();
    const px = F.X(rx), py = F.Y(ry), ox = F.X(0), oy = F.Y(0), qx = F.X(cb[2 * k]), qy = F.Y(cb[2 * k + 1]);
    // the point's own label goes on the side away from the chosen codeword, unless there is no room
    const what = s ? `what stage ${s} left` : 'x', right = px >= qx ? px < w - 130 : px < 130;
    const lx = px + (right ? 10 : -10), ly = py + (py <= qy ? -10 : 12), lw = what.length * 7.2;
    const hitsLabel = (x, y) => x > (right ? lx : lx - lw) - 9 && x < (right ? lx + lw : lx) + 9 && Math.abs(y - ly) < 15;
    let beyond = 0;
    for (let j = 0; j < K; j++) {
      const far = Math.max(Math.abs(cb[2 * j]), Math.abs(cb[2 * j + 1]));
      if (far > H) {                                   // beyond the frame: a marker on the edge, along its direction
        const ux = cb[2 * j] / far, uy = cb[2 * j + 1] / far;
        arrow(ctx, F.X(ux * H * 0.86), F.Y(uy * H * 0.86), F.X(ux * H * 0.98), F.Y(uy * H * 0.98), stageCss(s, 0.7), 2);
        label(ctx, String(j), F.X(ux * H * 0.78), F.Y(uy * H * 0.78), { align: 'center', color: css('--color-muted') });
        beyond++;
        continue;
      }
      const cx = F.X(cb[2 * j]), cy = F.Y(cb[2 * j + 1]), near = (y) => Math.hypot(cx - px, y - py) < 14 || hitsLabel(cx, y);
      dot(ctx, cx, cy, j === k ? 6 : 4, stageCss(s), j === k ? css('--color-ink') : null);
      // the index goes above the codeword, or below if that would sit on the point or its label; the chosen one is always drawn
      if (j === k) {                                   // past the arrow head, else beside it
        const len = Math.hypot(qx - ox, qy - oy) || 1, ux = (qx - ox) / len, uy = (qy - oy) / len;
        const at = [[ux, uy], [uy, -ux], [-uy, ux]].map(([a, b]) => [cx + 16 * a, cy + 16 * b]).find(([x, y]) => Math.hypot(x - px, y - py) >= 14 && !hitsLabel(x, y)) ?? [cx + 16 * ux, cy + 16 * uy];
        label(ctx, String(j), at[0], at[1], { align: 'center', bold: true, size: 13 });
        continue;
      }
      const y = !near(cy - 13) ? cy - 13 : !near(cy + 15) ? cy + 15 : null;
      if (y !== null) label(ctx, String(j), cx, y, { align: 'center', color: css('--color-ink-2') });
    }
    arrow(ctx, ox, oy, qx, qy, stageCss(s), 3);
    ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(qx, qy); ctx.lineTo(px, py); ctx.stroke(); ctx.restore();
    dot(ctx, ox, oy, 4, s ? css('--color-paper') : css('--color-muted'), s ? stageCss(s - 1) : null);
    dot(ctx, px, py, 5, css('--color-ink'), css('--color-paper'));
    label(ctx, what, lx, ly, { bold: true, align: right ? 'left' : 'right' });
    if (beyond) label(ctx, 'arrows at the edge: codewords off-frame', w - 14, h - 14, { align: 'right', color: css('--color-muted') });
    label(ctx, `Stage ${stage}: codebook ${stage} picks codeword ${k}`, 14, 20 + 22, { bold: true, color: stageCss(s) });
    label(ctx, s ? `zoom ×${fmt(halves[0] / H, 1)}` : 'full scale', w - 14, 20 + 22, { align: 'right', color: css('--color-muted') });
    label(ctx, stage < NS ? `dashed: the error, handed to stage ${stage + 1}` : 'dashed: the final error', 14, h - 14, { color: css('--color-ink-2') });
  }, { label: 'What is left: the next small codebook' });

  function update() {
    if (!TOY.data) return;
    ext ??= extent(TOY.data.test, TOY.SHOW);
    prepare();
    sBits.set(fmt(stage * KB, 0), ` = ${stage} × ${KB}`);
    sRvq.set(fmtInt(stage * K), ` = ${stage} × ${K}`);
    sOne.set(fmtInt(2 ** (stage * KB)), ' codewords');
    if (model()) sErr.set(fmt(db(model().mse[stage - 1]), 1), ' dB'); else sErr.set('…');
    space.redraw(); zoom.redraw();
  }
  const steps = player(controls, { label: 'Stage', min: 1, max: NS, value: 1, pace: 1500, format: (v) => `${fmt(v, 0)} of ${NS}`, show: (v) => { stage = v; update(); } });
  space.onPointer(({ x, y, type }) => {
    if (!resid || type === 'leave') return;
    const { width, height } = space.size(), F = frame(width, height, ext.cx, ext.cy, ext.half), qx = F.ix(x), qy = F.iy(y), t = TOY.data.test;
    let best = Infinity, bi = pick;
    for (let i = 0; i < TOY.SHOW; i++) { const d = (t[2 * i] - qx) ** 2 + (t[2 * i + 1] - qy) ** 2; if (d < best) { best = d; bi = i; } }
    if (bi !== pick) { pick = bi; space.redraw(); zoom.redraw(); }
  });
  onLeave(root, steps.stop);
  toyTrain(update);
});

/* ------------------------------------------------------------------ */
/* 7.10  equal bits: error and table size                                */
/* ------------------------------------------------------------------ */
demo('sp-rvq-bits', ({ views, controls, readouts }) => {
  const CODEC = { stages: 8, bits: 10 };              // the frame of a neural codec at 6 kbps: 8 codebooks of 1,024
  let kb = 3;
  const B = TOY.MAXB;
  const sRatio = stat(readouts, { label: `RVQ at ${B} bits, vs one codebook`, hot: true });
  const sOne = stat(readouts, { label: `Codewords, one codebook, ${B} bits` });
  const sRvq = stat(readouts, { label: `Codewords, RVQ, ${B} bits` });
  const sSame = stat(readouts, { label: 'Same error, one codebook of' });
  const xs = { x: [0, B], xTicks: B / 2, xFormat: (v) => fmt(v, 0), xLabel: 'bits per point' };
  const vqPts = () => { const p = []; for (let b = 1; b <= B; b++) if (TOY.vq[b]) p.push([b, db(TOY.vq[b].mse)]); return p; };
  const rvqPts = () => (TOY.rvq[kb] ? TOY.rvq[kb].mse.map((m, s) => [(s + 1) * kb, db(m)]) : []);
  /** Bits at which the one-codebook curve (straight between measured points) reaches RVQ's final error. */
  function matchBits() {
    if (!TOY.rvq[kb] || !TOY.vq[B]) return null;
    const target = db(TOY.rvq[kb].mse.at(-1));
    for (let b = 2; b <= B; b++) { const a = db(TOY.vq[b - 1].mse), c = db(TOY.vq[b].mse); if (c <= target && a >= target) return b - 1 + (a - target) / (a - c); }
    return null;
  }

  const err = view2D(views[0], (ctx, w, h) => {
    if (!TOY.vq[1]) { waiting(ctx, w, h, 'Training…'); return; }
    const p = plot(ctx, w, h, { ...xs, y: [-40, 0], yTicks: 4, yFormat: (v) => fmt(v, 0), yLabel: '', pad: { l: 44, r: 64, t: 56, b: 38 } });
    const a = vqPts(), r = rvqPts();
    p.line(a, { color: css('--color-ink'), width: 2 }).dots(a, { color: css('--color-ink'), r: 3, ring: false });
    p.line(r, { color: css('--heat-4'), width: 2.5 }).dots(r, { color: css('--heat-4'), r: 5 });
    label(ctx, 'Error left, dB (lower is better; held-out points)', 14, 44, { bold: true });
    if (a.length > 6) label(ctx, 'one codebook of 2^bits', p.sx(a[5][0]) - 8, p.sy(a[5][1]) + 12, { align: 'right' });
    if (r.length > 1) { const m = r[Math.min(r.length - 1, Math.ceil(r.length / 2) - 1)]; label(ctx, `RVQ: stages of ${1 << kb}`, p.sx(m[0]) + 10, p.sy(m[1]) - 12, { color: css('--heat-5'), bold: true }); }
    const mb = matchBits();
    if (mb) {                                          // same error: where the one-codebook curve gets there
      const y = p.sy(db(TOY.rvq[kb].mse.at(-1)));
      ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = css('--color-ink-2'); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(p.sx(mb), y); ctx.lineTo(p.sx(B), y); ctx.moveTo(p.sx(mb), y); ctx.lineTo(p.sx(mb), p.sy(-40)); ctx.stroke(); ctx.restore();
      label(ctx, `same error at ${fmt(mb, 1)} bits`, p.sx(mb) - 8, p.sy(-40) - 12, { align: 'right', color: css('--color-ink-2') });
    }
    if (TOY.vq[B] && TOY.rvq[kb]) {                   // the gap at the full budget
      const x = p.sx(B) + 9, y0 = p.sy(db(TOY.rvq[kb].mse.at(-1))), y1 = p.sy(db(TOY.vq[B].mse));
      ctx.strokeStyle = css('--color-ink-2'); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - 4, y0); ctx.lineTo(x, y0); ctx.lineTo(x, y1); ctx.lineTo(x - 4, y1); ctx.stroke();
      label(ctx, `${fmt(db(TOY.rvq[kb].mse.at(-1)) - db(TOY.vq[B].mse), 1)} dB`, x + 6, (y0 + y1) / 2 + 1, { color: css('--color-ink-2'), bold: true });
    }
  }, { label: 'Same bits: one codebook is more accurate' });

  const size = view2D(views[1], (ctx, w, h) => {
    const p = plot(ctx, w, h, { ...xs, y: [0, B], yTicks: B / 2, yFormat: (v) => fmtInt(2 ** v), pad: { l: 52, r: 20, t: 56, b: 38 } });
    const a = []; for (let b = 1; b <= B; b++) a.push([b, b]);
    const K = 1 << kb, r = []; for (let s = 1; s * kb <= B; s++) r.push([s * kb, Math.log2(s * K)]);
    p.line(a, { color: css('--color-ink'), width: 2 }).dots(a, { color: css('--color-ink'), r: 3, ring: false });
    p.line(r, { color: css('--heat-4'), width: 2.5 }).dots(r, { color: css('--heat-4'), r: 5 });
    label(ctx, 'Codewords to store and search (log scale)', 14, 44, { bold: true });
    label(ctx, fmtInt(2 ** B), p.sx(B) - 10, p.sy(B) + 2, { align: 'right', bold: true });
    const last = r.at(-1);
    label(ctx, `${fmtInt(2 ** last[1])} = ${fmt(last[0] / kb, 0)} × ${K}`, p.sx(B) - 2, p.sy(last[1]) - 14, { align: 'right', color: css('--heat-5'), bold: true });
    label(ctx, 'same stack, cut after any stage', p.sx(r[0][0]) + 6, p.sy(r[0][1]) + 16, { color: css('--color-ink-2') });
    // off this chart: the frame of a neural codec
    const bitsRef = CODEC.stages * CODEC.bits, y = p.sy(0) - 40;
    label(ctx, `A codec frame, ${CODEC.stages} stages × ${CODEC.bits} bits = ${bitsRef} bits:`, p.sx(B), y, { align: 'right', color: css('--color-ink-2') });
    label(ctx, `RVQ ${fmtInt(CODEC.stages * 2 ** CODEC.bits)} codewords; one codebook ${sci(2 ** bitsRef)}`, p.sx(B), y + 18, { align: 'right', bold: true });
  }, { label: 'But its table doubles with every bit' });

  function update() {
    const K = 1 << kb, n = B / kb;
    sOne.set(fmtInt(2 ** B));
    sRvq.set(fmtInt(n * K), ` = ${n} × ${K}`);
    { const mb = matchBits(); if (mb) sSame.set(`≈ ${fmtInt(sig2(2 ** mb))}`, ` codewords (${fmt(mb, 1)} bits)`); else sSame.set('…'); }
    if (TOY.vq[B] && TOY.rvq[kb]) sRatio.set(fmt(TOY.rvq[kb].mse.at(-1) / TOY.vq[B].mse, 1), ' times the error');
    else sRatio.set('…');
    err.redraw(); size.redraw();
  }
  segmented(controls, { label: 'Codewords per RVQ stage', options: [{ value: 2, label: '4' }, { value: 3, label: '8' }, { value: 4, label: '16' }], value: kb, onChange: (v) => { kb = v; update(); } });
  toyTrain(update);
});

/* ------------------------------------------------------------------ */
/* 7.11  a toy codec on the voice clip                                   */
/* ------------------------------------------------------------------ */
async function clipBytes(url) {
  try { return await (await fetch(url)).arrayBuffer(); }
  catch (err) {   // a data: URI can always be unpacked by hand
    const m = /^data:[^,]*;base64,(.*)$/s.exec(url);
    if (!m) throw err;
    const bin = atob(m[1]), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
}
const yieldNow = () => new Promise((r) => setTimeout(r, 0));

/* ------------------------------------------------------------------ */
/* the toy codec's data: the clip is decoded, analysed and quantised once, and shared by sp-rvq-frame and sp-rvq-codec */
/* ------------------------------------------------------------------ */
export const CODEC = {
  RATE: 22050, N: 1024, HOP: 256, BANDS: 80, K: 16, NQ: 8, PCM_BITS: 16,
  status: 'Decoding the clip…', origBuf: null, samples: null, sr: 22050, dur: 0, T: 0, bank: null, feat: null, books: [], tokens: [], errs: [],
};
const codecWatchers = new Set();
let codecStarted = false;
/** Start the analysis (first caller only) and call watch() after every step: clip decoded, frames ready, each RVQ stage. */
function codecLoad(clip, watch) {
  codecWatchers.add(watch);
  if (codecStarted) { watch(); return; }
  codecStarted = true;
  const { RATE, N, HOP, BANDS, K, NQ } = CODEC;
  const tell = () => codecWatchers.forEach((fn) => fn());
  (async () => {
    try {
      const bytes = await clipBytes(clip.currentSrc || clip.src);
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const origBuf = await new Offline(1, 1, RATE).decodeAudioData(bytes);
      const sr = origBuf.sampleRate, samples = new Float32Array(origBuf.length);
      for (let c = 0; c < origBuf.numberOfChannels; c++) { const d = origBuf.getChannelData(c); for (let i = 0; i < d.length; i++) samples[i] += d[i] / origBuf.numberOfChannels; }
      Object.assign(CODEC, { origBuf, sr, dur: origBuf.duration, samples, status: 'Analysing…' });
      tell(); await yieldNow();
      // the fixed "encoder": STFT -> log-mel. The codebooks are fitted to the frames that lie half a hop between the
      // encoded ones: none of the scored frames is a training vector, but they overlap them and come from the same
      // clip, so the error shown is still a fit to this clip, and is labelled so.
      const bank = C.melBank(sr, N, BANDS), feat = C.logMel(C.stft(samples, N, HOP), bank), T = feat.T;
      Object.assign(CODEC, { bank, feat, T });
      const extra = C.logMel(C.stft(samples, N, HOP / 2), bank), nTrain = extra.T >> 1;
      const res = new Float32Array(nTrain * BANDS);
      for (let i = 0; i < nTrain; i++) for (let j = 0; j < BANDS; j++) res[i * BANDS + j] = Math.max(extra.db[(2 * i + 1) * BANDS + j], feat.floor);
      const rms = (a) => { let e = 0; for (let i = 0; i < a.length; i++) e += (a[i] - feat.db[i]) ** 2; return Math.sqrt(e / a.length); };
      tell();
      for (let s = 0; s < NQ; s++) {                   // one stage per tick: the token grid fills in row by row
        await yieldNow();
        CODEC.books.push(C.rvqStageD(res, nTrain, BANDS, K, 20, 40 + s));
        CODEC.tokens = C.rvqEncodeD(CODEC.books, K, BANDS, feat.db, T);
        CODEC.errs[s + 1] = rms(C.rvqDecodeD(CODEC.books, CODEC.tokens, K, BANDS, T, s + 1));
        tell();
      }
    } catch (err) {
      console.error('sp-rvq: could not prepare the clip', err);
      CODEC.status = `Could not prepare the clip: ${err.message}`;
      tell();
    }
  })();
}
/** The frame shown at rest on both codec slides: the middle of a word. */
const restTime = () => CODEC.dur * 0.42;
const frameOf = (t) => Math.max(0, Math.min(CODEC.T - 1, Math.round(t * CODEC.sr / CODEC.HOP)));
/** A colour that names a codebook index (a label, not a level); the same on both codec slides. */
const indexCss = (k) => heatCss(0.14 + 0.86 * k / (CODEC.K - 1));
const indexInk = (k) => (k / (CODEC.K - 1) > 0.45 ? css('--heat-0') : css('--heat-6'));
/** Log-mel picture: one pixel per (frame, band), colour = dB between the floor and the peak. */
function melPicture(dbv) {
  const { T, BANDS, feat } = CODEC;
  const cv = document.createElement('canvas'); cv.width = T; cv.height = BANDS;
  const c = cv.getContext('2d'), image = c.createImageData(T, BANDS), px = image.data, span = feat.peak - feat.floor;
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) { const col = heatRgb(i / 255); lut[i * 3] = col[0] * 255; lut[i * 3 + 1] = col[1] * 255; lut[i * 3 + 2] = col[2] * 255; }
  for (let f = 0; f < T; f++) for (let m = 0; m < BANDS; m++) {
    const v = Math.max(0, Math.min(1, (dbv[f * BANDS + m] - feat.floor) / span)), o = ((BANDS - 1 - m) * T + f) * 4, q = Math.round(v * 255) * 3;
    px[o] = lut[q]; px[o + 1] = lut[q + 1]; px[o + 2] = lut[q + 2]; px[o + 3] = 255;
  }
  c.putImageData(image, 0, 0);
  return cv;
}
/** The mel band whose centre is nearest to hz. */
function bandAt(hz) {
  const { bank, BANDS } = CODEC;
  let m = 0; for (let j = 1; j < BANDS; j++) if (Math.abs(bank.centre[j] - hz) < Math.abs(bank.centre[m] - hz)) m = j;
  return m;
}
const hzWord = (hz) => (hz < 1000 ? `${hz} Hz` : `${hz / 1000} kHz`);

/* ------------------------------------------------------------------ */
/* sp-rvq-frame: one frame of the clip, stage by stage                  */
/* ------------------------------------------------------------------ */
demo('sp-rvq-frame', ({ root, views, controls, readouts }) => {
  const { N, HOP, BANDS, K, NQ, PCM_BITS } = CODEC, KBITS = Math.log2(K);
  const clip = root.querySelector('audio');
  const PAD = { l: 58, r: 16 };
  let f = -1, keep = NQ, img = null, chain = null, chainFor = '';

  const sBits = stat(readouts, { label: 'Stored for this frame', hot: true });
  const sPcm = stat(readouts, { label: `As ${PCM_BITS}-bit PCM` });
  const sErr = stat(readouts, { label: 'This frame, rebuilt: off by' });
  const sBook = stat(readouts, { label: `Codebooks: ${NQ} × ${K} × ${BANDS} numbers` });

  /** The frame shown first: the one with the highest mean level, so a voiced sound with clear peaks. */
  function loudest() {
    const { feat, T } = CODEC;
    let best = 0, top = -Infinity;
    for (let i = 0; i < T; i++) { let m = 0; for (let j = 0; j < BANDS; j++) m += feat.db[i * BANDS + j]; if (m > top) { top = m; best = i; } }
    return best;
  }
  /** Walk frame f down the stack: what goes into each stage, the codeword it picks, the running sum and the error left. */
  function walk() {
    const { feat, books, tokens } = CODEC, key = `${f}/${books.length}`;
    if (chain && chainFor === key) return chain;
    const x = feat.db.subarray(f * BANDS, f * BANDS + BANDS), res = Float32Array.from(x), sum = new Float32Array(BANDS), stages = [];
    for (let s = 0; s < books.length; s++) {
      const k = tokens[s][f], cw = books[s].subarray(k * BANDS, k * BANDS + BANDS), inp = Float32Array.from(res);
      let e = 0;
      for (let j = 0; j < BANDS; j++) { res[j] -= cw[j]; sum[j] += cw[j]; e += res[j] * res[j]; }
      stages.push({ k, cw, inp, sum: Float32Array.from(sum), err: Math.sqrt(e / BANDS) });
    }
    chain = { x, stages }; chainFor = key;
    return chain;
  }
  /** One 80-band profile as a line inside the box x0,y0,w,h with the value range lo..hi. */
  function profile(ctx, v, x0, y0, w, h, lo, hi, color, width) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let j = 0; j < BANDS; j++) {
      const x = x0 + (j + 0.5) / BANDS * w, y = y0 + h - Math.max(0, Math.min(1, (v[j] - lo) / (hi - lo))) * h;
      if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }

  const vClip = view2D(views[0], (ctx, w, h) => {
    const x0 = PAD.l, iw = w - PAD.l - PAD.r, y0 = 26, ih = h - y0 - 6;
    label(ctx, 'One frame of the clip', x0, 14, { bold: true });
    if (!img) { waiting(ctx, w, h + y0, CODEC.status); return; }
    {                                                  // the analysis windows overlap: each is N samples wide and the next starts HOP later
      const gx = x0 + 150, gw = 36, gs = gw * HOP / N, ms = (n) => fmt(n / CODEC.sr * 1000, n < 512 ? 1 : 0);
      for (let i = 0; i < 5; i++) {
        ctx.strokeStyle = i === 2 ? css('--heat-4') : css('--color-muted'); ctx.lineWidth = i === 2 ? 2 : 1;
        ctx.beginPath();
        for (let q = 0; q <= 12; q++) { const u = q / 12, px = gx + i * gs + u * gw, py = 20 - 13 * Math.sin(Math.PI * u) ** 2; if (q) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
        ctx.stroke();
      }
      label(ctx, `frame ${f} of ${CODEC.T}: a ${fmtInt(N)}-sample window (${ms(N)} ms), stepped by ${HOP} (${ms(HOP)} ms), so windows overlap.  Drag to pick`, w - PAD.r, 14, { align: 'right', color: css('--color-muted') });
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, x0, y0, iw, ih);
    ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, y0 + 0.5, iw - 1, ih - 1);
    // the marker is as wide as the window this frame was cut with (it reaches into the neighbouring frames)
    const px = x0 + (f + 0.5) / CODEC.T * iw, half = N / HOP / 2 / CODEC.T * iw;
    ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 4; ctx.strokeRect(px - half, y0 - 1, 2 * half, ih + 2);
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.strokeRect(px - half, y0 - 2, 2 * half, ih + 4);
  }, { label: '' });

  const vStack = view2D(views[1], (ctx, w, h) => {
    if (f < 0) { waiting(ctx, w, h, CODEC.status); return; }
    const { feat, books } = CODEC, { x, stages } = walk();
    const y0 = 34, rh = (h - y0 - 8) / NQ;
    // columns: A the encoder's stack, B the stored indices, C the decoder
    const xa = PAD.l, cell = Math.max(4, Math.min(7, w * 0.0075)), pickW = K * cell, xb = Math.round(w * 0.50), bw = 40, xc = Math.round(w * 0.665), cw = w - PAD.r - xc;
    const pw = xb - 34 - pickW - 14 - xa;                                 // profile width
    label(ctx, 'Encoder: what is left, and its nearest codeword', xa, 14, { bold: true });
    label(ctx, 'Stored', xb + bw / 2, 14, { bold: true, align: 'center' });
    const R = stages.length > 1 ? Math.max(5, Math.ceil(stages[1].inp.reduce((a, v) => Math.max(a, Math.abs(v)), 0) / 5) * 5) : 5;   // one ± range for stages 2..N
    ctx.textBaseline = 'middle';
    for (let s = 0; s < NQ; s++) {
      const y = y0 + s * rh, st = stages[s], on = s < keep, ph = rh - 8, py = y + 4;
      ctx.globalAlpha = on ? 1 : 0.28;
      ctx.fillStyle = css('--color-ink-2'); ctx.textAlign = 'right'; ctx.font = ctx.font.replace(/^.*?(\d+px)/, '$1');
      ctx.fillText(s === 0 ? 'stage 1' : String(s + 1), xa - 8, y + rh / 2 - (s < 2 ? 7 : 0));
      if (s < 2) { ctx.fillStyle = css('--color-muted'); ctx.fillText(s === 0 ? 'level' : `± ${R} dB`, xa - 8, y + rh / 2 + 8); }
      ctx.fillStyle = css('--color-ink', 0.04); ctx.fillRect(xa, py, pw, ph);
      if (st) {
        const lo = s === 0 ? feat.floor : -R, hi = s === 0 ? feat.peak : R;
        if (s > 0) { ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(xa, py + ph / 2); ctx.lineTo(xa + pw, py + ph / 2); ctx.stroke(); }
        profile(ctx, st.inp, xa, py, pw, ph, lo, hi, css('--color-ink'), 1.25);
        profile(ctx, st.cw, xa, py, pw, ph, lo, hi, css('--heat-4'), 2);
        // which of the K codewords: a strip of K cells, the chosen one filled
        const sx = xa + pw + 14, sy = y + rh / 2 - 5;
        for (let k = 0; k < K; k++) {
          if (k === st.k) { ctx.fillStyle = indexCss(k); ctx.fillRect(sx + k * cell, sy - 3, cell, 16); }
          else { ctx.fillStyle = css('--color-ink', 0.16); ctx.fillRect(sx + k * cell + 0.5, sy, cell - 1, 10); }
        }
        ctx.globalAlpha = 1;
        // the stored index, or an empty slot when the stack is cut above it
        if (on) {
          arrow(ctx, sx + pickW + 5, y + rh / 2, xb - 5, y + rh / 2, css('--color-muted'), 1.25);
          ctx.fillStyle = indexCss(st.k); ctx.fillRect(xb, y + 3, bw, rh - 6);
          ctx.save(); ctx.font = `600 13px ${ctx.font.replace(/^.*?px\s*/, '')}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = indexInk(st.k); ctx.fillText(String(st.k), xb + bw / 2, y + rh / 2 + 0.5); ctx.restore();
          label(ctx, st.k.toString(2).padStart(KBITS, '0'), xb + bw + 8, y + rh / 2 + 0.5, { color: css('--color-muted') });
        } else {
          ctx.setLineDash([3, 3]); ctx.strokeStyle = css('--color-muted'); ctx.lineWidth = 1; ctx.strokeRect(xb + 0.5, y + 3.5, bw - 1, rh - 7); ctx.setLineDash([]);
        }
      }
      ctx.globalAlpha = 1;
    }
    if (keep < NQ && books.length === NQ) label(ctx, 'not sent', xb + bw + 8, y0 + (keep + 0.5) * rh, { color: css('--color-muted') });

    // C: the decoder has the indices and the codebooks, nothing else
    const shown = Math.min(keep, stages.length), dy = y0 + 4, dh = h - dy - 30;
    label(ctx, shown ? `Decoder: look up ${shown} codeword${shown > 1 ? 's' : ''}, add` : 'Decoder', xc, 14, { bold: true });
    ctx.fillStyle = css('--color-ink', 0.04); ctx.fillRect(xc, dy, cw, dh);
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const hz of [250, 1000, 4000, 8000]) {
      const px = xc + (bandAt(hz) + 0.5) / BANDS * cw;
      ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px, dy + dh); ctx.lineTo(px, dy + dh + 4); ctx.stroke();
      ctx.fillText(hzWord(hz), px, dy + dh + 7);
    }
    profile(ctx, x, xc, dy, cw, dh, feat.floor, feat.peak, css('--color-ink'), 1.25);
    if (shown) profile(ctx, stages[shown - 1].sum, xc, dy, cw, dh, feat.floor, feat.peak, css('--heat-4'), 2.5);
    label(ctx, 'the frame', xc + cw - 8, dy + 12, { align: 'right', color: css('--color-ink') });
    if (shown) label(ctx, `sum of ${shown} codeword${shown > 1 ? 's' : ''}`, xc + cw - 8, dy + 28, { align: 'right', color: css('--heat-5'), bold: true });
  }, { label: '' });
  vClip.canvas.setAttribute('aria-label', 'Log-mel spectrogram of the clip with one frame marked');

  function numbers() {
    if (f < 0) return;
    const { sr, books } = CODEC, shown = Math.min(keep, books.length);
    sBits.set(fmtInt(keep * KBITS), ' bits');
    sBits.label(`Stored for this frame: ${keep} × ${KBITS} bits`);
    sPcm.set(fmtInt(HOP * PCM_BITS), ' bits');
    sPcm.label(`As PCM: ${HOP} new samples × ${PCM_BITS} bits`);
    if (shown) sErr.set(fmt(walk().stages[shown - 1].err, 1), ' dB'); else sErr.set('…');
    sBook.set('never sent');
    const idx = shown ? walk().stages.slice(0, shown).map((st) => st.k).join(', ') : '';
    vStack.canvas.setAttribute('aria-label', `Frame ${f}: residual and chosen codeword per stage; stored indices ${idx}; the decoder's sum against the frame`);
  }
  const redraw = () => { vClip.redraw(); vStack.redraw(); };
  const play = player(controls, { label: 'Stages kept', min: 1, max: NQ, value: NQ, pace: 800, format: (v) => `${fmt(v, 0)} of ${NQ}`, show: (v) => { keep = v; numbers(); vStack.redraw(); } });

  vClip.onPointer(({ x, type, down }) => {
    if (f < 0 || !(type === 'down' || (type === 'move' && down))) return;
    const { width } = vClip.size();
    f = Math.max(0, Math.min(CODEC.T - 1, Math.floor((x - PAD.l) / (width - PAD.l - PAD.r) * CODEC.T)));
    numbers(); redraw();
  });
  onLeave(root, () => play.stop());

  codecLoad(clip, () => {
    if (CODEC.feat && f < 0) { f = loudest(); img = melPicture(CODEC.feat.db); }
    numbers(); redraw();
  });
});

demo('sp-rvq-codec', ({ root, views, controls, readouts }) => {
  const { RATE, N, HOP, BANDS, K, NQ, PCM_BITS } = CODEC, GL_ITERS = 32;
  const KBITS = Math.log2(K);
  const PAD = { l: 58, r: 74, t: 30, b: 8 };          // one horizontal mapping for the three bands
  const clip = root.querySelector('audio');
  let status = 'Decoding the clip…', samples = null, sr = RATE, dur = 0, T = 0;
  let bank = null, feat = null, books = [], tokens = [], errs = [], primed = false;   // copies of CODEC, refreshed by its watcher
  let keep = NQ, origImg = null, recImg = null, recFor = -1;
  let actx = null, origBuf = null, source = null, playing = '', pos = 0, rest = 0, cued = false, t0 = 0, p0 = 0, raf = 0;
  const recon = new Map();                             // stages kept -> AudioBuffer (Griffin-Lim is run once per setting)
  let glJob = 0, busy = false;
  const glNote = 'to play it: Griffin-Lim phase, rough even before quantising';   // glJob only grows: a cancelled loop sees a newer id and stops

  const sRate = stat(readouts, { label: 'Toy bitrate', hot: true });
  const sPcm = stat(readouts, { label: `Same clip as ${PCM_BITS}-bit PCM` });
  const sRatio = stat(readouts, { label: 'Indices only: smaller by' });
  const sErr = stat(readouts, { label: 'Log-mel error on the fitted clip' });
  const pipe = (name, text) => { const n = root.querySelector(`[data-pipe="${name}"]`); if (n) n.textContent = text; };

  const fps = () => sr / HOP;
  const now = () => (playing ? Math.min(dur, p0 + actx.currentTime - t0) : pos);
  const xOf = (t, w) => PAD.l + (dur ? t / dur : 0) * (w - PAD.l - PAD.r);
  const frameAt = frameOf;
  const sent = () => (playing === 'recon' ? now() : dur);   // while the reconstruction plays, tokens arrive with the playhead

  const picture = melPicture;
  const decoded = (q) => C.rvqDecodeD(books, tokens, K, BANDS, T, Math.min(q, books.length));
  function band(ctx, w, h, img, title, note, upto = dur) {
    const x0 = PAD.l, iw = w - PAD.l - PAD.r, y0 = PAD.t, ih = h - PAD.t - PAD.b;
    label(ctx, title, x0, 16, { bold: true });
    if (note) label(ctx, note, w - 12, 16, { align: 'right', color: css('--color-muted') });
    if (!img) { ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(status, x0 + iw / 2, y0 + ih / 2); return; }
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, iw * Math.min(1, upto / dur), ih); ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, x0, y0, iw, ih);
    ctx.restore();
    ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, y0 + 0.5, iw - 1, ih - 1);
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const hz of [250, 1000, 4000, 8000]) ctx.fillText(hzWord(hz), x0 - 6, y0 + ih - (bandAt(hz) + 0.5) / BANDS * ih);   // band centres are spaced evenly in mel
    const px = xOf(now(), w);
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, y0); ctx.lineTo(px, y0 + ih); ctx.stroke();
  }

  const vOrig = view2D(views[0], (ctx, w, h) => {
    band(ctx, w, h, origImg, '1  Encoder (stand-in): log-mel frames', feat ? `${BANDS} numbers per frame, ${fmt(fps(), 1)} frames/s` : '');
  }, { label: '' });

  const vTok = view2D(views[1], (ctx, w, h) => {
    const x0 = PAD.l, iw = w - PAD.l - PAD.r, y0 = PAD.t, ih = h - PAD.t - PAD.b, rh = ih / NQ;
    label(ctx, '2  RVQ tokens: one index per stage per frame = the whole bitstream', x0, 16, { bold: true });
    {                                                  // legend: the colour only names the index, it is not a loudness
      const sw = 7, xe = x0 + iw;
      label(ctx, String(K - 1), xe, 16, { align: 'right', color: css('--color-muted') });
      const x1 = xe - 20;
      for (let i = 0; i < K; i++) { ctx.fillStyle = indexCss(i); ctx.fillRect(x1 - (K - i) * sw, 10, sw, 12); }
      label(ctx, 'colour = which index (a label, not a level):  0', x1 - K * sw - 6, 16, { align: 'right', color: css('--color-muted') });
    }
    if (!T) return;
    const cw = iw / T, upto = frameAt(sent()), at = frameAt(now());
    ctx.textBaseline = 'middle';
    for (let s = 0; s < NQ; s++) {
      const y = y0 + s * rh, on = s < keep;
      ctx.fillStyle = css(on ? '--color-ink-2' : '--color-muted'); ctx.textAlign = 'right';
      ctx.fillText(s === 0 ? 'stage 1' : String(s + 1), x0 - 6, y + rh / 2);
      if (!tokens[s]) { ctx.fillStyle = css('--color-ink', 0.05); ctx.fillRect(x0, y + 0.5, iw, rh - 1); continue; }
      if (!on) {                                       // dropped stages are not sent: an empty row
        ctx.fillStyle = css('--color-ink', 0.06); ctx.fillRect(x0, y + 0.5, iw, rh - 1);
        continue;
      }
      // runs of equal index become one rectangle
      const row = tokens[s], end = playing === 'recon' ? upto : T - 1;
      for (let f = 0; f <= end;) {
        let g = f + 1; while (g <= end && row[g] === row[f]) g++;
        ctx.fillStyle = indexCss(row[f]);
        ctx.fillRect(x0 + f * cw, y + 0.5, (g - f) * cw + 0.3, rh - 1);
        f = g;
      }
    }
    if (keep < NQ && tokens.length === NQ) label(ctx, `stage${keep + 1 < NQ ? `s ${keep + 1}–${NQ}` : ` ${NQ}`}: not sent${keep + 1 < NQ ? ' (a real codec is trained with quantiser dropout, so its decoder copes)' : ''}`, x0 + iw / 2, y0 + (keep + NQ) / 2 * rh, { align: 'center', color: css('--color-muted') });
    // the frame under the playhead, magnified: its indices as numbers
    const px = xOf(now(), w), zx = w - PAD.r + 22, zw = 40;
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, y0); ctx.lineTo(px, y0 + ih); ctx.stroke();
    ctx.textAlign = 'center';
    for (let s = 0; s < NQ; s++) {
      const y = y0 + s * rh, on = s < keep && tokens[s];
      ctx.fillStyle = on ? indexCss(tokens[s][at]) : css('--color-ink', 0.06);
      ctx.fillRect(zx, y + 0.5, zw, rh - 1);
      if (on && rh >= 11) { const v = tokens[s][at]; ctx.fillStyle = indexInk(v); ctx.fillText(String(v), zx + zw / 2, y + rh / 2 + 0.5); }
    }
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(`frame ${at}`, zx + zw / 2, y0 - 7);
  }, { label: '' });

  const vRec = view2D(views[2], (ctx, w, h) => {
    if (books.length && recFor !== keep * 100 + books.length) { recImg = picture(decoded(keep)); recFor = keep * 100 + books.length; }
    band(ctx, w, h, recImg, `3  Decoder (stand-in): add up ${Math.min(keep, books.length) || ''} codeword${keep > 1 ? 's' : ''} per frame`, glNote, sent());
  }, { label: '' });

  vOrig.canvas.setAttribute('aria-label', 'Log-mel spectrogram of the original clip');
  vTok.canvas.setAttribute('aria-label', 'Token grid: one codebook index per stage and frame');
  vRec.canvas.setAttribute('aria-label', 'Log-mel spectrogram rebuilt from the kept stages');
  const redraw = () => { vOrig.redraw(); vTok.redraw(); vRec.redraw(); };
  function numbers() {
    if (!T) return;
    const rate = fps() * keep * KBITS, pcm = sr * PCM_BITS;
    sRate.set(fmt(rate / 1000, 2), ' kbps');
    sRate.label(`Toy bitrate: ${fmt(fps(), 1)} × ${keep} × ${KBITS} bits`);
    sPcm.set(fmt(pcm / 1000, 1), ' kbps');
    sRatio.set(fmtInt(pcm / rate), ' times');
    if (errs[keep] !== undefined) sErr.set(fmt(errs[keep], 1), ' dB'); else sErr.set('…');
    pipe('in', `${fmt(sr / 1000, 2)} kHz × ${PCM_BITS} bit`);
    pipe('enc', `log-mel, ${fmt(fps(), 1)} frames/s`);
    pipe('rvq', `${NQ} stages × ${K} codewords`);
    pipe('bits', `${fmt(rate / 1000, 2)} kbps of indices`);
    pipe('dec', 'sum + Griffin\u2011Lim phase');
    pipe('out', `${fmt(dur, 1)} s of sound`);
  }

  /* ---- playback ---- */
  const loop = () => { raf = 0; if (!playing) return; redraw(); raf = requestAnimationFrame(loop); };
  function halt() {
    if (!playing) return;
    pos = now(); playing = '';
    source.onended = null; source.stop(); source.disconnect(); source = null;
    cancelAnimationFrame(raf); raf = 0;
  }
  function idle() { bOrig.textContent = 'Play original'; if (!busy) bRec.textContent = 'Play reconstruction'; if (actx) actx.suspend(); redraw(); }
  function pause() { halt(); cued = true; idle(); }
  function start(which, buffer) {
    halt();
    actx.resume();
    if (!cued || pos >= dur - 0.05) pos = 0;
    cued = false;
    const node = actx.createBufferSource();
    node.buffer = buffer; node.connect(actx.destination);
    node.onended = () => { if (source === node) { halt(); pos = rest; idle(); } };   // back to the frame shown at rest
    source = node; p0 = pos; t0 = actx.currentTime; playing = which;
    node.start(0, pos);
    bOrig.textContent = which === 'orig' ? 'Pause' : 'Play original';
    bRec.textContent = which === 'recon' ? 'Pause' : 'Play reconstruction';
    if (!raf) raf = requestAnimationFrame(loop);
  }
  /** The reconstruction for the current "Stages kept": decoded log-mel -> linear magnitudes -> Griffin-Lim, a few
   *  iterations per timer tick. The decoder side uses the tokens and the codebooks only; nothing from the original. */
  async function rebuild(q) {
    if (recon.has(q)) return recon.get(q);
    const job = ++glJob; busy = true;
    const mag = C.melToLinear(decoded(q), T, bank), gen = C.griffinLim(mag, T, N, HOP, samples.length, GL_ITERS, 3);
    let step = gen.next();
    while (!step.done) {
      if (step.value % 2 === 0) {
        bRec.textContent = `Rebuilding phase ${Math.round(step.value / GL_ITERS * 100)} %`;
        await yieldNow();
        if (job !== glJob) return null;                // the slider moved or the slide was left
      }
      step = gen.next();
    }
    const out = step.value;
    const buf = actx.createBuffer(1, out.length, sr), ch = buf.getChannelData(0);   // the level comes from the decoded dB values; no gain borrowed from the original
    for (let i = 0; i < out.length; i++) ch[i] = Math.max(-1, Math.min(1, out[i]));
    recon.set(q, buf);
    busy = false;
    return buf;
  }
  const cancelRebuild = () => { if (busy) { glJob++; busy = false; bRec.textContent = 'Play reconstruction'; } };

  const bOrig = button(controls, { label: 'Play original', onClick: () => {
    if (!origBuf) return;
    if (playing === 'orig') { pause(); return; }
    cancelRebuild();
    actx ??= new (window.AudioContext || window.webkitAudioContext)();
    start('orig', origBuf);
  } });
  const bRec = button(controls, { label: 'Play reconstruction', primary: true, onClick: async () => {
    if (books.length < NQ) return;
    if (playing === 'recon') { pause(); return; }
    if (busy) { cancelRebuild(); return; }
    actx ??= new (window.AudioContext || window.webkitAudioContext)();
    actx.resume();                                     // inside the click, so the sound may start when the phase is ready
    if (playing) pause();
    const q = keep, buf = await rebuild(q);
    if (buf && q === keep && root.classList.contains('is-current')) start('recon', buf);
    else if (!playing) idle();
  } });
  bOrig.disabled = bRec.disabled = true;
  const kept = slider(controls, { label: 'Stages kept', min: 1, max: NQ, step: 1, value: keep, format: (v) => `${fmt(v, 0)} of ${NQ}`, onInput: (v) => {
    keep = v;
    if (playing === 'recon') pause();
    cancelRebuild();
    numbers(); redraw();
  } });

  // click or drag on any band to move the playhead (and the magnified frame)
  for (const v of [vOrig, vTok, vRec]) {
    v.onPointer(({ x, type, down }) => {
      if (!T || playing || !(type === 'down' || (type === 'move' && down))) return;
      const { width } = v.size();
      pos = Math.max(0, Math.min(dur, (x - PAD.l) / (width - PAD.l - PAD.r) * dur)); cued = true;
      redraw();
    });
  }
  onLeave(root, () => { cancelRebuild(); if (playing) pause(); });

  codecLoad(clip, () => {
    ({ status, samples, sr, dur, T, bank, feat, books, tokens, errs, origBuf } = CODEC);
    if (origBuf) bOrig.disabled = false;
    if (feat && !primed) { primed = true; pos = rest = restTime(); origImg = picture(feat.db); }   // at rest the magnified frame sits in the middle of a word
    if (books.length === NQ) bRec.disabled = false;
    numbers(); redraw();
  });
  void kept;
});
