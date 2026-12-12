// Numeric core of the RVQ slides (js/extra/78_rvq.js). Pure functions, no DOM: k-means codebooks, residual VQ,
// and the toy codec's fixed analysis / synthesis transform (STFT, log-mel, Griffin-Lim). Everything is seeded.

export function rng32(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/* ------------------------------------------------------------------ */
/* 2-D toy data: a crescent and two blobs, so no grid or single Gaussian fits it */
/* ------------------------------------------------------------------ */
function rawPoints(n, seed) {
  const rng = rng32(seed), p = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) {
    const u = rng();
    let x, y;
    if (u < 0.55) { const th = Math.PI * (0.05 + 0.9 * rng()), r = 1 + 0.13 * gauss(rng); x = r * Math.cos(th); y = r * Math.sin(th) - 0.25; }
    else if (u < 0.85) { x = 0.15 + 0.2 * gauss(rng); y = -0.75 + 0.2 * gauss(rng); }
    else { x = -1.25 + 0.11 * gauss(rng); y = -0.95 + 0.11 * gauss(rng); }
    p[2 * i] = x; p[2 * i + 1] = y;
  }
  return p;
}
/** Train and held-out points from the same generator; both shifted and scaled by the training set's mean and power,
 *  so the mean squared length of a point is 1 and every MSE on screen is a fraction of the signal power. */
export function toyData(nTrain, nTest, seed = 7) {
  const train = rawPoints(nTrain, seed), test = rawPoints(nTest, seed + 1000);
  let mx = 0, my = 0;
  for (let i = 0; i < nTrain; i++) { mx += train[2 * i]; my += train[2 * i + 1]; }
  mx /= nTrain; my /= nTrain;
  let pw = 0;
  for (let i = 0; i < nTrain; i++) pw += (train[2 * i] - mx) ** 2 + (train[2 * i + 1] - my) ** 2;
  const s = 1 / Math.sqrt(pw / nTrain);
  for (const a of [train, test]) for (let i = 0; i < a.length; i += 2) { a[i] = (a[i] - mx) * s; a[i + 1] = (a[i + 1] - my) * s; }
  return { train, test };
}

/* ------------------------------------------------------------------ */
/* 2-D k-means with an exact nearest-codeword search that stays fast for thousands of codewords: the codebook is
   kept sorted by x, and the search walks outwards from the query until the x gap alone exceeds the best distance. */
/* ------------------------------------------------------------------ */
let nnBest = 0;
export function nearest2(cb, K, px, py) {
  let lo = 0, hi = K;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cb[2 * m] < px) lo = m + 1; else hi = m; }
  let l = lo - 1, r = lo, best = Infinity, bi = 0;
  while (l >= 0 || r < K) {
    if (l >= 0) {
      const dx = px - cb[2 * l];
      if (dx * dx >= best) l = -1;
      else { const dy = py - cb[2 * l + 1], dd = dx * dx + dy * dy; if (dd < best) { best = dd; bi = l; } l--; }
    }
    if (r < K) {
      const dx = cb[2 * r] - px;
      if (dx * dx >= best) r = K;
      else { const dy = py - cb[2 * r + 1], dd = dx * dx + dy * dy; if (dd < best) { best = dd; bi = r; } r++; }
    }
  }
  nnBest = best;
  return bi;
}
function sortByX(cb, K) {
  const order = Array.from({ length: K }, (_, i) => i).sort((a, b) => cb[2 * a] - cb[2 * b]);
  const out = new Float32Array(2 * K);
  order.forEach((o, i) => { out[2 * i] = cb[2 * o]; out[2 * i + 1] = cb[2 * o + 1]; });
  return out;
}
/** Lloyd's algorithm on n 2-D points (Float32Array x0,y0,x1,y1,...). Starts from K random data points; an empty cell
 *  is re-seeded on a random point. Small codebooks get a few restarts and keep the best (Lloyd only finds a local
 *  optimum). Returns the codebook sorted by x (what nearest2 needs). */
