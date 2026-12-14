// Part 6 scenes on one photo (img/astronaut.jpg, 256 x 256, credit in img/NOTICE.md):
//   cv-filter    before / after filter with a draggable divider, and a zoomed patch where the window slides step by step
//   cv-features  what 3 x 3 convolution kernels respond to: input > convolve > ReLU > max-pool
//   cv-boxes     hand-annotated boxes, one draggable prediction, live IoU
//   cv-segment   k-means colour segmentation, iteration by iteration
// The photo comes from the hidden <img class="cv-src"> in each panel (so the single-file build inlines it);
// all image processing runs here on its pixels. The photo and derived maps are drawn with drawImage, so these
// views go into the PDF export as images, not vectors.
import { demo, view2D, slider, segmented, button, stat, css, rgb, heatRgb, heatCss, fmt, fmtInt, mulberry32, psnr } from '../core.js';

const N = 256, NN = N * N;

/* ---- pure pixel maths (typed arrays only, no DOM) ---- */
const clampI = (v, hi) => (v < 0 ? 0 : v > hi ? hi : v);

/** Separable convolution of an n x n plane with a 1D kernel (rows, then columns); borders repeat the edge pixel. */
function sepConv(src, kern, n = N) {
  const r = kern.length >> 1, tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += kern[i + r] * src[y * n + clampI(x + i, n - 1)];
    tmp[y * n + x] = s;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += kern[i + r] * tmp[clampI(y + i, n - 1) * n + x];
    out[y * n + x] = s;
  }
  return out;
}
const boxKernel = (k) => new Float32Array(k).fill(1 / k);
function gaussKernel(k) {
  const sigma = 0.3 * ((k - 1) / 2 - 1) + 0.8, r = k >> 1, out = new Float32Array(k);   // the usual size-to-sigma rule
  let sum = 0;
  for (let i = -r; i <= r; i++) { out[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); sum += out[i + r]; }
  return out.map((v) => v / sum);
}
/** 3 x 3 filter (weights row by row), applied without flipping, as a CNN layer does; borders repeat. */
function conv3(src, w, n = N) {
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    const ym = clampI(y - 1, n - 1) * n, y0 = y * n, yp = clampI(y + 1, n - 1) * n;
    for (let x = 0; x < n; x++) {
      const xm = clampI(x - 1, n - 1), xp = clampI(x + 1, n - 1);
      out[y0 + x] = w[0] * src[ym + xm] + w[1] * src[ym + x] + w[2] * src[ym + xp]
        + w[3] * src[y0 + xm] + w[4] * src[y0 + x] + w[5] * src[y0 + xp]
        + w[6] * src[yp + xm] + w[7] * src[yp + x] + w[8] * src[yp + xp];
    }
  }
  return out;
}
/** k x k median of a plane of 0..255 values, with a sliding histogram along each row; borders repeat. */
function medianPlane(src, k, n = N) {
  const r = k >> 1, out = new Float32Array(n * n), hist = new Int32Array(256), half = (k * k + 1) >> 1;
  for (let y = 0; y < n; y++) {
    hist.fill(0);
    for (let j = -r; j <= r; j++) { const row = clampI(y + j, n - 1) * n; for (let i = -r; i <= r; i++) hist[src[row + clampI(i, n - 1)] | 0]++; }
    for (let x = 0; x < n; x++) {
      if (x > 0) {
        const gone = clampI(x - 1 - r, n - 1), come = clampI(x + r, n - 1);
        for (let j = -r; j <= r; j++) { const row = clampI(y + j, n - 1) * n; hist[src[row + gone] | 0]--; hist[src[row + come] | 0]++; }
      }
      let c = 0, m = 0;
      while ((c += hist[m]) < half) m++;
      out[y * n + x] = m;
    }
  }
  return out;
}
/** 2 x 2 max-pooling: an n x n plane becomes n/2 x n/2. */
function maxPool2(src, n = N) {
  const h = n >> 1, out = new Float32Array(h * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) {
    const i = 2 * y * n + 2 * x;
    out[y * h + x] = Math.max(src[i], src[i + 1], src[i + n], src[i + n + 1]);
  }
  return out;
}
/** Intersection over union of two boxes {x0, y0, x1, y1}. */
function iou(a, b) {
  const iw = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), ih = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  const inter = iw > 0 && ih > 0 ? iw * ih : 0;
  const union = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter;
  return union > 0 ? inter / union : 0;
}
/**
 * k-means on the RGB of an RGBA pixel array. Seeds are spread out (k-means++) with the given random seed.
 * Returns {history, iterations}: history[i] is the label of every pixel after i centre updates, history[0] being
 * the labels under the starting centres. It stops when fewer than 1 pixel in 500 changes label, or after maxIter.
 * Clusters are numbered from the darkest final centre to the brightest.
 */
