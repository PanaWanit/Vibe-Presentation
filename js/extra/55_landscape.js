// Part 4, landscape. Three scenes on the shared drawing of js/optim.js:
//  "opt-contour"  drag a point on a contour map; gradient, minus gradient and the contour tangent through it.
//                 The tangent is traced from f alone (where f returns to f(p) on a small circle), never taken as
//                 a 90 degree turn of the gradient, so the angle readout is a real measurement.
//  "opt-convex"   a 1D curve and the chord between two draggable points; the worst chord dip over all sampled
//                 pairs and the local minima are found by scanning the function.
//  "opt-cond"     the rotated quadratic bowl with a condition-number slider: Hessian eigen-axes from a 2x2
//                 symmetric eigen solve, and plain gradient descent run to |x| < 1e-3 with the best fixed step.
import { demo, view2D, plot, slider, segmented, stat, css, fmt, fmtInt } from '../core.js';
import { FUNCS, frame, grid, levels, heat, contours, path, arrow, dot } from '../optim.js';

const TOP = 30;   // room for the view label

/** An arrow with a paper-coloured under-stroke, so it reads on any heat band. */
function arrowOn(ctx, x1, y1, x2, y2, color) {
  arrow(ctx, x1, y1, x2, y2, { color: css('--color-paper'), width: 5, head: 13 });
  arrow(ctx, x1, y1, x2, y2, { color, width: 2.5, head: 11 });
}