export function kmeans2(pts, n, K, iters, seed) {
  let best = null, bestErr = Infinity;
  const runs = K <= 64 ? 4 : 1;
  for (let r = 0; r < runs; r++) {
    const cb = lloyd2(pts, n, K, iters, seed + 7919 * r), err = runs > 1 ? vqMse2(cb, K, pts, n) : 0;
    if (err < bestErr) { bestErr = err; best = cb; }
  }
  return best;
}
function lloyd2(pts, n, K, iters, seed) {
  const rng = rng32(seed);
  let cb = new Float32Array(2 * K);
  for (let k = 0; k < K; k++) { const i = Math.floor(rng() * n); cb[2 * k] = pts[2 * i] + 1e-4 * (rng() - 0.5); cb[2 * k + 1] = pts[2 * i + 1] + 1e-4 * (rng() - 0.5); }
  cb = sortByX(cb, K);
  const sx = new Float64Array(K), sy = new Float64Array(K), cnt = new Int32Array(K);
  for (let it = 0; it < iters; it++) {
    sx.fill(0); sy.fill(0); cnt.fill(0);
    for (let i = 0; i < n; i++) { const k = nearest2(cb, K, pts[2 * i], pts[2 * i + 1]); sx[k] += pts[2 * i]; sy[k] += pts[2 * i + 1]; cnt[k]++; }
    for (let k = 0; k < K; k++) {
      if (cnt[k]) { cb[2 * k] = sx[k] / cnt[k]; cb[2 * k + 1] = sy[k] / cnt[k]; }
      else { const i = Math.floor(rng() * n); cb[2 * k] = pts[2 * i]; cb[2 * k + 1] = pts[2 * i + 1]; }
    }
    cb = sortByX(cb, K);
  }
  return cb;
}
/** Mean squared error of quantising n points with one codebook. */
export function vqMse2(cb, K, pts, n) {
  let e = 0;
  for (let i = 0; i < n; i++) { nearest2(cb, K, pts[2 * i], pts[2 * i + 1]); e += nnBest; }
  return e / n;
}
/** Residual VQ in 2-D: codebook s is k-means on what stages 1..s-1 left over. Returns the list of codebooks. */
export function rvqTrain2(pts, n, K, stages, iters, seed, first = null) {
  const res = Float32Array.from(pts.subarray(0, 2 * n)), books = [];
  for (let s = 0; s < stages; s++) {
    const cb = s === 0 && first ? first : kmeans2(res, n, K, iters, seed + 31 * s);   // stage 1 IS a plain K-entry codebook
    for (let i = 0; i < n; i++) { const k = nearest2(cb, K, res[2 * i], res[2 * i + 1]); res[2 * i] -= cb[2 * k]; res[2 * i + 1] -= cb[2 * k + 1]; }
    books.push(cb);
  }
  return books;
}
/** Greedy RVQ encoding of one point: the index chosen at each stage and the running sum after it. */
export function rvqEncode2(books, K, px, py) {
  const idx = [], sum = [];
  let rx = px, ry = py, ax = 0, ay = 0;
  for (const cb of books) {
    const k = nearest2(cb, K, rx, ry);
    rx -= cb[2 * k]; ry -= cb[2 * k + 1]; ax += cb[2 * k]; ay += cb[2 * k + 1];
    idx.push(k); sum.push([ax, ay]);
  }
  return { idx, sum };
}
/** MSE on n points after each stage: [after 1 stage, after 2, ...]. */
export function rvqMse2(books, K, pts, n) {
  const e = new Float64Array(books.length);
  for (let i = 0; i < n; i++) {
    let rx = pts[2 * i], ry = pts[2 * i + 1];
    books.forEach((cb, s) => { const k = nearest2(cb, K, rx, ry); rx -= cb[2 * k]; ry -= cb[2 * k + 1]; e[s] += rx * rx + ry * ry; });
  }
  return Array.from(e, (v) => v / n);
}
/** Voronoi cell of codeword k inside the box [x0,x1]x[y0,y1]: the box clipped by the bisector with every other
 *  codeword, nearest first, stopping when the rest are too far to matter. Returns [[x,y],...]. */