function kmeans(rgba, K, seed = 1, maxIter = 60) {
  const n = rgba.length >> 2, rnd = mulberry32(seed), cen = new Float64Array(K * 3);
  const put = (c, p) => { cen[c * 3] = rgba[p * 4]; cen[c * 3 + 1] = rgba[p * 4 + 1]; cen[c * 3 + 2] = rgba[p * 4 + 2]; };
  put(0, Math.floor(rnd() * n));
  const d2 = new Float64Array(n).fill(Infinity);
  for (let c = 1; c < K; c++) {
    let total = 0;
    for (let p = 0; p < n; p++) {
      const dr = rgba[p * 4] - cen[c * 3 - 3], dg = rgba[p * 4 + 1] - cen[c * 3 - 2], db = rgba[p * 4 + 2] - cen[c * 3 - 1];
      const d = dr * dr + dg * dg + db * db;
      if (d < d2[p]) d2[p] = d;
      total += d2[p];
    }
    let pick = rnd() * total, p = 0;
    while (p < n - 1 && (pick -= d2[p]) > 0) p++;
    put(c, p);
  }
  const assign = (prev) => {
    const lab = new Uint8Array(n);
    let changed = 0;
    for (let p = 0; p < n; p++) {
      const r = rgba[p * 4], g = rgba[p * 4 + 1], b = rgba[p * 4 + 2];
      let best = 0, bd = Infinity;
      for (let c = 0; c < K; c++) {
        const dr = r - cen[c * 3], dg = g - cen[c * 3 + 1], db = b - cen[c * 3 + 2], d = dr * dr + dg * dg + db * db;
        if (d < bd) { bd = d; best = c; }
      }
      lab[p] = best;
      if (prev && prev[p] !== best) changed++;
    }
    return { lab, changed };
  };
  const history = [assign(null).lab];
  for (let it = 0; it < maxIter; it++) {
    const lab = history[history.length - 1], sum = new Float64Array(K * 3), cnt = new Float64Array(K);
    for (let p = 0; p < n; p++) { const c = lab[p]; sum[c * 3] += rgba[p * 4]; sum[c * 3 + 1] += rgba[p * 4 + 1]; sum[c * 3 + 2] += rgba[p * 4 + 2]; cnt[c]++; }
    for (let c = 0; c < K; c++) if (cnt[c]) { cen[c * 3] = sum[c * 3] / cnt[c]; cen[c * 3 + 1] = sum[c * 3 + 1] / cnt[c]; cen[c * 3 + 2] = sum[c * 3 + 2] / cnt[c]; }
    const next = assign(lab);
    if (next.changed < n / 500) break;
    history.push(next.lab);
  }
  const luma = (c) => 0.299 * cen[c * 3] + 0.587 * cen[c * 3 + 1] + 0.114 * cen[c * 3 + 2];
  const order = Array.from({ length: K }, (_, c) => c).sort((a, b) => luma(a) - luma(b)), rank = new Uint8Array(K);
  order.forEach((c, i) => { rank[c] = i; });
  for (const lab of history) for (let p = 0; p < n; p++) lab[p] = rank[lab[p]];
  return { history, iterations: history.length - 1 };
}
/** The 4-connected region of equal labels around (px, py): its bounding box (x1, y1 exclusive) and pixel count. */
function component(labels, px, py, n = N) {
  const want = labels[py * n + px], seen = new Uint8Array(n * n), stack = new Int32Array(n * n);
  let top = 0, x0 = px, x1 = px, y0 = py, y1 = py, count = 0;
  stack[top++] = py * n + px; seen[py * n + px] = 1;
  const push = (i) => { if (!seen[i] && labels[i] === want) { seen[i] = 1; stack[top++] = i; } };
  while (top) {
    const i = stack[--top], x = i % n, y = (i - x) / n;
    count++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (x > 0) push(i - 1); if (x < n - 1) push(i + 1); if (y > 0) push(i - n); if (y < n - 1) push(i + n);
  }
  return { x0, y0, x1: x1 + 1, y1: y1 + 1, count, label: want };
}
/* ---- end pure ---- */

/* ---- shared: the photo, canvases, drawing helpers ---- */
let photo = null;
/** Resolves once with {rgba, canvas} read from the panel's hidden <img>; every scene shares the one decode. */
function loadPhoto(root) {
  return (photo ??= new Promise((resolve) => {
    const img = root.querySelector('img.cv-src');
    const read = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = N;
      const c = canvas.getContext('2d', { willReadFrequently: true });
      c.drawImage(img, 0, 0, N, N);
      resolve({ rgba: c.getImageData(0, 0, N, N).data, canvas });
    };
    if (img.complete && img.naturalWidth) read(); else img.addEventListener('load', read, { once: true });
  }));
}
function toCanvas(rgba, n = N) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  canvas.getContext('2d').putImageData(new ImageData(rgba, n, n), 0, 0);
  return canvas;
}
/** The square picture area inside a view: below the label, above `bottom` px kept free. */
function frame(w, h, bottom = 16) {
  const top = 40, side = Math.max(10, Math.min(w - 32, h - top - bottom));
  return { x: (w - side) / 2, y: top + (h - top - bottom - side) / 2, side };
}
function blit(ctx, canvas, f, smooth = false) {
  ctx.imageSmoothingEnabled = smooth;
  ctx.drawImage(canvas, f.x, f.y, f.side, f.side);
}
const setFont = (ctx, px, weight = 400) => { ctx.font = `${weight} ${px}px ${getComputedStyle(document.body).fontFamily}`; };
function waiting(ctx, w, h) {
  setFont(ctx, 13); ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('Loading the photo…', w / 2, h / 2);
}
/** A short label on a paper-coloured plate, so it reads on top of any picture. (x, y) is its top-left corner. */
function tag(ctx, text, x, y, color, { right = false } = {}) {
  setFont(ctx, 12, 500);
  const tw = ctx.measureText(text).width + 10, left = right ? x - tw : x;
  ctx.fillStyle = css('--color-paper', 0.85); ctx.fillRect(left, y, tw, 18);
  ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 5, y + 9.5);
}
/** A rectangle outline with a paper halo under it. */
function outline(ctx, x, y, w, h, color, width = 2, dash = []) {
  ctx.save();
  ctx.lineWidth = width + 2.5; ctx.strokeStyle = css('--color-paper', 0.8); ctx.strokeRect(x, y, w, h);
  ctx.setLineDash(dash); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.strokeRect(x, y, w, h);
  ctx.restore();
}
/** Step slider + "Play all" (the js/extra/30_code.js pattern). Returns {go(v), stop(), slider}; show(v) renders step v. */
function player(controls, { label, min, max, pace, format, show }) {
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (v) => { pick.value = v; show(v); };
  const last = () => parseFloat(pick.input.max);
  const pick = slider(controls, { label, min, max, step: 1, value: max, format, onInput: (v) => { stop(); show(v); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(min);
    const tick = () => { if (pick.value >= last()) { stop(); return; } go(pick.value + 1); timer = setTimeout(tick, pace); };
    timer = setTimeout(tick, pace);
  } });
  return { go, stop, slider: pick };
}

