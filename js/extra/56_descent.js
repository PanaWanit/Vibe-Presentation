// Part 4, descent (src/content/56_descent.py). Four scenes on the shared landscapes of js/optim.js:
//   opt-step        gradient descent on a bowl: the step size against the curvature, 2 / lambda_max is the ceiling
//   opt-race        plain GD, momentum and Adam from one start on Rosenbrock's valley
//   opt-newton      Newton's method: the local quadratic model from the Hessian, and a jump to its minimum
//   opt-linesearch  backtracking (Armijo) line search: phi(t) along the downhill direction, trials t = 1, 1/2, ...
// Every number on screen comes from running the method here; nothing is typed in.
import { demo, view2D, plot, slider, segmented, button, stat, css, fmt, fmtInt } from '../core.js';
import { FUNCS, frame, grid, levels, heat, contours, path, arrow, dot } from '../optim.js';

/* ---- small shared helpers ---- */

// eigen-decomposition of a symmetric 2 x 2 matrix [[a, b], [b, c]]: values (small first) and the unit vector of the first
function eig2([[a, b], [, c]]) {
  const m = (a + c) / 2, r = Math.hypot((a - c) / 2, b), l1 = m - r, l2 = m + r;
  let v = Math.abs(b) > 1e-12 ? [b, l1 - a] : (a <= c ? [1, 0] : [0, 1]);
  const n = Math.hypot(v[0], v[1]); v = [v[0] / n, v[1] / n];
  return { l1, l2, v1: v, v2: [-v[1], v[0]] };
}

// heat map and contour lines of fn, sampled again only when the view size changes
function landscape(fn, { log = false, n = 10, alpha = 0.5 } = {}) {
  let key = '', g, lv;
  return (ctx, fr, w, h) => {
    const k = `${w}x${h}`;
    if (k !== key) { key = k; g = grid(fn.f, fr, 70); lv = levels(g.lo, g.hi, n, { log }); }
    heat(ctx, g, fr, lv, { alpha });
    contours(ctx, g, fr, lv);
  };
}

const inside = (fr, [x, y]) => x >= fr.view[0][0] && x <= fr.view[0][1] && y >= fr.view[1][0] && y <= fr.view[1][1];
// where the segment a -> b leaves the visible box (a is inside)
function exitPoint(fr, a, b) {
  const [[x0, x1], [y0, y1]] = fr.view, dx = b[0] - a[0], dy = b[1] - a[1];
  let t = 1;
  if (dx > 0) t = Math.min(t, (x1 - a[0]) / dx); if (dx < 0) t = Math.min(t, (x0 - a[0]) / dx);
  if (dy > 0) t = Math.min(t, (y1 - a[1]) / dy); if (dy < 0) t = Math.min(t, (y0 - a[1]) / dy);
  return [a[0] + t * dx, a[1] + t * dy];
}
// the visible head of a path: points up to the first one outside the box, and where it leaves
function visible(fr, pts) {
  const out = [];
  for (const p of pts) {
    if (!inside(fr, p)) return { pts: out, exit: out.length ? exitPoint(fr, out[out.length - 1], p) : null };
    out.push(p);
  }
  return { pts: out, exit: null };
}
// the part of segment a -> b inside the visible box (Liang-Barsky), or null
function clipSeg(fr, a, b) {
  const [[x0, x1], [y0, y1]] = fr.view, dx = b[0] - a[0], dy = b[1] - a[1];
  let t0 = 0, t1 = 1;
  for (const [q, r] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
    if (q === 0) { if (r < 0) return null; continue; }
    const t = r / q;
    if (q < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]];
}
// a polyline cut to the visible box segment by segment, so a path may leave the view and come back
function clipPath(ctx, fr, pts, { color, width = 2, dots = 0, dash = [] }) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  let pen = null;
  for (let i = 1; i < pts.length; i++) {
    const sg = clipSeg(fr, pts[i - 1], pts[i]);
    if (!sg) { pen = null; continue; }
    const [a, b] = sg;
    if (!pen || pen[0] !== a[0] || pen[1] !== a[1]) ctx.moveTo(fr.X(a[0]), fr.Y(a[1]));
    ctx.lineTo(fr.X(b[0]), fr.Y(b[1])); pen = b;
  }
  ctx.stroke();
  if (dots) { ctx.fillStyle = color; for (const q of pts) if (inside(fr, q)) { ctx.beginPath(); ctx.arc(fr.X(q[0]), fr.Y(q[1]), dots, 0, Math.PI * 2); ctx.fill(); } }
  ctx.restore();
}
const clampBox = (box, [x, y]) => [Math.max(box[0][0], Math.min(box[0][1], x)), Math.max(box[1][0], Math.min(box[1][1], y))];