export function voronoiCell(cb, K, k, box) {
  const cx = cb[2 * k], cy = cb[2 * k + 1];
  let poly = [[box[0], box[2]], [box[1], box[2]], [box[1], box[3]], [box[0], box[3]]];
  const others = [];
  for (let j = 0; j < K; j++) if (j !== k) { const dx = cb[2 * j] - cx, dy = cb[2 * j + 1] - cy; others.push([dx * dx + dy * dy, dx, dy]); }
  others.sort((a, b) => a[0] - b[0]);
  for (const [d2, dx, dy] of others) {
    let far = 0;
    for (const [x, y] of poly) far = Math.max(far, (x - cx) ** 2 + (y - cy) ** 2);
    if (d2 > 4 * far) break;                      // its bisector lies beyond every corner of the cell
    const lim = d2 / 2, out = [];                 // keep the side where (p - c) . d <= |d|^2 / 2
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const fa = (a[0] - cx) * dx + (a[1] - cy) * dy - lim, fb = (b[0] - cx) * dx + (b[1] - cy) * dy - lim;
      if (fa <= 0) out.push(a);
      if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
    }
    poly = out;
    if (poly.length < 3) break;
  }
  return poly;
}

/* ------------------------------------------------------------------ */
/* d-dimensional k-means and RVQ (the toy codec's frames). Vectors are rows of a flat Float32Array.            */
/* ------------------------------------------------------------------ */
function nearestD(cb, K, d, x, off) {
  let best = Infinity, bi = 0;
  for (let k = 0; k < K; k++) {
    let dd = 0;
    for (let j = 0, o = k * d; j < d; j++) { const t = x[off + j] - cb[o + j]; dd += t * t; }
    if (dd < best) { best = dd; bi = k; }
  }
  return bi;
}
/** k-means++ seeding, then Lloyd. Returns a K x d codebook. */
export function kmeansD(X, n, d, K, iters, seed) {
  const rng = rng32(seed), cb = new Float32Array(K * d), dist = new Float64Array(n).fill(Infinity);
  let pick = Math.floor(rng() * n);
  for (let k = 0; k < K; k++) {
    cb.set(X.subarray(pick * d, pick * d + d), k * d);
    let total = 0;
    for (let i = 0; i < n; i++) {
      let dd = 0;
      for (let j = 0; j < d; j++) { const t = X[i * d + j] - cb[k * d + j]; dd += t * t; }
      if (dd < dist[i]) dist[i] = dd;
      total += dist[i];
    }
    let u = rng() * total; pick = n - 1;
    for (let i = 0; i < n; i++) { u -= dist[i]; if (u <= 0) { pick = i; break; } }
  }
  const sum = new Float64Array(K * d), cnt = new Int32Array(K);
  for (let it = 0; it < iters; it++) {
    sum.fill(0); cnt.fill(0);
    for (let i = 0; i < n; i++) { const k = nearestD(cb, K, d, X, i * d); cnt[k]++; for (let j = 0; j < d; j++) sum[k * d + j] += X[i * d + j]; }
    for (let k = 0; k < K; k++) {
      if (cnt[k]) for (let j = 0; j < d; j++) cb[k * d + j] = sum[k * d + j] / cnt[k];
      else cb.set(X.subarray((pick = Math.floor(rng() * n)) * d, pick * d + d), k * d);
    }
  }
  return cb;
}
/** One RVQ stage: train a codebook on the residual rows, sort it by the mean of each codeword (so an index is an
 *  ordered quantity and can be coloured), and subtract the chosen codeword from every row of `res` in place. */
