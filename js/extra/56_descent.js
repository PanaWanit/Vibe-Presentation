// Part 4, descent (src/content/56_descent.py). Six scenes on the shared landscapes of js/optim.js:
//   opt-step        gradient descent on a bowl: the step size against the curvature, 2 / lambda_max is the ceiling
//   opt-race        plain GD, momentum and Adam from one start on Rosenbrock's valley
//   opt-momentum    what momentum keeps: a velocity; push + carried velocity = move, across cancels, along adds up
//   opt-adam        what Adam keeps: a mean of gradients (direction) and of squared gradients (scale), per axis
//   opt-linesearch  backtracking line search: the downhill line, f along it, trials t = 1, 1/2, ... until f drops enough
//   opt-newton      Newton's method: a parabola fitted in 1D and the fitted bowl in 2D, a jump to the bottom of each
// Every number on screen comes from running the method here; nothing is typed in.
import { demo, view2D, plot, slider, segmented, button, stat, css, fmt, fmtInt } from '../core.js';
import { FUNCS, frame, grid, levels, heat, contours, path, arrow, dot, player } from '../optim.js';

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
// stop Play when the presenter leaves the slide mid-run
function stopOffSlide(id, pl) {
  const slide = document.getElementById(id);
  if (slide) new MutationObserver(() => { if (!slide.classList.contains('is-current')) pl.stop(); })
    .observe(slide, { attributes: true, attributeFilter: ['class'] });
}
// Every Play / Step / Reset below is the shared player(): the scene precomputes its whole run, frame k draws step k.
// A drag or a new function recomputes the run and returns to the frame the scene opens at.

/* ---- 4.4 step size on a bowl ---- */
demo('opt-step', ({ views, controls, readouts }) => {
  const fn = FUNCS.bowl(5), lmax = eig2(fn.hess()).l2;   // the larger curvature, from the Hessian
  const SHOW = 60, CAP = 10000, TOL = 1e-6;
  let start = [-2.4, -0.9], ratio = 10 ** -0.1, eta = (ratio * 2) / lmax, pts = [], shown = 0, conv = 0, cutKey = '';
  const draw = landscape(fn, { n: 9 });
  const fr = () => { const { width, height } = view.size(); return frame(width, height, fn.box); };

  // the first SHOW steps, for the picture; stops at the first point outside the view (the exit arrow shows it)
  function path60() {
    const { width, height } = view.size(), f = frame(width, height, fn.box), ok = f.view[0][1] > f.view[0][0];
    const out = [start]; cutKey = `${width}x${height}`;
    let [x, y] = start;
    for (let k = 0; k < SHOW; k++) {
      const [gx, gy] = fn.grad(x, y); x -= eta * gx; y -= eta * gy; out.push([x, y]);
      if (Math.hypot(x, y) > 1e3 || (ok && !inside(f, [x, y]))) break;
    }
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
    const k = conv;
    if (k === Infinity) sSteps.set(`over ${fmtInt(CAP)}`, '  (cap)'); else sSteps.set(k < 0 ? 'diverges' : fmtInt(k));
    const p = pts[shown];
    sF.set(fmtF(fn.f(p[0], p[1])), `  after ${steps(shown)}`);
    sEl.set(fmt(eta * lmax, 3), eta * lmax > 2 + 1e-9 ? '  above 2' : '  at most 2');   // the tolerance: the ceiling stop itself reads 2.000
  }
  // a new eta or start: recompute the run and show all of it (the frame this scene opens at)
  function update() { pl.stop(); conv = converge(); pts = path60(); pl.frames = pts.length - 1; pl.go(pts.length - 1); }
  // the view changed size: cut the run again where it now leaves the view, keeping the current frame (or the end, if it was there)
  function recut() { const end = pl.k >= pl.frames; pts = path60(); pl.frames = pts.length - 1; if (end) pl.go(pl.frames); }

  const view = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h, fn.box);
    if (pts.length && cutKey !== `${w}x${h}`) { cutKey = `${w}x${h}`; queueMicrotask(recut); }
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
  dragStart(view, fr, () => fn.box, (p) => { start = p; update(); });

  // the slider holds log10 of eta / (2 / lambda_max); 0, the ceiling itself, is one of its stops
  slider(controls, {
    label: 'Step size η', min: -1.7, max: 0.1, step: 0.005, value: -0.1,
    format: (e) => `${fmt((10 ** e * 2) / lmax, 3)}  (${fmt(10 ** e, 2)} × 2/λmax)`,
    onInput: (e) => { ratio = 10 ** e; eta = (ratio * 2) / lmax; update(); },
  });
  const pl = player(controls, { label: 'Step', fps: 11, onFrame: (k) => { shown = Math.min(k, pts.length - 1); readout(); view.redraw(); } });
  stopOffSlide('opt-step', pl);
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
  let start = [-1.2, 1], runs = [], shown = CAP, longest = CAP, sched = [0];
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
    // fast-forward schedule, one entry per frame: one step a frame at first, then faster, so the early moves stay visible
    sched = [0];
    while (sched[sched.length - 1] < longest) { const q = sched[sched.length - 1]; sched.push(Math.min(longest, q + 1 + Math.floor(q / 30))); }
  }
  // a new start: run the race again and show all of it (the frame this scene opens at)
  function update() { pl.stop(); race(); pl.frames = sched.length - 1; pl.go(sched.length - 1); }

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
  dragStart(view, fr, () => fn.box, (p) => { start = p; update(); });

  // frame k shows step sched[k]; the step count is drawn on the map
  const pl = player(controls, { label: 'Progress', fps: 60, onFrame: (k) => { shown = sched[Math.min(k, sched.length - 1)]; view.redraw(); } });
  stopOffSlide('opt-race', pl);
  update();
});

