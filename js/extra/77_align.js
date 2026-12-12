// Helpers for the "ai-asr" slides (js/extra/77_asr.js): a short-time Fourier transform of the clip, and a small
// aligner that places a hand-written phoneme sequence on it. No demo() here; pure functions, no DOM.
//
// The aligner is NOT a trained forced aligner. Each phoneme has a sound class (vowel, sibilant, stop, ...), each class
// a rough expected level in four frequency bands, and a dynamic programme cuts the utterance into one segment per
// phoneme so that (a) every frame looks like its phoneme's class, (b) each segment is spectrally steady, (b') no
// segment is far from a typical length for its class, and
// (c) each word ends near the time the recogniser gave (its word starts are loose after a pause, so only ends are used). Boundaries land where the spectrum changes.

/** In-place radix-2 FFT of re/im (length a power of two). */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

export const BANDS = [[80, 350], [350, 1200], [1200, 3500], [3500, 10000]];   // Hz: voice bar / first formant / upper formants / hiss
const NB = BANDS.length;
const NCH = 16;        // coarse log-spectrum channels used to measure "spectrally steady"

/**
 * Short-time spectrum of `samples`: Hann window of `win` samples, zero-padded to `n`, one frame every `hop` samples,
 * frame f centred on sample f * hop.
 * Returns { frames, bins, hop, sr, n, db (frames x bins, dB), top (loudest dB), band (frames x BANDS.length, each 0..1),
 * chan (frames x NCH, 0..1), centroid (Hz per frame) }.
 */
export function stft(samples, sr, { win = 512, n = 1024, hop = 110 } = {}) {
  const bins = n / 2 + 1, frames = Math.floor(samples.length / hop) + 1;
  const w = new Float32Array(win);
  let gain = 0;
  for (let i = 0; i < win; i++) { w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / win); gain += w[i]; }
  const re = new Float32Array(n), im = new Float32Array(n);
  const db = new Float32Array(frames * bins), bandP = new Float32Array(frames * NB), chanP = new Float32Array(frames * NCH), centroid = new Float32Array(frames);
  const hz = sr / n, bandOf = new Int8Array(bins).fill(-1), chanOf = new Int8Array(bins).fill(-1);
  const mel = (f) => Math.log(1 + f / 700), m0 = mel(80), m1 = mel(Math.min(10000, sr / 2));
  for (let k = 0; k < bins; k++) {
    const f = k * hz;
    BANDS.forEach(([a, b], i) => { if (f >= a && f < b) bandOf[k] = i; });
    if (f >= 80 && f < Math.min(10000, sr / 2)) chanOf[k] = Math.min(NCH - 1, Math.floor((mel(f) - m0) / (m1 - m0) * NCH));
  }
  let top = -Infinity;
  for (let f = 0; f < frames; f++) {
    const start = f * hop - (win >> 1);
    re.fill(0); im.fill(0);
    for (let i = 0; i < win; i++) { const s = start + i; if (s >= 0 && s < samples.length) re[i] = samples[s] * w[i]; }
    fft(re, im);
    let num = 0, den = 0;
    for (let k = 0; k < bins; k++) {
      const p = (re[k] * re[k] + im[k] * im[k]) / (gain * gain);
      const v = 10 * Math.log10(p + 1e-12);
      db[f * bins + k] = v;
      if (v > top) top = v;
      if (bandOf[k] >= 0) bandP[f * NB + bandOf[k]] += p;
      if (chanOf[k] >= 0) { chanP[f * NCH + chanOf[k]] += p; num += p * k * hz; den += p; }
    }
    centroid[f] = den > 0 ? num / den : 0;
  }
  // every band and channel on its own 0..1 scale, measured on this clip: 0 = its quiet floor (10th percentile of the
  // frames, in dB), 1 = its loud end (99th percentile). So "0.8 in the hiss band" means the same for a faint band.
  const unit = (arr, step) => {
    const out = new Float32Array(arr.length), col = new Float32Array(frames);
    for (let b = 0; b < step; b++) {
      for (let f = 0; f < frames; f++) col[f] = 10 * Math.log10(arr[f * step + b] + 1e-12);
      const sorted = Float32Array.from(col).sort(), lo = sorted[Math.floor(frames * 0.1)], hi = sorted[Math.floor(frames * 0.99)];
      for (let f = 0; f < frames; f++) out[f * step + b] = Math.max(0, Math.min(1, (col[f] - lo) / Math.max(1, hi - lo)));
    }
    return out;
  };
  return { frames, bins, hop, sr, n, win, db, top, band: unit(bandP, NB), chan: unit(chanP, NCH), centroid };
}

