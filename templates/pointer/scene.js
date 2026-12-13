// Template "pointer": drag the points and a least-squares line is refit on every move; residuals dashed, slope and error read out.
// Points live in data coordinates; the last plot() mapping converts the pointer (px) to data and back.
import { demo, view2D, plot, button, stat, css, fmt, mulberry32, gaussian } from '../../js/core.js';

const X = [0, 10], Y = [0, 10];   // data range of both axes
const N = 5, GRAB = 16, SEED = 1; // number of points; pick radius in px; random seed of the start layout
const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));

// N points scattered around a rising line, seeded so the slide opens the same way every time
function startPoints() {
  const rnd = mulberry32(SEED);
  return Array.from({ length: N }, (_, i) => {
    const x = 1 + (8 * (i + 0.5)) / N;
    return [x, clamp(2 + 0.6 * x + 1.4 * gaussian(rnd), Y)];
  });
}
// ordinary least squares y = a + b x: slope = cov(x, y) / var(x), the line passes through the means
function fit(pts) {
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let sxy = 0, sxx = 0;
  for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
  const b = sxx > 1e-9 ? sxy / sxx : 0;
  return { a: my - b * mx, b };
}

demo('tpl-pointer', ({ views, controls, readouts }) => {
  let pts = startPoints(), grabbed = -1, map = null;   // map: the plot() of the last draw
  const sSlope = stat(readouts, { label: 'Slope', hot: true });
  const sErr = stat(readouts, { label: 'Squared error' });

  const view = view2D(views[0], (ctx, w, h) => {
    const { a, b } = fit(pts), line = (x) => a + b * x;
    map = plot(ctx, w, h, { x: X, y: Y, xLabel: 'x', xFormat: (v) => fmt(v, 0), yTicks: 5, yFormat: (v) => fmt(v, 0), pad: { l: 40, r: 16, t: 48, b: 34 } });
    for (const [x, y] of pts) map.line([[x, y], [x, clamp(line(x), Y)]], { color: css('--heat-3'), width: 1.5, dash: [4, 4] });   // residuals
    // the fitted line, cut where it leaves the axes (a steep fit crosses the top or bottom before the sides)
    const cut = Math.abs(b) > 1e-9 ? [(Y[0] - a) / b, (Y[1] - a) / b].sort((p, q) => p - q) : X;
    const x0 = Math.max(X[0], cut[0]), x1 = Math.min(X[1], cut[1]);
    if (x0 < x1) map.line([[x0, line(x0)], [x1, line(x1)]], { color: css('--color-ink'), width: 2.5 });
    map.dots(pts, { color: css('--color-accent'), r: 7 });
    if (grabbed >= 0) map.dots([pts[grabbed]], { color: css('--color-focus'), r: 10 });
  }, { label: 'Drag a point; the line is refit as you move it' });

  function update() {
    const { a, b } = fit(pts);
    sSlope.set(fmt(b, 2));
    sErr.set(fmt(pts.reduce((s, [x, y]) => s + (y - (a + b * x)) ** 2, 0), 2));
    view.redraw();
  }

  view.onPointer(({ x, y, type, down }) => {
    if (!map) return;
    if (type === 'down') {   // pick the nearest point within GRAB px
      let best = GRAB; grabbed = -1;
      pts.forEach(([px, py], i) => { const d = Math.hypot(map.sx(px) - x, map.sy(py) - y); if (d < best) { best = d; grabbed = i; } });
      update();
    } else if (type === 'move' && down && grabbed >= 0) {
      pts[grabbed] = [clamp(map.ix(x), X), clamp(map.iy(y), Y)];
      update();
    } else if (type === 'up' || type === 'leave') { grabbed = -1; view.redraw(); }
  });
  view.canvas.style.touchAction = 'none';   // a drag moves the point instead of scrolling the page
  view.canvas.style.cursor = 'grab';

  button(controls, { label: 'Reset', onClick: () => { pts = startPoints(); grabbed = -1; update(); } });
  update();
});
