// Numeric core of the ray-tracing slides (js/extra/37_rays.js). Pure functions, no DOM, no three.js: one box scene,
// ray intersection, a Whitted ray tracer and a path tracer. The rays drawn in the 3D views come from these same
// functions (each takes an optional `rec` that collects the segments it followed), so picture and drawing agree.
//
// Scene: a closed room, x in [-1, 1], y in [0, 2], z in [-1, FRONT]; the camera stands inside it near the front wall,
// so its frame shows the far end, a box 2 deep. A square light in the ceiling; a mirror ball and a matte ball. All radiance is linear; the caller encodes to sRGB for display.

export const RES = 128;                        // every image is RES x RES pixels
const EPS = 1e-4;
export const FRONT = 3.8;                      // the front wall, just behind the camera
export const CAM = { o: [0, 1, 3.6], tan: 1 / 2.6 };   // looks down -z; the frame's edges meet the walls at z = 1
export const POWER = 5;                        // light power factor: radiance x area stays fixed when the light grows
export const AMBIENT = 0.06;                   // the ray tracer's constant stand-in for indirect light: about the average the path tracer finds here
export const MIRROR = 0.9;                     // mirror reflectance
const LIGHT_Y = 2 - 1e-3;

// surfaces: an axis-aligned rectangle (axis a at value v, normal sign s, extent in the other two axes) or a sphere
export const WALLS = [
  { name: 'floor', a: 1, v: 0, s: 1, mat: 'white' },
  { name: 'ceiling', a: 1, v: 2, s: -1, mat: 'white' },
  { name: 'back wall', a: 2, v: -1, s: 1, mat: 'white' },
  { name: 'left wall', a: 0, v: -1, s: 1, mat: 'left' },
  { name: 'right wall', a: 0, v: 1, s: -1, mat: 'right' },
  { name: 'front wall', a: 2, v: FRONT, s: -1, mat: 'white' },
];
export const BALLS = [
  { name: 'mirror ball', c: [-0.42, 0.42, -0.35], r: 0.42, mat: 'mirror' },
  { name: 'matte ball', c: [0.48, 0.34, 0.3], r: 0.34, mat: 'ball' },
];
const LO = [-1, 0, -1], HI = [1, 2, FRONT];
export const OBJECTS = WALLS.length + BALLS.length;

/**
 * The scene's materials and light. albedo: { white, left, right, ball } as linear rgb triples.
 * half: half the side of the square light. Its radiance grows as it shrinks, so the power stays POWER.
 */
export function makeScene(albedo, half = 0.22) {
  return { albedo, half, Le: POWER / (4 * half * half) };
}

/** Nearest hit of the ray o + t d (t > EPS). Fills h = { t, p, n, obj, mat, light } and returns it, or null. */
export function intersect(sc, o, d, h = { t: 0, p: [0, 0, 0], n: [0, 0, 0], obj: '', mat: '', light: false }) {
  let best = Infinity, hw = null, hb = null;
  for (const w of WALLS) {
    if (Math.abs(d[w.a]) < 1e-12) continue;
    const t = (w.v - o[w.a]) / d[w.a];
    if (t <= EPS || t >= best) continue;
    let inside = true;
    for (let k = 0; k < 3 && inside; k++) {
      if (k === w.a) continue;
      const x = o[k] + t * d[k];
      if (x < LO[k] - 1e-9 || x > HI[k] + 1e-9) inside = false;
    }
    if (inside) { best = t; hw = w; hb = null; }
  }
  for (const b of BALLS) {
    // |o + t d - c|^2 = r^2 is a quadratic in t; the smaller root in front of the ray is the hit
    const ox = o[0] - b.c[0], oy = o[1] - b.c[1], oz = o[2] - b.c[2];
    const B = ox * d[0] + oy * d[1] + oz * d[2], C = ox * ox + oy * oy + oz * oz - b.r * b.r;
    const disc = B * B - C;
    if (disc < 0) continue;
    const q = Math.sqrt(disc);
    let t = -B - q;
    if (t <= EPS) t = -B + q;
    if (t > EPS && t < best) { best = t; hb = b; hw = null; }
  }
  if (!hw && !hb) return null;
  h.t = best;
  for (let k = 0; k < 3; k++) h.p[k] = o[k] + best * d[k];
  if (hw) {
    h.n[0] = h.n[1] = h.n[2] = 0; h.n[hw.a] = hw.s;
    h.obj = hw.name; h.mat = hw.mat;
    h.light = hw.name === 'ceiling' && Math.abs(h.p[0]) <= sc.half && Math.abs(h.p[2]) <= sc.half;
    if (h.light) h.obj = 'light';
  } else {
    for (let k = 0; k < 3; k++) h.n[k] = (h.p[k] - hb.c[k]) / hb.r;
    h.obj = hb.name; h.mat = hb.mat; h.light = false;
  }
  return h;
}