/**
 * Sound classes: `level` is the expected level in each of BANDS (0..1), `w` how much each band matters,
 * `min` / `max` the allowed length and `typ` a typical length in seconds, `hint` the thing to look for in a spectrogram
 * (`hintShort`: the same for a short analysis window, where harmonics blur and single voice pulses show instead).
 */
export const CLASSES = {
  silence:     { level: [0.02, 0.04, 0.1, 0.15],  w: [1, 1, 1, 1],         min: 0,     max: 9, typ: 0,    name: 'silence', short: 'silence', hint: 'nothing' },
  vowel:       { level: [0.88, 0.85, 0.65, 0.4],  w: [0.8, 1.2, 0.4, 0.15], min: 0.03,  max: 0.3, typ: 0.08,  name: 'vowel', short: 'vowel', hint: 'strong formant bands, striped by harmonics', hintShort: 'broad formant bars; the thin upright stripes are voice pulses' },
  approximant: { level: [0.9, 0.8, 0.5, 0.35],    w: [1, 1, 0.5, 0.5],     min: 0.025, max: 0.16, typ: 0.06, name: 'approximant', short: 'liquid', hint: 'vowel-like, formants bending' },
  nasal:       { level: [0.88, 0.6, 0.35, 0.25],  w: [0.8, 1, 0.8, 0.6],   min: 0.03,  max: 0.16, typ: 0.065, name: 'nasal', short: 'nasal', hint: 'strong low band, weak above it' },
  sibilant:    { level: [0.4, 0.35, 0.6, 0.85],   w: [0.15, 0.3, 0.2, 1.8], min: 0.04,  max: 0.22, typ: 0.1, name: 'sibilant fricative', short: 'hiss', hint: 'noise high up, no formants' },
  fricative:   { level: [0.72, 0.6, 0.38, 0.35],  w: [0.5, 0.8, 0.8, 0.6], min: 0.02,  max: 0.12, typ: 0.05, name: 'weak fricative', short: 'weak fric.', hint: 'faint noise over a weak voice bar' },
  stop:        { level: [0.45, 0.38, 0.25, 0.25], w: [0.8, 1, 0.5, 0.5],   min: 0.025, max: 0.14, typ: 0.07, name: 'voiceless stop', short: 'stop', hint: 'a silent gap, then a burst' },
  vstop:       { level: [0.68, 0.48, 0.25, 0.15], w: [0.6, 1, 0.8, 0.8],   min: 0.025, max: 0.14, typ: 0.06, name: 'voiced stop', short: 'stop', hint: 'a gap with only a voice bar, then a burst' },
};

/**
 * Place `words` = [{ start, end, phones: [{ ipa, cls }] }] on the spectrum `S`.
 * One segment per phoneme, in order, with an optional silence before each word and after the last.
 * Returns [{ ipa, cls, word, start, end }] in seconds, or null when no path fits.
 */
