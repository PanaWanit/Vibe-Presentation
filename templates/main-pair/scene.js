// Template "main-pair" (templates/main-pair/slide.py): a large picture over two short strips side by side.
// views[0] (main) = a point moving on a Lissajous curve; views[1] (left strip) = x(t); views[2] (right strip) = y(t),
// each with the current t marked. Two sliders set the frequencies; a third moves t through one full period
// (for Play / Step / Reset, use player() from core.js instead, as the main-strip template does).
import { demo, view2D, plot, slider, stat, css, fmt } from '../../js/core.js';

const PHASE = Math.PI / 2;                 // offset of x, so equal frequencies give a circle, not a line
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
// a time in multiples of π: 0, π, 2π, 0.67π, ...
const tick = (v) => { const m = +(v / Math.PI).toFixed(2); return !m ? '0' : m === 1 ? 'π' : `${m}π`; };

demo('tpl-main-pair', ({ views, controls, readouts }) => {
  let a = 3, b = 2, u = 0.6;               // u: how far through one period, 0..1
  const period = () => (2 * Math.PI) / gcd(a, b);
  const X = (t) => Math.sin(a * t + PHASE), Y = (t) => Math.sin(b * t);
  const now = () => u * period();
  const samples = (fn, upTo) => Array.from({ length: 401 }, (_, i) => { const t = (upTo * i) / 400; return [t, fn(t)]; });

  const sRatio = stat(readouts, { label: 'Frequency ratio a : b', hot: true });
  const sPeriod = stat(readouts, { label: 'Period' });
  const sT = stat(readouts, { label: 't' });

  const main = view2D(views[0], (ctx, w, h) => {
    const top = 40, m = 16, r = Math.min(w - 2 * m, h - top - m) / 2, cx = w / 2, cy = top + (h - top - m) / 2;
    const path = (t1, color, width) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(cx + r * X(0), cy - r * Y(0));
      for (const [t] of samples(X, t1)) ctx.lineTo(cx + r * X(t), cy - r * Y(t));
      ctx.stroke();
    };
    ctx.strokeStyle = css('--color-ink', 0.15); ctx.lineWidth = 1; ctx.strokeRect(cx - r, cy - r, 2 * r, 2 * r);
    path(period(), css('--color-ink', 0.15), 1.5);   // the whole closed curve
    path(now(), css('--heat-4'), 2.5);               // traced so far
    const px = cx + r * X(now()), py = cy - r * Y(now());
    ctx.setLineDash([4, 4]); ctx.strokeStyle = css('--color-muted'); ctx.lineWidth = 1;   // guides to the two axes
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, cy + r); ctx.moveTo(px, py); ctx.lineTo(cx - r, py); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = css('--heat-4'); ctx.beginPath(); ctx.arc(px, py, 6, 0, 2 * Math.PI); ctx.fill();
  }, { label: 'Point (x(t), y(t))' });

  // one strip per coordinate, same time axis, current t marked
  const strip = (fn) => (ctx, w, h) => {
    const p = plot(ctx, w, h, { x: [0, period()], y: [-1, 1], xTicks: 2, yTicks: 2, pad: { l: 32, r: 14, t: 40, b: 26 }, xFormat: tick, yFormat: (v) => fmt(v, 0) });
    p.line(samples(fn, period()), { color: css('--color-ink', 0.25), width: 1.5 });
    p.line(samples(fn, now()), { color: css('--heat-4'), width: 2 });
    p.vline(now(), { color: css('--color-muted') });
    p.dots([[now(), fn(now())]], { color: css('--heat-4'), r: 4 });
  };
  const sx = view2D(views[1], strip(X), { label: 'x(t) = sin(a t + π/2)' });
  const sy = view2D(views[2], strip(Y), { label: 'y(t) = sin(b t)' });

  function show() {
    const g = gcd(a, b);
    sRatio.set(`${a / g} : ${b / g}`); sPeriod.set(tick(period())); sT.set(tick(now()));
    main.redraw(); sx.redraw(); sy.redraw();
  }
  const freq = (label, value, set) => slider(controls, { label, min: 1, max: 6, step: 1, value, format: (v) => fmt(v, 0), onInput: (v) => { set(v); show(); } });
  freq('Frequency a (x)', a, (v) => { a = v; });
  freq('Frequency b (y)', b, (v) => { b = v; });
  slider(controls, { label: 'Time t', min: 0, max: 1, step: 0.002, value: u, format: (v) => `${fmt(v * 100, 0)}% of a period`, onInput: (v) => { u = v; show(); } });
  show();
});