/** Unit direction of the camera ray through image point (u, v), both 0..1, v down. */
export function camRay(u, v, d = [0, 0, 0]) {
  d[0] = (2 * u - 1) * CAM.tan; d[1] = (1 - 2 * v) * CAM.tan; d[2] = -1;
  const n = Math.hypot(d[0], d[1], d[2]);
  d[0] /= n; d[1] /= n; d[2] /= n;
  return d;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const reflect = (d, n) => { const k = 2 * dot(d, n); return [d[0] - k * n[0], d[1] - k * n[1], d[2] - k * n[2]]; };
const seg = (rec, kind, a, b) => { if (rec) rec.push({ kind, a: a.slice(), b: b.slice() }); };

/** Is the straight line from p to q free of anything? (the light itself does not block) */
function clear(sc, p, q) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(d[0], d[1], d[2]);
  d[0] /= L; d[1] /= L; d[2] /= L;
  const hit = intersect(sc, p, d);
  return !hit || hit.t >= L - 1e-3 ? null : hit;
}

/**
 * Light arriving straight from the light at point p with normal n, for a matte surface of albedo alb, from light
 * point q: albedo / pi x radiance x area x cos(surface) x cos(light) / distance^2. With q the centre and one
 * sample, this is the ray tracer's point light; with q random on the square, the path tracer's estimate.
 */
function direct(sc, p, n, alb, q, out, rec, count) {
  const w = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], d2 = dot(w, w), d = Math.sqrt(d2);
  const cs = dot(n, w) / d, cl = w[1] / d;   // the light faces down
  if (cs <= 0 || cl <= 0) return false;   // no shadow ray: the light is behind the surface
  if (count) count.rays++;
  const block = clear(sc, p, q);
  if (block) { seg(rec, 'blocked', p, block.p); return false; }
  seg(rec, 'shadow', p, q);
  const k = (POWER / Math.PI) * cs * cl / d2;   // radiance x area = POWER
  out[0] += alb[0] * k; out[1] += alb[1] * k; out[2] += alb[2] * k;
  return true;
}

/**
 * Whitted ray tracing of one ray: nearest hit, then a shadow ray to the light's centre (if shadows) and a mirror
 * ray (while depth lasts). Indirect light is a constant AMBIENT. Returns linear rgb, or null if the ray leaves.
 * rec collects segments { kind: 'eye' | 'mirror' | 'shadow' | 'blocked', a, b }; count.rays counts rays cast.
 */