/* ---- 4.6 and 4.7: shared pieces ---- */
// an arrow in screen px with an optional dash and a paper halo, so it reads on top of the heat map
function vec(ctx, x1, y1, x2, y2, { color, width = 2.5, dash = [], head = 11 } = {}) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 0.5) return;
  const a = Math.atan2(y2 - y1, x2 - x1), hd = Math.min(head, len * 0.6);
  const ex = x2 - Math.cos(a) * hd * 0.7, ey = y2 - Math.sin(a) * hd * 0.7;
  const shaft = () => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(ex, ey); };
  const tip = () => {
    ctx.beginPath(); ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - hd * Math.cos(a - 0.45), y2 - hd * Math.sin(a - 0.45));
    ctx.lineTo(x2 - hd * Math.cos(a + 0.45), y2 - hd * Math.sin(a + 0.45)); ctx.closePath();
  };
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = css('--color-paper', 0.8); ctx.lineWidth = width + 3; shaft(); ctx.stroke(); tip(); ctx.lineWidth = 3; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); shaft(); ctx.stroke();
  ctx.setLineDash([]); ctx.fillStyle = color; tip(); ctx.fill();
  ctx.restore();
}
const hyp = (d) => Math.hypot(d[0], d[1]);
// a small key of filled squares in a row, right-aligned at x: [{text, color}]
function swatches(ctx, x, y, items) {
  ctx.save(); ctx.font = font(12); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  let cx = x;
  for (const it of [...items].reverse()) {
    const tw = ctx.measureText(it.text).width;
    cx -= tw; ctx.fillStyle = css('--color-ink'); ctx.fillText(it.text, cx, y);
    cx -= 16; ctx.fillStyle = it.color; ctx.fillRect(cx, y - 5, 10, 10);
    cx -= 16;
  }
  ctx.restore();
}
/* ---- 4.6 what momentum keeps: a velocity ---- */
// A long valley: steep across (y), a gentle constant slope along (x) that ends in a small round basin at x = 0.
// The constant slope makes this step's push along the valley the same every step, so the velocity it builds has a
// clean limit, push / (1 - beta). (On a plain quadratic the push shrinks as you go and the ratio never settles.)
const MOM = { eta: 0.078, across: 25, d: 0.5, push: 0.05, start: [-11.5, 0.8], tol: 1e-4, cap: 5000 };
const VALLEY = (() => {
  const { across: b, d } = MOM, g = MOM.push / MOM.eta;   // slope chosen so that eta * slope = the along push
  return {
    box: [[-12.2, 1.6], [-1.1, 1.1]], min: [[0, 0]],
    f: (x, y) => g * (Math.hypot(x, d) - d) + 0.5 * b * y * y,
    grad: (x, y) => [(g * x) / Math.hypot(x, d), b * y],
  };
})();
// heavy ball in the form RACE uses: v <- beta v - eta grad, x <- x + v. One record per step k, taken at x_k.
function heavyBall(fn, beta) {
  const { eta, start, tol, cap } = MOM, st = [];
  let p = start, v = [0, 0], hit = Infinity;
  for (let k = 0; k < cap; k++) {
    const g = fn.grad(p[0], p[1]), push = [-eta * g[0], -eta * g[1]], carry = [beta * v[0], beta * v[1]];
    v = [carry[0] + push[0], carry[1] + push[1]];
    st.push({ p, push, carry, v });
    p = [p[0] + v[0], p[1] + v[1]];
    if (fn.f(p[0], p[1]) < tol) { hit = k + 1; break; }
  }
  return { st, pts: [...st.map((s) => s.p), p], hit };
}

demo('opt-momentum', ({ views, controls, readouts }) => {
  const fn = VALLEY, W = 30, onSlope = (s) => Math.abs(s.p[0]) > 6 * MOM.d;   // the slope is within 1.5 % of constant there
  const gd = heavyBall(fn, 0);
  let beta = 0.9, run = heavyBall(fn, beta), K = 0;   // K: the frame shown, step K of the run (K = run.st.length: arrived)
  const draw = landscape(fn, { log: true, n: 12 });
  const C = { push: css('--color-ink'), carry: css('--channel-b'), move: css('--heat-4'), gd: css('--color-ink', 0.5) };

  const sSteps = stat(readouts, { label: 'Steps to f < 10⁻⁴', hot: true });
  const sAlong = stat(readouts, { label: 'Along: velocity ÷ push' });
  const cur = () => Math.min(K, run.st.length - 1);   // the step whose arrows are drawn
  function readout() {
    const cnt = (n) => (n === Infinity ? `over ${fmtInt(MOM.cap)}` : fmtInt(n));
    sSteps.set(cnt(run.hit), beta === 0 ? '  this is plain GD' : `  plain GD: ${cnt(gd.hit)}`);
    const k = cur();
    let j = k; while (j > 0 && !onSlope(run.st[j])) j--;
    const s = run.st[j];
    sAlong.set(fmt(s.v[0] / s.push[0], 2), `  limit 1/(1−β) = ${fmt(1 / (1 - beta), 2)}${j < k ? ', end of slope' : ''}`);
  }
  const redraw = () => { readout(); map.redraw(); bars.redraw(); };

  const map = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h, fn.box), k = K;
    draw(ctx, f, w, h);
    cross(ctx, f, fn.min[0]);
    const g = gd.pts.slice(0, k + 1), m = run.pts.slice(0, k + 1);
    clipPath(ctx, f, g, { color: C.gd, width: 1.5, dash: [5, 4] });
    if (inside(f, g[g.length - 1])) dot(ctx, f, ...g[g.length - 1], { r: 4, color: C.push });
    clipPath(ctx, f, m, { color: C.move, width: 2.5, dots: 2.5 });
    dot(ctx, f, ...MOM.start, { r: 6, color: C.push });
    if (k < run.st.length) {
      // this step, tip to tail: carried velocity, then this step's push from its tip; their sum is the move
      const s = run.st[k], P = [f.X(s.p[0]), f.Y(s.p[1])];
      const big = Math.max(hyp(s.push), hyp(s.carry), hyp(s.v)) * f.s;
      let mag = 1; for (const c of [1.5, 2, 3, 5, 10, 20, 50]) if (big * c <= 130) mag = c;   // short arrows drawn longer, and said so
      const to = (d, o = [0, 0]) => [o[0] + d[0] * f.s * mag, o[1] - d[1] * f.s * mag];
      const c = to(s.carry, P), pu = to(s.push, c), v = to(s.v, P);
      vec(ctx, P[0], P[1], v[0], v[1], { color: C.move, width: 4 });
      vec(ctx, P[0], P[1], c[0], c[1], { color: C.carry, width: 2.5, dash: [5, 4] });
      vec(ctx, c[0], c[1], pu[0], pu[1], { color: C.push, width: 2.5 });
      dot(ctx, f, ...s.p, { r: 5.5, color: C.move });
      // label beside the triangle, on the side away from the path already walked (the path comes from the left)
      if (mag > 1) {
        const lx = Math.max(P[0], c[0], pu[0], v[0]) + 12, ly = P[1] + (v[1] > P[1] ? -22 : 22);
        label(ctx, `arrows ×${mag}`, lx, ly, { color: css('--color-muted'), weight: 600 });
      }
    } else dot(ctx, f, ...run.pts[run.pts.length - 1], { r: 5.5, color: C.move });
    key(ctx, w, [
      { text: 'push  −η∇f', color: C.push },
      { text: 'carried  βv', color: C.carry, dash: [5, 4] },
      { text: 'move  βv − η∇f', color: C.move },
      { text: 'plain GD, same steps', color: C.gd, dash: [5, 4] },
    ]);
    label(ctx, `step ${fmtInt(k)}`, w - 14, h - 14, { align: 'right', base: 'bottom', color: css('--color-muted') });
  }, { label: `Long valley: steep across, gentle slope along · η = ${fmt(MOM.eta, 3)}` });

  // per step: this step's push and the new velocity, across and along, each row on one fixed scale for the whole run
  const bars = view2D(views[1], (ctx, w, h) => {
    const L = 96, R = 14, T = 34, B = 18, gap = 8, rowH = (h - T - B - gap) / 2;
    const n = cur(), j0 = Math.max(0, n - W + 1), slot = (w - L - R) / W;
    swatches(ctx, w - R, 14, [{ text: 'push', color: C.push }, { text: 'velocity', color: C.move }]);
    [['Across (y)', 1], ['Along (x)', 0]].forEach(([name, i], r) => {
      const top = T + r * (rowH + gap), mid = top + rowH / 2;
      let mx = 1e-12; for (const s of run.st) mx = Math.max(mx, Math.abs(s.push[i]), Math.abs(s.v[i]));
      const sc = (rowH / 2 - 2) / mx;
      ctx.fillStyle = css('--color-ink', 0.05); ctx.fillRect(L, top, w - L - R, rowH);
      ctx.strokeStyle = css('--color-ink', 0.3); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L, mid); ctx.lineTo(w - R, mid); ctx.stroke();
      label(ctx, name, L - 10, mid, { align: 'right', weight: 600 });
      label(ctx, i === 1 ? 'flips sign: velocity stays bounded' : 'same sign: velocity builds up', w - R - 6, top + 4,
        { align: 'right', base: 'top', size: 11, color: css('--color-muted') });
      for (let j = j0; j <= n; j++) {
        const s = run.st[j], x = L + (j - j0) * slot, bw = Math.max(1, slot * 0.36);
        ctx.fillStyle = C.push; ctx.fillRect(x + slot * 0.1, mid, bw, -s.push[i] * sc);
        ctx.fillStyle = C.move; ctx.fillRect(x + slot * 0.1 + bw, mid, bw, -s.v[i] * sc);
      }
    });
    for (let j = j0; j <= n; j++) if (j % 5 === 0) label(ctx, String(j), L + (j - j0 + 0.45) * slot, h - B / 2, { align: 'center', size: 11, color: css('--color-muted') });
  }, { label: 'Each step: push and velocity, across and along' });

  segmented(controls, {
    label: 'Momentum β', options: ['0', '0.5', '0.9'], value: '0.9',
    // a new beta keeps the step shown (clamped to the new run), so the same step compares across beta
    onChange: (v) => { pl.stop(); beta = +v; run = heavyBall(fn, beta); pl.frames = run.st.length; },
  });
  const pl = player(controls, { frames: run.st.length, label: 'Step', fps: 20, onFrame: (k) => { K = k; redraw(); } });
  stopOffSlide('opt-momentum', pl);
  pl.go(13);   // open mid-run: carried velocity and push nearly cancel across, the move points along
});

