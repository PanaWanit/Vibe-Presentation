// Template "stack" (templates/stack/slide.py): two views one above the other, sharing one x axis and one cursor.
// views[0] (top) = a function f with its tangent at the cursor; views[1] (bottom) = its derivative f', taken numerically.
// Both plots use the same x range and the same left/right margins, so the cursor lines up across the two.
import { demo, view2D, plot, slider, checkbox, stat, css, fmt } from '../../js/core.js';

const f = (x) => Math.sin(x) + 0.25 * Math.sin(3 * x);   // swap in your own function
const df = (x, h = 1e-4) => (f(x + h) - f(x - h)) / (2 * h);   // central difference
const X = [0, 6];

// sample a function on X; y range: the data plus a margin, rounded out to a 1-2-5 tick step (about 6 ticks)
function series(fn, n = 240) {
  const pts = Array.from({ length: n + 1 }, (_, i) => { const x = X[0] + ((X[1] - X[0]) * i) / n; return [x, fn(x)]; });
  const ys = pts.map((p) => p[1]);
  const m = 0.15 * (Math.max(...ys) - Math.min(...ys)), lo = Math.min(...ys) - m, hi = Math.max(...ys) + m;
  const raw = (hi - lo) / 6 || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((s) => s * p).find((s) => s >= raw);
  const y = [Math.floor(lo / step) * step, Math.ceil(hi / step) * step];
  return { pts, y, ticks: Math.round((y[1] - y[0]) / step) };
}

demo('tpl-stack', ({ views, controls, readouts }) => {
  const F = series(f), D = series(df);
  const PAD = { l: 44, r: 16, t: 48, b: 30 };   // shared, so sx() maps x to the same pixel on both views
  const opts = (S) => ({ x: X, y: S.y, xTicks: X[1] - X[0], yTicks: S.ticks, pad: PAD, xFormat: (v) => fmt(v, 0), yFormat: (v) => fmt(v, 1) });
  let x0 = 2.6, tangent = true;

  const sF = stat(readouts, { label: 'f(x)' });
  const sD = stat(readouts, { label: "f'(x), slope", hot: true });
  const sDir = stat(readouts, { label: 'Direction' });

  const top = view2D(views[0], (ctx, w, h) => {
    const p = plot(ctx, w, h, opts(F));
    p.line(F.pts, { color: css('--color-ink'), width: 2.5 });
    p.vline(x0, { color: css('--color-muted') });
    if (tangent) {   // a short segment around the cursor, its ends kept inside the x range
      const s = df(x0), xa = Math.max(X[0], x0 - 0.5), xb = Math.min(X[1], x0 + 0.5);
      p.line([[xa, f(x0) + s * (xa - x0)], [xb, f(x0) + s * (xb - x0)]], { color: css('--heat-4'), width: 2.5 });
    }
    p.dots([[x0, f(x0)]], { color: css('--heat-4') });
  }, { label: 'f(x), tangent at the cursor' });

  const bottom = view2D(views[1], (ctx, w, h) => {
    const p = plot(ctx, w, h, opts(D));
    p.line([[X[0], 0], [X[1], 0]], { color: css('--color-ink', 0.35), width: 1 });   // zero: where f is flat
    p.line(D.pts, { color: css('--heat-4'), width: 2.5 });
    p.vline(x0, { color: css('--color-muted') });
    p.dots([[x0, df(x0)]], { color: css('--heat-4') });
  }, { label: "f'(x), the slope of the curve above" });

  function update() {
    const s = df(x0);
    sF.set(fmt(f(x0), 3)); sD.set(fmt(s, 3));
    sDir.set(Math.abs(s) < 0.05 ? 'flat' : s > 0 ? 'rising' : 'falling');
    top.redraw(); bottom.redraw();
  }
  slider(controls, { label: 'x', min: X[0], max: X[1], step: 0.01, value: x0, onInput: (v) => { x0 = v; update(); } });
  checkbox(controls, { label: 'Tangent line', checked: tangent, onChange: (v) => { tangent = v; update(); } });
  update();
});