export function whitted(sc, o, d, { depth = 2, shadows = true }, rec, count = { rays: 0 }) {
  const h = intersect(sc, o, d);
  count.rays++;
  if (!h) return null;
  seg(rec, rec && rec.length ? 'mirror' : 'eye', o, h.p);
  if (h.light) return [sc.Le, sc.Le, sc.Le];
  if (h.mat === 'mirror') {
    if (depth <= 0) return [AMBIENT * MIRROR, AMBIENT * MIRROR, AMBIENT * MIRROR];
    const c = whitted(sc, h.p.slice(), reflect(d, h.n), { depth: depth - 1, shadows }, rec, count) || [0, 0, 0];
    return c.map((x) => x * MIRROR);
  }
  const alb = sc.albedo[h.mat], out = [AMBIENT * alb[0], AMBIENT * alb[1], AMBIENT * alb[2]];
  const q = [0, LIGHT_Y, 0];
  if (shadows) direct(sc, h.p.slice(), h.n.slice(), alb, q, out, rec, count);
  else {   // no shadow ray: every point the light faces is lit, even behind a ball
    const w = [q[0] - h.p[0], q[1] - h.p[1], q[2] - h.p[2]], d2 = dot(w, w), dd = Math.sqrt(d2);
    const cs = dot(h.n, w) / dd, cl = w[1] / dd;
    if (cs > 0 && cl > 0) { const k = (POWER / Math.PI) * cs * cl / d2; for (let c = 0; c < 3; c++) out[c] += alb[c] * k; }
  }
  return out;
}

/** First hit only, shaded by how squarely it faces the light (no shadows, no bounces): what a pixel sees. */
export function firstHit(sc, o, d) {
  const h = intersect(sc, o, d);
  if (!h) return { h: null, c: null };
  if (h.light) return { h, c: [1, 1, 1] };
  const alb = h.mat === 'mirror' ? [MIRROR, MIRROR, MIRROR] : sc.albedo[h.mat];
  const w = [-h.p[0], LIGHT_Y - h.p[1], -h.p[2]], L = Math.hypot(...w);
  const lit = 0.25 + 0.75 * Math.max(0, dot(h.n, w) / L);
  return { h: { ...h, p: h.p.slice(), n: h.n.slice() }, c: alb.map((a) => a * lit * 0.8) };
}

/**
 * One path-traced sample of the ray o + t d: at every matte hit, light sampled at a random point of the square
 * (next-event estimation), then a random cosine-weighted bounce; mirrors reflect. bounces: matte bounces after the
 * first hit (0: direct light only). Returns linear rgb (black if the ray leaves). rec collects segments
 * { kind: 'eye' | 'bounce' | 'mirror' | 'shadow' | 'blocked' }; count.rays counts rays cast.
 */