// f values span many decades here: plain digits in the middle, powers of ten at both ends
function fmtF(v) {
  if (!Number.isFinite(v)) return '∞';
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a < 1e-3 || a >= 1e5) { const [m, e] = v.toExponential(1).split('e'); return `${m}e${+e}`.replace('-', '−'); }
  return fmt(v, a < 1 ? 4 : a < 100 ? 3 : 1);
}

const steps = (n) => `${fmtInt(n)} step${n === 1 ? '' : 's'}`;
const font = (px, weight = 400) => `${weight} ${px}px ${getComputedStyle(document.body).fontFamily}`;
function label(ctx, text, x, y, { color = css('--color-ink'), align = 'left', base = 'middle', size = 12, weight = 400 } = {}) {
  ctx.save(); ctx.font = font(size, weight); ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(text, x, y); ctx.restore();
}
// a key in the top-right corner of a view: [{text, color, dash}]
function key(ctx, w, items, top = 40) {
  ctx.save(); ctx.font = font(12);
  const wid = Math.max(...items.map((it) => ctx.measureText(it.text).width)) + 30;
  ctx.fillStyle = css('--color-paper', 0.82); ctx.fillRect(w - wid - 18, top - 8, wid + 10, items.length * 18 + 6);
  items.forEach((it, i) => {
    const y = top + 4 + i * 18;
    ctx.strokeStyle = it.color; ctx.lineWidth = 3; ctx.setLineDash(it.dash || []);
    ctx.beginPath(); ctx.moveTo(w - wid - 12, y); ctx.lineTo(w - wid + 6, y); ctx.stroke();
    ctx.fillStyle = css('--color-ink'); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(it.text, w - wid + 12, y);
  });
  ctx.restore();
}
// the known minimum as a small cross
function cross(ctx, fr, [x, y], r = 6) {
  ctx.save(); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(fr.X(x) - r, fr.Y(y) - r); ctx.lineTo(fr.X(x) + r, fr.Y(y) + r);
  ctx.moveTo(fr.X(x) - r, fr.Y(y) + r); ctx.lineTo(fr.X(x) + r, fr.Y(y) - r); ctx.stroke(); ctx.restore();
}
// press anywhere on the map to move the start, drag to keep moving it; box() is the current function's box
function dragStart(view, getFrame, box, onMove) {
  view.onPointer(({ x, y, type, down }) => {
    if (type !== 'down' && !(type === 'move' && down)) return;
    const fr = getFrame();
    if (type === 'down' && y < 28) return;   // the label row
    onMove(clampBox(box(), [fr.ix(x), fr.iy(y)]));
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'crosshair';
}
// a frame-by-frame player: tick() returns true while there is more to show
function player(tick) {
  let raf = 0;
  const loop = () => { raf = tick() ? requestAnimationFrame(loop) : 0; };
  return { play() { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); }, stop() { cancelAnimationFrame(raf); raf = 0; }, get on() { return raf !== 0; } };
}

/* ---- 4.4 step size on a bowl ---- */
demo('opt-step', ({ views, controls, readouts }) => {
  const fn = FUNCS.bowl(5), lmax = eig2(fn.hess()).l2;   // the larger curvature, from the Hessian
  const SHOW = 60, CAP = 10000, TOL = 1e-6;
  let start = [-2.4, -0.9], ratio = 10 ** -0.1, eta = (ratio * 2) / lmax, pts = [], shown = 0;
  const draw = landscape(fn, { n: 9 });
  const fr = () => { const { width, height } = view.size(); return frame(width, height, fn.box); };

  // the first SHOW steps, for the picture; stops once far outside the box
  function path60() {
    const out = [start]; let [x, y] = start;
    for (let k = 0; k < SHOW; k++) { const [gx, gy] = fn.grad(x, y); x -= eta * gx; y -= eta * gy; out.push([x, y]); if (Math.hypot(x, y) > 1e3) break; }
    return out;
  }
  // steps until f < TOL, run for real (no shortcut through the eigenvalues)
  function converge() {
    let [x, y] = start; const f0 = fn.f(x, y);
    if (f0 < TOL) return 0;
    for (let k = 1; k <= CAP; k++) {
      const [gx, gy] = fn.grad(x, y); x -= eta * gx; y -= eta * gy;
      const f = fn.f(x, y);
      if (f < TOL) return k;
      if (!Number.isFinite(f) || f > 1e6 * Math.max(1, f0)) return -1;
    }
    return Infinity;
  }
  const sSteps = stat(readouts, { label: 'Steps to f < 10⁻⁶', hot: true });
  const sF = stat(readouts, { label: 'f at the last dot' });
  const sEl = stat(readouts, { label: 'η·λmax (diverges above 2)' });
  function readout() {
    const k = converge();
    if (k === Infinity) sSteps.set(`over ${fmtInt(CAP)}`, '  (cap)'); else sSteps.set(k < 0 ? 'diverges' : fmtInt(k));
    const p = pts[shown];
    sF.set(fmtF(fn.f(p[0], p[1])), `  after ${steps(shown)}`);
    sEl.set(fmt(eta * lmax, 3), eta * lmax > 2 + 1e-9 ? '  above 2' : '  at most 2');   // the tolerance: the ceiling stop itself reads 2.000
  }
  function update(all = true) { pts = path60(); shown = all ? pts.length - 1 : 0; readout(); view.redraw(); }

  const view = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h, fn.box);
    draw(ctx, f, w, h);
    cross(ctx, f, fn.min[0]);
    const { pts: vis, exit } = visible(f, pts.slice(0, shown + 1));
    path(ctx, f, vis, { color: css('--color-ink'), width: 2, dots: 3 });
    if (exit) {   // the step that leaves the view: an arrow to the edge
      const a = vis[vis.length - 1];
      arrow(ctx, f.X(a[0]), f.Y(a[1]), f.X(exit[0]), f.Y(exit[1]), { color: css('--color-error'), width: 2.5 });
      // inside the exit point, kept clear of the view's label row and the bottom edge
      const ly = Math.max(f.Y(f.view[1][1]) + 24, Math.min(f.Y(f.view[1][0]) - 16, f.Y(exit[1]) + (exit[1] > 0 ? 24 : -24)));
      const lx = Math.max(16, Math.min(w - 16, f.X(exit[0]) + (exit[0] > 0 ? -16 : 16)));
      label(ctx, 'leaves the view', lx, ly, { color: css('--color-error'), align: exit[0] > 0 ? 'right' : 'left', weight: 600 });
    }
    if (vis.length > 1) dot(ctx, f, ...vis[vis.length - 1], { r: 5, color: css('--color-ink') });
    dot(ctx, f, ...start, { r: 7 });
  }, { label: `Bowl, curvatures ${fmt(eig2(fn.hess()).l1, 0)} and ${fmt(lmax, 0)} · drag the start · one dot per step` });
  dragStart(view, fr, () => fn.box, (p) => { anim.stop(); start = p; update(); });

  let last = 0;
  const anim = player(() => {
    const now = performance.now();
    if (now - last > 90) {
      last = now; shown++; readout(); view.redraw();
      const p = pts[shown];
      if (shown >= pts.length - 1 || !inside(fr(), p)) return false;
    }
    return true;
  });
  // the slider holds log10 of eta / (2 / lambda_max); 0, the ceiling itself, is one of its stops
  slider(controls, {
    label: 'Step size η', min: -1.7, max: 0.1, step: 0.005, value: -0.1,
    format: (e) => `${fmt((10 ** e * 2) / lmax, 3)}  (${fmt(10 ** e, 2)} × 2/λmax)`,
    onInput: (e) => { anim.stop(); ratio = 10 ** e; eta = (ratio * 2) / lmax; update(); },
  });
  button(controls, { label: 'Play', primary: true, onClick: () => { update(false); last = 0; anim.play(); } });
  button(controls, { label: 'Reset', onClick: () => { anim.stop(); update(false); } });
  update();
});

