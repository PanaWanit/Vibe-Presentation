// Scene "ml-linreg": least-squares line through points the audience can drag or add.
// "Best fit" solves the normal equations on every change; "By hand" lets the slope and intercept sliders set the
// line, with the best fit kept as a dashed ghost. Each residual is drawn as a square, so the error being minimised
// (the sum of squared residuals) is literally the shaded area. Every readout is computed from the points.
import { demo, view2D, plot, slider, segmented, checkbox, button, stat, css, fmt, mulberry32, gaussian } from '../core.js';

const X = [0, 10], Y = [0, 10], N0 = 12;

function makePoints(seed) {
  const rnd = mulberry32(seed);
  return Array.from({ length: N0 }, (_, i) => {
    const x = 0.6 + (i + rnd() * 0.8) * (8.8 / N0);
    return { x, y: Math.min(9.6, Math.max(0.4, 1.8 + 0.6 * x + 1.1 * gaussian(rnd))) };
  });
}
// closed-form least squares: slope = cov(x, y) / var(x), intercept through the means
function fit(pts) {
  const n = pts.length;
  if (n < 2) return { m: 0, b: n ? pts[0].y : 5 };
  const mx = pts.reduce((s, p) => s + p.x, 0) / n, my = pts.reduce((s, p) => s + p.y, 0) / n;
  let sxy = 0, sxx = 0;
  for (const p of pts) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; }
  const m = sxx > 1e-9 ? sxy / sxx : 0;
  return { m, b: my - m * mx };
}
const mse = (pts, m, b) => pts.reduce((s, p) => s + (p.y - (m * p.x + b)) ** 2, 0) / Math.max(1, pts.length);

demo('ml-linreg', ({ views, controls, readouts }) => {
  let seed = 4, pts = makePoints(seed), mode = 'Best fit', squares = true;
  let line = fit(pts);
  const PAD = { l: 40, r: 16, t: 56, b: 34 };

  const sMse = stat(readouts, { label: 'Mean squared error', hot: true });
  const sBest = stat(readouts, { label: 'Best possible' });
  const sR2 = stat(readouts, { label: 'R²' });

  const view = view2D(views[0], (ctx, w, h) => {
    const p = plot(ctx, w, h, { x: X, y: Y, xLabel: 'x', xTicks: 5, yTicks: 5, xFormat: (v) => fmt(v, 0), yFormat: (v) => fmt(v, 0), pad: PAD });
    const at = (x) => line.m * x + line.b;
    // residual squares: side = |residual| in pixels, drawn on the side away from the next point's crowding (right)
    ctx.save(); ctx.beginPath(); ctx.rect(PAD.l, PAD.t, w - PAD.l - PAD.r, h - PAD.t - PAD.b); ctx.clip();   // squares and line stay inside the axes
    for (const q of pts) {
      const y0 = p.sy(q.y), y1 = p.sy(at(q.x)), side = Math.abs(y1 - y0), x0 = p.sx(q.x);
      if (squares) { ctx.fillStyle = css('--color-accent', 0.12); ctx.fillRect(x0, Math.min(y0, y1), side, side); ctx.strokeStyle = css('--color-accent', 0.35); ctx.lineWidth = 1; ctx.strokeRect(x0, Math.min(y0, y1), side, side); }
      ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); ctx.stroke();
    }
    // the best fit as a ghost when the line is set by hand
    if (mode === 'By hand') { const g = fit(pts); p.line([[X[0], g.m * X[0] + g.b], [X[1], g.m * X[1] + g.b]], { color: css('--color-ink', 0.35), width: 1.5, dash: [6, 5] }); }
    p.line([[X[0], at(X[0])], [X[1], at(X[1])]], { color: css('--color-ink'), width: 3 });
    ctx.restore();
    p.dots(pts.map((q) => [q.x, q.y]), { color: css('--color-ink-2'), r: 6 });
    const sign = line.b < 0 ? '−' : '+';
    p.text(`y = ${fmt(line.m, 2)}x ${sign} ${fmt(Math.abs(line.b), 2)}`, X[1], Y[1] - 0.3, { color: css('--color-ink'), align: 'right', baseline: 'top' });
  }, { label: 'Drag a point or click to add one; orange: each point’s error, squared' });

  const seg = segmented(controls, { label: 'Line', options: ['Best fit', 'By hand'], value: mode, onChange: (v) => { mode = v; update(); } });
  const slope = slider(controls, { label: 'Slope', min: -1.5, max: 2.5, step: 0.01, value: line.m, format: (v) => fmt(v, 2), onInput: (v) => { byHand(); line.m = v; update(); } });
  const icpt = slider(controls, { label: 'Intercept', min: -4, max: 10, step: 0.01, value: line.b, format: (v) => fmt(v, 2), onInput: (v) => { byHand(); line.b = v; update(); } });
  checkbox(controls, { label: 'Show squares', checked: squares, onChange: (c) => { squares = c; view.redraw(); } });
  button(controls, { label: 'New points', onClick: () => { seed += 1; pts = makePoints(seed); update(); } });
  function byHand() { if (mode !== 'By hand') { mode = 'By hand'; seg.value = mode; } }

  function update() {
    const best = fit(pts);
    if (mode === 'Best fit') { line = { ...best }; slope.value = line.m; icpt.value = line.b; }
    const e = mse(pts, line.m, line.b), eBest = mse(pts, best.m, best.b);
    const my = pts.reduce((s, q) => s + q.y, 0) / Math.max(1, pts.length);
    const vary = pts.reduce((s, q) => s + (q.y - my) ** 2, 0) / Math.max(1, pts.length);
    sMse.set(fmt(e, 2)); sBest.set(fmt(eBest, 2));
    sR2.set(vary > 1e-9 ? fmt(1 - e / vary, 2) : '–');
    view.redraw();
  }

  let grabbed = -1;
  view.onPointer(({ x, y, type, down }) => {
    const { width, height } = view.size();
    const iw = width - PAD.l - PAD.r, ih = height - PAD.t - PAD.b;
    const dx = X[0] + ((x - PAD.l) / iw) * (X[1] - X[0]), dy = Y[0] + ((PAD.t + ih - y) / ih) * (Y[1] - Y[0]);
    const clamp = (v, [a, b]) => Math.max(a, Math.min(b, v));
    if (type === 'down') {
      grabbed = -1; let dist = 14;   // grab radius in px
      pts.forEach((q, i) => { const r = Math.hypot(PAD.l + ((q.x - X[0]) / (X[1] - X[0])) * iw - x, PAD.t + ih - ((q.y - Y[0]) / (Y[1] - Y[0])) * ih - y); if (r < dist) { dist = r; grabbed = i; } });
      if (grabbed < 0 && dx >= X[0] && dx <= X[1] && dy >= Y[0] && dy <= Y[1]) { pts.push({ x: dx, y: dy }); grabbed = pts.length - 1; update(); }
    } else if (type === 'move' && down && grabbed >= 0) {
      pts[grabbed].x = clamp(dx, X); pts[grabbed].y = clamp(dy, Y); update();
    } else if (type === 'up' || type === 'leave') grabbed = -1;
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'crosshair';
  update();
});