/* ---- 5.1 before / after filter ---- */
const SOBEL_X = [-1, 0, 1, -2, 0, 2, -1, 0, 1], SOBEL_Y = [-1, -2, -1, 0, 0, 0, 1, 2, 1];
const FILTERS = ['Box blur', 'Gaussian', 'Median', 'Sharpen', 'Edges'];
const PATCH = { x: 104, y: 72, n: 10 };   // the zoomed patch of the right view: n x n output pixels with top-left (x, y), on the smile
/** The k x k weights the right view shows (row by row); Median has none, so it gets equal placeholders. */
function kernelWeights(name, k) {
  if (name === 'Edges') return SOBEL_X;
  if (name === 'Median') return new Array(k * k).fill(1);
  const g = name === 'Box blur' ? boxKernel(k) : gaussKernel(k), out = [];
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) out.push(g[j] * g[i]);
  if (name === 'Sharpen') return out.map((v, i) => (i === (k * k) >> 1 ? 2.5 : 0) - 1.5 * v);   // unsharp mask: 2.5 x pixel - 1.5 x blur
  return out;
}

demo('cv-filter', ({ root, views, controls, readouts }) => {
  let data = null, planes = null, split = 0.5, filter = 'Gaussian', size = 5;
  const cache = new Map();
  const window_ = () => (filter === 'Edges' ? 3 : size);   // Sobel is a fixed 3 x 3

  function compute(name, k) {
    let out;   // three planes of 0..255
    if (name === 'Box blur') out = planes.map((p) => sepConv(p, boxKernel(k)));
    else if (name === 'Gaussian') out = planes.map((p) => sepConv(p, gaussKernel(k)));
    else if (name === 'Median') out = planes.map((p) => medianPlane(p, k));
    else if (name === 'Sharpen') out = planes.map((p) => { const soft = sepConv(p, gaussKernel(k)); return p.map((v, i) => v + 1.5 * (v - soft[i])); });   // unsharp mask
    else {
      const grey = planes[0].map((v, i) => 0.299 * v + 0.587 * planes[1][i] + 0.114 * planes[2][i]);
      const gx = conv3(grey, SOBEL_X), gy = conv3(grey, SOBEL_Y), mag = gx.map((v, i) => Math.hypot(v, gy[i]));
      out = [mag, mag, mag];
    }
    const rgba = new Uint8ClampedArray(NN * 4);
    for (let i = 0; i < NN; i++) { rgba[i * 4] = out[0][i]; rgba[i * 4 + 1] = out[1][i]; rgba[i * 4 + 2] = out[2][i]; rgba[i * 4 + 3] = 255; }
    return rgba;
  }
  function result() {
    const k = window_(), key = `${filter}:${k}`;
    if (!cache.has(key)) {
      const t0 = performance.now(), rgba = compute(filter, k), ms = performance.now() - t0;
      let err = 0;
      for (let i = 0; i < NN * 4; i++) if (i % 4 !== 3) { const d = rgba[i] - data.rgba[i]; err += d * d; }
      cache.set(key, { rgba, canvas: toCanvas(rgba), ms, psnr: psnr(err / (NN * 3), 255) });
    }
    return cache.get(key);
  }

  const sKernel = stat(readouts, { label: 'Kernel' });
  const sTime = stat(readouts, { label: 'Compute time' });
  const sPsnr = stat(readouts, { label: 'PSNR vs original', hot: true });

  const view = view2D(views[0], (ctx, w, h) => {
    if (!data) { waiting(ctx, w, h); return; }
    const f = frame(w, h), r = result(), sx = split * N, dx = split * f.side;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(data.canvas, 0, 0, sx, N, f.x, f.y, dx, f.side);
    ctx.drawImage(r.canvas, sx, 0, N - sx, N, f.x + dx, f.y, f.side - dx, f.side);
    const x = f.x + dx, cy = f.y + f.side / 2;
    ctx.lineWidth = 5; ctx.strokeStyle = css('--color-paper', 0.8);
    ctx.beginPath(); ctx.moveTo(x, f.y); ctx.lineTo(x, f.y + f.side); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = css('--color-accent');
    ctx.beginPath(); ctx.moveTo(x, f.y); ctx.lineTo(x, f.y + f.side); ctx.stroke();
    ctx.fillStyle = css('--color-accent'); ctx.beginPath(); ctx.arc(x, cy, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = css('--color-accent-ink');   // two arrow heads on the handle
    ctx.beginPath(); ctx.moveTo(x - 9, cy); ctx.lineTo(x - 3, cy - 5); ctx.lineTo(x - 3, cy + 5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + 9, cy); ctx.lineTo(x + 3, cy - 5); ctx.lineTo(x + 3, cy + 5); ctx.closePath(); ctx.fill();
    const ps = f.side / N, k = window_(), r0 = k >> 1;   // the zoomed patch (right view), window border included
    outline(ctx, f.x + (PATCH.x - r0) * ps, f.y + (PATCH.y - r0) * ps, (PATCH.n + 2 * r0) * ps, (PATCH.n + 2 * r0) * ps, css('--color-accent'), 1.5);
    tag(ctx, 'Original', f.x + 8, f.y + f.side - 26, css('--color-ink'));
    tag(ctx, filter, f.x + f.side - 8, f.y + f.side - 26, css('--color-ink'), { right: true });
  }, { label: 'Original on the left, filtered on the right; drag the divider' });

  // right view: the boxed patch, enlarged. The k x k window visits each output pixel in reading order.
  const slide = view2D(views[1], (ctx, w, h) => {
    if (!data) { waiting(ctx, w, h); return; }
    const k = window_(), r0 = k >> 1, m = PATCH.n + 2 * r0, out = result().rgba, done = pos;
    const cur = done > 0 ? done - 1 : -1, cx = cur % PATCH.n, cy = Math.floor(cur / PATCH.n);
    const gap = 26, top = 62, side = Math.min((w - 48 - gap) * 0.62, (h - top - gap - 18 - 12) / (1 + PATCH.n / m));   // patch + output fit the height
    const cell = side / m, left = 24, kw = Math.min(w - left - side - gap - 24, side * 0.75), kc = kw / k;
    const inX = left, inY = top, kX = left + side + gap, kY = top + (side - kw) / 2;
    const oc = cell, oX = inX + r0 * cell, oY = inY + side + gap + 18;
    const px = (rgba, i) => `rgb(${rgba[i * 4]},${rgba[i * 4 + 1]},${rgba[i * 4 + 2]})`;
    const heading = (text, x, y) => { setFont(ctx, 12, 500); ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(text, x, y); };

    heading('Original, zoomed', inX, inY - 8);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      ctx.fillStyle = px(data.rgba, (PATCH.y - r0 + j) * N + PATCH.x - r0 + i);
      ctx.fillRect(inX + i * cell, inY + j * cell, cell + 0.5, cell + 0.5);
    }
    if (cur >= 0) {   // the window, over the k x k neighbours of the current pixel
      ctx.fillStyle = css('--color-paper', 0.25); ctx.fillRect(inX + cx * cell, inY + cy * cell, k * cell, k * cell);
      outline(ctx, inX + cx * cell, inY + cy * cell, k * cell, k * cell, css('--color-accent'), 2.5);
      outline(ctx, inX + (cx + r0) * cell, inY + (cy + r0) * cell, cell, cell, css('--color-ink'), 1.5);
    }

    // the kernel: weights for the linear filters, a note for the others
    heading(filter === 'Edges' ? 'Kernel (Sobel x)' : 'Kernel', kX, kY - 8);
    const wts = kernelWeights(filter, k), big = Math.max(...wts.map(Math.abs)) || 1;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
      const v = wts[j * k + i];
      ctx.fillStyle = filter === 'Median' ? css('--color-accent', 0.2) : v >= 0 ? css('--color-accent', 0.12 + 0.75 * v / big) : css('--color-muted', 0.15 + 0.6 * -v / big);
      ctx.fillRect(kX + i * kc + 1, kY + j * kc + 1, kc - 2, kc - 2);
      if (kc >= 26) {
        setFont(ctx, kc >= 40 ? 12 : 10); ctx.fillStyle = css('--color-ink'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(filter === 'Median' ? '·' : fmt(v, Math.abs(v) >= 1 || v === 0 ? 0 : 2), kX + (i + 0.5) * kc, kY + (j + 0.5) * kc);
      }
    }
    setFont(ctx, 12); ctx.fillStyle = css('--color-ink'); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const note = { 'Box blur': ['every pixel counts the same'], Gaussian: ['near pixels count more'], Median: ['sort the window,', 'take the middle value'],
      Sharpen: ['centre up, neighbours down'], Edges: ['x and y gradients,', 'output = their length'] }[filter];
    note.forEach((t, i) => ctx.fillText(t, kX, kY + kw + 8 + i * 16));

    heading(`Filtered, ${fmtInt(done)} of ${fmtInt(PATCH.n * PATCH.n)} pixels`, oX, oY - 8);
    ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1;
    ctx.strokeRect(oX, oY, PATCH.n * oc, PATCH.n * oc);
    for (let q = 0; q < done; q++) {
      const i = q % PATCH.n, j = Math.floor(q / PATCH.n);
      ctx.fillStyle = px(out, (PATCH.y + j) * N + PATCH.x + i);
      ctx.fillRect(oX + i * oc, oY + j * oc, oc + 0.5, oc + 0.5);
    }
    if (cur >= 0) {   // the pixel just written, joined to its window centre
      const ax = inX + (cx + r0 + 0.5) * cell, ay = inY + (cy + r0 + 1) * cell, bx = oX + (cx + 0.5) * oc, by = oY + cy * oc;
      ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.restore();
      outline(ctx, oX + cx * oc, oY + cy * oc, oc, oc, css('--color-accent'), 2.5);
      const sw = 34, sx0 = oX + PATCH.n * oc + gap, sy0 = oY;   // the value written, as a big swatch
      ctx.fillStyle = px(out, (PATCH.y + cy) * N + PATCH.x + cx); ctx.fillRect(sx0, sy0, sw, sw);
      ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1; ctx.strokeRect(sx0, sy0, sw, sw);
      setFont(ctx, 12); ctx.fillStyle = css('--color-ink'); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText('this pixel =', sx0, sy0 + sw + 8);
      ctx.fillText(filter === 'Median' ? 'window median' : filter === 'Edges' ? '√(gx² + gy²)' : 'Σ weight × pixel', sx0, sy0 + sw + 24);
    }
  }, { label: 'The window slides over the boxed patch; each stop writes one filtered pixel' });

  function update() {
    kernel.input.disabled = filter === 'Edges';
    if (data) {
      const r = result(), k = window_();
      sKernel.set(`${k} × ${k}`);
      sTime.set(fmt(r.ms, 1), ' ms');
      sPsnr.set(fmt(r.psnr, 1), ' dB');
    }
    view.redraw();
    slide.redraw();
  }
  view.onPointer(({ x, type, down }) => {
    if (type === 'leave' || type === 'up' || !down) return;
    const { width, height } = view.size(), f = frame(width, height);
    split = Math.max(0.02, Math.min(0.98, (x - f.x) / f.side));
    view.redraw();
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'ew-resize';

  segmented(controls, { label: 'Filter', options: FILTERS, value: filter, onChange: (v) => { filter = v; update(); } });
  const kernel = slider(controls, { label: 'Kernel size', min: 3, max: 9, step: 2, value: size, format: (v) => `${fmt(v, 0)} × ${fmt(v, 0)}`, onInput: (v) => { size = v; update(); } });
  let pos = PATCH.n * PATCH.n;   // output pixels written so far in the zoomed patch
  player(controls, { label: 'Window step', min: 0, max: PATCH.n * PATCH.n, pace: 90,
    format: (v) => `${fmtInt(v)} of ${fmtInt(PATCH.n * PATCH.n)}`, show: (v) => { pos = v; slide.redraw(); } });
  update();
  loadPhoto(root).then((p) => {
    data = p;
    planes = [0, 1, 2].map((c) => Float32Array.from({ length: NN }, (_, i) => p.rgba[i * 4 + c]));
    update();
  });
});

/* ---- 5.2 feature maps of hand-chosen 3 x 3 kernels ---- */
const KERNELS = [
  { name: 'Vertical edges', w: SOBEL_X },
  { name: 'Horizontal edges', w: SOBEL_Y },
  { name: 'Diagonal ↘', w: [2, 1, 0, 1, 0, -1, 0, -1, -2] },
  { name: 'Diagonal ↙', w: [0, 1, 2, -1, 0, 1, -2, -1, 0] },
  { name: 'Outline', w: [-1, -1, -1, -1, 8, -1, -1, -1, -1] },
  { name: 'Sharpen', w: [0, -1, 0, -1, 5, -1, 0, -1, 0] },
  { name: 'Blur', w: Array(9).fill(1 / 9) },
  { name: 'Emboss', w: [-2, -1, 0, -1, 1, 1, 0, 1, 2] },
];
const STAGES = ['Input', 'Convolve', 'ReLU', 'Max-pool'];

demo('cv-features', ({ root, views, controls, readouts }) => {
  let data = null, grey = null, greyCanvas = null, stage = 1, picked = 0;
  const responses = [], canvases = new Map();   // signed response per kernel; painted maps by `${kernel}:${stage}`
  const caps = [...root.querySelectorAll('.cv-cap')];

  // signed values to colour: positive climbs the heat ramp, negative fades to grey, zero is the ramp's foot
  let lut = null;
  function paint(values, scale, n) {
    if (!lut) {   // 511 colours for -1..1, built once (a theme switch reloads the page)
      const zero = heatRgb(0), grey_ = rgb('--color-muted');
      lut = Array.from({ length: 511 }, (_, i) => { const t = (i - 255) / 255; return (t >= 0 ? heatRgb(t) : zero.map((z, j) => z + (grey_[j] - z) * -t)).map((v) => v * 255); });
    }
    const rgba = new Uint8ClampedArray(n * n * 4);
    for (let i = 0; i < n * n; i++) {
      const c = lut[255 + Math.round(Math.max(-1, Math.min(1, values[i] / scale)) * 255)];
      rgba[i * 4] = c[0]; rgba[i * 4 + 1] = c[1]; rgba[i * 4 + 2] = c[2]; rgba[i * 4 + 3] = 255;
    }
    return toCanvas(rgba, n);
  }
  function response(k) {
    if (!responses[k]) {
      const v = conv3(grey, KERNELS[k].w);
      let peak = 0, firing = 0;
      for (let i = 0; i < NN; i++) peak = Math.max(peak, Math.abs(v[i]));
      for (let i = 0; i < NN; i++) if (v[i] > 0.02 * peak) firing++;   // clearly above zero
      responses[k] = { v, peak: peak || 1, firing: firing / NN };
    }
    return responses[k];
  }
  function mapCanvas(k, st) {
    const key = `${k}:${st}`;
    if (!canvases.has(key)) {
      const r = response(k), relu = st >= 3 ? r.v.map((x) => Math.max(0, x)) : r.v;
      canvases.set(key, st === 4 ? paint(maxPool2(relu), r.peak, N / 2) : paint(relu, r.peak, N));
    }
    return canvases.get(key);
  }
  const mapSide = () => (stage === 4 ? N / 2 : N);

  // the 3 x 3 weights as coloured cells with the numbers on top
  function drawKernel(ctx, w, x, y, cell, numbers = true) {
    const peak = Math.max(...w.map(Math.abs));
    for (let i = 0; i < 9; i++) {
      const cx = x + (i % 3) * cell, cy = y + Math.floor(i / 3) * cell, a = Math.abs(w[i]) / peak;
      ctx.fillStyle = css('--color-paper-2'); ctx.fillRect(cx, cy, cell - 1, cell - 1);
      if (w[i] !== 0) { ctx.fillStyle = w[i] > 0 ? heatCss(0.55, 0.25 + 0.6 * a) : css('--color-muted', 0.2 + 0.5 * a); ctx.fillRect(cx, cy, cell - 1, cell - 1); }
      if (numbers) {
        setFont(ctx, Math.max(9, Math.min(13, cell * 0.42)), 500);
        ctx.fillStyle = css('--color-ink'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(Number.isInteger(w[i]) ? String(w[i]) : fmt(w[i], 2), cx + (cell - 1) / 2, cy + (cell - 1) / 2 + 0.5);
      }
    }
  }

  const STRIP = 78;   // room under the big map for the selected kernel's weights
  const big = view2D(views[0], (ctx, w, h) => {
    if (!data) { waiting(ctx, w, h); return; }
    const f = frame(w, h, 16 + STRIP), k = KERNELS[picked];
    blit(ctx, stage === 1 ? greyCanvas : mapCanvas(picked, stage), f);
    const cell = 22, ky = f.y + f.side + 10;
    drawKernel(ctx, k.w, f.x, ky, cell);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    setFont(ctx, 14, 500); ctx.fillStyle = css('--color-ink'); ctx.fillText(k.name, f.x + cell * 3 + 12, ky + 20);
    setFont(ctx, 12); ctx.fillStyle = css('--color-muted'); ctx.fillText(stage === 1 ? 'kernel weights, not applied yet' : `kernel weights, after ${STAGES[stage - 1].toLowerCase()}`, f.x + cell * 3 + 12, ky + 42);
  }, { label: 'The selected map, enlarged, and its 3 × 3 kernel' });

  // tiles: the column count that gives the largest square tiles
  const LABEL = 18, GAP = 8;
  function tiles(w, h) {
    const x0 = 16, y0 = 40, aw = w - 32, ah = h - y0 - 10, n = KERNELS.length;
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols), side = Math.min((aw - GAP * (cols - 1)) / cols, (ah - GAP * (rows - 1)) / rows - LABEL);
      if (!best || side > best.side) best = { cols, rows, side };
    }
    const side = Math.max(8, best.side), gw = best.cols * side + GAP * (best.cols - 1), gh = best.rows * (side + LABEL) + GAP * (best.rows - 1);
    return KERNELS.map((_, i) => ({ x: x0 + (aw - gw) / 2 + (i % best.cols) * (side + GAP), y: y0 + (ah - gh) / 2 + Math.floor(i / best.cols) * (side + LABEL + GAP), side }));
  }
  const grid = view2D(views[1], (ctx, w, h) => {
    if (!data) { waiting(ctx, w, h); return; }
    tiles(w, h).forEach((t, i) => {
      if (stage === 1) { const cell = t.side / 3; drawKernel(ctx, KERNELS[i].w, t.x, t.y, cell, cell >= 22); }
      else blit(ctx, mapCanvas(i, stage), t);
      if (i === picked) outline(ctx, t.x - 2, t.y - 2, t.side + 4, t.side + 4, css('--color-accent'), 2.5);
      setFont(ctx, 11, i === picked ? 600 : 400);
      ctx.fillStyle = css(i === picked ? '--color-ink' : '--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(KERNELS[i].name, t.x + t.side / 2, t.y + t.side + LABEL / 2 + 2);
    });
  }, { label: 'One tile per kernel; click a tile to select it' });
  grid.onPointer(({ x, y, type }) => {
    if (type !== 'down') return;
    const { width, height } = grid.size();
    const hit = tiles(width, height).findIndex((t) => x >= t.x && x <= t.x + t.side && y >= t.y && y <= t.y + t.side + LABEL);
    if (hit >= 0) { picked = hit; update(); }
  });
  grid.canvas.style.cursor = 'pointer';

  const sSize = stat(readouts, { label: 'Map size' });
  const sPeak = stat(readouts, { label: 'Strongest response' });
  const sFire = stat(readouts, { label: 'Pixels that fire', hot: true });
  function update() {
    caps.forEach((c, i) => { c.hidden = i !== stage - 1; });
    sSize.set(`${mapSide()} × ${mapSide()}`);
    if (data) { const r = response(picked); sPeak.set(fmt(r.peak, 2)); sFire.set(fmt(r.firing * 100, 0), ' %'); }
    big.redraw(); grid.redraw();
  }
  player(controls, { label: 'Stage', min: 1, max: STAGES.length, pace: 1800, format: (v) => `${fmt(v, 0)} of ${STAGES.length}: ${STAGES[v - 1]}`, show: (v) => { stage = v; update(); } }).go(1);
  loadPhoto(root).then((p) => {
    data = p;
    grey = Float32Array.from({ length: NN }, (_, i) => (0.299 * p.rgba[i * 4] + 0.587 * p.rgba[i * 4 + 1] + 0.114 * p.rgba[i * 4 + 2]) / 255);
    const rgba = new Uint8ClampedArray(NN * 4);
    for (let i = 0; i < NN; i++) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = grey[i] * 255; rgba[i * 4 + 3] = 255; }
    greyCanvas = toCanvas(rgba);
    update();
  });
});

/* ---- 5.3 bounding boxes and IoU ---- */
// Ground truth for this photo, annotated by hand for this slide (pixels of the 256 x 256 image; x1, y1 exclusive).
const ANNOTATIONS = [
  { label: 'person', x0: 7, y0: 13, x1: 180, y1: 256 },
  { label: 'face', x0: 84, y0: 34, x1: 138, y1: 97 },
  { label: 'flag', x0: 0, y0: 0, x1: 46, y1: 176 },
  { label: 'helmet', x0: 135, y0: 177, x1: 246, y1: 256 },
  { label: 'shuttle', x0: 174, y0: 3, x1: 226, y1: 141 },
];

demo('cv-boxes', ({ root, views, controls, readouts }) => {
  let data = null, threshold = 0.5, target = 1, drag = null;
  let pred = { x0: 96, y0: 44, x1: 152, y1: 112 };   // overwritten by place() below
  const rnd = mulberry32(5);
  const norm = (b) => ({ x0: Math.min(b.x0, b.x1), y0: Math.min(b.y0, b.y1), x1: Math.max(b.x0, b.x1), y1: Math.max(b.y0, b.y1) });
  const lim = (v) => Math.max(0, Math.min(N, v));
  // a guess near annotation i: shifted and resized by up to a fifth of its size
  function place(i) {
    const g = ANNOTATIONS[i], w = g.x1 - g.x0, h = g.y1 - g.y0, j = () => (rnd() - 0.5) * 0.4;
    pred = norm({ x0: lim(g.x0 + j() * w), y0: lim(g.y0 + j() * h), x1: lim(g.x1 + j() * w), y1: lim(g.y1 + j() * h) });
  }
  function match() {
    const p = norm(pred);
    let best = -1, score = 0;
    ANNOTATIONS.forEach((g, i) => { const s = iou(p, g); if (s > score) { score = s; best = i; } });
    return { best, score, hit: score >= threshold };
  }

  const sIou = stat(readouts, { label: 'IoU', hot: true });
  const sMatch = stat(readouts, { label: 'Best match' });
  const sVerdict = stat(readouts, { label: 'Verdict' });

  const view = view2D(views[0], (ctx, w, h) => {
    if (!data) { waiting(ctx, w, h); return; }
    const f = frame(w, h), s = f.side / N, m = match(), p = norm(pred);
    const X = (v) => f.x + v * s, Y = (v) => f.y + v * s;
    blit(ctx, data.canvas, f, true);
    const verdict = css(m.hit ? '--color-success' : '--color-error');
    ANNOTATIONS.forEach((g, i) => {
      const on = i === m.best;
      outline(ctx, X(g.x0), Y(g.y0), (g.x1 - g.x0) * s, (g.y1 - g.y0) * s, css(on ? '--heat-4' : '--color-ink'), on ? 2.5 : 1.5);
      tag(ctx, g.label, X(g.x0) + 3, Y(g.y0) + 3, css('--color-ink'));
    });
    if (m.best >= 0) {   // the overlap with the best match
      const g = ANNOTATIONS[m.best], x0 = Math.max(p.x0, g.x0), y0 = Math.max(p.y0, g.y0), x1 = Math.min(p.x1, g.x1), y1 = Math.min(p.y1, g.y1);
      ctx.fillStyle = css(m.hit ? '--color-success' : '--color-error', 0.3); ctx.fillRect(X(x0), Y(y0), (x1 - x0) * s, (y1 - y0) * s);
    }
    outline(ctx, X(p.x0), Y(p.y0), (p.x1 - p.x0) * s, (p.y1 - p.y0) * s, verdict, 2.5, [7, 5]);
    for (const [cx, cy] of [[p.x0, p.y0], [p.x1, p.y0], [p.x0, p.y1], [p.x1, p.y1]]) {
      ctx.fillStyle = css('--color-paper'); ctx.fillRect(X(cx) - 6, Y(cy) - 6, 12, 12);
      ctx.fillStyle = verdict; ctx.fillRect(X(cx) - 4, Y(cy) - 4, 8, 8);
    }
    tag(ctx, `prediction, IoU ${fmt(m.score, 2)}`, X(p.x1) - 3, Math.min(Y(p.y1) + 9, f.y + f.side - 20), verdict, { right: true });
  }, { label: 'Solid boxes: annotated by hand for this slide. Dashed: a prediction; drag it, or drag a corner' });

  function update() {
    const m = match();
    sIou.set(fmt(m.score, 2));
    sMatch.set(m.best >= 0 ? ANNOTATIONS[m.best].label : 'none');
    sVerdict.set(m.hit ? 'hit' : 'miss');
    view.redraw();
  }
  // what is under the pointer: a corner of the prediction (which x and y it moves), its inside, or nothing
  function probe(ix, iy, reach) {
    const p = pred;
    for (const cx of ['x0', 'x1']) for (const cy of ['y0', 'y1']) if (Math.abs(ix - p[cx]) <= reach && Math.abs(iy - p[cy]) <= reach) return { mode: 'corner', cx, cy };
    if (ix >= p.x0 && ix <= p.x1 && iy >= p.y0 && iy <= p.y1) return { mode: 'move', ox: ix - p.x0, oy: iy - p.y0 };
    return null;
  }
  view.onPointer(({ x, y, type, down }) => {
    if (type === 'leave' || !data) return;
    const { width, height } = view.size(), f = frame(width, height), s = f.side / N;
    const ix = (x - f.x) / s, iy = (y - f.y) / s;
    if (type === 'down') {
      drag = probe(ix, iy, 9 / s);
      if (!drag && (ix < 0 || iy < 0 || ix > N || iy > N)) return;   // a click in the margin does nothing
      if (!drag) { pred = { x0: lim(ix), y0: lim(iy), x1: lim(ix), y1: lim(iy) }; drag = { mode: 'corner', cx: 'x1', cy: 'y1' }; }   // start a new box here
      update();
    } else if (type === 'move' && down && drag) {
      if (drag.mode === 'corner') { pred[drag.cx] = lim(ix); pred[drag.cy] = lim(iy); }
      else {
        const w = pred.x1 - pred.x0, h = pred.y1 - pred.y0;
        pred.x0 = Math.max(0, Math.min(N - w, ix - drag.ox)); pred.y0 = Math.max(0, Math.min(N - h, iy - drag.oy));
        pred.x1 = pred.x0 + w; pred.y1 = pred.y0 + h;
      }
      update();
    } else if (type === 'up') {
      pred = norm(pred);   // a corner dragged past its opposite: put the box back in order, and keep it grabbable
      if (pred.x1 - pred.x0 < 8) pred.x1 = Math.min(N, pred.x0 + 8), pred.x0 = pred.x1 - 8;
      if (pred.y1 - pred.y0 < 8) pred.y1 = Math.min(N, pred.y0 + 8), pred.y0 = pred.y1 - 8;
      drag = null;
      update();
    } else if (type === 'move') {
      const at = probe(ix, iy, 9 / s);
      view.canvas.style.cursor = !at ? 'crosshair' : at.mode === 'move' ? 'move' : (at.cx === 'x0') === (at.cy === 'y0') ? 'nwse-resize' : 'nesw-resize';
    }
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'crosshair';

  slider(controls, { label: 'IoU threshold', min: 0.1, max: 0.95, step: 0.05, value: threshold, format: (v) => fmt(v, 2), onInput: (v) => { threshold = v; update(); } });
  button(controls, { label: 'Next object', onClick: () => { target = (target + 1) % ANNOTATIONS.length; place(target); update(); } });
  place(target);
  update();
  loadPhoto(root).then((p) => { data = p; update(); });
});

/* ---- 5.4 k-means colour segmentation ---- */
demo('cv-segment', ({ root, views, controls, readouts }) => {
  let data = null, K = 4, seed = 1, iter = 0, opacity = 0.6, pickAt = null;   // pickAt: the clicked pixel {px, py}
  let mask = null, region = null, lastIter = 1;   // the painted label mask and the clicked connected region, for the current state
  const runs = new Map();
  const run = () => {
    const key = `${K}:${seed}`;
    if (!runs.has(key)) runs.set(key, kmeans(data.rgba, K, seed));
    return runs.get(key);
  };

  const sK = stat(readouts, { label: 'Clusters' });
  const sIter = stat(readouts, { label: 'Iterations to settle' });
  const sShare = stat(readouts, { label: 'Selected share', hot: true });

  function rebuild() {
    const labels = run().history[iter];
    region = pickAt ? component(labels, pickAt.px, pickAt.py) : null;
    const chosen = region ? region.label : -1, counts = new Float64Array(K), rgba = new Uint8ClampedArray(NN * 4);
    const palette = Array.from({ length: K }, (_, c) => heatRgb(c / (K - 1)).map((v) => v * 255));   // one ramp colour per cluster, in order of the clusters' brightness
    for (let i = 0; i < NN; i++) {
      const c = labels[i], col = palette[c];
      counts[c]++;
      rgba[i * 4] = col[0]; rgba[i * 4 + 1] = col[1]; rgba[i * 4 + 2] = col[2];
      rgba[i * 4 + 3] = chosen < 0 || c === chosen ? 255 : 45;   // the other segments fade when one is selected
    }
    mask = toCanvas(rgba);
    return chosen < 0 ? null : counts[chosen] / NN;
  }
  function box(ctx, f) {
    if (!region) return;
    const s = f.side / N;
    outline(ctx, f.x + region.x0 * s, f.y + region.y0 * s, (region.x1 - region.x0) * s, (region.y1 - region.y0) * s, css('--color-accent'), 2.5);
  }
  const left = view2D(views[0], (ctx, w, h) => {
    if (!data || !mask) { waiting(ctx, w, h); return; }
    const f = frame(w, h);
    blit(ctx, data.canvas, f);
    ctx.save(); ctx.globalAlpha = opacity; blit(ctx, mask, f); ctx.restore();
    box(ctx, f);
  }, { label: 'The photo with the labels laid over it; click a region' });
  const right = view2D(views[1], (ctx, w, h) => {
    if (!data || !mask) { waiting(ctx, w, h); return; }
    const f = frame(w, h);
    blit(ctx, mask, f);
    box(ctx, f);
  }, { label: 'Label mask: one colour per cluster, ordered by brightness' });

  function update() {
    if (data) {
      const r = run(), share = rebuild();
      sK.set(fmtInt(K));
      sIter.set(fmtInt(r.iterations));
      sShare.set(share === null ? '–' : fmt(share * 100, 1), share === null ? '' : ' %');
    }
    left.redraw(); right.redraw();
  }
  // a new clustering: show its settled state, with the Iteration slider spanning its history
  function fresh() {
    steps.stop();
    if (data) { const n = run().iterations; lastIter = n; steps.slider.input.max = n; iter = n; steps.slider.value = n; }
    update();
  }
  for (const v of [left, right]) {
    v.onPointer(({ x, y, type }) => {
      if (type !== 'down' || !data) return;
      const { width, height } = v.size(), f = frame(width, height), s = f.side / N;
      const px = Math.floor((x - f.x) / s), py = Math.floor((y - f.y) / s);
      if (px < 0 || py < 0 || px >= N || py >= N) pickAt = null;   // a click outside the picture clears the selection
      else {
        const labels = run().history[iter], here = component(labels, px, py);
        const same = region && here.label === region.label && here.x0 === region.x0 && here.y0 === region.y0 && here.count === region.count;
        pickAt = same ? null : { px, py };   // clicking the selected region again clears it
      }
      update();
    });
    v.canvas.style.cursor = 'pointer';
  }

  slider(controls, { label: 'Clusters', min: 2, max: 8, step: 1, value: K, format: (v) => fmt(v, 0), onInput: (v) => { K = v; fresh(); } });
  const steps = player(controls, { label: 'Iteration', min: 0, max: 1, pace: 350, format: (v) => `${fmt(v, 0)} of ${fmtInt(lastIter)}`, show: (v) => { iter = v; update(); } });
  slider(controls, { label: 'Overlay', min: 0, max: 1, step: 0.05, value: opacity, format: (v) => `${fmt(v * 100, 0)} %`, onInput: (v) => { opacity = v; left.redraw(); } });
  button(controls, { label: 'Re-run', onClick: () => { runs.clear(); seed += 1; fresh(); } });   // old seeds never come back: drop their label arrays
  update();
  loadPhoto(root).then((p) => { data = p; fresh(); });
});
