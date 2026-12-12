// Scenes "ml-margin" and "ml-kernel": a support vector machine trained in the page on every change.
// One solver (SMO, most-violating-pair working set, as in LIBSVM) and one drawing routine serve both slides:
// "ml-margin" is the linear case with points you add and drag; "ml-kernel" swaps the kernel and the data set.
// Every number shown (margin, support vectors, accuracy) comes from the trained model.
import { demo, view2D, slider, segmented, button, stat, css, fmt, fmtInt, mulberry32, gaussian } from '../core.js';

/* ---- kernels ---- */
const KERNELS = {
  linear: () => (a, b) => a.x * b.x + a.y * b.y,
  poly: ({ degree }) => (a, b) => (a.x * b.x + a.y * b.y + 1) ** degree,
  rbf: ({ gamma }) => (a, b) => Math.exp(-gamma * ((a.x - b.x) ** 2 + (a.y - b.y) ** 2)),
};

/**
 * Train a soft-margin SVM. pts: [{x, y, c}] with c = +1 or -1. Solves the dual
 *   min 1/2 a'Qa - sum(a),  0 <= a_i <= C,  sum(a_i c_i) = 0,  Q_ij = c_i c_j K(x_i, x_j)
 * by sequential minimal optimisation: each pass moves the pair of multipliers that violates the
 * optimality conditions most, until the violation is below tol.
 * Returns {alpha, b, f(point), sv: indexes, correct, iters, converged}.
 */
function trainSVM(pts, K, C, { tol = 1e-3, maxIter = 400000 } = {}) {
  const n = pts.length, c = pts.map((p) => p.c);
  const kk = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) kk[i * n + j] = kk[j * n + i] = K(pts[i], pts[j]);
  const alpha = new Float64Array(n), grad = new Float64Array(n).fill(-1);
  let iters = 0, up = -Infinity, low = Infinity, converged = false;
  for (; iters < maxIter; iters++) {
    let i = -1, j = -1; up = -Infinity; low = Infinity;
    for (let t = 0; t < n; t++) {
      const v = -c[t] * grad[t];
      if ((c[t] > 0 ? alpha[t] < C : alpha[t] > 0) && v > up) { up = v; i = t; }    // can still move up
      if ((c[t] > 0 ? alpha[t] > 0 : alpha[t] < C) && v < low) { low = v; j = t; }  // can still move down
    }
    if (i < 0 || j < 0) break;                       // one class only: nothing to separate
    if (up - low < tol) { converged = true; break; }
    const eta = Math.max(kk[i * n + i] + kk[j * n + j] - 2 * kk[i * n + j], 1e-12);
    const step = Math.min((up - low) / eta, c[i] > 0 ? C - alpha[i] : alpha[i], c[j] > 0 ? alpha[j] : C - alpha[j]);
    if (step <= 0) break;
    alpha[i] += c[i] * step; alpha[j] -= c[j] * step;
    for (let t = 0; t < n; t++) grad[t] += c[t] * step * (kk[t * n + i] - kk[t * n + j]);
  }
  const twoClasses = Number.isFinite(up) && Number.isFinite(low);
  const b = twoClasses ? (up + low) / 2 : (c[0] || 1);
  const sv = [];
  for (let t = 0; t < n; t++) if (alpha[t] > 1e-6 * C) sv.push(t);
  let correct = 0;   // f(x_t) = c_t (grad_t + 1) + b, so the training outputs come free with the gradient
  for (let t = 0; t < n; t++) if ((c[t] * (grad[t] + 1) + b >= 0 ? 1 : -1) === c[t]) correct++;
  const f = (p) => { let s = b; for (const t of sv) s += alpha[t] * c[t] * K(pts[t], p); return s; };
  return { alpha, b, f, sv, correct, iters, converged };
}

/* ---- seeded data sets, about [-1, 1] in both axes ---- */
function makeData(kind, seed = 3, n = 60) {
  const rnd = mulberry32(seed), g = () => gaussian(rnd), pts = [];
  const add = (x, y, c) => pts.push({ x, y, c });
  for (let i = 0; i < n; i++) {
    const c = i % 2 ? -1 : 1;
    if (kind === 'blobs') add(c * 0.55 + g() * 0.22, c * 0.3 + g() * 0.22, c);
    else if (kind === 'circles') { const r = (c > 0 ? 0.22 : 0.78) + g() * 0.07, a = rnd() * Math.PI * 2; add(r * Math.cos(a), r * Math.sin(a), c); }
    else if (kind === 'moons') { const a = rnd() * Math.PI; add((c > 0 ? Math.cos(a) - 0.5 : 0.5 - Math.cos(a)) * 0.75 + g() * 0.06, (c > 0 ? Math.sin(a) - 0.25 : 0.25 - Math.sin(a)) * 0.75 + g() * 0.06, c); }
    else { const sx = rnd() < 0.5 ? -1 : 1, sy = c * sx; add(sx * 0.5 + g() * 0.17, sy * 0.5 + g() * 0.17, c); }   // xor: class = sign(x) * sign(y)
  }
  return pts;
}