/* ---- 4.7 what Adam keeps: a mean and a mean square of the gradient, per axis ---- */
// a badly scaled bowl: curvature 1 along x, 100 along y; GD's step is capped by the steep axis (eta < 2 / 100)
const ADAM = { lr: 0.1, b1: 0.9, b2: 0.999, eps: 1e-8, a: 1, b: 100, start: [-3, 1.5], tol: 1e-3, cap: 5000 };
const FLAT = {
  box: [[-3.5, 3.5], [-1.8, 1.8]], min: [[0, 0]],
  f: (x, y) => 0.5 * (ADAM.a * x * x + ADAM.b * y * y),
  grad: (x, y) => [ADAM.a * x, ADAM.b * y],
};
// the same update as RACE's Adam, keeping m-hat, sqrt(v-hat) and the step of every iteration
function adamRun(fn) {
  const { lr, b1, b2, eps, start, tol, cap } = ADAM, st = [];
  let p = start, m = [0, 0], s = [0, 0], hit = Infinity;
  for (let k = 1; k <= cap; k++) {
    const g = fn.grad(p[0], p[1]);
    m = m.map((v, i) => b1 * v + (1 - b1) * g[i]); s = s.map((v, i) => b2 * v + (1 - b2) * g[i] * g[i]);
    const mh = m.map((v) => v / (1 - b1 ** k)), rh = s.map((v) => Math.sqrt(v / (1 - b2 ** k)));
    const step = mh.map((v, i) => (lr * v) / (rh[i] + eps));
    st.push({ p, g, m: mh, r: rh, step });
    p = p.map((v, i) => v - step[i]);
    if (fn.f(p[0], p[1]) < tol) { hit = k; break; }
  }
  return { st, pts: [...st.map((q) => q.p), p], hit };
}
function gdRun(fn, eta) {
  const { start, tol, cap } = ADAM, pts = [start];
  let p = start, hit = Infinity;
  for (let k = 1; k <= cap; k++) {
    const g = fn.grad(p[0], p[1]); p = [p[0] - eta * g[0], p[1] - eta * g[1]]; pts.push(p);
    if (fn.f(p[0], p[1]) < ADAM.tol) { hit = k; break; }
  }
  return { pts, hit };
}
// a short number: three significant digits, no exponent in the range used here
const sig = (v) => { const a = Math.abs(v); return a === 0 ? '0' : fmt(v, a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4); };

demo('opt-adam', ({ views, controls, readouts }) => {
  const fn = FLAT, etaGD = (0.9 * 2) / Math.max(ADAM.a, ADAM.b);   // 0.9 of GD's ceiling 2 / lambda_max
  const adam = adamRun(fn), gd = gdRun(fn, etaGD);
  let K = 0;   // the frame shown: step K of both runs
  const draw = landscape(fn, { log: true, n: 11 });
  const C = { gd: css('--color-ink'), adam: css('--color-success'), g: css('--color-ink'), m: css('--heat-4'), r: css('--channel-b') };

  const sSteps = stat(readouts, { label: 'Adam: steps to f < 0.001', hot: true });
  const sG = stat(readouts, { label: 'This step: |gradient| y ÷ x' });
  const sS = stat(readouts, { label: 'This step: |move| y ÷ x' });
  const cur = () => Math.min(K, adam.st.length - 1);
  const cnt = (n) => (n === Infinity ? `over ${fmtInt(ADAM.cap)}` : fmtInt(n));
  function readout() {
    sSteps.set(cnt(adam.hit), `  GD: ${cnt(gd.hit)}`);
    // the same numbers the bars show: this step's gradient and move, y over x
    const k = cur(), { g, step } = adam.st[k];
    sG.set(fmt(Math.abs(g[1] / g[0]), 1), `  at step ${fmtInt(k)}`);
    sS.set(fmt(Math.abs(step[1] / step[0]), 2), `  Adam η = ${fmt(ADAM.lr, 1)}`);
  }
  const redraw = () => { readout(); map.redraw(); bars.redraw(); };

  const map = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h, fn.box), k = K;
    draw(ctx, f, w, h);
    cross(ctx, f, fn.min[0]);
    const g = gd.pts.slice(0, k + 1), a = adam.pts.slice(0, k + 1);
    clipPath(ctx, f, g, { color: C.gd, width: 2, dots: 2 });
    clipPath(ctx, f, a, { color: C.adam, width: 3, dots: 2.5 });
    dot(ctx, f, ...g[g.length - 1], { r: 5, color: C.gd });
    dot(ctx, f, ...a[a.length - 1], { r: 6, color: C.adam });
    dot(ctx, f, ...ADAM.start, { r: 6, color: C.gd });
    key(ctx, w, [{ text: `Plain GD, η = ${fmt(etaGD, 3)}`, color: C.gd }, { text: `Adam, η = ${fmt(ADAM.lr, 1)}`, color: C.adam }]);
    label(ctx, `step ${fmtInt(k)}`, w - 14, h - 14, { align: 'right', base: 'bottom', color: css('--color-muted') });
  }, { label: `Bowl, curvature ${ADAM.a} along x and ${ADAM.b} along y · GD's η is capped by the steep axis` });

  // what Adam holds at this step, per axis: gradient, mean m, RMS sqrt(v), and the step m / sqrt(v); each group on its own scale
  const bars = view2D(views[1], (ctx, w, h) => {
    const k = cur(), s = adam.st[k], pad = 14, gapG = 18, T = 52;
    const groups = [
      { name: 'gradient g', v: s.g, c: C.g },
      { name: 'mean m', v: s.m, c: C.m },
      { name: 'RMS √v', v: s.r, c: C.r },
      { name: 'move  −η·m / √v', v: s.step.map((q) => -q), c: C.adam },
    ];
    const gw = (w - 2 * pad - gapG * (groups.length - 1)) / groups.length, rowH = Math.max(24, Math.min(64, (h - T - 34) / 2));
    label(ctx, `bias-corrected, at step ${fmtInt(k)}${K > k ? ' (Adam done)' : ''}`, w - pad, 14, { align: 'right', color: css('--color-muted') });
    groups.forEach((gr, gi) => {
      const x0 = pad + gi * (gw + gapG), mx = Math.max(Math.abs(gr.v[0]), Math.abs(gr.v[1]), 1e-12);
      label(ctx, gr.name, x0, T, { weight: 600 });
      const bx = x0 + 18, bwid = gw - 18 - 52, mid = bx + bwid / 2;
      ['x', 'y'].forEach((ax, i) => {
        const y = T + 16 + i * (rowH + 8);
        label(ctx, ax, x0, y + rowH / 2, { color: css('--color-muted') });
        ctx.fillStyle = css('--color-ink', 0.05); ctx.fillRect(bx, y, bwid, rowH);
        ctx.fillStyle = gr.c; ctx.fillRect(mid, y + 3, (gr.v[i] / mx) * (bwid / 2), rowH - 6);
        ctx.strokeStyle = css('--color-ink', 0.35); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(mid, y); ctx.lineTo(mid, y + rowH); ctx.stroke();
        label(ctx, sig(gr.v[i]), x0 + gw, y + rowH / 2, { align: 'right', size: 12 });
      });
    });
  }, { label: 'What Adam keeps, per axis' });

  const pl = player(controls, { frames: Math.max(adam.pts.length, gd.pts.length) - 1, label: 'Step', fps: 30, onFrame: (k) => { K = k; redraw(); } });
  stopOffSlide('opt-adam', pl);
  pl.go(4);   // open a few steps in: the gradient is lopsided, the steps are not
});


