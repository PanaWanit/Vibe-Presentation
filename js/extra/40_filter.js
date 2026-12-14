// Scene "sig-filter": two tones buried in white noise. Top row: time domain, before and after. Bottom row: the
// magnitude spectrum as input x filter = output, with the cutoff marked on all three.
// The filter is applied in the frequency domain: X[k] * H(k), then an inverse DFT. Tone and noise are kept as
// separate arrays, so every readout (SNR in, SNR out, noise removed) is computed from them, not typed.
import { demo, view2D, plot, slider, segmented, button, stat, css, heatCss, fmt, mulberry32, gaussian } from '../core.js';

// discrete Fourier transform of a complex sequence (N is small, so the plain O(N^2) sum is enough)
function dft(re, im, inverse = false) {
  const N = re.length, R = new Float64Array(N), I = new Float64Array(N), s = inverse ? 1 : -1;
  const cos = new Float64Array(N), sin = new Float64Array(N);
  for (let i = 0; i < N; i++) { cos[i] = Math.cos((2 * Math.PI * i) / N); sin[i] = Math.sin((2 * Math.PI * i) / N); }
  for (let k = 0; k < N; k++) {
    let a = 0, b = 0;
    for (let n = 0; n < N; n++) { const j = (k * n) % N, c = cos[j], d = s * sin[j]; a += re[n] * c - im[n] * d; b += re[n] * d + im[n] * c; }
    R[k] = inverse ? a / N : a; I[k] = inverse ? b / N : b;
  }
  return { re: R, im: I };
}
// ideal ("brick wall") gain at frequency f (cycles per window): 1 keeps the frequency, 0 drops it, nothing between.
// Band keeps fc +/- a quarter of fc (at least 2 cycles either side).
function gain(kind, f, fc) {
  if (kind === 'Low') return f <= fc ? 1 : 0;
  if (kind === 'High') return f >= fc ? 1 : 0;
  return Math.abs(f - fc) <= Math.max(2, fc / 4) ? 1 : 0;
}
// same gain on bins k and N-k, so the output stays real
function applyFilter(X, kind, fc) {
  const N = X.re.length, re = new Float64Array(N), im = new Float64Array(N);
  for (let k = 0; k < N; k++) { const g = gain(kind, Math.min(k, N - k), fc); re[k] = X.re[k] * g; im[k] = X.im[k] * g; }
  return dft(re, im, true).re;
}
const power = (a) => a.reduce((s, v) => s + v * v, 0) / a.length;
const dB = (ratio) => 10 * Math.log10(ratio);