export function rvqStageD(res, n, d, K, iters, seed) {
  const raw = kmeansD(res, n, d, K, iters, seed);
  const mean = (k) => { let m = 0; for (let j = 0; j < d; j++) m += raw[k * d + j]; return m / d; };
  const order = Array.from({ length: K }, (_, k) => k).sort((a, b) => mean(a) - mean(b));
  const cb = new Float32Array(K * d);
  order.forEach((o, k) => cb.set(raw.subarray(o * d, o * d + d), k * d));
  for (let i = 0; i < n; i++) { const k = nearestD(cb, K, d, res, i * d); for (let j = 0; j < d; j++) res[i * d + j] -= cb[k * d + j]; }
  return cb;
}
/** Greedy RVQ encoding of n rows: tokens[s][i] is the index stage s chose for row i. */
export function rvqEncodeD(books, K, d, X, n) {
  const res = Float32Array.from(X.subarray(0, n * d)), tokens = [];
  for (const cb of books) {
    const t = new Uint16Array(n);
    for (let i = 0; i < n; i++) { const k = nearestD(cb, K, d, res, i * d); t[i] = k; for (let j = 0; j < d; j++) res[i * d + j] -= cb[k * d + j]; }
    tokens.push(t);
  }
  return tokens;
}
/** Decoder side: the sum of the codewords named by the first `keep` stages. Needs only the indices and the codebooks. */
export function rvqDecodeD(books, tokens, K, d, n, keep) {
  const out = new Float32Array(n * d);
  for (let s = 0; s < keep; s++) for (let i = 0; i < n; i++) { const o = tokens[s][i] * d; for (let j = 0; j < d; j++) out[i * d + j] += books[s][o + j]; }
  return out;
}