/* ---- 4.8 and 4.9: shared step rules and marks ---- */
const ARMIJO_C = 0.3;
// backtracking from t = 1: halve until f(x - t g) <= f(x) - c t |g|^2 (the Armijo rule). Returns every trial and the accepted one.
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
    return { pd: true, H, g, d, next: [p[0] + d[0], p[1] + d[1]] };
  }
  return { pd: false, H, g, next: backtrack(fn, p).acc.q };
}
// t as a fraction: 1, ½, ¼, 1/8, ...
const frac = (t) => (t === 1 ? '1' : t === 0.5 ? '½' : t === 0.25 ? '¼' : `1/${Math.round(1 / t)}`);
// small numbers as 4.3e−4, larger ones as plain digits
const sci = (v) => (v === 0 ? '0' : Math.abs(v) < 0.01 ? v.toExponential(1).replace('-', '−') : fmt(v, Math.abs(v) < 1 ? 3 : 2));
// a key in one row at height y: [{text, color, dash}]
function keyRow(ctx, items, x, y) {
  ctx.save(); ctx.font = font(12); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  for (const it of items) {
    ctx.strokeStyle = it.color; ctx.lineWidth = 2.5; ctx.setLineDash(it.dash || []);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 20, y); ctx.stroke();
    ctx.fillStyle = css('--color-ink'); ctx.fillText(it.text, x + 26, y);
    x += 26 + ctx.measureText(it.text).width + 22;
  }
  ctx.restore();
}
// an X mark in screen px, with a paper-coloured halo so it reads on the heat bands
function xMark(ctx, x, y, { r = 6, color = css('--color-error'), width = 2.5 } = {}) {
  ctx.save(); ctx.lineCap = 'round';
  for (const [c, wd] of [[css('--color-paper'), width + 3], [color, width]]) {
    ctx.strokeStyle = c; ctx.lineWidth = wd;
    ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x - r, y + r); ctx.lineTo(x + r, y - r); ctx.stroke();
  }
  ctx.restore();
}
// text with a paper-coloured halo, readable on the heat bands
function haloLabel(ctx, text, x, y, opts = {}) {
  const { align = 'left', base = 'middle', size = 12, weight = 600, color = css('--color-ink') } = opts;
  ctx.save(); ctx.font = font(size, weight); ctx.textAlign = align; ctx.textBaseline = base; ctx.lineJoin = 'round';
  ctx.strokeStyle = css('--color-paper', 0.9); ctx.lineWidth = 4; ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y); ctx.restore();
}

/* ---- 4.8 backtracking line search ----
   One page: the map shows the downhill line through the current point and where each trial step lands; the slice shows f
   along that line with the needed drop. The player walks the search: frame (K, j) shows the first j trials at point K.
   j = 0 is the bare line, each next frame one more trial (rejected: X in error colour), the last one accepted (success
   colour) with the move drawn; then the next point. After about DETAIL such frames, one frame per point, faster. */