demo('sig-filter', ({ views, controls, readouts }) => {
  const N = 256, HALF = N / 2, TONES = [[8, 1], [20, 0.5]], SIGMA = 0.6;   // [cycles per window, amplitude]
  const zero = new Float64Array(N);
  const clean = Float64Array.from({ length: N }, (_, i) => TONES.reduce((s, [f, a]) => s + a * Math.sin((2 * Math.PI * f * i) / N), 0));
  const Xc = dft(clean, zero);
  let seed = 1, kind = 'Low', fc = 30;
  let noise, Xn, noisy, mag, out, outNoise;

  function makeNoise() {
    const rnd = mulberry32(seed);
    noise = Float64Array.from({ length: N }, () => SIGMA * gaussian(rnd));
    Xn = dft(noise, zero);
    noisy = clean.map((v, i) => v + noise[i]);
    // one-sided amplitude spectrum: a sine of amplitude a reads a (DC and Nyquist have no mirror bin, so no doubling)
    mag = Array.from({ length: HALF + 1 }, (_, k) => ((k === 0 || k === HALF ? 1 : 2) * Math.hypot(Xc.re[k] + Xn.re[k], Xc.im[k] + Xn.im[k])) / N);
  }

  const sIn = stat(readouts, { label: 'SNR in' });
  const sOut = stat(readouts, { label: 'SNR out', hot: true });
  const sCut = stat(readouts, { label: 'Noise removed' });

  // a small titled sub-plot at [x0, x0 + pw) of a view; the view label sits above the titles
  const TOP = 56;
  function panel(ctx, x0, pw, h, title, opts) {
    ctx.save(); ctx.translate(x0, 0);
    ctx.fillStyle = css('--color-ink'); ctx.font = `600 13px ${getComputedStyle(document.body).fontFamily}`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(title, opts.pad.l, TOP - 10);
    const p = plot(ctx, pw, h, opts);
    return { p, done: () => ctx.restore() };
  }
  function symbol(ctx, str, x, y) {
    ctx.save(); ctx.fillStyle = css('--color-muted'); ctx.font = `400 26px ${getComputedStyle(document.body).fontFamily}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(str, x, y); ctx.restore();
  }

  const time = view2D(views[0], (ctx, w, h) => {
    const gap = 24, pw = (w - gap) / 2;
    const opts = { x: [0, N], y: [-3, 3], xLabel: 'sample', xTicks: 4, xFormat: (t) => fmt(t, 0), yTicks: 2, yFormat: (v) => fmt(v, 0), pad: { l: 32, r: 10, t: TOP, b: 34 } };
    let { p, done } = panel(ctx, 0, pw, h, 'Before: noisy', opts);
    p.line(Array.from(noisy, (y, i) => [i, y]), { color: css('--color-muted', 0.8), width: 1 });
    done();
    ({ p, done } = panel(ctx, pw + gap, pw, h, 'After: filtered (dashed = clean signal)', opts));
    p.line(Array.from(clean, (y, i) => [i, y]), { color: css('--color-ink', 0.6), width: 1.2, dash: [5, 4] });
    p.line(Array.from(out, (y, i) => [i, y]), { color: heatCss(0.7), width: 2.5 });
    done();
    symbol(ctx, '→', pw + gap / 2, TOP + (h - TOP - 34) / 2);
  }, { label: 'Time domain' });

  const spec = view2D(views[1], (ctx, w, h) => {
    const gap = 30, pw = (w - 2 * gap) / 3, H = Array.from({ length: HALF + 1 }, (_, k) => gain(kind, k, fc));
    const curve = Array.from({ length: HALF * 20 + 1 }, (_, i) => [i / 20, gain(kind, i / 20, fc)]);   // fine steps keep the edges upright
    const base = { x: [0, HALF], y: [0, 1.15], xLabel: 'cycles', xTicks: 4, xFormat: (t) => fmt(t, 0), yTicks: 2, pad: { l: 40, r: 10, t: TOP, b: 34 } };
    const cutLine = (p, label) => {
      ctx.save(); ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(p.sx(fc), p.sy(0)); ctx.lineTo(p.sx(fc), p.sy(1.15)); ctx.stroke(); ctx.restore();
      if (label) p.text(kind === 'Band' ? 'centre' : 'cutoff', fc, 1.1, { color: css('--color-accent'), dx: 5 });
    };
    const strength = { ...base, yFormat: (v) => fmt(v, 1) };
    let { p, done } = panel(ctx, 0, pw, h, 'Before: input', strength);
    p.bars(mag.map((m, k) => [k, m]), { color: css('--color-muted', 0.7), bw: 0.9, base: 0 });
    cutLine(p); done();

    ({ p, done } = panel(ctx, pw + gap, pw, h, 'Filter: 1 keep, 0 drop', { ...base, yFormat: (v) => (v === 0 ? '0' : v > 1.1 ? '' : v > 0.5 ? '1' : '') }));
    p.area(curve, { color: css('--color-ink', 0.1), base: 0 });
    p.line(curve, { color: css('--color-ink'), width: 2 });
    cutLine(p, true); done();

    ({ p, done } = panel(ctx, 2 * (pw + gap), pw, h, 'After: input × filter', strength));
    p.bars(mag.map((m, k) => [k, m]), { color: css('--color-muted', 0.15), bw: 0.9, base: 0 });
    p.bars(mag.map((m, k) => [k, m * H[k]]), { color: heatCss(0.7), bw: 0.9, base: 0 });
    cutLine(p); done();

    const my = TOP + (h - TOP - 34) / 2;
    symbol(ctx, '×', pw + gap / 2, my); symbol(ctx, '=', 2 * pw + gap * 1.5, my);
  }, { label: 'Frequency domain' });

  function update() {
    const outClean = applyFilter(Xc, kind, fc);
    outNoise = applyFilter(Xn, kind, fc);
    out = outClean.map((v, i) => v + outNoise[i]);
    const pc = power(clean), residual = power(out.map((v, i) => v - clean[i]));
    sIn.set(fmt(dB(pc / power(noise)), 1), ' dB');
    sOut.set(fmt(dB(pc / residual), 1), ' dB');
    sCut.set(fmt(100 * (1 - power(outNoise) / power(noise)), 0), '%');
    time.redraw(); spec.redraw();
  }

  segmented(controls, { label: 'Pass', options: ['Low', 'Band', 'High'], value: kind, onChange: (v) => { kind = v; update(); } });
  slider(controls, { label: 'Cutoff', min: 2, max: 100, step: 1, value: fc, format: (v) => `${fmt(v, 0)} cycles`, onInput: (v) => { fc = v; update(); } });
  button(controls, { label: 'New noise', onClick: () => { seed += 1; makeNoise(); update(); } });
  makeNoise();
  update();
});
