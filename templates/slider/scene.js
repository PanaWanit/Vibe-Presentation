// Template "slider" (templates/slider/slide.py): drag a value, watch the curve change. Two sliders and a function
// choice shape the curve; the readouts (peak, area) are measured from the same samples that are drawn.
import { demo, view2D, plot, slider, segmented, checkbox, stat, css, fmt } from '../../js/core.js';

const X = [0, 10], Y = [0, 2.4], N = 400;   // fixed axes, so the curve visibly moves; Y must cover the Height slider's max
// the model: y = f(x) for height a and width b. Swap these for your own formulas.
const CURVES = {
  Bell: (x, a, b) => a * Math.exp(-0.5 * ((x - (X[0] + X[1]) / 2) / b) ** 2),   // centred on the x axis
  Skew: (x, a, b) => a * (x / b) * Math.exp(1 - x / b),   // peaks at x = b
  Decay: (x, a, b) => a * Math.exp(-x / b),
};
const REF = { a: 1, b: 1 };   // the dashed reference curve: the unit shape of the chosen function

demo('tpl-slider', ({ views, controls, readouts }) => {
  let kind = 'Bell', a = 1.5, b = 1.6, showRef = true;
  let pts = [], top = [0, 0];   // the drawn samples [[x, y], ...] and the highest of them

  // N + 1 points [x, y] of the chosen function for a given height and width
  const sample = (height, width) => Array.from({ length: N + 1 }, (_, i) => {
    const x = X[0] + ((X[1] - X[0]) * i) / N;
    return [x, CURVES[kind](x, height, width)];
  });

  const sPeak = stat(readouts, { label: 'Peak', hot: true });
  const sAt = stat(readouts, { label: 'Peak at x' });
  const sArea = stat(readouts, { label: 'Area under the curve' });

  const view = view2D(views[0], (ctx, w, h) => {
    // pad.t leaves room for the view label above the plot
    const p = plot(ctx, w, h, { x: X, y: Y, xLabel: 'x', yTicks: 6, xFormat: (v) => fmt(v, 0), pad: { l: 48, r: 20, t: 44, b: 36 } });
    if (showRef) p.line(sample(REF.a, REF.b), { color: css('--color-muted'), width: 1.5, dash: [6, 5] });
    p.area(pts, { color: css('--heat-4', 0.18) });   // the shaded region is what "Area" measures
    p.line(pts, { color: css('--heat-4'), width: 2.5 });
    p.vline(top[0], { color: css('--color-ink', 0.4) });
    p.dots([top], { color: css('--color-accent') });
  }, { label: 'y = f(x); the dot marks the peak' });

  // resample, then measure the very points that get drawn
  function update() {
    pts = sample(a, b);
    top = pts.reduce((m, q) => (q[1] > m[1] ? q : m));
    let area = 0;   // trapezoid rule
    for (let i = 1; i < pts.length; i++) area += ((pts[i][0] - pts[i - 1][0]) * (pts[i][1] + pts[i - 1][1])) / 2;
    sPeak.set(fmt(top[1], 2));
    sAt.set(fmt(top[0], 2));
    sArea.set(fmt(area, 2));
    view.redraw();
  }

  segmented(controls, { label: 'Function', options: Object.keys(CURVES), value: kind, onChange: (k) => { kind = k; update(); } });
  slider(controls, { label: 'Height', min: 0.2, max: 2, step: 0.05, value: a, format: (v) => fmt(v, 2), onInput: (v) => { a = v; update(); } });
  slider(controls, { label: 'Width', min: 0.3, max: 3, step: 0.05, value: b, format: (v) => fmt(v, 2), onInput: (v) => { b = v; update(); } });
  checkbox(controls, { label: 'Reference', checked: showRef, onChange: (on) => { showRef = on; view.redraw(); } });
  update();
});