/* ---- 4.5 GD, momentum and Adam on Rosenbrock ---- */
const RACE = [
  { name: 'Plain GD', token: '--color-ink', make: () => { const lr = 1e-3; return (p, g) => [p[0] - lr * g[0], p[1] - lr * g[1]]; } },
  { name: 'Momentum', token: '--heat-4', make: () => { const lr = 1e-3, beta = 0.9; let v = [0, 0]; return (p, g) => { v = [beta * v[0] - lr * g[0], beta * v[1] - lr * g[1]]; return [p[0] + v[0], p[1] + v[1]]; }; } },
  { name: 'Adam', token: '--color-success', make: () => {
    const lr = 0.05, b1 = 0.9, b2 = 0.999, eps = 1e-8; let m = [0, 0], s = [0, 0], k = 0;
    return (p, g) => {
      k++; m = m.map((v, i) => b1 * v + (1 - b1) * g[i]); s = s.map((v, i) => b2 * v + (1 - b2) * g[i] * g[i]);
      return p.map((v, i) => v - (lr * (m[i] / (1 - b1 ** k))) / (Math.sqrt(s[i] / (1 - b2 ** k)) + eps));
    };
  } },
];
demo('opt-race', ({ views, controls, readouts }) => {
  // GD and momentum share one learning rate, so momentum's memory is the only difference; the cap lets plain GD finish
  const fn = FUNCS.rosenbrock(), CAP = 20000, TOL = 1e-3;
  let start = [-1.2, 1], runs = [], shown = CAP, longest = CAP;
  const draw = landscape(fn, { log: true, n: 12 });
  const fr = () => { const { width, height } = view.size(); return frame(width, height, fn.box); };
  const stats = RACE.map((o, i) => stat(readouts, { label: `${o.name}: steps to f < 0.001`, hot: i === 0 }));

  // run each method until f < TOL or CAP steps; the path stops where it arrives
  function race() {
    runs = RACE.map((o) => {
      const step = o.make(), pts = [start]; let p = start, hit = Infinity;
      for (let k = 1; k <= CAP; k++) {
        p = step(p, fn.grad(p[0], p[1])); pts.push(p);
        if (!Number.isFinite(p[0]) || Math.abs(p[0]) > 1e3) { hit = -1; break; }
        if (fn.f(p[0], p[1]) < TOL) { hit = k; break; }
      }
      return { pts, hit };
    });
    runs.forEach((r, i) => { if (r.hit === Infinity) stats[i].set(`over ${fmtInt(CAP)}`, '  (cap)'); else stats[i].set(r.hit < 0 ? 'diverges' : fmtInt(r.hit)); });
    longest = Math.max(...runs.map((r) => r.pts.length - 1));
  }

  const view = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h, fn.box);
    draw(ctx, f, w, h);
    cross(ctx, f, fn.min[0]);
    // widest first, so a path that runs on top of another still shows both
    [2, 1, 0].forEach((i) => {
      const pts = runs[i].pts.slice(0, shown + 1), end = pts[pts.length - 1];
      clipPath(ctx, f, pts, { color: css(RACE[i].token), width: [2, 3.5, 6][i] });
      if (pts.length > 1 && inside(f, end)) dot(ctx, f, ...end, { r: [4.5, 5.5, 6.5][i], color: css(RACE[i].token) });
    });
    dot(ctx, f, ...start, { r: 7, color: css('--color-ink') });
    key(ctx, w, RACE.map((o) => ({ text: o.name, color: css(o.token) })));
    label(ctx, `step ${fmtInt(Math.min(shown, longest))}`, w - 14, h - 14, { align: 'right', base: 'bottom', color: css('--color-muted') });
  }, { label: 'Rosenbrock valley, minimum at (1, 1) · drag the start' });
  dragStart(view, fr, () => fn.box, (p) => { anim.stop(); start = p; race(); shown = longest; view.redraw(); });

  // fast-forward: one step a frame at first, then faster, so the early moves stay visible
  const anim = player(() => { shown = Math.min(longest, shown + 1 + Math.floor(shown / 30)); view.redraw(); return shown < longest; });
  button(controls, { label: 'Play', primary: true, onClick: () => { shown = 0; anim.play(); } });
  button(controls, { label: 'Reset', onClick: () => { anim.stop(); shown = 0; view.redraw(); } });
  race();
});