demo('opt-linesearch', ({ views, controls, readouts }) => {
  const FN = { Bowl: FUNCS.bowl(5), Rosenbrock: FUNCS.rosenbrock() };
  // Bowl: from here t = 1 jumps across the valley, t = ½ drops but not enough, t = ¼ wins; all three land on the map
  // Rosenbrock: from the origin t = 1 still lands on the map, and the search takes five trials
  const START = { Bowl: [-2.5, -0.8], Rosenbrock: [0, 0] };
  const DETAIL = 36, CAP = 500;
  const draws = { Bowl: landscape(FN.Bowl, { n: 9 }), Rosenbrock: landscape(FN.Rosenbrock, { log: true, n: 12 }) };
  let which = 'Bowl', fn = FN[which], start = START[which], pts = [start], all = [], frames = [{ K: 0, j: 0 }], K = 0, J = 0, ls = null;
  const fr = () => { const { width, height } = map.size(); return frame(width, height, fn.box, { top: 30 }); };
  const LINE = () => css('--channel-b');   // the downhill line on the map and f along it on the slice: one colour
  const OK = () => css('--color-success'), BAD = () => css('--color-error');

  const sT = stat(readouts, { label: 'Trials this step' });
  const sA = stat(readouts, { label: 'Accepted t', hot: true });
  const sF = stat(readouts, { label: 'f now' });

  // the whole run (the search at each point and the point it accepts), then the player's frames
  function run() {
    pts = [start]; all = [];
    for (;;) {
      const r = backtrack(fn, pts[pts.length - 1]); all.push(r);
      if (r.g2 < 1e-20 || pts.length > CAP) break;
      pts.push(r.acc.q);
    }
    frames = [];
    const last = pts.length - 1;
    // trial by trial for the first points (at least three, then until about DETAIL frames)
    let k = 0;
    while (k < last && (k < 3 || frames.length < DETAIL)) { for (let j = 0; j <= all[k].trials.length; j++) frames.push({ K: k, j }); k++; }
    // then one frame per point, the gap growing slowly (as in the race), so a long run still plays in seconds
    const k0 = k;
    while (k < last) { frames.push({ K: k, j: all[k].trials.length }); k += 1 + Math.floor((k - k0) / 25); }
    frames.push({ K: last, j: all[last].g2 < 1e-20 || last >= CAP ? 0 : all[last].trials.length });
  }
  const done = () => !ls || ls.g2 < 1e-20;
  // the last frame of a run that hit CAP: say so instead of showing one more search
  const capped = () => K === pts.length - 1 && K >= CAP && !done();
  function readout() {
    const n = ls.trials.length, p = pts[K];
    sF.set(fmtF(fn.f(p[0], p[1])), `  after ${steps(K)}`);
    if (done()) { sT.set('0', '  at the minimum'); sA.set('–'); return; }
    if (capped()) { sT.set('–', `  stopped after ${steps(K)}`); sA.set('–'); return; }
    const rej = ls.trials.slice(0, J).filter((tr) => !tr.ok).length;
    sT.set(fmtInt(J), rej ? `  (${rej} rejected)` : '');
    if (J === n) sA.set(frac(ls.acc.t), ls.acc.t === 1 ? '' : `  = ${fmt(ls.acc.t, ls.acc.t < 0.01 ? 5 : 3)}`);
    else sA.set('–', '  still searching');
  }
  function show(k) {
    const fm = frames[Math.min(k, frames.length - 1)];
    K = fm.K; J = fm.j; ls = all[K];
    readout(); map.redraw(); slice.redraw();
  }
  // a new start or function: run again and go back to frame 0 (the bare downhill line at the start)
  function restart() { pl.stop(); run(); pl.frames = frames.length - 1; pl.go(0); }

  const map = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h, fn.box, { top: 30 });
    draws[which](ctx, f, w, h);
    cross(ctx, f, fn.min[0]);
    const p = pts[K];
    clipPath(ctx, f, pts.slice(0, K + 1), { color: css('--color-ink'), width: 2.5, dots: 3 });
    if (!done() && !capped() && inside(f, p)) {
      const g = ls.g, gn = Math.sqrt(ls.g2);
      // the downhill line, from the point to the edge of the map
      const edge = exitPoint(f, p, [p[0] - (1e3 / gn) * g[0], p[1] - (1e3 / gn) * g[1]]);
      ctx.save(); ctx.strokeStyle = LINE(); ctx.setLineDash([7, 5]); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(f.X(p[0]), f.Y(p[1])); ctx.lineTo(f.X(edge[0]), f.Y(edge[1])); ctx.stroke(); ctx.restore();
      if (J === 0) {
        const ux = -g[0] / gn, uy = -g[1] / gn;
        arrow(ctx, f.X(p[0]), f.Y(p[1]), f.X(p[0]) + 60 * ux, f.Y(p[1]) - 60 * uy, { color: css('--color-ink'), width: 3, head: 12 });
        haloLabel(ctx, 'downhill', f.X(p[0]) + 30 * ux + 12 * (uy >= 0 ? 1 : -1), f.Y(p[1]) - 30 * uy - 14, { base: 'bottom' });
      }
      // where each trial so far lands: X if rejected, a filled dot for the accepted one, and the move to it
      let off = 0;
      const few = ls.trials.length <= 6, tried = ls.trials.slice(0, J), boxes = [];
      tried.forEach((tr) => {
        if (!inside(f, tr.q)) { off++; return; }
        if (tr.ok) {
          const sg = clipSeg(f, p, tr.q);
          if (sg) arrow(ctx, f.X(sg[0][0]), f.Y(sg[0][1]), f.X(sg[1][0]), f.Y(sg[1][1]), { color: OK(), width: 3, head: 11 });
          dot(ctx, f, ...tr.q, { r: 7, color: OK() });
        } else xMark(ctx, f.X(tr.q[0]), f.Y(tr.q[1]));
      });
      // labels, newest first, skipping one that would overlap a label already placed; the accepted one goes below its dot
      ctx.save(); ctx.font = font(12, 600);
      [...tried].reverse().forEach((tr) => {
        if (!inside(f, tr.q) || !(few || tr.ok)) return;
        const txt = `t = ${frac(tr.t)}`, tw = ctx.measureText(txt).width, X = f.X(tr.q[0]), Y = f.Y(tr.q[1]);
        const right = X + 11 + tw > w - 6, x0 = right ? X - 11 - tw : X + 11, y0 = tr.ok ? Y + 10 : Y - 23;
        if (boxes.some(([bx, by]) => Math.abs(bx - x0) < tw + 6 && Math.abs(by - y0) < 15)) return;
        boxes.push([x0, y0]);
        haloLabel(ctx, txt, x0, y0, { color: tr.ok ? OK() : BAD(), base: 'top' });
      });
      ctx.restore();
      if (off) haloLabel(ctx, `${off} larger t land${off === 1 ? 's' : ''} off the map`, 16, h - 14, { base: 'bottom', color: BAD(), weight: 400 });
    }
    dot(ctx, f, ...start, { r: 6, color: css('--color-ink') });
    if (K > 0 && inside(f, p)) dot(ctx, f, ...p, { r: 7, color: css('--color-ink') });
    if (capped()) haloLabel(ctx, `Stopped after ${steps(K)}: f still falling, slowly`, 16, h - 14, { base: 'bottom', color: css('--color-error') });
    haloLabel(ctx, `point ${fmtInt(K)} of ${fmtInt(pts.length - 1)}`, w - 14, h - 14, { align: 'right', base: 'bottom', color: css('--color-muted'), weight: 400 });
  }, { label: 'Map · dashed: the downhill line · drag the start' });
  dragStart(map, fr, () => fn.box, (p) => { start = p; restart(); });

  const slice = view2D(views[1], (ctx, w, h) => {
    if (done()) { label(ctx, 'At the minimum: nothing to search', w / 2, h / 2, { align: 'center', color: css('--color-muted') }); return; }
    if (capped()) { label(ctx, `Stopped after ${steps(K)}: each step is tiny here`, w / 2, h / 2, { align: 'center', color: css('--color-muted') }); return; }
    const { f0, g, g2, trials, acc } = ls, p = pts[K];
    // t from 0 to T: the accepted trial and up to three rejected ones before it (fixed for the whole search)
    const T = Math.min(1, acc.t * 8), phi = (t) => fn.f(p[0] - t * g[0], p[1] - t * g[1]), N = 160;
    const curve = Array.from({ length: N + 1 }, (_, i) => [(T * i) / N, phi((T * i) / N)]);
    const inRange = trials.filter((tr) => tr.t <= T * 1.0001);
    const lo = Math.min(...curve.map((q) => q[1]), f0 - ARMIJO_C * 2 * acc.t * g2), hiWant = Math.max(f0, ...inRange.map((tr) => tr.f));
    const hi = Math.min(hiWant, f0 + 1.5 * (f0 - lo)), span = hi - lo || 1;
    // four y ticks on round numbers (1, 2, 2.5 or 5 times a power of ten) that cover [lo, hi] with a little room
    const a0 = lo - 0.04 * span, a1 = hi + 0.12 * span, mag = 10 ** Math.floor(Math.log10((a1 - a0) / 4));
    const tick = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((d) => Math.floor(a0 / d) * d + 4 * d >= a1) ?? 10 * mag;
    // late in a run the ticks differ far below f's own size; then put them on f now plus round offsets and name only f now
    const rel = tick < 1e-3, base = rel ? f0 : 0;
    const y = [base + Math.floor((a0 - base) / tick) * tick, base + Math.floor((a0 - base) / tick) * tick + 4 * tick];
    const yd = Math.max(0, Math.min(6, -Math.floor(Math.log10(tick) + 1e-9) + (tick / mag === 2.5 ? 1 : 0)));
    const P = plot(ctx, w, h, { x: [0, T], y, xLabel: 'how far along the line (t)', xTicks: 8, yTicks: 4, pad: { l: 58, r: 26, t: 108, b: 40 },
      xFormat: (v) => { const i = Math.round((v / T) * 8); return i === 0 ? '0' : [1, 2, 4, 8].includes(i) ? frac(v) : ''; },
      yFormat: (v) => { if (!rel) return fmt(v, yd); return Math.abs(v - f0) < tick / 2 ? 'f now' : ''; } });
    // keep lines inside the plot box: split them where they leave it
    const clipLine = (pp, opts) => {
      let seg = [];
      for (const q of pp) { if (q[1] >= y[0] && q[1] <= y[1]) seg.push(q); else { if (seg.length > 1) P.line(seg, opts); seg = []; } }
      if (seg.length > 1) P.line(seg, opts);
    };
    const need = (t) => f0 - ARMIJO_C * t * g2;
    clipLine(Array.from({ length: 41 }, (_, i) => { const t = (T * i) / 40; return [t, need(t)]; }), { color: css('--heat-4'), width: 2, dash: [7, 5] });
    clipLine(curve, { color: LINE(), width: 3 });
    P.dots([[0, f0]], { color: css('--color-ink'), r: 6 });
    if (!rel) P.text('f now', 0, f0, { dx: 10, dy: -12, color: css('--color-ink') });
    const shownTr = inRange.slice(0, Math.max(0, J - (trials.length - inRange.length)));
    // name the dashed line at the first spot (middle first) in the box whose label clears every trial mark and label
    const boxesTr = inRange.flatMap((tr) => {
      const X = P.sx(tr.t), Y = P.sy(Math.min(tr.f, y[1])), right = tr.t > T * 0.7, lx = X + (right ? -42 : 42);
      return [[X, Y, 18, 18], [lx, tr.f > y[1] ? Y - 15 : Y + (tr.ok ? 18 : -14), 64, 16]];
    });
    const tn = [0.72, 0.6, 0.85, 0.5, 0.4, 0.3, 0.2].map((s) => s * T).find((t) => {
      const cx = P.sx(t), cy = P.sy(need(t)) - 14;
      return need(t) >= y[0] && need(t) <= y[1] && cx + 40 < w && !boxesTr.some(([bx, by, bw, bh]) => Math.abs(bx - cx) < (bw + 76) / 2 && Math.abs(by - cy) < (bh + 16) / 2);
    });
    if (tn !== undefined) haloLabel(ctx, 'needed drop', P.sx(tn), P.sy(need(tn)) - 8, { align: 'center', base: 'bottom', color: css('--heat-4') });
    // the trials so far, the same marks as on the map; a trial above the box sits on its top edge, labelled above it
    for (const tr of shownTr) {
      const yy = Math.min(tr.f, y[1]), up = tr.f > y[1], X = P.sx(tr.t), Y = P.sy(yy);
      if (tr.ok) P.dots([[tr.t, yy]], { color: OK(), r: 7 }); else xMark(ctx, X, Y);
      const right = tr.t > T * 0.7, txt = `t = ${frac(tr.t)}${up ? ' ↑' : ''}`;
      if (up) haloLabel(ctx, txt, X + (right ? 4 : -4), Y - 9, { align: right ? 'right' : 'left', base: 'bottom', color: BAD() });
      else haloLabel(ctx, txt, X + (right ? -12 : 12), Y + (tr.ok ? 18 : -14), { align: right ? 'right' : 'left', color: tr.ok ? OK() : BAD() });
    }
    // what is happening now, in words
    const more = trials.length - inRange.length, tried = trials.slice(0, J), lastTr = tried[tried.length - 1];
    let msg, col = css('--color-ink');
    if (!lastTr) msg = 'First try the full step, t = 1';
    else if (lastTr.ok) { msg = `t = ${frac(lastTr.t)} is under the needed drop: take it`; col = OK(); }
    else {
      const why = lastTr.f >= f0 ? 'f went up' : 'f dropped, but not enough';
      msg = `t = ${frac(lastTr.t)}: ${why}. Halve it`; col = BAD();
    }
    label(ctx, msg, 16, 70, { weight: 600, color: col });
    if (more > 0 && J > 0) label(ctx, `${Math.min(J, more)} larger t off to the right`, 16, 86, { color: css('--color-muted') });
    keyRow(ctx, [{ text: 'f along the line', color: LINE() }, { text: 'needed drop (Armijo)', color: css('--heat-4'), dash: [7, 5] }], 16, 44);
  }, { label: 'f along the dashed line: trials t = 1, ½, ¼, …' });

  segmented(controls, { label: 'Function', options: ['Bowl', 'Rosenbrock'], value: which, onChange: (v) => { which = v; fn = FN[v]; start = START[v]; restart(); } });
  const pl = player(controls, { label: 'Search', fps: 4, onFrame: show });
  stopOffSlide('opt-linesearch', pl);
  restart();
});