export function pathSample(sc, o, d, bounces, rng, rec, count = { rays: 0 }) {
  const L = [0, 0, 0], thr = [1, 1, 1], h = { t: 0, p: [0, 0, 0], n: [0, 0, 0], obj: '', mat: '', light: false };
  let specular = true, kind = 'eye';   // specular: no matte bounce yet, so a light seen now is not counted twice
  o = o.slice(); d = d.slice();
  for (let b = 0; ; ) {
    count.rays++;
    if (!intersect(sc, o, d, h)) { if (rec && kind !== 'eye') seg(rec, kind, o, [o[0] + d[0] * 3, o[1] + d[1] * 3, o[2] + d[2] * 3]); break; }
    seg(rec, kind, o, h.p);
    if (h.light) { if (specular) for (let c = 0; c < 3; c++) L[c] += thr[c] * sc.Le; break; }   // else: counted by the light sample
    if (h.mat === 'mirror') {
      if (b > bounces + 4) break;   // a ray caught between mirrors
      for (let c = 0; c < 3; c++) thr[c] *= MIRROR;
      o = h.p.slice(); d = reflect(d, h.n); kind = 'mirror'; b++;   // matte, mirror, light paths (caustics) are left out: rare and noisy
      continue;
    }
    const alb = sc.albedo[h.mat], p = h.p.slice(), n = h.n.slice();
    const q = [(2 * rng() - 1) * sc.half, LIGHT_Y, (2 * rng() - 1) * sc.half], got = [0, 0, 0];
    if (direct(sc, p, n, alb, q, got, rec, count)) for (let c = 0; c < 3; c++) L[c] += thr[c] * got[c];
    if (b >= bounces) break;
    // cosine-weighted direction about n: the albedo alone carries the throughput
    for (let c = 0; c < 3; c++) thr[c] *= alb[c];
    const r1 = 2 * Math.PI * rng(), r2 = rng(), s = Math.sqrt(r2);
    const t = Math.abs(n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = [t[1] * n[2] - t[2] * n[1], t[2] * n[0] - t[0] * n[2], t[0] * n[1] - t[1] * n[0]], un = Math.hypot(...u);
    for (let c = 0; c < 3; c++) u[c] /= un;
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const a = Math.cos(r1) * s, bb = Math.sin(r1) * s, cz = Math.sqrt(1 - r2);
    d = [a * u[0] + bb * v[0] + cz * n[0], a * u[1] + bb * v[1] + cz * n[1], a * u[2] + bb * v[2] + cz * n[2]];
    o = p; kind = 'bounce'; specular = false; b++;
  }
  return L;
}

/** Linear to an sRGB byte, after a fixed exposure; values above 1 clip to white. */
export function toByte(x) {
  const v = Math.min(1, Math.max(0, x));
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
}

/**
 * A progressive path-traced image. add(rng, budgetMs) traces whole rows (one sample per pixel) from where the last
 * call stopped, while time lasts, so a frame never waits for a full pass. spp counts finished passes; cnt[y] the
 * samples in row y. sum holds linear rgb sums; noise() is the measured standard error of each pixel's mean
 * brightness, averaged over the image, as a fraction of the image's mean brightness.
 */
export function accumulator(sc, bounces) {
  const n = RES * RES, sum = new Float64Array(n * 3), sq = new Float64Array(n), cnt = new Uint32Array(RES);
  const acc = { sc, bounces, spp: 0, rays: 0, samples: 0, sum, cnt, history: [] };
  const d = [0, 0, 0], count = { rays: 0 };
  let row = 0;
  const traceRow = (rng) => {
    const y = row;
    for (let x = 0; x < RES; x++) {
      camRay((x + rng()) / RES, (y + rng()) / RES, d);
      const c = pathSample(sc, CAM.o, d, bounces, rng, null, count), i = y * RES + x;
      sum[3 * i] += c[0]; sum[3 * i + 1] += c[1]; sum[3 * i + 2] += c[2];
      const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      sq[i] += lum * lum;
    }
    cnt[y]++;
    acc.samples += RES;
    acc.rays = count.rays;
    if (++row === RES) { row = 0; acc.spp++; acc.history.push([acc.spp, acc.noise()]); }
  };
  /** One whole pass (finishes the current one if it is part done). */
  acc.pass = (rng) => { do traceRow(rng); while (row !== 0); };
  acc.add = (rng, budget = 12) => {
    const t0 = performance.now();
    do traceRow(rng); while (performance.now() - t0 < budget);
  };
  /** Mean linear rgb of pixel i so far, or null before its first sample. */
  acc.mean = (i) => { const N = cnt[(i / RES) | 0]; return N ? [sum[3 * i] / N, sum[3 * i + 1] / N, sum[3 * i + 2] / N] : null; };
  acc.noise = () => {
    let se = 0, mean = 0;
    for (let i = 0; i < n; i++) {
      const N = cnt[(i / RES) | 0];
      if (N < 2) return NaN;
      const m = (0.2126 * sum[3 * i] + 0.7152 * sum[3 * i + 1] + 0.0722 * sum[3 * i + 2]) / N;
      se += Math.sqrt(Math.max(0, sq[i] / N - m * m) / (N - 1));
      mean += m;
    }
    return mean > 0 ? se / mean : NaN;
  };
  return acc;
}

/** Whole image by the ray tracer: Float32Array of RES*RES*4 (rgb linear, 1 if the ray left the box). */
export function renderWhitted(sc, opts, img = new Float32Array(RES * RES * 4)) {
  const d = [0, 0, 0], count = { rays: 0 };
  for (let y = 0; y < RES; y++) for (let x = 0; x < RES; x++) {
    camRay((x + 0.5) / RES, (y + 0.5) / RES, d);
    const c = whitted(sc, CAM.o, d, opts, null, count), i = (y * RES + x) * 4;
    if (c) { img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 0; } else { img[i] = img[i + 1] = img[i + 2] = 0; img[i + 3] = 1; }
  }
  return { img, rays: count.rays };
}