/* ---- Newton and backtracking: shared step rules ---- */
const ARMIJO_C = 0.3;
// backtracking from t = 1: halve until f(x - t g) <= f(x) - c t |g|^2. Returns every trial and the accepted one.
function backtrack(fn, p, maxTrials = 60) {
  const f0 = fn.f(p[0], p[1]), g = fn.grad(p[0], p[1]), g2 = g[0] * g[0] + g[1] * g[1], trials = [];
  let t = 1;
  for (let i = 0; i < maxTrials; i++, t /= 2) {
    const q = [p[0] - t * g[0], p[1] - t * g[1]], fq = fn.f(q[0], q[1]), bound = f0 - ARMIJO_C * t * g2;
    const ok = fq <= bound;
    trials.push({ t, q, f: fq, bound, ok });
    if (ok) break;
  }
  return { f0, g, g2, trials, acc: trials[trials.length - 1] };
}
// one Newton step; if the Hessian is not positive definite the model has no minimum: take a backtracking step instead
function newton(fn, p) {
  const H = fn.hess(p[0], p[1]), [[a, b], [, c]] = H, det = a * c - b * b, g = fn.grad(p[0], p[1]);
  if (a > 0 && det > 0) {
    const d = [-(c * g[0] - b * g[1]) / det, -(-b * g[0] + a * g[1]) / det];
    return { pd: true, H, g, next: [p[0] + d[0], p[1] + d[1]] };
  }
  return { pd: false, H, g, next: backtrack(fn, p).acc.q };
}

