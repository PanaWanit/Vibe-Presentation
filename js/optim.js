// Shared drawing for the optimization part (js/extra/55_* to 58_*): test functions with gradients and Hessians,
// an isotropic world-to-screen frame, a banded heat map, contour lines and paths on a 2D canvas.
// Pure exports only, no demo() here. Plain canvas calls only (rects, paths, arcs, text), so PDF export stays vector:
// no ImageData, no gradients.
import { css, rgb, heatRgb, button, slider } from './core.js';

/* ---- test functions: f(x, y), its gradient [fx, fy] and Hessian [[fxx, fxy], [fxy, fyy]] ---- */
// box: [[xmin, xmax], [ymin, ymax]] that frames the interesting part; min: known minimisers (for checks), if any.
export const FUNCS = {
  // a quadratic bowl rotated by 30 degrees; k is the condition number (ratio of the two curvatures)
  bowl: (k = 1) => {
    const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6), a = 1, b = k;
    const hxx = a * c * c + b * s * s, hyy = a * s * s + b * c * c, hxy = (a - b) * c * s;
    return {
      name: 'Bowl', box: [[-3, 3], [-3, 3]], min: [[0, 0]],
      f: (x, y) => 0.5 * (hxx * x * x + 2 * hxy * x * y + hyy * y * y),
      grad: (x, y) => [hxx * x + hxy * y, hxy * x + hyy * y],
      hess: () => [[hxx, hxy], [hxy, hyy]],
    };
  },
  // Rosenbrock's banana valley, minimum at (1, 1)
  rosenbrock: () => ({
    name: 'Rosenbrock', box: [[-2, 2], [-1, 3]], min: [[1, 1]],
    f: (x, y) => (1 - x) ** 2 + 100 * (y - x * x) ** 2,
    grad: (x, y) => [-2 * (1 - x) - 400 * x * (y - x * x), 200 * (y - x * x)],
    hess: (x, y) => [[2 - 400 * (y - 3 * x * x), -400 * x], [-400 * x, 200]],
  }),
  // Himmelblau: four equal minima, one local maximum, four saddles (non-convex)
  himmelblau: () => ({
    name: 'Himmelblau', box: [[-5, 5], [-5, 5]],
    min: [[3, 2], [-2.805118, 3.131312], [-3.779310, -3.283186], [3.584428, -1.848126]],
    f: (x, y) => (x * x + y - 11) ** 2 + (x + y * y - 7) ** 2,
    grad: (x, y) => { const a = x * x + y - 11, b = x + y * y - 7; return [4 * x * a + 2 * b, 2 * a + 4 * y * b]; },
    hess: (x, y) => [[12 * x * x + 4 * y - 42, 4 * x + 4 * y], [4 * x + 4 * y, 4 * x + 12 * y * y - 26]],
  }),
  // saddle: a minimum along x, a maximum along y
  saddle: () => ({
    name: 'Saddle', box: [[-2, 2], [-2, 2]], min: [],
    f: (x, y) => x * x - y * y,
    grad: (x, y) => [2 * x, -2 * y],
    hess: () => [[2, 0], [0, -2]],
  }),
};

/** Isotropic frame: the box fits inside w x h minus pad (and top for a label row); one unit is s px on both axes. */
export function frame(w, h, box, { pad = 14, top = 28 } = {}) {
  const [[x0, x1], [y0, y1]] = box;
  const s = Math.min((w - 2 * pad) / (x1 - x0), (h - top - pad) / (y1 - y0));
  const cx = w / 2 - ((x0 + x1) / 2) * s, cy = top + (h - top - pad) / 2 + ((y0 + y1) / 2) * s;
  const X = (x) => cx + x * s, Y = (y) => cy - y * s;
  return { s, X, Y, ix: (px) => (px - cx) / s, iy: (py) => (cy - py) / s, box,
    // the box actually visible (wider than asked on one axis)
    view: [[(0 + pad - cx) / s, (w - pad - cx) / s], [(cy - (h - pad)) / s, (cy - top) / s]] };
}