/* ---- 4.9 Newton's method ----
   One page, two views on one player (frame k = Newton step k on both). Left, one variable: a lopsided curve, the parabola
   with f's height, slope and curvature at the point, and the jump to its bottom; a table of the distance to x* per step.
   Right, two variables: the fitted bowl (dashed ellipses from the Hessian) at the point and the jump to its centre. */
// 1D: f(x) = e^x − 2x, smooth and lopsided with one minimum; x* is found by bisection on f', not taken from Newton
// drag keeps the start in [-0.4, 2.45]: further left the curve is nearly straight and the first jump leaves the plot
const ONE = { f: (x) => Math.exp(x) - 2 * x, d1: (x) => Math.exp(x) - 2, d2: (x) => Math.exp(x),
  x: [-1.5, 2.5], y: [0, 8], start: 2.3, drag: [-0.4, 2.45], eta: 0.15, tol: 1e-8, cap: 1e5 };
ONE.min = (() => { let a = -5, b = 5; for (let i = 0; i < 200; i++) { const m = (a + b) / 2; if (ONE.d1(m) > 0) b = m; else a = m; } return (a + b) / 2; })();

demo('opt-newton', ({ views, controls, readouts }) => {
  const FN = { Bowl: FUNCS.bowl(5), Rosenbrock: FUNCS.rosenbrock() };
  // Rosenbrock: from here every fitted bowl closes inside the map and every iterate stays on it; the first bowl is
  // straight where the real valley bends, and the second jump goes uphill (labelled on the map)
  const START = { Bowl: [-2.4, 1.3], Rosenbrock: [0.4, -0.3] };
  const TOL = 1e-8, NCAP = 100, GCAP = 20000;
  const draws = { Bowl: landscape(FN.Bowl, { n: 9 }), Rosenbrock: landscape(FN.Rosenbrock, { log: true, n: 12 }) };
  let which = 'Rosenbrock', fn = FN[which], start = START[which], pts = [start], K = 0;   // right: Newton point K
  let x0 = ONE.start, xs = [x0], K1 = 0, plot1 = null;                                  // left: Newton point K1
  const fr = () => { const { width, height } = map.size(); return frame(width, height, fn.box); };

  const sD = stat(readouts, { label: '1D: distance to the bottom', hot: true });
  const s1 = stat(readouts, { label: '1D: steps to within 10⁻⁸' });
  const s2 = stat(readouts, { label: '2D: steps to f < 10⁻⁸' });
  const sF = stat(readouts, { label: '2D: f now' });

  // left: the Newton points from x0 until within tol of x*, and fixed-step gradient descent to the same tolerance
  function run1() {
    xs = [x0];
    let x = x0;
    while (Math.abs(x - ONE.min) >= ONE.tol && xs.length < 60) { x -= ONE.d1(x) / ONE.d2(x); xs.push(x); }
    let y = x0, n = 0;
    while (Math.abs(y - ONE.min) >= ONE.tol && n < ONE.cap) { y -= ONE.eta * ONE.d1(y); n++; }
    s1.set(`${fmtInt(xs.length - 1)} vs ${n < ONE.cap ? fmtInt(n) : `over ${fmtInt(ONE.cap)}`}`, `  Newton vs GD, step ${fmt(ONE.eta, 2)}`);
  }
  // right: Newton from the start, and gradient descent with line search (4.8) to the same f
  function run2() {
    let p = start, n = 0, fall = 0;   // fall: steps where f curved down and a downhill step stood in
    pts = [start];
    while (fn.f(p[0], p[1]) >= TOL && n < NCAP && Number.isFinite(p[0] + p[1])) { const m = newton(fn, p); p = m.next; pts.push(p); n++; if (!m.pd) fall++; }
    const nN = fn.f(p[0], p[1]) < TOL ? fmtInt(n) : `over ${NCAP}`;
    p = start; let k = 0;
    while (fn.f(p[0], p[1]) >= TOL && k < GCAP) { p = backtrack(fn, p).acc.q; k++; }
    const nG = fn.f(p[0], p[1]) < TOL ? fmtInt(k) : `over ${fmtInt(GCAP)}`;
    s2.set(`${nN} vs ${nG}`, `  Newton vs line search${fall ? ` (${fall} downhill)` : ''}`);
  }
  // one player for both views: frame k is step k on each (a view that has arrived stays at its bottom)
  function rewind() { pl.stop(); pl.frames = Math.max(xs.length, pts.length) - 1; pl.go(0); }
  function onFrame(k) {
    K1 = Math.min(k, xs.length - 1); K = Math.min(k, pts.length - 1);
    sD.set(sci(Math.abs(xs[K1] - ONE.min)), `  after ${steps(K1)}`);
    const p = pts[K]; sF.set(fmtF(fn.f(p[0], p[1])), `  after ${steps(K)}`);
    one.redraw(); map.redraw();
  }

  const one = view2D(views[0], (ctx, w, h) => {
    const P = plot(ctx, w, h, { x: ONE.x, y: ONE.y, xLabel: 'x', xTicks: 8, yTicks: 4, pad: { l: 40, r: 20, t: 64, b: 36 }, xFormat: (v) => fmt(v, 1), yFormat: (v) => fmt(v, 0) });
    plot1 = P;
    const inY = (v) => v >= ONE.y[0] && v <= ONE.y[1];
    const sample = (g) => Array.from({ length: 241 }, (_, i) => { const x = ONE.x[0] + ((ONE.x[1] - ONE.x[0]) * i) / 240; return [x, g(x)]; });
    const clipLine = (pp, opts) => { let seg = []; for (const q of pp) { if (inY(q[1])) seg.push(q); else { if (seg.length > 1) P.line(seg, opts); seg = []; } } if (seg.length > 1) P.line(seg, opts); };
    clipLine(sample(ONE.f), { color: css('--color-ink'), width: 2.5 });
    // the true bottom, found by bisection
    const ms = [P.sx(ONE.min), P.sy(ONE.f(ONE.min))];
    ctx.save(); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(ms[0] - 5, ms[1] - 5); ctx.lineTo(ms[0] + 5, ms[1] + 5); ctx.moveTo(ms[0] - 5, ms[1] + 5); ctx.lineTo(ms[0] + 5, ms[1] - 5); ctx.stroke(); ctx.restore();
    label(ctx, 'x*', ms[0], ms[1] + 10, { align: 'center', base: 'top', color: css('--color-muted') });
    // earlier points, faded
    for (let i = 0; i < K1; i++) P.dots([[xs[i], ONE.f(xs[i])]], { color: css('--color-ink', 0.3), r: 4, ring: false });
    const x = xs[K1], fx = ONE.f(x), s = ONE.d1(x), c = ONE.d2(x), xn = x - s / c, qn = fx - (s * s) / (2 * c);
    if (Math.abs(x - ONE.min) >= 1e-3) {
      // the parabola with f's height, slope and curvature at x
      clipLine(sample((u) => fx + s * (u - x) + 0.5 * c * (u - x) ** 2), { color: css('--heat-4'), width: 2.5, dash: [8, 5] });
      // the slope at x: a tangent, 75 px each way (cut to the plot box), in its own colour, named at its upper end
      const ex = P.iw / (ONE.x[1] - ONE.x[0]), ey = (-s * P.ih) / (ONE.y[1] - ONE.y[0]), en = 75 / Math.hypot(ex, ey);
      const top = P.pad.t + 4, k = Math.min(1, ...[-1, 1].map((sd) => { const yy = P.sy(fx) + sd * ey * en; return yy < top ? (P.sy(fx) - top) / Math.abs(ey * en) : 1; }));
      const ends = [-1, 1].map((sd) => [P.sx(x) + sd * ex * en * k, P.sy(fx) + sd * ey * en * k]);
      ctx.save(); ctx.strokeStyle = css('--channel-b'); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath();
      ctx.moveTo(...ends[0]); ctx.lineTo(...ends[1]); ctx.stroke(); ctx.restore();
      const up = ends[0][1] < ends[1][1] ? ends[0] : ends[1], nearRight = up[0] > w - 70;
      haloLabel(ctx, 'slope', up[0] + (nearRight ? -8 : 8), up[1] + 2, { align: nearRight ? 'right' : 'left', base: 'top', color: css('--channel-b') });
      // the jump: from the point to the parabola's bottom, then straight to f at the new x
      if (Math.abs(xn - x) > 1e-3 && inY(qn)) arrow(ctx, P.sx(x), P.sy(fx), P.sx(xn), P.sy(qn), { color: css('--heat-4'), width: 2.5, head: 11 });
      if (inY(qn)) {
        P.line([[xn, qn], [xn, ONE.f(xn)]], { color: css('--color-ink', 0.5), width: 1.5, dash: [2, 3] });
        P.dots([[xn, qn]], { color: css('--heat-4'), r: 5 });
        // under the bottom dot unless that is too near the axis; to its right unless that runs off the view
        const lr = xn > x && P.sx(xn) + 140 < w, ly = P.sy(qn) + 16 > P.pad.t + P.ih - 8 ? P.sy(qn) - 22 : P.sy(qn) + 16;
        if (Math.abs(xn - ONE.min) > 0.4) haloLabel(ctx, 'its bottom: jump here', P.sx(xn) + (lr ? 10 : -10), ly, { align: lr ? 'left' : 'right', color: css('--heat-4') });
        ctx.save(); ctx.beginPath(); ctx.arc(P.sx(xn), P.sy(ONE.f(xn)), 6, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = css('--color-ink'); ctx.stroke(); ctx.restore();
      }
    } else label(ctx, 'at the bottom', P.sx(x), P.sy(fx) - 22, { align: 'center', color: css('--color-success'), weight: 600 });
    P.dots([[x, fx]], { color: css('--color-ink'), r: 7 });
    // the distance to x* after each step so far: it roughly squares each time
    ctx.save(); ctx.font = font(12); ctx.textBaseline = 'middle';
    const tx = P.pad.l + 14, ty = P.pad.t + 12;
    ctx.fillStyle = css('--color-paper', 0.85); ctx.fillRect(tx - 6, ty - 10, 118, 17 * (K1 + 1) + 20);
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'left'; ctx.fillText('step', tx, ty); ctx.fillText('distance to x*', tx + 40, ty);
    for (let i = 0; i <= K1; i++) {
      ctx.font = font(12, i === K1 ? 700 : 400); ctx.fillStyle = css('--color-ink');
      ctx.textAlign = 'right'; ctx.fillText(String(i), tx + 22, ty + 17 * (i + 1));
      ctx.textAlign = 'left'; ctx.fillText(sci(Math.abs(xs[i] - ONE.min)), tx + 40, ty + 17 * (i + 1));
    }
    ctx.restore();
    keyRow(ctx, [{ text: 'f(x)', color: css('--color-ink') }, { text: 'parabola: same height, slope, curvature', color: css('--heat-4'), dash: [8, 5] }], 14, 44);
  }, { label: 'One variable · drag to move the start' });
  one.onPointer(({ x, type, down }) => {
    if (!plot1 || !(type === 'down' || (type === 'move' && down))) return;
    x0 = Math.max(ONE.drag[0], Math.min(ONE.drag[1], plot1.ix(x)));
    run1(); rewind();
  });
  one.canvas.style.touchAction = 'none'; one.canvas.style.cursor = 'crosshair';

  const map = view2D(views[1], (ctx, w, h) => {
    const f = frame(w, h, fn.box);
    draws[which](ctx, f, w, h);
    cross(ctx, f, fn.min[0]);
    const shown = pts.slice(0, K + 1), p = shown[shown.length - 1], m = newton(fn, p);
    if (m.pd && fn.f(p[0], p[1]) > 1e-14) {
      // the fitted bowl q(x) = f + g.d + d'Hd/2 has its bottom at m.next; its contour through p is (x - c)'H(x - c) = g'H^-1 g
      const c = m.next, r2 = (p[0] - c[0]) * m.g[0] + (p[1] - c[1]) * m.g[1], { l1, l2, v1, v2 } = eig2(m.H);
      const N = 160, ring = (s) => Array.from({ length: N + 1 }, (_, i) => {
        const r = Math.sqrt(Math.max(0, r2)) * s, th = (2 * Math.PI * i) / N, a1 = (r * Math.cos(th)) / Math.sqrt(l1), a2 = (r * Math.sin(th)) / Math.sqrt(l2);
        return [c[0] + a1 * v1[0] + a2 * v2[0], c[1] + a1 * v1[1] + a2 * v2[1]];
      });
      // the ring through the point and one at half its size; if neither closes inside the map (a start dragged far
      // out), add the largest ring that does, so a whole bowl always shows around its bottom
      const scales = [1, 0.5];
      if (inside(f, c) && !ring(0.5).every((q) => inside(f, q))) {
        let s = 0.25; while (s > 1e-3 && !ring(s).every((q) => inside(f, q))) s /= 2;
        if (s > 1e-3) scales.push(s);
      }
      ctx.save(); ctx.strokeStyle = css('--heat-4'); ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
      for (const s of scales) {
        let prev = null; ctx.beginPath();
        for (const q of ring(s)) {
          if (inside(f, q)) { if (prev) ctx.lineTo(f.X(q[0]), f.Y(q[1])); else ctx.moveTo(f.X(q[0]), f.Y(q[1])); prev = q; } else prev = null;
        }
        ctx.stroke();
      }
      ctx.restore();
      const sg = clipSeg(f, p, c);
      if (sg) arrow(ctx, f.X(sg[0][0]), f.Y(sg[0][1]), f.X(sg[1][0]), f.Y(sg[1][1]), { color: css('--heat-4'), width: 2.5 });
      if (inside(f, c)) dot(ctx, f, ...c, { r: 5, color: css('--heat-4') });
      // honest check: the bowl's own prediction of f at its bottom against the real f there
      // (rounding noise far below f now shows as 0, so a true bowl reads 0 and 0)
      const f0 = fn.f(p[0], p[1]), tiny = (v) => (Math.abs(v) < 1e-12 * Math.max(1, f0) ? 0 : v);
      const pred = tiny(f0 + 0.5 * (m.g[0] * m.d[0] + m.g[1] * m.d[1])), real = tiny(fn.f(c[0], c[1]));
      haloLabel(ctx, `bowl predicts f = ${fmtF(pred)} at its bottom · real f there = ${fmtF(real)}`, 14, h - 14, { base: 'bottom', weight: 400 });
      // the bowl is only a local fit: when the real f at its bottom is higher than here, say so on the map
      if (real > f0) haloLabel(ctx, 'Real f is not a bowl here: this jump goes uphill', 14, h - 34, { base: 'bottom', color: css('--color-error'), size: 13 });
    } else if (!m.pd) {
      haloLabel(ctx, 'f curves down here: no bowl to fit, so this step just goes downhill', 14, h - 14, { color: css('--color-error'), base: 'bottom' });
    } else haloLabel(ctx, which === 'Bowl' ? `at the bottom after ${steps(K)}: the fitted bowl was the real one` : 'at the bottom', 14, h - 14, { color: css('--color-success'), base: 'bottom' });
    clipPath(ctx, f, shown, { color: css('--color-ink'), width: 2.5, dots: 3 });
    dot(ctx, f, ...start, { r: 6, color: css('--color-ink') });
    if (shown.length > 1 && inside(f, p)) dot(ctx, f, ...p, { r: 7, color: css('--color-ink') });
    else if (!inside(f, p)) haloLabel(ctx, 'current point is off the map', 14, h - 54, { color: css('--color-error'), base: 'bottom' });
    key(ctx, w, [{ text: 'Newton path', color: css('--color-ink') }, { text: 'fitted bowl here', color: css('--heat-4'), dash: [7, 5] }]);
  }, { label: 'Two variables · drag the start' });
  dragStart(map, fr, () => fn.box, (p) => { start = p; run2(); rewind(); });

  segmented(controls, { label: '2D map', options: ['Rosenbrock', 'Bowl'], value: which, onChange: (v) => { which = v; fn = FN[v]; start = START[v]; run2(); rewind(); } });
  // slow: each frame is one whole jump, with its parabola and bowl drawn
  const pl = player(controls, { label: 'Newton step', fps: 1.2, onFrame });
  stopOffSlide('opt-newton', pl);
  run1(); run2(); rewind();
});