/* ---- 4.8 Newton's method ---- */
demo('opt-newton', ({ views, controls, readouts }) => {
  const FN = { Bowl: FUNCS.bowl(5), Rosenbrock: FUNCS.rosenbrock() };
  const START = { Bowl: [-2.4, 1.3], Rosenbrock: [-1, 0.9] };   // from here every Newton iterate stays on the map
  const TOL = 1e-8, NCAP = 100, GCAP = 20000;
  const draws = { Bowl: landscape(FN.Bowl, { n: 9 }), Rosenbrock: landscape(FN.Rosenbrock, { log: true, n: 12 }) };
  let which = 'Bowl', fn = FN[which], start = START[which], pts = [start], gd = [];
  const fr = () => { const { width, height } = view.size(); return frame(width, height, fn.box); };

  const sN = stat(readouts, { label: 'Newton steps to f < 10⁻⁸', hot: true });
  const sG = stat(readouts, { label: 'GD steps (line search)' });
  const sH = stat(readouts, { label: 'Hessian here' });
  const sF = stat(readouts, { label: 'f now' });

  // both counts by running each method from the start
  function counts() {
    let p = start, n = 0, fall = 0;   // fall: steps where the model had no minimum and a gradient step stood in
    while (fn.f(p[0], p[1]) >= TOL && n < NCAP) { const m = newton(fn, p); p = m.next; n++; if (!m.pd) fall++; }
    if (fn.f(p[0], p[1]) < TOL) sN.set(fmtInt(n), fall ? `  incl. ${fall} gradient` : ''); else sN.set(`over ${NCAP}`, '  (cap)');
    gd = [start]; p = start; let k = 0;
    while (fn.f(p[0], p[1]) >= TOL && k < GCAP) { p = backtrack(fn, p).acc.q; gd.push(p); k++; }
    if (fn.f(p[0], p[1]) < TOL) sG.set(fmtInt(k)); else sG.set(`over ${fmtInt(GCAP)}`, '  (cap)');
  }
  function here() {
    const p = pts[pts.length - 1], { l1, l2 } = eig2(fn.hess(p[0], p[1]));
    sH.set(l1 > 0 ? 'positive definite' : l2 < 0 ? 'negative definite' : 'indefinite');
    sF.set(fmtF(fn.f(p[0], p[1])), `  after ${steps(pts.length - 1)}`);
  }
  function restart() { pts = [start]; counts(); here(); view.redraw(); }

  const view = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h, fn.box);
    draws[which](ctx, f, w, h);
    cross(ctx, f, fn.min[0]);
    clipPath(ctx, f, gd, { color: css('--color-ink', 0.55), width: 1.5, dash: [4, 3] });
    const p = pts[pts.length - 1], m = newton(fn, p);
    if (m.pd && fn.f(p[0], p[1]) > 1e-14) {
      // the model q(x) = f + g.d + d'Hd/2 has its minimum at m.next; its contour through p is (x - c)'H(x - c) = g'H^-1 g
      const c = m.next, r2 = (p[0] - c[0]) * m.g[0] + (p[1] - c[1]) * m.g[1], { l1, l2, v1, v2 } = eig2(m.H);
      ctx.save(); ctx.strokeStyle = css('--heat-4'); ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
      for (const s of [1, 0.5]) {
        const r = Math.sqrt(Math.max(0, r2)) * s, N = 160;
        let prev = null; ctx.beginPath();
        for (let i = 0; i <= N; i++) {
          const th = (2 * Math.PI * i) / N, a1 = (r * Math.cos(th)) / Math.sqrt(l1), a2 = (r * Math.sin(th)) / Math.sqrt(l2);
          const q = [c[0] + a1 * v1[0] + a2 * v2[0], c[1] + a1 * v1[1] + a2 * v2[1]];
          if (inside(f, q)) { if (prev) ctx.lineTo(f.X(q[0]), f.Y(q[1])); else ctx.moveTo(f.X(q[0]), f.Y(q[1])); prev = q; } else prev = null;
        }
        ctx.stroke();
      }
      ctx.restore();
      const sg = clipSeg(f, p, c);
      if (sg) arrow(ctx, f.X(sg[0][0]), f.Y(sg[0][1]), f.X(sg[1][0]), f.Y(sg[1][1]), { color: css('--heat-4'), width: 2.5 });
      if (inside(f, c)) cross(ctx, f, c, 5);
    } else if (!m.pd) {
      label(ctx, 'Hessian not positive definite: the model has no minimum, so Step takes a gradient step', 16, h - 16, { color: css('--color-error'), base: 'bottom', weight: 600 });
    }
    clipPath(ctx, f, pts, { color: css('--color-ink'), width: 2.5, dots: 3 });
    dot(ctx, f, ...start, { r: 7 });
    if (pts.length > 1 && inside(f, p)) dot(ctx, f, ...p, { r: 5, color: css('--color-ink') });
    else if (!inside(f, p)) { label(ctx, 'current point is off the map', 16, h - 16, { color: css('--color-error'), base: 'bottom', weight: 600 }); }
    key(ctx, w, [{ text: 'Newton', color: css('--color-ink') }, { text: 'local model (Hessian)', color: css('--heat-4'), dash: [7, 5] }, { text: 'GD with line search', color: css('--color-ink', 0.55), dash: [4, 3] }]);
  }, { label: 'Drag the start · Step jumps to the dashed model’s minimum' });
  dragStart(view, fr, () => fn.box, (p) => { start = p; restart(); });

  segmented(controls, { label: 'Function', options: ['Bowl', 'Rosenbrock'], value: which, onChange: (v) => { which = v; fn = FN[v]; start = START[v]; restart(); } });
  button(controls, { label: 'Step', primary: true, onClick: () => { const p = pts[pts.length - 1]; if (fn.f(p[0], p[1]) > 0 && pts.length < 200) { pts.push(newton(fn, p).next); here(); view.redraw(); } } });
  button(controls, { label: 'Reset', onClick: () => { pts = [start]; here(); view.redraw(); } });
  restart();
});