/** Sample f on a grid over the frame's visible box: cells across the shorter side. */
export function grid(f, fr, cells = 60) {
  const [[x0, x1], [y0, y1]] = fr.view;
  const d = Math.min(x1 - x0, y1 - y0) / cells, nx = Math.ceil((x1 - x0) / d), ny = Math.ceil((y1 - y0) / d);
  const val = new Float64Array((nx + 1) * (ny + 1));
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const v = f(x0 + i * d, y1 - j * d); val[j * (nx + 1) + i] = v;
    if (v < lo) lo = v; if (v > hi) hi = v;
  }
  return { nx, ny, d, x0, y1, val, lo, hi, at: (i, j) => val[j * (nx + 1) + i] };
}

/** n contour levels between lo and hi; log spacing (from lo) suits valleys such as Rosenbrock. */
export function levels(lo, hi, n = 10, { log = false } = {}) {
  const out = [];
  for (let k = 1; k <= n; k++) {
    const t = k / (n + 1);
    out.push(log ? lo + (hi - lo) * (Math.pow(1 + 1e4, t) - 1) / 1e4 : lo + (hi - lo) * t);
  }
  return out;
}

/** Heat map in bands: each cell coloured by which level band it falls in; equal neighbours in a row share one rect.
 * Colours are the heat ramp mixed over paper by alpha, drawn opaque and a hair oversized, so no seams show between rows. */
export function heat(ctx, g, fr, lv, { alpha = 0.55 } = {}) {
  const paper = rgb('--color-paper');
  const fill = (t) => { const c = heatRgb(t); return `rgb(${c.map((v, i) => Math.round((paper[i] + (v - paper[i]) * alpha) * 255)).join(',')})`; };
  const band = (v) => { let b = 0; while (b < lv.length && v > lv[b]) b++; return b; };
  for (let j = 0; j < g.ny; j++) {
    let run = -1, start = 0;
    for (let i = 0; i <= g.nx; i++) {
      const q = i < g.nx ? band((g.at(i, j) + g.at(i + 1, j) + g.at(i, j + 1) + g.at(i + 1, j + 1)) / 4) : -2;
      if (q !== run) {
        if (run >= 0) {
          ctx.fillStyle = fill(1 - run / lv.length);   // low values bright, high values dark
          const xa = Math.round(fr.X(g.x0 + start * g.d)), xb = Math.round(fr.X(g.x0 + i * g.d));
          const ya = Math.round(fr.Y(g.y1 - j * g.d)), yb = Math.round(fr.Y(g.y1 - (j + 1) * g.d));
          ctx.fillRect(xa, ya, xb - xa + 0.5, yb - ya + 0.5);
        }
        run = q; start = i;
      }
    }
  }
}

/** Contour lines by marching squares, one path per level. */
export function contours(ctx, g, fr, lv, { color = css('--color-ink', 0.35), width = 1, dash = [] } = {}) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineCap = 'round';
  for (const level of lv) {
    ctx.beginPath();
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const a = g.at(i, j) - level, b = g.at(i + 1, j) - level, c = g.at(i + 1, j + 1) - level, e = g.at(i, j + 1) - level;
      const xl = g.x0 + i * g.d, yt = g.y1 - j * g.d, cut = [];
      if ((a < 0) !== (b < 0)) cut.push([xl + (a / (a - b)) * g.d, yt]);
      if ((b < 0) !== (c < 0)) cut.push([xl + g.d, yt - (b / (b - c)) * g.d]);
      if ((e < 0) !== (c < 0)) cut.push([xl + (e / (e - c)) * g.d, yt - g.d]);
      if ((a < 0) !== (e < 0)) cut.push([xl, yt - (a / (a - e)) * g.d]);
      for (let k = 0; k + 1 < cut.length; k += 2) { ctx.moveTo(fr.X(cut[k][0]), fr.Y(cut[k][1])); ctx.lineTo(fr.X(cut[k + 1][0]), fr.Y(cut[k + 1][1])); }
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** A polyline of world points [[x, y], ...], optionally with a dot at each vertex. */
export function path(ctx, fr, pts, { color = css('--color-ink'), width = 2, dots = 0, dash = [] } = {}) {
  if (!pts.length) return;
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineJoin = 'round';
  ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(fr.X(x), fr.Y(y)) : ctx.moveTo(fr.X(x), fr.Y(y)))); ctx.stroke();
  if (dots) { ctx.fillStyle = color; for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(fr.X(x), fr.Y(y), dots, 0, Math.PI * 2); ctx.fill(); } }
  ctx.restore();
}