/** Text with a paper halo. */
function label(ctx, text, x, y, { color = css('--color-ink'), align = 'left', baseline = 'middle', weight = 600 } = {}) {
  ctx.save();
  ctx.font = `${weight} 13px ${getComputedStyle(document.body).fontFamily}`;
  ctx.textAlign = align; ctx.textBaseline = baseline;
  ctx.fillStyle = css('--color-paper', 0.85);
  const m = ctx.measureText(text).width, x0 = align === 'center' ? x - m / 2 : align === 'right' ? x - m : x;
  ctx.fillRect(x0 - 3, y - 9, m + 6, 18);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * Direction of the level line of f through (x, y), traced numerically: scan a circle of radius r around the point
 * for the angles where f crosses f(x, y), refine each by bisection, and return the unit chord between the two
 * crossings. null when the count is not two (a minimum, a maximum or a saddle).
 */
function traceLevel(f, x, y, r) {
  const f0 = f(x, y), N = 720, roots = [];
  const g = (t) => f(x + r * Math.cos(t), y + r * Math.sin(t)) - f0;
  let prev = g(0);
  for (let i = 1; i <= N; i++) {
    const t = (2 * Math.PI * i) / N, v = g(t);
    if ((prev < 0) !== (v < 0)) {
      let a = (2 * Math.PI * (i - 1)) / N, b = t, va = prev;
      for (let k = 0; k < 50; k++) { const m = (a + b) / 2, vm = g(m); if ((va < 0) !== (vm < 0)) b = m; else { a = m; va = vm; } }
      roots.push((a + b) / 2);
    }
    prev = v;
  }
  if (roots.length !== 2) return null;
  const tx = Math.cos(roots[1]) - Math.cos(roots[0]), ty = Math.sin(roots[1]) - Math.sin(roots[0]), n = Math.hypot(tx, ty);
  return n > 1e-9 ? [tx / n, ty / n] : null;
}

/* ---- 4.1 the gradient is perpendicular to the contour ---- */
demo('opt-contour', ({ views, controls, readouts }) => {
  const MAKE = { Bowl: () => FUNCS.bowl(4), Himmelblau: FUNCS.himmelblau };
  const START = { Bowl: [1.4, 1.1], Himmelblau: [0.6, -1.4] };
  let name = 'Bowl', F = MAKE[name](), P = [...START[name]], cache = null, fr = null;

  const sF = stat(readouts, { label: 'f(x, y)' });
  const sG = stat(readouts, { label: '|grad f|' });
  const sA = stat(readouts, { label: 'Angle: gradient to contour', hot: true });

  const view = view2D(views[0], (ctx, w, h) => {
    fr = frame(w, h, F.box, { top: TOP });
    const key = `${name} ${w} ${h}`;
    if (!cache || cache.key !== key) {
      const g = grid(F.f, fr, 70);
      cache = { key, g, lv: name === 'Bowl' ? levels(g.lo, g.hi * 0.6, 11) : levels(g.lo, g.hi * 0.5, 13, { log: true }) };
    }
    heat(ctx, cache.g, fr, cache.lv);
    contours(ctx, cache.g, fr, cache.lv);
    const [x, y] = P, f0 = F.f(x, y), [gx, gy] = F.grad(x, y), gn = Math.hypot(gx, gy);
    // the level line through the point, picked out
    contours(ctx, cache.g, fr, [f0], { color: css('--color-ink', 0.9), width: 2 });
    const px = fr.X(x), py = fr.Y(y), L = 74;
    const t = traceLevel(F.f, x, y, 1e-3 * (F.box[0][1] - F.box[0][0]));
    if (t) {   // tangent, as traced (screen y points down)
      const T = 90;   // paper under-stroke, so the dashes stand off the highlighted level line beneath them
      ctx.save(); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(px - t[0] * T, py + t[1] * T); ctx.lineTo(px + t[0] * T, py - t[1] * T);
      ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 6; ctx.stroke();
      ctx.lineCap = 'butt'; ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2; ctx.setLineDash([7, 5]); ctx.stroke(); ctx.restore();
    }
    if (gn > 1e-9) {
      const ux = gx / gn, uy = gy / gn;
      if (t) {   // right-angle mark built from the two measured directions: a square only if they are perpendicular
        const s = 11, sg = Math.sign(t[0] * uy - t[1] * ux) || 1, tx = t[0] * sg, ty = t[1] * sg;
        ctx.save(); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.beginPath();
        ctx.moveTo(px + tx * s, py - ty * s); ctx.lineTo(px + (tx + ux) * s, py - (ty + uy) * s); ctx.lineTo(px + ux * s, py - uy * s); ctx.stroke(); ctx.restore();
      }
      arrowOn(ctx, px, py, px - ux * L, py + uy * L, css('--color-accent'));
      arrowOn(ctx, px, py, px + ux * L, py - uy * L, css('--color-ink'));
      label(ctx, 'gradient', px + ux * (L + 12), py - uy * (L + 12), { align: ux >= 0 ? 'left' : 'right' });
      label(ctx, 'minus gradient', px - ux * (L + 12), py + uy * (L + 12), { align: ux >= 0 ? 'right' : 'left', color: css('--color-accent') });
    }
    dot(ctx, fr, x, y, { r: 7, color: css('--color-ink') });

    sF.set(fmt(f0, 2));
    sG.set(fmt(gn, 2));
    if (t && gn > 1e-9) {
      const c = Math.abs(t[0] * gx + t[1] * gy) / gn;
      sA.set(fmt((Math.acos(Math.min(1, c)) * 180) / Math.PI, 2), '°');
    } else sA.set('–');
  }, { label: 'Drag the point; dashed: the contour’s tangent' });

  view.onPointer(({ x, y, type, down }) => {
    if (!fr || !(type === 'down' || (type === 'move' && down))) return;
    const [[x0, x1], [y0, y1]] = fr.view;
    P = [Math.max(x0, Math.min(x1, fr.ix(x))), Math.max(y0, Math.min(y1, fr.iy(y)))];
    view.redraw();
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'crosshair';

  segmented(controls, { label: 'Function', options: ['Bowl', 'Himmelblau'], value: name,
    onChange: (v) => { name = v; F = MAKE[v](); P = [...START[v]]; view.redraw(); } });
});

/* ---- 4.2 convex: every chord stays above the curve ---- */
const CURVES = {
  Convex: (x) => 0.05 * x ** 4 + 0.25 * x * x - 0.3 * x,          // f'' = 0.6 x^2 + 0.5 > 0
  'Non-convex': (x) => 0.1 * x ** 4 - 0.8 * x * x + 0.3 * x,      // a tilted double well
};
const XR = [-3, 3];

/** What the scan finds: y range, local minima (sorted by value) and the worst chord dip over all sampled pairs. */
function survey(f) {
  const N = 600, xs = [], fs = [];
  for (let i = 0; i <= N; i++) { const x = XR[0] + ((XR[1] - XR[0]) * i) / N; xs.push(x); fs.push(f(x)); }
  const mins = [];
  for (let i = 1; i < N; i++) if (fs[i] < fs[i - 1] && fs[i] <= fs[i + 1]) mins.push([xs[i], fs[i]]);
  mins.sort((a, b) => a[1] - b[1]);
  // every pair (i, j) on a coarser grid, every sample k between them: how far the curve rises above the chord
  const M = 120, gx = [], gf = [];
  for (let i = 0; i <= M; i++) { const x = XR[0] + ((XR[1] - XR[0]) * i) / M; gx.push(x); gf.push(f(x)); }
  let worst = -Infinity;
  for (let i = 0; i <= M; i++) for (let j = i + 2; j <= M; j++) for (let k = i + 1; k < j; k++) {
    const d = gf[k] - (gf[i] + ((gf[j] - gf[i]) * (k - i)) / (j - i));
    if (d > worst) worst = d;
  }
  const lo = Math.min(...fs), hi = Math.max(...fs), padY = (hi - lo) * 0.08;
  return { mins, worst: Math.max(0, worst), y: [lo - padY, hi + padY] };
}

demo('opt-convex', ({ views, controls, readouts }) => {
  let name = 'Convex', f = CURVES[name], S = survey(f), A = -2.4, B = 2.2, pl = null;
  const sMin = stat(readouts, { label: 'Local minima found' });
  const sThis = stat(readouts, { label: 'This chord dips below by' });
  const sWorst = stat(readouts, { label: 'Worst dip, all chords', hot: true });

  const view = view2D(views[0], (ctx, w, h) => {
    const p = pl = plot(ctx, w, h, { x: XR, y: S.y, xTicks: 6, yTicks: 4, pad: { l: 44, r: 18, t: TOP + 18, b: 30 } });
    const curve = [];
    for (let i = 0; i <= 300; i++) { const x = XR[0] + ((XR[1] - XR[0]) * i) / 300; curve.push([x, f(x)]); }
    p.line(curve, { color: css('--color-ink'), width: 2.5 });

    // the chord, sampled: lit where it is on or above the curve, error colour where the curve rises over it
    const fa = f(A), fb = f(B), n = 160, seg = [];
    let dip = 0;
    for (let i = 0; i <= n; i++) {
      const x = A + ((B - A) * i) / n, c = fa + ((fb - fa) * i) / n, d = f(x) - c;
      if (d > dip) dip = d;
      seg.push([x, c, d > 1e-9]);
    }
    // gap between curve and chord where the chord is below
    ctx.save(); ctx.fillStyle = css('--color-error', 0.2);
    for (let i = 0; i < n; i++) {
      if (!seg[i][2] && !seg[i + 1][2]) continue;
      const [x0, c0] = seg[i], [x1, c1] = seg[i + 1];
      ctx.beginPath(); ctx.moveTo(p.sx(x0), p.sy(c0)); ctx.lineTo(p.sx(x1), p.sy(c1));
      ctx.lineTo(p.sx(x1), p.sy(Math.max(c1, f(x1)))); ctx.lineTo(p.sx(x0), p.sy(Math.max(c0, f(x0)))); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    for (let i = 0; i < n; i++) {
      const bad = seg[i][2] || seg[i + 1][2];
      p.line([seg[i].slice(0, 2), seg[i + 1].slice(0, 2)], { color: css(bad ? '--color-error' : '--color-success'), width: 3.5 });
    }
    // local minima found by the scan; the lowest is the global one
    S.mins.forEach(([x, y], i) => {
      ctx.save(); ctx.beginPath(); ctx.arc(p.sx(x), p.sy(y), 6, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = css('--color-ink'); ctx.fillStyle = css('--color-paper'); ctx.fill(); ctx.stroke(); ctx.restore();
      label(ctx, i === 0 ? 'global min' : 'local min', p.sx(x), p.sy(y) + 20, { align: 'center', weight: 500 });
    });
    p.dots([[A, fa], [B, fb]], { color: css('--color-accent'), r: 8 });

    sMin.set(fmtInt(S.mins.length));
    sThis.set(fmt(dip, 2));
    sWorst.set(fmt(S.worst, 2));
  }, { label: 'Drag the chord’s ends; red: the chord dips below the curve' });

  let grabbed = null;
  view.onPointer(({ x, type, down }) => {
    if (!pl) return;
    const xv = Math.max(XR[0], Math.min(XR[1], pl.ix(x)));
    if (type === 'down') grabbed = Math.abs(pl.sx(A) - x) <= Math.abs(pl.sx(B) - x) ? 'A' : 'B';
    if ((type === 'down' || (type === 'move' && down)) && grabbed) {
      if (grabbed === 'A') A = xv; else B = xv;
      view.redraw();
    }
    if (type === 'up' || type === 'leave') grabbed = null;
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'ew-resize';

  segmented(controls, { label: 'Function', options: Object.keys(CURVES), value: name,
    onChange: (v) => { name = v; f = CURVES[v]; S = survey(f); view.redraw(); } });
});

/* ---- 4.3 condition number: eigen-axes of the Hessian and the cost of descent ---- */
/** Eigenvalues (ascending) and the angle of the eigenvector of the larger one, for [[a, b], [b, d]]. */
function eig2([[a, b], [, d]]) {
  const m = (a + d) / 2, r = Math.hypot((a - d) / 2, b);
  return { lo: m - r, hi: m + r, theta: 0.5 * Math.atan2(2 * b, a - d) };
}

/** Plain gradient descent on 1/2 x'Hx with step 2 / (lo + hi): the path, until |x| < tol (capped). */
function descend(H, step, x0, tol = 1e-3, cap = 5000) {
  let [x, y] = x0;
  const pts = [[x, y]];
  while (Math.hypot(x, y) >= tol && pts.length <= cap) {
    const gx = H[0][0] * x + H[0][1] * y, gy = H[1][0] * x + H[1][1] * y;
    x -= step * gx; y -= step * gy; pts.push([x, y]);
  }
  return pts;
}

demo('opt-cond', ({ views, controls, readouts }) => {
  const X0 = [-2.4, -1.0], R = 2.4;   // near the shallow axis, a little off it
  // fixed contour levels (f = r^2 / 2 along the shallow axis), so a larger k thins the picture instead of rescaling it
  const LV = Array.from({ length: 11 }, (_, i) => ((0.3 * (i + 1)) ** 2) / 2);
  const KS = [1, 1.5, 2, 3, 4, 5, 7, 10, 15, 20, 30, 40, 50];
  let k = 10, cache = null;

  const sEig = stat(readouts, { label: 'Hessian eigenvalues' });
  const sRatio = stat(readouts, { label: 'Ratio, largest / smallest' });
  const sSteps = stat(readouts, { label: 'Descent steps to |x| < 0.001', hot: true });

  const view = view2D(views[0], (ctx, w, h) => {
    const F = FUNCS.bowl(k), fr = frame(w, h, F.box, { top: TOP });
    const key = `${k} ${w} ${h}`;
    if (!cache || cache.key !== key) cache = { key, g: grid(F.f, fr, 80) };
    heat(ctx, cache.g, fr, LV);
    contours(ctx, cache.g, fr, LV);

    const H = F.hess(), E = eig2(H);
    const vHi = [Math.cos(E.theta), Math.sin(E.theta)], vLo = [-vHi[1], vHi[0]];
    // the level ellipse f = c whose long radius is R; its radii are sqrt(2c / eigenvalue)
    const c = (E.lo * R * R) / 2, rLo = Math.sqrt((2 * c) / E.lo), rHi = Math.sqrt((2 * c) / E.hi);
    const ell = [];
    for (let i = 0; i <= 120; i++) { const a = (2 * Math.PI * i) / 120; ell.push([rLo * Math.cos(a) * vLo[0] + rHi * Math.sin(a) * vHi[0], rLo * Math.cos(a) * vLo[1] + rHi * Math.sin(a) * vHi[1]]); }
    path(ctx, fr, ell, { color: css('--color-ink', 0.9), width: 2 });

    // descent path from a fixed start
    const pts = descend(H, 2 / (E.lo + E.hi), X0);
    path(ctx, fr, pts, { color: css('--color-paper'), width: 4.5 });
    path(ctx, fr, pts, { color: css('--color-accent'), width: 2, dots: 2.5 });
    dot(ctx, fr, X0[0], X0[1], { r: 6, color: css('--color-accent') });
    label(ctx, 'start', fr.X(X0[0]), fr.Y(X0[1]) - 16, { align: 'center', color: css('--color-accent') });

    // the two eigen-axes, as semi-axes of that ellipse
    const ox = fr.X(0), oy = fr.Y(0);
    for (const [v, r, l] of [[vLo, rLo, E.lo], [vHi, rHi, E.hi]]) {
      const ex = fr.X(v[0] * r), ey = fr.Y(v[1] * r);
      arrowOn(ctx, ox, oy, ex, ey, css('--color-ink'));
      const ux = (ex - ox) / Math.max(1, Math.hypot(ex - ox, ey - oy)), uy = (ey - oy) / Math.max(1, Math.hypot(ex - ox, ey - oy));
      if (Math.abs(ux) < 0.3) label(ctx, `λ = ${fmt(l, 1)}`, ex + 14, ey + uy * 4, { align: 'left' });   // near-vertical: beside the tip
      else label(ctx, `λ = ${fmt(l, 1)}`, ex + ux * 16, ey + uy * 16, { align: ux > 0 ? 'left' : 'right' });
    }

    sEig.set(`${fmt(E.lo, 2)}, ${fmt(E.hi, 2)}`);
    sRatio.set(fmt(E.hi / E.lo, 2));
    const n = pts.length - 1;
    sSteps.set(n > 5000 ? '> 5,000' : fmtInt(n));
  }, { label: 'Arrows: the Hessian’s eigen-axes; orange: gradient descent, best fixed step' });

  // a roughly logarithmic ladder of condition numbers; the slider picks an index
  slider(controls, { label: 'Condition number', min: 0, max: KS.length - 1, step: 1, value: KS.indexOf(k),
    format: (i) => fmt(KS[i], KS[i] % 1 ? 1 : 0), onInput: (i) => { k = KS[i]; view.redraw(); } });
});
