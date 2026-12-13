// Template "signal" (templates/signal/slide.py): a noisy signal on top, its magnitude spectrum below, a low-pass cutoff.
// Tones and noise are kept as separate arrays and filtered separately (the filter is linear), so every readout is
// measured from them. The filter works in the frequency domain: forward DFT once, zero the bins above the cutoff
// (bin k and its mirror N-k together, so the output stays real), inverse DFT on every slider move.
import { demo, view2D, plot, slider, button, stat, css, heatCss, fmt, mulberry32, gaussian } from '../../js/core.js';

// plain O(N^2) discrete Fourier transform of a complex sequence; fine for N = 256
function dft(re, im, inverse = false) {
  const N = re.length, R = new Float64Array(N), I = new Float64Array(N), s = inverse ? 1 : -1;
  for (let k = 0; k < N; k++) {
    let a = 0, b = 0;
    for (let n = 0; n < N; n++) {
      const t = (2 * Math.PI * ((k * n) % N)) / N, c = Math.cos(t), d = s * Math.sin(t);
      a += re[n] * c - im[n] * d; b += re[n] * d + im[n] * c;
    }
    R[k] = inverse ? a / N : a; I[k] = inverse ? b / N : b;
  }
  return { re: R, im: I };
}
const lowPass = (X, fc) => {   // keep bins whose frequency (cycles per window) is at most fc, then back to time
  const N = X.re.length, keep = (k) => (Math.min(k, N - k) <= fc ? 1 : 0);
  return dft(X.re.map((v, k) => v * keep(k)), X.im.map((v, k) => v * keep(k)), true).re;
};
const power = (a) => a.reduce((s, v) => s + v * v, 0) / a.length;

demo('tpl-signal', ({ views, controls, readouts }) => {
  const N = 256, HALF = N / 2, TONES = [[6, 1], [19, 0.6]], SIGMA = 0.7;   // [cycles per window, amplitude]; noise level
  const zero = new Float64Array(N), font = getComputedStyle(document.body).fontFamily;
  const tones = Float64Array.from({ length: N }, (_, i) => TONES.reduce((s, [f, a]) => s + a * Math.sin((2 * Math.PI * f * i) / N), 0));
  const T = dft(tones, zero);
  let seed = 1, fc = 30, noise, Nz, raw, mag, out, outNoise, outTones;

  function makeNoise() {
    const rnd = mulberry32(seed);
    noise = Float64Array.from({ length: N }, () => SIGMA * gaussian(rnd));
    Nz = dft(noise, zero);
    raw = tones.map((v, i) => v + noise[i]);
    mag = Array.from({ length: HALF + 1 }, (_, k) => (2 * Math.hypot(T.re[k] + Nz.re[k], T.im[k] + Nz.im[k])) / N);   // a sine of amplitude a reads a
  }

  const sNoise = stat(readouts, { label: 'Noise removed', hot: true });
  const sTone = stat(readouts, { label: 'Tone power kept' });
  const sBins = stat(readouts, { label: 'Bins kept' });
  const pad = { l: 40, r: 14, t: 48, b: 34 };   // t clears the view label

  const time = view2D(views[0], (ctx, w, h) => {
    const top = Math.ceil(Math.max(...raw.map(Math.abs)));   // range from the data, so new noise never clips
    const p = plot(ctx, w, h, { x: [0, N], y: [-top, top], xLabel: 'sample', xTicks: 4, yTicks: 2, xFormat: (v) => fmt(v, 0), yFormat: (v) => fmt(v, 0), pad });
    p.line(Array.from(raw, (y, i) => [i, y]), { color: css('--color-muted', 0.7), width: 1 });
    p.line(Array.from(out, (y, i) => [i, y]), { color: heatCss(0.7), width: 2.5 });
  }, { label: 'Time: raw (grey) and filtered (colour)' });

  const freq = view2D(views[1], (ctx, w, h) => {
    const top = Math.max(...mag) * 1.15;
    const p = plot(ctx, w, h, { x: [0, HALF], y: [0, top], xLabel: 'cycles per window', xTicks: 4, yTicks: 2, xFormat: (v) => fmt(v, 0), pad });
    p.bars(mag.map((m, k) => [k, m]), { color: (k) => (k <= fc ? heatCss(0.7) : css('--color-muted', 0.35)), bw: 0.8, base: 0 });
    ctx.font = `600 13px ${font}`;   // the line sits between the last kept bar and the first dropped one
    const xc = Math.min(fc + 0.5, HALF), flip = fc > HALF / 2;   // label goes left of the line in the right half
    p.vline(xc).text('cutoff', xc, top, { color: css('--color-accent'), baseline: 'top', align: flip ? 'right' : 'left', dx: flip ? -6 : 6 });
  }, { label: 'Frequency: magnitude spectrum, kept bars in colour' });

  function update() {
    outTones = lowPass(T, fc); outNoise = lowPass(Nz, fc);
    out = outTones.map((v, i) => v + outNoise[i]);
    sNoise.set(fmt(Math.max(0, 10 * Math.log10(power(noise) / Math.max(power(outNoise), 1e-12))), 1), ' dB');   // max(0, ..): rounding must not print -0.0
    sTone.set(fmt((100 * power(outTones)) / power(tones), 0), '%');
    sBins.set(`${fc + 1} of ${HALF + 1}`);   // bins 0..fc
    time.redraw(); freq.redraw();
  }

  slider(controls, { label: 'Cutoff', min: 1, max: HALF, step: 1, value: fc, format: (v) => `${fmt(v, 0)} cycles`, onInput: (v) => { fc = v; update(); } });
  button(controls, { label: 'New noise', onClick: () => { seed += 1; makeNoise(); update(); } });
  makeNoise();
  update();
});