/** An arrow in screen px from (x1, y1) to (x2, y2). */
export function arrow(ctx, x1, y1, x2, y2, { color = css('--color-ink'), width = 2, head = 9 } = {}) {
  const a = Math.atan2(y2 - y1, x2 - x1), len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 1) return;
  const hd = Math.min(head, len * 0.6);
  ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2 - Math.cos(a) * hd * 0.6, y2 - Math.sin(a) * hd * 0.6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - hd * Math.cos(a - 0.45), y2 - hd * Math.sin(a - 0.45));
  ctx.lineTo(x2 - hd * Math.cos(a + 0.45), y2 - hd * Math.sin(a + 0.45)); ctx.closePath(); ctx.fill();
  ctx.restore();
}

/** A filled point with a paper-coloured ring, in world units. */
export function dot(ctx, fr, x, y, { r = 6, color = css('--heat-4'), ring = true } = {}) {
  ctx.save(); ctx.beginPath(); ctx.arc(fr.X(x), fr.Y(y), r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  if (ring) { ctx.lineWidth = 1.5; ctx.strokeStyle = css('--color-paper'); ctx.stroke(); }
  ctx.restore();
}

/**
 * A step player: Play / Pause, Step, Reset buttons and a scrub slider, all driving one frame index k in 0..frames.
 * The scene precomputes its whole sequence and draws frame k in onFrame(k), so scrubbing jumps instantly.
 * player(controls, { frames, onFrame, label: 'Iteration', fps: 12, step: true })
 *   .frames = n   change the length (e.g. after a drag recomputes the sequence); k is clamped and the slider rescaled
 *   .go(k)        jump to frame k (stops playback)     .k  current frame     .stop()
 */
export function player(controls, { frames = 0, onFrame, label = 'Iteration', fps = 12, step = true }) {
  let k = 0, n = frames, raf = 0, last = 0;
  const show = (v) => { k = Math.max(0, Math.min(n, Math.round(v))); bar.value = k; onFrame(k); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; play.textContent = 'Play'; };
  const loop = (t) => {
    if (t - last >= 1000 / fps) { last = t; show(k + 1); }
    raf = k < n ? requestAnimationFrame(loop) : (stop(), 0);
  };
  const play = button(controls, { label: 'Play', primary: true, onClick: () => {
    if (raf) return stop();
    if (k >= n) show(0);
    play.textContent = 'Pause'; last = 0; raf = requestAnimationFrame(loop);
  } });
  if (step) button(controls, { label: 'Step', onClick: () => { stop(); show(k + 1); } });
  button(controls, { label: 'Reset', onClick: () => { stop(); show(0); } });
  const bar = slider(controls, { label, min: 0, max: Math.max(1, n), step: 1, value: 0, format: (v) => `${Math.round(v)} / ${n}`,
    onInput: (v) => { stop(); show(v); } });
  return {
    get k() { return k; },
    get frames() { return n; },
    set frames(m) { n = Math.max(0, m); bar.input.max = Math.max(1, n); show(Math.min(k, n)); },
    go(v) { stop(); show(v); },
    stop,
  };
}
