// Template "twin" (templates/twin/slide.py): one computation under two settings, side by side on the same axes.
// views[0] (left) = setting A, views[1] (right) = setting B. Here: a seeded noisy signal smoothed by a moving
// average of window A vs window B; the readouts compare the error of each side against the clean signal.
import { demo, view2D, plot, slider, stat, css, fmt, mulberry32, gaussian } from '../../js/core.js';

demo('tpl-twin', ({ views, controls, readouts }) => {
  const N = 160, NOISE_MAX = 1;          // samples; top of the noise slider
  const clean = Array.from({ length: N }, (_, i) => Math.sin((2 * Math.PI * 2 * i) / N) + 0.5 * Math.sin((2 * Math.PI * 7 * i) / N));
  const unit = (() => { const rnd = mulberry32(3); return Array.from({ length: N }, () => gaussian(rnd)); })();   // fixed noise shape
  // y range shared by both sides so they compare by eye: fits every sample even at the largest noise
  const top = Math.ceil(Math.max(...clean.map((v, i) => Math.abs(v) + NOISE_MAX * Math.abs(unit[i])))), Y = [-top, top];
  let sigma = 0.5, wA = 3, wB = 21;

  const noisy = () => clean.map((v, i) => v + sigma * unit[i]);
  // centred moving average of odd width w; near the ends it averages whatever samples exist
  function smooth(x, w) {
    const r = (w - 1) / 2;
    return x.map((_, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - r); j <= Math.min(N - 1, i + r); j++) { s += x[j]; n++; } return s / n; });
  }
  const rms = (a) => Math.sqrt(a.reduce((s, v, i) => s + (v - clean[i]) ** 2, 0) / N);

  const sA = stat(readouts, { label: 'Error A (RMS)' });
  const sB = stat(readouts, { label: 'Error B (RMS)' });
  const sRatio = stat(readouts, { label: 'B / A', hot: true });

  let x = noisy(), yA = smooth(x, wA), yB = smooth(x, wB);
  // the same drawing for both sides: noisy samples, clean signal dashed, smoothed result solid
  const side = (getY) => (ctx, w, h) => {
    const p = plot(ctx, w, h, { x: [0, N], y: Y, xTicks: 4, yTicks: 2 * top, pad: { l: 36, r: 14, t: 48, b: 30 }, xFormat: (v) => fmt(v, 0), yFormat: (v) => fmt(v, 0) });
    p.dots(x.map((v, i) => [i, v]), { color: css('--color-muted', 0.6), r: 1.6, ring: false });
    p.line(clean.map((v, i) => [i, v]), { color: css('--color-ink', 0.7), width: 1.5, dash: [5, 4] });
    p.line(getY().map((v, i) => [i, v]), { color: css('--heat-4'), width: 2.5 });
  };
  const left = view2D(views[0], side(() => yA), { label: 'A: moving average, window A' });
  const right = view2D(views[1], side(() => yB), { label: 'B: moving average, window B' });

  function update() {
    x = noisy(); yA = smooth(x, wA); yB = smooth(x, wB);
    const eA = rms(yA), eB = rms(yB);
    sA.set(fmt(eA, 3)); sB.set(fmt(eB, 3)); eA > 0 ? sRatio.set(fmt(eB / eA, 2), '×') : sRatio.set('–');   // no noise and window 1: nothing to compare
    left.redraw(); right.redraw();
  }
  const samples = (v) => `${fmt(v, 0)} samples`;
  slider(controls, { label: 'Noise (shared)', min: 0, max: NOISE_MAX, step: 0.05, value: sigma, onInput: (v) => { sigma = v; update(); } });
  slider(controls, { label: 'Window A', min: 1, max: 41, step: 2, value: wA, format: samples, onInput: (v) => { wA = v; update(); } });
  slider(controls, { label: 'Window B', min: 1, max: 41, step: 2, value: wB, format: samples, onInput: (v) => { wB = v; update(); } });
  update();
});
