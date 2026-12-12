// Scene "sig-filter": two tones buried in white noise (top, time domain) and the magnitude spectrum (bottom).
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
// Butterworth-shaped gain at frequency f (cycles per window); the band is half as wide as its centre
const ORDER = 4;
function gain(kind, f, fc) {
  if (kind === 'Low') return 1 / Math.sqrt(1 + (f / fc) ** (2 * ORDER));
  if (f === 0) return 0;
  if (kind === 'High') return 1 / Math.sqrt(1 + (fc / f) ** (2 * ORDER));
  return 1 / Math.sqrt(1 + ((f * f - fc * fc) / (f * fc * 0.5)) ** (2 * ORDER));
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
  const N = 256, HALF = N / 2, TONES = [[4, 1], [9, 0.5]], SIGMA = 0.6;   // [cycles per window, amplitude]
  const zero = new Float64Array(N);
  const clean = Float64Array.from({ length: N }, (_, i) => TONES.reduce((s, [f, a]) => s + a * Math.sin((2 * Math.PI * f * i) / N), 0));
  const Xc = dft(clean, zero);
  let seed = 1, kind = 'Low', fc = 14;
  let noise, Xn, noisy, mag, out, outNoise;

  function makeNoise() {
    const rnd = mulberry32(seed);
    noise = Float64Array.from({ length: N }, () => SIGMA * gaussian(rnd));
    Xn = dft(noise, zero);
    noisy = clean.map((v, i) => v + noise[i]);
    // one-sided amplitude spectrum: a sine of amplitude a reads a
    mag = Array.from({ length: HALF + 1 }, (_, k) => (2 * Math.hypot(Xc.re[k] + Xn.re[k], Xc.im[k] + Xn.im[k])) / N);
  }

  const sIn = stat(readouts, { label: 'SNR in' });
  const sOut = stat(readouts, { label: 'SNR out', hot: true });
  const sCut = stat(readouts, { label: 'Noise removed' });

  const time = view2D(views[0], (ctx, w, h) => {
    const p = plot(ctx, w, h, { x: [0, N - 1], y: [-3, 3], xLabel: 'sample', xFormat: (t) => fmt(t, 0), yTicks: 4, yFormat: (v) => fmt(v, 1), pad: { l: 48, r: 16, t: 34, b: 36 } });
    p.line(Array.from(noisy, (y, i) => [i, y]), { color: css('--color-muted', 0.7), width: 1 });
    p.line(Array.from(clean, (y, i) => [i, y]), { color: css('--color-ink', 0.6), width: 1.2, dash: [5, 4] });
    p.line(Array.from(out, (y, i) => [i, y]), { color: heatCss(0.7), width: 2.5 });
  }, { label: 'Time: noisy (grey), clean (dashed), filtered (bright)' });

  const spec = view2D(views[1], (ctx, w, h) => {
    const p = plot(ctx, w, h, { x: [0, HALF], y: [0, 1.15], xLabel: 'cycles per window', xTicks: 8, xFormat: (t) => fmt(t, 0), yTicks: 3, yFormat: (v) => fmt(v, 2), pad: { l: 48, r: 16, t: 34, b: 36 } });
    const H = Array.from({ length: HALF + 1 }, (_, k) => gain(kind, k, fc));
    // finer sampling for the response curve than one point per bin
    const curve = Array.from({ length: HALF * 4 + 1 }, (_, i) => [i / 4, gain(kind, i / 4, fc)]);
    p.area(curve, { color: css('--color-ink', 0.07), base: 0 });
    p.bars(mag.map((m, k) => [k, m]), { color: css('--color-muted', 0.55), bw: 0.9, base: 0 });
    p.bars(mag.map((m, k) => [k, m * H[k]]), { color: heatCss(0.7), bw: 0.9, base: 0 });
    p.line(curve, { color: css('--color-ink'), width: 2 });
  }, { label: 'Spectrum: input (grey), kept (bright), filter gain (line)' });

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
