// Template "data" (templates/data/slide.py): Collatz steps to reach 1 for n = 1..N (main view), and the trajectory of one n (strip).
// The table of steps and peaks was computed by the slide's Python at build time and arrives as JSON via sceneData(root);
// the trajectory of the chosen n is cheap, so the scene computes it here on every slider move.
import { demo, view2D, plot, slider, stat, css, fmt, fmtInt, sceneData } from '../../js/core.js';

const collatz = (n) => { const p = [n]; while (n !== 1) { n = n % 2 ? 3 * n + 1 : n / 2; p.push(n); } return p; };
const nice = (v, unit) => Math.ceil(v / unit) * unit;   // round an axis top up to a whole unit

demo('tpl-data', ({ root, views, controls, readouts }) => {
  const { steps, peaks } = sceneData(root), N = steps.length;
  const yTop = nice(Math.max(...steps), 40);   // main view: steps axis in 40s
  let n = steps.indexOf(Math.max(...steps)) + 1, path = collatz(n);   // open on the longest run

  const sN = stat(readouts, { label: 'n' });
  const sSteps = stat(readouts, { label: 'Steps to reach 1', hot: true });
  const sPeak = stat(readouts, { label: 'Peak value' });

  const main = view2D(views[0], (ctx, w, h) => {
    const p = plot(ctx, w, h, { x: [0, N], y: [0, yTop], xLabel: 'n', xTicks: 6 /* whole labels for N = 300 */, yTicks: yTop / 40,
      xFormat: (v) => fmt(v, 0), yFormat: (v) => fmt(v, 0), pad: { l: 48, r: 16, t: 48, b: 34 } });
    p.dots(steps.map((s, i) => [i + 1, s]), { color: css('--color-muted', 0.55), r: 2.5, ring: false });
    p.vline(n, { color: css('--color-accent', 0.5) });
    p.dots([[n, steps[n - 1]]], { color: css('--color-accent'), r: 6 });   // the chosen n on top
  }, { label: 'Steps to reach 1 for each start n (from Python)' });

  const strip = view2D(views[1], (ctx, w, h) => {
    // axis tops rounded up so the ticks are whole: steps to a multiple of 4, values to the peak's leading digit (9,232 -> 10,000)
    const k = path.length - 1, top = Math.max(4, nice(peaks[n - 1], 10 ** Math.floor(Math.log10(peaks[n - 1]))));
    const p = plot(ctx, w, h, { x: [0, Math.max(4, nice(k, 4))], y: [0, top], xLabel: 'step', xTicks: 4, yTicks: 2,
      xFormat: (v) => fmt(v, 0), yFormat: (v) => fmtInt(v), pad: { l: 64, r: 16, t: 44, b: 34 } });
    const pts = path.map((v, i) => [i, v]);
    p.line(pts, { color: css('--heat-4'), width: 2 });
    const at = path.indexOf(peaks[n - 1]);   // mark the peak
    p.dots([[at, path[at]]], { color: css('--heat-5'), r: 4 });
  }, { label: 'Its trajectory: value after each step (computed in the scene)' });

  function update() {
    path = collatz(n);
    sN.set(fmtInt(n));
    sSteps.set(fmtInt(steps[n - 1]));   // from Python's table; path.length - 1 computed here is the same number
    sPeak.set(fmtInt(peaks[n - 1]));
    main.redraw(); strip.redraw();
  }
  slider(controls, { label: 'Start n', min: 1, max: N, step: 1, value: n, format: (v) => fmt(v, 0), onInput: (v) => { n = v; update(); } });
  update();
});