/* ------------------------------------------------------------------ */
/* Toy codec transform: STFT -> log-mel (the stand-in "encoder"); mel -> linear magnitudes -> Griffin-Lim (the stand-in "decoder") */
/* ------------------------------------------------------------------ */
/** In-place radix-2 FFT of re/im (length a power of two). */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
const hann = (n) => Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
export const frameCount = (len, hop) => Math.floor(len / hop) + 1;
/** STFT with a Hann window; frame f is centred on sample f * hop. Returns re, im as frames x (n/2+1). */
export function stft(x, n, hop) {
  const T = frameCount(x.length, hop), B = n / 2 + 1, win = hann(n);
  const re = new Float32Array(T * B), im = new Float32Array(T * B), a = new Float32Array(n), b = new Float32Array(n);
  for (let f = 0; f < T; f++) {
    const start = f * hop - n / 2;
    for (let i = 0; i < n; i++) { const s = start + i; a[i] = s >= 0 && s < x.length ? x[s] * win[i] : 0; b[i] = 0; }
    fft(a, b);
    re.set(a.subarray(0, B), f * B); im.set(b.subarray(0, B), f * B);
  }
  return { re, im, T, B };
}
/** Inverse STFT by windowed overlap-add, divided by the summed squared window. */
export function istft(re, im, T, n, hop, len) {
  const B = n / 2 + 1, win = hann(n), out = new Float32Array(len), norm = new Float32Array(len), a = new Float32Array(n), b = new Float32Array(n);
  for (let f = 0; f < T; f++) {
    for (let k = 0; k < B; k++) { a[k] = re[f * B + k]; b[k] = -im[f * B + k]; }           // conjugate in, forward FFT, / n = inverse
    for (let k = B; k < n; k++) { a[k] = re[f * B + n - k]; b[k] = im[f * B + n - k]; }
    fft(a, b);
    const start = f * hop - n / 2;
    for (let i = 0; i < n; i++) { const s = start + i; if (s >= 0 && s < len) { out[s] += a[i] / n * win[i]; norm[s] += win[i] * win[i]; } }
  }
  for (let i = 0; i < len; i++) out[i] /= Math.max(norm[i], 1e-6);
  return out;
}
const hz2mel = (f) => 1127 * Math.log(1 + f / 700), mel2hz = (m) => 700 * (Math.exp(m / 1127) - 1);
/** Triangular mel filters over 0 .. sr/2 as a dense bands x bins matrix, plus each band's centre in Hz. */
export function melBank(sr, n, bands) {
  const B = n / 2 + 1, W = new Float32Array(bands * B), top = hz2mel(sr / 2), centre = [];
  const edge = (i) => mel2hz(top * i / (bands + 1));
  for (let m = 0; m < bands; m++) {
    const lo = edge(m), mid = edge(m + 1), hi = edge(m + 2);
    centre.push(mid);
    for (let k = 0; k < B; k++) { const f = k * sr / n; W[m * B + k] = Math.max(0, Math.min((f - lo) / (mid - lo), (hi - f) / (hi - mid))); }
  }
  return { W, B, bands, centre };
}
/** Log-mel frames in dB: each band is the weighted mean magnitude under its triangle; floored `range` dB below the peak. */
export function logMel(spec, bank, range = 80) {
  const { W, B, bands } = bank, T = spec.T, out = new Float32Array(T * bands), mag = new Float32Array(B);
  const wsum = Float32Array.from({ length: bands }, (_, m) => { let s = 0; for (let k = 0; k < B; k++) s += W[m * B + k]; return s; });
  let peak = -Infinity;
  for (let f = 0; f < T; f++) {
    for (let k = 0; k < B; k++) mag[k] = Math.hypot(spec.re[f * B + k], spec.im[f * B + k]);
    for (let m = 0; m < bands; m++) {
      let s = 0;
      for (let k = 0; k < B; k++) s += W[m * B + k] * mag[k];
      const v = 20 * Math.log10(s / wsum[m] + 1e-9);
      out[f * bands + m] = v; if (v > peak) peak = v;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i], peak - range);
  return { db: out, T, bands, peak, floor: peak - range };
}
/** Decoder side, part 1: spread each band's magnitude back over the FFT bins through the same triangles. */
export function melToLinear(db, T, bank) {
  const { W, B, bands } = bank, mag = new Float32Array(T * B), amp = new Float32Array(bands);
  const csum = Float32Array.from({ length: B }, (_, k) => { let s = 0; for (let m = 0; m < bands; m++) s += W[m * B + k]; return s; });
  for (let f = 0; f < T; f++) {
    for (let m = 0; m < bands; m++) amp[m] = 10 ** (db[f * bands + m] / 20);
    for (let k = 0; k < B; k++) {
      if (csum[k] <= 0) continue;
      let s = 0;
      for (let m = 0; m < bands; m++) { const w = W[m * B + k]; if (w) s += w * amp[m]; }
      mag[f * B + k] = s / csum[k];
    }
  }
  return mag;
}
/** Decoder side, part 2: Griffin-Lim (with momentum). The magnitudes carry no phase, so start from seeded random
 *  phase and alternate "back to a waveform" / "keep its phase, restore the magnitudes". A generator that yields after
 *  every iteration so the caller can spread the work over several frames; its return value is the waveform. */
export function* griffinLim(mag, T, n, hop, len, iters = 32, seed = 3, momentum = 0.99) {
  const B = n / 2 + 1, rng = rng32(seed), re = new Float32Array(T * B), im = new Float32Array(T * B);
  let pre = null, pim = null;
  for (let i = 0; i < T * B; i++) { const ph = 2 * Math.PI * rng(); re[i] = mag[i] * Math.cos(ph); im[i] = mag[i] * Math.sin(ph); }
  for (let it = 0; it < iters; it++) {
    const s = stft(istft(re, im, T, n, hop, len), n, hop);
    for (let i = 0; i < T * B; i++) {
      let cr = s.re[i], ci = s.im[i];
      if (pre) { cr += momentum * (s.re[i] - pre[i]); ci += momentum * (s.im[i] - pim[i]); }
      const a = Math.hypot(cr, ci) || 1;
      re[i] = mag[i] * cr / a; im[i] = mag[i] * ci / a;
    }
    pre = s.re; pim = s.im;
    yield it + 1;
  }
  return istft(re, im, T, n, hop, len);
}