/* ---- 4.9 backtracking line search ---- */
demo('opt-linesearch', ({ views, controls, readouts }) => {
  const FN = { Bowl: FUNCS.bowl(5), Rosenbrock: FUNCS.rosenbrock() };
  const START = { Bowl: [-2.4, 1.3], Rosenbrock: [-1.2, 1] };
  const draws = { Bowl: landscape(FN.Bowl, { n: 9 }), Rosenbrock: landscape(FN.Rosenbrock, { log: true, n: 12 }) };
  let which = 'Bowl', fn = FN[which], start = START[which], pts = [start], ls = null;
  const fr = () => { const { width, height } = map.size(); return frame(width, height, fn.box, { top: 30 }); };

  const sT = stat(readouts, { label: 'Trials this step' });
  const sA = stat(readouts, { label: 'Accepted t' });
  const sD = stat(readouts, { label: 'f decrease' });
  const sC = stat(readouts, { label: 'Armijo: f(new) ≤ f − c·t·|∇f|²', hot: true });
  const frac = (t) => (t === 1 ? '1' : `1/${fmtInt(1 / t)}`);

  function search() {
    const p = pts[pts.length - 1];
    ls = backtrack(fn, p);
    const a = ls.acc;
    if (ls.g2 < 1e-20) { sT.set('0'); sA.set('–'); sD.set('0', '  at the minimum'); sC.set('–'); return; }
    sT.set(fmtInt(ls.trials.length), ls.trials.length > 1 ? `  (${ls.trials.length - 1} rejected)` : '');
    sA.set(frac(a.t), `  = ${fmt(a.t, a.t < 0.01 ? 5 : 3)}`);
    sD.set(fmtF(ls.f0 - a.f));
    sC.set(`${fmtF(a.f)} ≤ ${fmtF(a.bound)}`, a.ok ? '  holds' : '  fails');
  }
  function redraw() { search(); map.redraw(); line.redraw(); }

  const map = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h, fn.box, { top: 30 });
    draws[which](ctx, f, w, h);
    cross(ctx, f, fn.min[0]);
    clipPath(ctx, f, pts, { color: css('--color-ink'), width: 2.5, dots: 3 });
    const p = pts[pts.length - 1];
    if (ls && ls.g2 > 1e-20) {
      // the search line and the trial points on it
      const far = visible(f, [p, ls.trials[0].q]);
      const end = far.exit || ls.trials[0].q;
      ctx.save(); ctx.strokeStyle = css('--color-ink', 0.5); ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(f.X(p[0]), f.Y(p[1])); ctx.lineTo(f.X(end[0]), f.Y(end[1])); ctx.stroke(); ctx.restore();
      for (const tr of ls.trials) if (inside(f, tr.q)) dot(ctx, f, ...tr.q, tr.ok ? { r: 6, color: css('--heat-4') } : { r: 4, color: css('--color-muted', 0.6), ring: false });
    }
    dot(ctx, f, ...start, { r: 7, color: css('--color-ink') });
    if (pts.length > 1) dot(ctx, f, ...p, { r: 5, color: css('--color-ink') });
  }, { label: 'Path · dashed: downhill line · drag the start' });
  dragStart(map, fr, () => fn.box, (p) => { start = p; pts = [start]; redraw(); });

  const line = view2D(views[1], (ctx, w, h) => {
    if (!ls || ls.g2 < 1e-20) { label(ctx, 'At the minimum: nothing to search', w / 2, h / 2, { align: 'center', color: css('--color-muted') }); return; }
    const { f0, g, g2, trials, acc } = ls, p = pts[pts.length - 1];
    // t range: the accepted trial and up to three rejected ones before it
    const T = Math.min(1, acc.t * 8), phi = (t) => fn.f(p[0] - t * g[0], p[1] - t * g[1]), N = 160;
    const curve = Array.from({ length: N + 1 }, (_, i) => [(T * i) / N, phi((T * i) / N)]);
    const inRange = trials.filter((tr) => tr.t <= T * 1.0001);
    const lo = Math.min(...curve.map((q) => q[1]), f0 - ARMIJO_C * 2 * acc.t * g2), hiWant = Math.max(f0, ...inRange.map((tr) => tr.f));
    const hi = Math.min(hiWant, f0 + 1.5 * (f0 - lo)), span = hi - lo || 1;
    // four y ticks on round numbers (1, 2, 2.5 or 5 times a power of ten) that cover [lo, hi] with a little room
    const a0 = lo - 0.04 * span, a1 = hi + 0.1 * span, mag = 10 ** Math.floor(Math.log10((a1 - a0) / 4));
    const tick = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((d) => Math.floor(a0 / d) * d + 4 * d >= a1) ?? 10 * mag;
    const y = [Math.floor(a0 / tick) * tick, Math.floor(a0 / tick) * tick + 4 * tick];
    const yd = Math.max(0, Math.min(6, -Math.floor(Math.log10(tick) + 1e-9) + (tick / mag === 2.5 ? 1 : 0)));
    const pl = plot(ctx, w, h, { x: [0, T], y, xLabel: 't', xTicks: 8, yTicks: 4, pad: { l: 58, r: 30, t: 92, b: 40 },
      // T is a power of two: label only T/8, T/4, T/2 and T (the trial points) as fractions
      xFormat: (v) => { const i = Math.round((v / T) * 8); return i === 0 ? '0' : [1, 2, 4, 8].includes(i) ? frac(v) : ''; }, yFormat: (v) => fmt(v, yd) });
    // keep lines inside the plot box: split them where they leave it
    const clipLine = (pts2, opts) => {
      let seg = [];
      for (const q of pts2) { if (q[1] >= y[0] && q[1] <= y[1]) seg.push(q); else { if (seg.length > 1) pl.line(seg, opts); seg = []; } }
      if (seg.length > 1) pl.line(seg, opts);
    };
    clipLine([[0, f0], [T, f0]], { color: css('--color-ink', 0.3), width: 1, dash: [2, 4] });
    clipLine(Array.from({ length: 41 }, (_, i) => { const t = (T * i) / 40; return [t, f0 - ARMIJO_C * t * g2]; }), { color: css('--heat-4'), width: 2, dash: [7, 5] });
    clipLine(curve, { color: css('--color-ink'), width: 2.5 });
    for (const tr of inRange) {
      const yy = Math.min(tr.f, y[1]), off = tr.f > y[1];
      if (tr.ok) pl.dots([[tr.t, yy]], { color: css('--heat-4'), r: 7 });
      else pl.dots([[tr.t, yy]], { color: css('--color-muted', 0.55), r: 5, ring: false });
      pl.text(`t = ${frac(tr.t)}${off ? ' ↑' : ''}`, tr.t, yy, tr.ok ? { dy: 28, align: 'center', color: css('--color-ink') }
        : off ? { dy: 16, dx: -8, align: 'right', color: css('--color-muted') } : { dx: 10, dy: 2, align: 'left', color: css('--color-muted') });
    }
    // a key in one row under the view label, and a note for trials off to the right
    ctx.save(); ctx.font = font(12); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    let kx = 16;
    for (const it of [{ text: 'φ(t) = f(x − t∇f)', color: css('--color-ink'), dash: [] }, { text: `Armijo line f − c·t·|∇f|², c = ${ARMIJO_C}`, color: css('--heat-4'), dash: [7, 5] }]) {
      ctx.strokeStyle = it.color; ctx.lineWidth = 2.5; ctx.setLineDash(it.dash);
      ctx.beginPath(); ctx.moveTo(kx, 46); ctx.lineTo(kx + 20, 46); ctx.stroke();
      ctx.fillStyle = css('--color-ink'); ctx.fillText(it.text, kx + 26, 46);
      kx += 26 + ctx.measureText(it.text).width + 22;
    }
    ctx.restore();
    const more = trials.length - inRange.length;
    if (more > 0) label(ctx, `+ ${more} larger t rejected, off to the right`, 16, 68, { color: css('--color-muted') });
  }, { label: 'Along the downhill line: trials t = 1, 1/2, 1/4, …' });

  segmented(controls, { label: 'Function', options: ['Bowl', 'Rosenbrock'], value: which, onChange: (v) => { which = v; fn = FN[v]; start = START[v]; pts = [start]; redraw(); } });
  button(controls, { label: 'Step', primary: true, onClick: () => { if (ls && ls.g2 > 1e-20 && pts.length < 500) { pts.push(ls.acc.q); redraw(); } } });
  button(controls, { label: 'Reset', onClick: () => { pts = [start]; redraw(); } });
  redraw();
});