export function align(S, words, { fit = 1, steady = 0.6, length = 1, anchor = 18, slack = 0.26 } = {}) {
  const dt = S.hop / S.sr, T = S.frames;
  // the sequence: silence?, word 0 phones, silence?, word 1 phones, ..., silence?
  const seq = [];
  words.forEach((w, wi) => {
    seq.push({ ipa: '', cls: 'silence', word: -1, before: wi });
    w.phones.forEach((p, pi) => seq.push({ ...p, word: wi, last: pi === w.phones.length - 1 }));
  });
  seq.push({ ipa: '', cls: 'silence', word: -1 });
  const N = seq.length;

  // prefix sums: per-class frame cost, and channel sums / squares for the within-segment variance
  const names = Object.keys(CLASSES), pre = {};
  for (const c of names) {
    const { level, w } = CLASSES[c], a = new Float64Array(T + 1);
    for (let t = 0; t < T; t++) {
      let d = 0;
      for (let b = 0; b < NB; b++) { const e = S.band[t * NB + b] - level[b]; d += w[b] * e * e; }
      a[t + 1] = a[t] + d;
    }
    pre[c] = a;
  }
  const NC = S.chan.length / T, s1 = new Float64Array((T + 1) * NC), s2 = new Float64Array(T + 1);
  for (let t = 0; t < T; t++) {
    let q = 0;
    for (let c = 0; c < NC; c++) { const v = S.chan[t * NC + c]; s1[(t + 1) * NC + c] = s1[t * NC + c] + v; q += v * v; }
    s2[t + 1] = s2[t] + q;
  }
  const scatter = (a, b) => {          // sum over frames a..b-1 of |x - mean|^2
    if (b - a < 2) return 0;
    let m2 = 0;
    for (let c = 0; c < NC; c++) { const s = s1[b * NC + c] - s1[a * NC + c]; m2 += s * s; }
    return s2[b] - s2[a] - m2 / (b - a);
  };

  // D[i][t]: best cost of placing segments 0..i-1 on frames 0..t-1
  const D = Array.from({ length: N + 1 }, () => new Float64Array(T + 1).fill(Infinity));
  const from = Array.from({ length: N + 1 }, () => new Int32Array(T + 1).fill(-1));
  D[0][0] = 0;
  for (let i = 0; i < N; i++) {
    const s = seq[i], C = CLASSES[s.cls], sil = s.cls === 'silence';
    const lo = Math.round(C.min / dt), hi = sil ? T : Math.round(C.max / dt), cost = pre[s.cls];
    const typ = C.typ * (/ː|.{2}/u.test(s.ipa) ? 1.6 : 1) / dt;   // long vowels and diphthongs run longer
    const want = s.last ? words[s.word].end / dt : -1, far = slack / dt;
    for (let a = 0; a <= T; a++) {
      const base = D[i][a];
      if (base === Infinity) continue;
      for (let b = a + lo, e = Math.min(T, a + hi); b <= e; b++) {
        let v = base + fit * (cost[b] - cost[a]);
        if (!sil) { const r = Math.log((b - a) / typ); v += steady * scatter(a, b) + length * r * r; }
        if (want >= 0) {               // a word ends here: stay within reach of the recogniser's time
          const off = Math.abs(b - want);
          if (off > far) continue;
          v += anchor * (off / far) * (off / far);
        }
        if (v < D[i + 1][b]) { D[i + 1][b] = v; from[i + 1][b] = a; }
      }
    }
  }
  if (D[N][T] === Infinity) return null;
  const out = [];
  for (let i = N, b = T; i > 0; i--) {
    const a = from[i][b], s = seq[i - 1];
    if (s.cls !== 'silence') out.push({ ipa: s.ipa, cls: s.cls, word: s.word, start: a * dt, end: b * dt, a, b });
    b = a;
  }
  return out.reverse();
}

/** Fallback when the spectrum is not available: split each word's own span in proportion to typical lengths. */
export function proportional(words) {
  const out = [];
  words.forEach((w, wi) => {
    const len = w.phones.map((p) => (CLASSES[p.cls].min + CLASSES[p.cls].max) / 2), sum = len.reduce((a, b) => a + b, 0);
    let t = w.start;
    w.phones.forEach((p, i) => { const d = (w.end - w.start) * len[i] / sum; out.push({ ipa: p.ipa, cls: p.cls, word: wi, start: t, end: t + d }); t += d; });
  });
  return out;
}

/** Mean of a per-frame measure over a segment: band levels (0..1), spectral centroid (Hz). */
export function measure(S, seg) {
  const a = Math.max(0, Math.round(seg.start * S.sr / S.hop)), b = Math.max(a + 1, Math.min(S.frames, Math.round(seg.end * S.sr / S.hop)));
  const band = new Array(NB).fill(0);
  let cen = 0, wsum = 0;
  for (let t = a; t < b; t++) {
    let wgt = 1e-6;
    for (let k = 0; k < NB; k++) { band[k] += S.band[t * NB + k] / (b - a); wgt += S.band[t * NB + k]; }
    cen += S.centroid[t] * wgt; wsum += wgt;
  }
  return { band, centroid: cen / wsum };
}