/* ---- the shared view: shading, contours, points; drag (and optionally add) points ---- */
const TOP = 34, PAD = 12, CELLS = 40, LEVELS = 5;   // CELLS: grid rows over the y range [-1, 1]
const CLASS = { 1: '--heat-4', [-1]: '--color-ink' };

function svmView(mount, S, { label, onChange, addClass = null }) {
  // isotropic mapping: y spans [-1, 1], x spans what the view's width allows, so distances on screen are true
  const frame = (w, h) => { const s = (h - TOP - PAD) / 2; return { s, cx: w / 2, cy: TOP + s, ax: (w - 2 * PAD) / 2 / s }; };
  const view = view2D(mount, (ctx, w, h) => {
    const f = frame(w, h), X = (x) => f.cx + x * f.s, Y = (y) => f.cy - y * f.s;
    const m = S.model;
    if (m) {
      // decision function on a grid of nodes
      const d = 2 / CELLS, nx = Math.max(2, Math.ceil((2 * f.ax) / d)), ny = CELLS, x0 = -(nx * d) / 2;
      const val = new Float64Array((nx + 1) * (ny + 1));
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) val[j * (nx + 1) + i] = m.f({ x: x0 + i * d, y: 1 - j * d });
      const at = (i, j) => val[j * (nx + 1) + i];
      // shading: which class wins, and how firmly (saturates at the margin); equal neighbours are merged into one rect
      const fill = {};
      for (const sign of [1, -1]) for (let l = 1; l <= LEVELS; l++) fill[sign * l] = css(CLASS[sign], (l / LEVELS) * (sign > 0 ? 0.34 : 0.2));
      for (let j = 0; j < ny; j++) {
        let run = 0, start = 0;
        for (let i = 0; i <= nx; i++) {
          let q = 0;
          if (i < nx) { const v = (at(i, j) + at(i + 1, j) + at(i, j + 1) + at(i + 1, j + 1)) / 4; q = Math.sign(v) * Math.round(Math.min(1, Math.abs(v)) * LEVELS); }
          if (q !== run || i === nx) {
            if (run) { ctx.fillStyle = fill[run]; const xa = Math.round(X(x0 + start * d)), xb = Math.round(X(x0 + i * d)), ya = Math.round(Y(1 - j * d)), yb = Math.round(Y(1 - (j + 1) * d)); ctx.fillRect(xa, ya, xb - xa, yb - ya); }   // shared, rounded edges: translucent rects must not overlap
            run = q; start = i;
          }
        }
      }
      // contours by marching squares: f = 0 is the boundary, f = +1 and f = -1 are the margin
      const contour = (level) => {
        ctx.beginPath();
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
          const a = at(i, j) - level, b = at(i + 1, j) - level, c = at(i + 1, j + 1) - level, e = at(i, j + 1) - level;
          const xl = x0 + i * d, yt = 1 - j * d, cut = [];
          if ((a < 0) !== (b < 0)) cut.push([xl + (a / (a - b)) * d, yt]);
          if ((b < 0) !== (c < 0)) cut.push([xl + d, yt - (b / (b - c)) * d]);
          if ((e < 0) !== (c < 0)) cut.push([xl + (e / (e - c)) * d, yt - d]);
          if ((a < 0) !== (e < 0)) cut.push([xl, yt - (a / (a - e)) * d]);
          for (let k = 0; k + 1 < cut.length; k += 2) { ctx.moveTo(X(cut[k][0]), Y(cut[k][1])); ctx.lineTo(X(cut[k + 1][0]), Y(cut[k + 1][1])); }
        }
        ctx.stroke();
      };
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
      ctx.strokeStyle = css(CLASS[1]); contour(1);
      ctx.strokeStyle = css(CLASS[-1], 0.7); contour(-1);
      ctx.setLineDash([]); ctx.lineWidth = 3; ctx.strokeStyle = css('--color-ink'); contour(0);
    }
    // points; a ring marks each support vector
    const isSv = new Set(m ? m.sv : []);
    S.pts.forEach((p, t) => {
      const px = X(p.x), py = Y(p.y);
      if (isSv.has(t)) { ctx.beginPath(); ctx.arc(px, py, 10.5, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = css('--color-ink'); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fillStyle = css(CLASS[p.c]); ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = css('--color-paper'); ctx.stroke();
    });
  }, { label });

  let grabbed = -1;
  view.onPointer(({ x, y, type, down }) => {
    const { width, height } = view.size(), f = frame(width, height);
    const px = (x - f.cx) / f.s, py = (f.cy - y) / f.s;
    if (type === 'down') {
      let best = -1, dist = 14 / f.s;   // grab radius: 14 px
      S.pts.forEach((p, t) => { const r = Math.hypot(p.x - px, p.y - py); if (r < dist) { dist = r; best = t; } });
      grabbed = best;
      if (best < 0 && addClass && y > TOP && Math.abs(px) <= f.ax && Math.abs(py) <= 1) { S.pts.push({ x: px, y: py, c: addClass() }); grabbed = S.pts.length - 1; onChange(); }
    } else if (type === 'move' && down && grabbed >= 0) {
      S.pts[grabbed].x = Math.max(-f.ax, Math.min(f.ax, px)); S.pts[grabbed].y = Math.max(-1, Math.min(1, py));
      onChange();
    } else if (type === 'up' || type === 'leave') grabbed = -1;
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = addClass ? 'crosshair' : 'grab';
  return view;
}

const percent = (m, n) => fmt((100 * m.correct) / n, 0);

/* ---- 6.1 linear SVM: add and drag points, slide C ---- */
demo('ml-margin', ({ views, controls, readouts }) => {
  const S = { pts: makeData('blobs', 3, 24), model: null };
  let logC = 1;
  const sMargin = stat(readouts, { label: 'Margin width', hot: true });
  const sSv = stat(readouts, { label: 'Support vectors' });
  const sAcc = stat(readouts, { label: 'Training accuracy' });
  const sIter = stat(readouts, { label: 'Solver steps' });
  function train() {
    const m = S.model = trainSVM(S.pts, KERNELS.linear(), 10 ** logC);
    // w = sum(alpha_i c_i x_i); the margin lines f = +1 and f = -1 are 2 / |w| apart
    let wx = 0, wy = 0;
    for (const t of m.sv) { wx += m.alpha[t] * S.pts[t].c * S.pts[t].x; wy += m.alpha[t] * S.pts[t].c * S.pts[t].y; }
    const norm = Math.hypot(wx, wy);
    sMargin.set(norm > 1e-9 ? fmt(2 / norm, 2) : '–');
    sSv.set(`${fmtInt(m.sv.length)} of ${fmtInt(S.pts.length)}`);
    sAcc.set(percent(m, S.pts.length), '%');
    sIter.set(fmtInt(m.iters));
    view.redraw();
  }
  let klass = 1;
  const view = svmView(views[0], S, { label: 'Click to add a point, drag to move one; rings mark support vectors', onChange: train, addClass: () => klass });
  segmented(controls, { label: 'Class to add', options: [{ value: 1, label: 'A' }, { value: -1, label: 'B' }], value: 1, onChange: (v) => { klass = v; } });
  slider(controls, { label: 'C (penalty)', min: -2, max: 3, step: 0.05, value: logC, format: (e) => fmt(10 ** e, e < 0 ? 2 : e < 1 ? 1 : 0), onInput: (e) => { logC = e; train(); } });
  button(controls, { label: 'Reset points', onClick: () => { S.pts = makeData('blobs', 3, 24); train(); } });
  train();
});

/* ---- 6.2 kernels: same solver, another kernel ---- */
demo('ml-kernel', ({ views, controls, readouts }) => {
  const S = { pts: [], model: null };
  const P = { data: 'circles', kernel: 'linear', gamma: 4, degree: 3 };
  const C = 10;
  const sSv = stat(readouts, { label: 'Support vectors', hot: true });
  const sAcc = stat(readouts, { label: 'Training accuracy' });
  const sIter = stat(readouts, { label: 'Solver steps' });
  function train() {
    const m = S.model = trainSVM(S.pts, KERNELS[P.kernel](P), C);
    sSv.set(`${fmtInt(m.sv.length)} of ${fmtInt(S.pts.length)}`);
    sAcc.set(percent(m, S.pts.length), '%');
    sIter.set(fmtInt(m.iters));
    view.redraw();
  }
  const view = svmView(views[0], S, { label: 'Shade: which class wins; thick line: the boundary; drag a point', onChange: train });
  const load = () => { S.pts = makeData(P.data, 5, 64); train(); };
  segmented(controls, { label: 'Data', options: ['blobs', 'circles', 'moons', 'XOR'], value: P.data, onChange: (v) => { P.data = v; load(); } });
  segmented(controls, { label: 'Kernel', options: [{ value: 'linear', label: 'Linear' }, { value: 'poly', label: 'Polynomial' }, { value: 'rbf', label: 'RBF' }], value: P.kernel, onChange: (v) => { P.kernel = v; which(); train(); } });
  const gamma = slider(controls, { label: 'Gamma (RBF)', min: -1, max: 2, step: 0.05, value: Math.log10(P.gamma), format: (e) => fmt(10 ** e, e < 1 ? 1 : 0), onInput: (e) => { P.gamma = 10 ** e; train(); } });
  const degree = slider(controls, { label: 'Degree (polynomial)', min: 2, max: 5, step: 1, value: P.degree, format: (v) => fmt(v, 0), onInput: (v) => { P.degree = v; train(); } });
  // only the slider the current kernel reads is offered
  function which() { gamma.field.style.display = P.kernel === 'rbf' ? '' : 'none'; degree.field.style.display = P.kernel === 'poly' ? '' : 'none'; }
  which();
  load();
});
