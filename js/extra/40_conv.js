// Scene "sig-conv": y[n] = sum over k of h[k] x[n - k]. Top: the input x, the flipped kernel sitting at position n and
// the products under the overlap. Bottom: the output built so far. Everything is derived from n alone, so any
// "Position" is a complete state; Play only moves the slider. The y[n] readout is the sum of the products; the bars
// show them in units of the largest kernel tap, so they sit under x.
import { demo, view2D, plot, slider, segmented, button, stat, css, heatCss, fmt, mulberry32, gaussian } from '../core.js';

const M = 4;   // the kernel covers k = -M .. M
function kernel(kind) {
  const g = Array.from({ length: 2 * M + 1 }, (_, i) => Math.exp(-((i - M) ** 2) / (2 * 1.5 ** 2)));
  if (kind === 'Box') return g.map(() => 1 / g.length);
  if (kind === 'Gaussian') { const s = g.reduce((a, b) => a + b); return g.map((v) => v / s); }
  // Edge: derivative of the Gaussian, scaled so a unit ramp gives 1
  const s = g.reduce((a, v, i) => a + (i - M) ** 2 * v, 0);
  return g.map((v, i) => (-(i - M) * v) / s);
}
// the terms of the sum at position n: input sample m meets kernel tap k = n - m (that is the flip)
const terms = (x, h, n) => h.map((w, i) => { const m = n - (i - M), inside = m >= 0 && m < x.length; return { m, w, inside, p: inside ? x[m] * w : 0 }; });

// Play loop: frame(dt) returns false to end; it also ends when the slide is no longer the current one
function player(root, btn, label, frame) {
  let id = 0, last = 0;
  const stop = () => { cancelAnimationFrame(id); id = 0; btn.textContent = label; };
  const loop = (now) => {
    id = 0;
    if (!root.classList.contains('is-current')) { stop(); return; }
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (frame(dt) === false) { stop(); return; }
    id = requestAnimationFrame(loop);
  };
  return { stop, start() { btn.textContent = 'Stop'; last = performance.now(); id = requestAnimationFrame(loop); }, get on() { return id !== 0; } };
}

demo('sig-conv', ({ root, views, controls, readouts }) => {
  const N = 64, PACE = 0.09;   // seconds per sample while playing
  const rnd = mulberry32(5);
  const x = Array.from({ length: N }, (_, i) => (i >= 8 && i < 20 ? 1 : 0) + Math.max(0, 1 - Math.abs(i - 39) / 9) + (i >= 54 ? 0.6 : 0) + 0.06 * gaussian(rnd));
  let kind = 'Box', h = kernel(kind), n = 14, y = [], peak = 1;
  const PAD = { l: 48, r: 16, t: 34, b: 36 }, XR = [-0.5, N - 0.5];

  const sPos = stat(readouts, { label: 'Position n' });
  const sY = stat(readouts, { label: 'Output y[n]', hot: true });
  const sTerms = stat(readouts, { label: 'Products summed' });

  const top = view2D(views[0], (ctx, w, hgt) => {
    const p = plot(ctx, w, hgt, { x: XR, y: kind === 'Edge' ? [-1.4, 1.4] : [-0.6, 1.4], xLabel: 'sample', xTicks: 8, xFormat: (t) => fmt(t + 0.5, 0), yTicks: 4, pad: PAD });
    const ts = terms(x, h, n);
    // the window the kernel covers
    ctx.fillStyle = css('--color-ink', 0.07);
    ctx.fillRect(p.sx(n - M - 0.5), PAD.t, p.sx(n + M + 0.5) - p.sx(n - M - 0.5), hgt - PAD.t - PAD.b);
    // products, drawn in units of the largest kernel tap so they sit under x
    p.bars(ts.filter((t) => t.inside).map((t) => [t.m, t.p / peak]), { color: heatCss(0.7), bw: 0.7, base: 0 });
    p.line(x.map((v, i) => [i, v]), { color: css('--color-muted'), width: 1.5 });
    p.dots(x.map((v, i) => [i, v]), { color: css('--color-muted'), r: 2, ring: false });
    // the flipped kernel, same units, half height
    const flipped = ts.map((t) => [t.m, (t.w / peak) * 0.5]).sort((a, b) => a[0] - b[0]);
    p.line(flipped, { color: css('--color-ink'), width: 2 });
    p.dots(flipped, { color: css('--color-ink'), r: 3, ring: false });
  }, { label: 'Input x (grey), flipped kernel (line), products (bars)' });

  const bottom = view2D(views[1], (ctx, w, hgt) => {
    const edge = kind === 'Edge', top_ = Math.max(...y.map(Math.abs)) * 1.25;
    const p = plot(ctx, w, hgt, { x: XR, y: edge ? [-top_, top_] : [-0.6, 1.4], xLabel: 'sample', xTicks: 8, xFormat: (t) => fmt(t + 0.5, 0), yTicks: 4, yFormat: (v) => fmt(v, edge ? 2 : 1), pad: PAD });
    if (!edge) p.line(x.map((v, i) => [i, v]), { color: css('--color-muted', 0.45), width: 1 });
    p.vline(n, { color: css('--color-ink', 0.35) });
    p.line(y.slice(0, n + 1).map((v, i) => [i, v]), { color: heatCss(0.7), width: 2.5 });
    p.dots([[n, y[n]]], { color: heatCss(0.7), r: 5 });
  }, { label: 'Output y, built up to n' });

  function update() {
    const ts = terms(x, h, n);
    sPos.set(fmt(n, 0));
    sY.set(fmt(ts.reduce((a, t) => a + t.p, 0), 3));
    sTerms.set(fmt(ts.filter((t) => t.inside).length, 0));
    top.redraw(); bottom.redraw();
  }
  function setKernel(v) {
    kind = v; h = kernel(v); peak = Math.max(...h.map(Math.abs));
    y = x.map((_, i) => terms(x, h, i).reduce((a, t) => a + t.p, 0));
    update();
  }

  segmented(controls, { label: 'Kernel', options: ['Box', 'Gaussian', 'Edge'], value: kind, onChange: setKernel });
  const pos = slider(controls, { label: 'Position', min: 0, max: N - 1, step: 1, value: n, format: (v) => `n = ${fmt(v, 0)}`, onInput: (v) => { run.stop(); n = v; update(); } });
  let acc = 0;
  const play = button(controls, { label: 'Play', primary: true, onClick: () => {
    if (run.on) { run.stop(); return; }
    if (n >= N - 1) { n = 0; pos.value = 0; update(); }
    acc = 0;
    run.start();
  } });
  const run = player(root, play, 'Play', (dt) => {
    acc += dt;
    if (acc < PACE) return true;
    acc -= PACE;
    n += 1; pos.value = n; update();
    return n < N - 1;
  });
  setKernel(kind);
});
