// Speech, first topic: how the voice is made and why it is modelled as source * filter.
// Three scenes share one toy synthesiser, computed in plain JS so that the picture, the numbers and the sound are the same thing.
// One convention on all three slides (the organs of slide 1 are the blocks of slides 2 and 3):
//   SOURCE     e[n]  the vocal folds: glottal air flow = impulse train (period P samples) * one glottal pulse g[n]
//                    (a Rosenberg pulse: opens slowly, shuts abruptly, lasts a fixed share of the period), or white noise (whisper)
//   FILTER     V(z)  the vocal tract: two-pole formant resonators in cascade (all-pole): five below 5 kHz, sixteen in all
//   RADIATION  R(z)  the lips: 1 - z^-1
//   s[n] = e[n] * h[n],  h = v * r: the same h whether the source is voiced or noise
// The formant frequencies are textbook averages for an adult male voice (typed constants, labelled so on the slides);
// everything drawn or printed (peaks, harmonics, roll-off, periods) is measured from the computed response or the audio buffer.
// Sound: the computed samples loop through Web Audio, started only by a click and stopped when the slide is left.
import { demo, view2D, slider, segmented, button, stat, css, fmt, mulberry32, gaussian, reducedMotion } from '../core.js';

const FS = 32000;            // synthesis rate, Hz
const F_SHOW = 5000;         // Hz shown in the spectra
const FORMANTS = {           // F1..F3 in Hz: textbook averages, adult male
  a: [730, 1090, 2440], i: [270, 2290, 3010], u: [300, 870, 2240], e: [530, 1840, 2480], o: [570, 840, 2410],
};
// The resonances above F3 are those of a uniform tube closed at the folds and open at the lips, about 17.5 cm long: odd multiples
// of 500 Hz, all the way up to half the sampling rate. Leaving the ones above 5 kHz out would make the spectrum fall far too fast.
const UPPER = Array.from({ length: 13 }, (_, i) => 3500 + 1000 * i);   // 3500, 4500, ... 15500 Hz
const bandwidth = (f, i) => (i < 3 ? [60, 90, 150][i] : 200 + 0.1 * (f - 3500));   // Hz: wider the higher the resonance
const OPEN_RISE = 0.40, OPEN_FALL = 0.16;    // glottal pulse: share of the period spent opening, then closing (Rosenberg)
const VOWELS = Object.keys(FORMANTS);
const NOISE_N = 32768;       // samples of looped noise (about 1 s)
const SRC = '--heat-4', FIL = '--color-success', RAD = '--color-ink-2';   // source = orange, filter = green, lips = grey, on every slide

/* ------------------------------------------------------------------ */
/* The model                                                            */
/* ------------------------------------------------------------------ */
const sections = (vowel) => [...FORMANTS[vowel], ...UPPER].map((f, i) => {
  const r = Math.exp(-Math.PI * bandwidth(f, i) / FS), c = 2 * r * Math.cos(2 * Math.PI * f / FS);
  return { b0: 1 - c + r * r, a1: -c, a2: r * r };          // unit gain at 0 Hz, two poles, no zeros
});

/** One glottal pulse for a period of P samples, starting at sample 0 (Rosenberg): the flow rises over OPEN_RISE * P,
 *  falls over OPEN_FALL * P and is cut off; the folds stay shut for the rest of the period. Returns {g, close}. */
function glottalPulse(P) {
  const g = new Float32Array(P), tp = OPEN_RISE * P, tn = OPEN_FALL * P;
  for (let n = 0; n < P; n++) g[n] = n <= tp ? 0.5 * (1 - Math.cos(Math.PI * n / tp)) : n < tp + tn ? Math.cos(Math.PI * (n - tp) / (2 * tn)) : 0;
  return { g, close: tp + tn };
}
/** Run x through the tract and the lip radiation. warm: extra passes over x first (x is treated as periodic), so the
 *  result is the steady state. */
function runChain(x, vowel, warm = 0) {
  const secs = sections(vowel), n = x.length, out = new Float32Array(n);
  const y1 = new Float64Array(secs.length), y2 = new Float64Array(secs.length);
  let prev = 0;
  for (let t = 0, total = (warm + 1) * n; t < total; t++) {
    let v = x[t % n];
    for (let k = 0; k < secs.length; k++) {
      const s = secs[k], o = s.b0 * v - s.a1 * y1[k] - s.a2 * y2[k];
      y2[k] = y1[k]; y1[k] = o; v = o;
    }
    const r = v - prev; prev = v;                             // lip radiation: first difference
    if (t >= warm * n) out[t - warm * n] = r;
  }
  return out;
}

/** |V(f)|: the tract alone (all its resonators). */
function tractMag(vowel) {
  const secs = sections(vowel);
  return (f) => {
    const w = 2 * Math.PI * f / FS, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    let m = 1;
    for (const s of secs) m *= s.b0 / Math.hypot(1 + s.a1 * c1 + s.a2 * c2, s.a1 * s1 + s.a2 * s2);
    return m;
  };
}
/** |H(f)| = |V(f)| |R(f)|: tract x lip radiation, what the source goes through (voiced or noise alike). */
function chainMag(vowel) {
  const v = tractMag(vowel);
  return (f) => v(f) * 2 * Math.sin(Math.PI * f / FS);
}
/** Formants as measured: local maxima of |V(f)|, refined with a parabola through three points. */
function peaksOf(vowel) {
  const mag = tractMag(vowel), step = 5, out = [];
  let a = Math.log(mag(50 - step)), b = Math.log(mag(50));
  for (let f = 50; f < F_SHOW; f += step) {
    const c = Math.log(mag(f + step));
    if (b > a && b >= c) out.push(f + step * 0.5 * (a - c) / (a - 2 * b + c));
    a = b; b = c;
  }
  return out;
}

/** One loop of the synthesiser: voiced = one pitch period in steady state, whisper = NOISE_N samples of filtered noise. */
function synth({ f0, vowel, voiced }) {
  if (voiced) {
    const P = Math.round(FS / f0), { g, close } = glottalPulse(P);
    return { voiced, P, f0: FS / P, close, flow: g, out: runChain(g, vowel, Math.ceil(0.25 * FS / P)) };
  }
  const rng = mulberry32(7), e = new Float32Array(NOISE_N);
  for (let i = 0; i < NOISE_N; i++) e[i] = gaussian(rng);
  return { voiced, P: NOISE_N, f0: 0, close: 0, flow: e, out: runChain(e, vowel, 1) };   // turbulence at the open glottis: no pulses
}

/** |X(k)| of one period x at harmonic k (a direct DFT line: the period is not a power of two). */
function harmonic(x, k) {
  let re = 0, im = 0;
  for (let n = 0, N = x.length; n < N; n++) { const a = -2 * Math.PI * k * n / N; re += x[n] * Math.cos(a); im += x[n] * Math.sin(a); }
  return Math.hypot(re, im);
}

/** In-place radix-2 FFT. */
function fft(re, im) {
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
const AVG_N = 1024;          // averaged-periodogram frame (Hann, half overlap)
/** Power spectrum of x averaged over half-overlapping Hann frames; x is periodic, so frames wrap. Returns {power, frames}. */
function averaged(x) {
  const n = AVG_N, hop = n / 2, frames = Math.floor(x.length / hop), power = new Float64Array(n / 2 + 1);
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < n; i++) { re[i] = x[(f * hop + i) % x.length] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)); im[i] = 0; }
    fft(re, im);
    for (let k = 0; k <= n / 2; k++) power[k] += (re[k] * re[k] + im[k] * im[k]) / frames;
  }
  return { power, frames };
}

/* ------------------------------------------------------------------ */
/* Sound: one context, one looping voice at a time                      */
/* ------------------------------------------------------------------ */
const audio = { ctx: null, cur: null, owner: null, idle: 0 };
function fadeOut(cur) {
  const t = audio.ctx.currentTime;
  cur.gain.gain.cancelScheduledValues(t); cur.gain.gain.setValueAtTime(cur.gain.gain.value, t); cur.gain.gain.linearRampToValueAtTime(0, t + 0.04);
  cur.node.stop(t + 0.06);
}
function playLoop(samples, owner) {
  if (!audio.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    try { audio.ctx = new AC({ sampleRate: FS }); } catch { audio.ctx = new AC(); }
  }
  const ctx = audio.ctx;
  clearTimeout(audio.idle);
  ctx.resume();
  if (audio.cur) fadeOut(audio.cur);
  if (audio.owner && audio.owner !== owner) audio.owner.stopped();
  // loop a whole number of periods, at least a quarter of a second, peak-normalised
  const reps = Math.max(1, Math.ceil(0.25 * FS / samples.length)), buf = ctx.createBuffer(1, samples.length * reps, FS), d = buf.getChannelData(0);
  let peak = 1e-9;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  for (let i = 0; i < d.length; i++) d[i] = 0.9 * samples[i % samples.length] / peak;
  const node = ctx.createBufferSource(), gain = ctx.createGain(), t = ctx.currentTime;
  node.buffer = buf; node.loop = true;
  gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(0.22, t + 0.04);
  node.connect(gain).connect(ctx.destination);
  node.start();
  audio.cur = { node, gain }; audio.owner = owner;
}
function stopLoop() {
  if (!audio.cur) return;
  fadeOut(audio.cur);
  audio.cur = null;
  const owner = audio.owner; audio.owner = null;
  if (owner) owner.stopped();
  audio.idle = setTimeout(() => { if (!audio.cur) audio.ctx.suspend(); }, 200);
}
/** A Listen / Stop button for one slide. samples() returns the current loop; call refresh() after a control changes. */
function listen(controls, root, samples) {
  const owner = { stopped() { btn.textContent = 'Listen'; } };
  const on = () => audio.owner === owner;
  const btn = button(controls, { label: 'Listen', primary: true, onClick: () => { if (on()) stopLoop(); else { playLoop(samples(), owner); btn.textContent = 'Stop'; } } });
  // leaving the slide stops the sound: the deck drops .is-current, a scrolling page moves the slide off screen
  new MutationObserver(() => { if (on() && !root.classList.contains('is-current')) stopLoop(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  new IntersectionObserver((entries) => { if (on() && entries.some((e) => !e.isIntersecting)) stopLoop(); }).observe(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden && on()) stopLoop(); });
  return { refresh() { if (on()) playLoop(samples(), owner); } };
}

/** Step slider + "Play all" (the js/extra/30_code.js pattern). show(v) renders step v. */
function player(controls, { label, min, max, pace, format, show }) {
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (v) => { pick.value = v; show(v); };
  const last = () => parseFloat(pick.input.max);
  const pick = slider(controls, { label, min, max, step: 1, value: max, format, onInput: (v) => { stop(); show(v); } });
  const play = button(controls, { label: 'Play all', onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(min);
    const tick = () => { if (pick.value >= last()) { stop(); return; } go(pick.value + 1); timer = setTimeout(tick, pace); };
    timer = setTimeout(tick, pace);
  } });
  return { go, stop, slider: pick };
}

/* small drawing helpers (only calls the vector PDF export can replay) */
const FONT = () => getComputedStyle(document.body).fontFamily;
function label(ctx, text, x, y, { color = css('--color-ink-2'), size = 12, bold = false, align = 'left', baseline = 'alphabetic' } = {}) {
  ctx.save();
  ctx.font = `${bold ? '600 ' : ''}${size}px ${FONT()}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = baseline;
  ctx.fillText(text, x, y);
  ctx.restore();
}
function trace(ctx, n, xy, { color, width = 1.5, dash = [] }) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const [x, y] = xy(i); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
  ctx.stroke(); ctx.restore();
}
const peakAbs = (x) => { let m = 1e-12; for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i])); return m; };
const IPA = { a: 'ɑ', i: 'i', u: 'u', e: 'ɛ', o: 'ɔ' };   // the vowels the textbook values belong to
const vowelLabel = (v) => `/${IPA[v]}/`;
const VOWEL_OPTIONS = VOWELS.map((v) => ({ value: v, label: IPA[v] }));

/* ------------------------------------------------------------------ */
/* 1. Anatomy: the organs, the moving air, and the block each organ becomes */
/* ------------------------------------------------------------------ */
const ANIM_HZ = 1.25;        // fold cycles per second on screen
const ANATOMY_F0 = 120;      // Hz of the voice this slide plays
// tongue hump (x, y), tongue tip y, lower-lip y and lip protrusion per vowel, in the drawing's own units (toy shapes)
const SHAPE = {
  a: { hx: 141, hy: 181, tip: 184, lip: 173, out: 0 },
  i: { hx: 186, hy: 147, tip: 170, lip: 164, out: 0 },
  u: { hx: 152, hy: 149, tip: 180, lip: 162, out: 5 },
  e: { hx: 182, hy: 157, tip: 174, lip: 167, out: 0 },
  o: { hx: 146, hy: 163, tip: 182, lip: 165, out: 4 },
};
// the way the air goes: lung -> trachea -> folds -> pharynx -> along the palate -> lips -> out
const AIR_A = [[86, 372], [112, 338], [131, 318], [131, 250], [131, 165], [140, 148], [165, 142], [198, 143], [216, 152], [226, 158], [262, 158]];
const AIR_B = [[176, 372], [150, 338], [131, 318], ...AIR_A.slice(3)];
const FOLD_AT = 3;           // index of the point at the folds in both paths
function pathLengths(pts) { const acc = [0]; for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return acc; }
function along(pts, acc, s) {
  let i = 1;
  while (i < pts.length - 1 && acc[i] < s) i++;
  const t = (s - acc[i - 1]) / (acc[i] - acc[i - 1]);
  return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
}

demo('sp-voice-anatomy', ({ root, view, controls, readouts }) => {
  let vowel = 'a', voiced = true, model = null, flowPeak = 1, outPeak = 1, formants = [], phase = 0.3, clock = 0, raf = 0, last = 0;
  const sF0 = stat(readouts, { label: 'Fold cycles per second', hot: true });
  const sSlow = stat(readouts, { label: 'Animation slowed' });
  const sF1 = stat(readouts, { label: 'First resonance F1' });
  const sF2 = stat(readouts, { label: 'Second resonance F2' });
  const accA = pathLengths(AIR_A), accB = pathLengths(AIR_B);

  function update() {
    model = synth({ f0: ANATOMY_F0, vowel, voiced });
    flowPeak = peakAbs(model.flow); outPeak = peakAbs(model.out);
    formants = peaksOf(vowel);
    if (voiced) { sF0.set(fmt(model.f0, 0), ' Hz'); sSlow.set(`${fmt(model.f0 / ANIM_HZ, 0)}×`); }
    else { sF0.set('0'); sSlow.set('–'); }
    sF1.set(fmt(formants[0], 0), ' Hz'); sF2.set(fmt(formants[1], 0), ' Hz');
    sound.refresh();
    v.redraw();
  }
  // how far the folds are apart at cycle position p (0..1): the computed glottal flow, so picture and signal agree
  const opening = (p) => (voiced ? Math.max(0, model.flow[Math.floor((((p % 1) + 1) % 1) * model.P)] / flowPeak) : 0.55);

  function body(ctx) {                                         // drawn in a 270 x 420 box, face to the right
    const sh = SHAPE[vowel], skin = css('--color-paper-3'), line = css('--color-ink', 0.55), hole = css('--color-paper');
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // silhouette: head, neck, chest
    ctx.beginPath();
    ctx.moveTo(72, 300); ctx.bezierCurveTo(72, 255, 64, 228, 56, 205); ctx.bezierCurveTo(22, 170, 18, 88, 70, 48);
    ctx.bezierCurveTo(112, 16, 186, 22, 206, 72); ctx.lineTo(210, 102); ctx.lineTo(238, 128); ctx.lineTo(224, 137);
    ctx.lineTo(228, 149); ctx.lineTo(219, 157); ctx.lineTo(227, 165 + (sh.lip - 165) * 0.6); ctx.lineTo(221, 176 + (sh.lip - 165) * 0.6);
    ctx.bezierCurveTo(223, 194, 212, 208, 196, 210); ctx.lineTo(166, 218); ctx.lineTo(162, 300);
    ctx.bezierCurveTo(205, 306, 244, 322, 248, 350); ctx.lineTo(252, 420); ctx.lineTo(10, 420); ctx.lineTo(14, 350);
    ctx.bezierCurveTo(18, 322, 40, 306, 72, 300); ctx.closePath();
    ctx.fillStyle = skin; ctx.fill(); ctx.strokeStyle = line; ctx.lineWidth = 1.2; ctx.stroke();
    // lungs
    for (const cx of [84, 178]) {
      ctx.beginPath(); ctx.ellipse(cx, 368, 33, 46, 0, 0, Math.PI * 2);
      ctx.fillStyle = css('--color-muted', 0.28); ctx.fill(); ctx.strokeStyle = css('--color-muted'); ctx.lineWidth = 1.2; ctx.stroke();
    }
    // bronchi and trachea
    ctx.strokeStyle = hole; ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(100, 350); ctx.lineTo(131, 318); ctx.lineTo(162, 350); ctx.stroke();
    ctx.fillStyle = hole; ctx.fillRect(122, 240, 18, 82);
    ctx.strokeStyle = line; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(122, 262); ctx.lineTo(122, 316); ctx.moveTo(140, 262); ctx.lineTo(140, 316); ctx.stroke();
    ctx.strokeStyle = css('--color-ink', 0.22);
    for (let y = 270; y < 316; y += 9) { ctx.beginPath(); ctx.moveTo(123, y); ctx.lineTo(139, y); ctx.stroke(); }
    // nasal cavity
    ctx.beginPath(); ctx.moveTo(231, 131); ctx.lineTo(206, 111); ctx.lineTo(150, 110); ctx.lineTo(121, 124); ctx.lineTo(121, 142);
    ctx.lineTo(150, 133); ctx.lineTo(208, 133); ctx.lineTo(229, 136); ctx.closePath();
    ctx.fillStyle = hole; ctx.fill(); ctx.strokeStyle = css('--color-ink', 0.3); ctx.stroke();
    // the vocal tract: pharynx + mouth, tinted with the filter colour
    ctx.beginPath(); ctx.moveTo(227 + sh.out, 151); ctx.lineTo(212, 141); ctx.quadraticCurveTo(182, 128, 150, 139); ctx.lineTo(121, 142);
    ctx.lineTo(121, 244); ctx.lineTo(141, 244); ctx.lineTo(146, 210); ctx.lineTo(204, 204); ctx.lineTo(227 + sh.out, sh.lip); ctx.closePath();
    ctx.fillStyle = hole; ctx.fill(); ctx.fillStyle = css(FIL, 0.24); ctx.fill(); ctx.strokeStyle = css(FIL); ctx.lineWidth = 1.6; ctx.stroke();
    // tongue
    ctx.beginPath(); ctx.moveTo(142, 238); ctx.bezierCurveTo(134, 214, sh.hx - 22, sh.hy + 10, sh.hx, sh.hy);
    ctx.bezierCurveTo(sh.hx + 22, sh.hy - 4, 196, sh.tip - 12, 208, sh.tip); ctx.bezierCurveTo(212, sh.tip + 10, 208, 200, 204, 204); ctx.lineTo(146, 210); ctx.closePath();
    ctx.fillStyle = skin; ctx.fill(); ctx.strokeStyle = css('--color-ink', 0.7); ctx.lineWidth = 1.4; ctx.stroke();
    // velum: raised against the back wall, so no air goes through the nose; dashed = where it hangs when lowered,
    // which opens the passage from the pharynx up into the nasal cavity
    ctx.save(); ctx.strokeStyle = css('--color-ink', 0.5); ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(150, 137); ctx.quadraticCurveTo(140, 141, 137, 156); ctx.stroke();
    ctx.setLineDash([]); ctx.strokeStyle = css('--color-ink', 0.45); ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 1;   // the way to the nose
    ctx.beginPath(); ctx.moveTo(127, 152); ctx.quadraticCurveTo(126, 136, 138, 127); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(142, 124); ctx.lineTo(135.5, 125); ctx.lineTo(139, 130.5); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = css('--color-ink', 0.8); ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(150, 136); ctx.quadraticCurveTo(136, 136, 123, 142); ctx.stroke();
    // lips
    ctx.fillStyle = css('--color-ink-2');
    ctx.beginPath(); ctx.ellipse(226 + sh.out, 149, 5, 3.2, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(225 + sh.out, sh.lip + 2, 5, 3.2, -0.5, 0, Math.PI * 2); ctx.fill();
    // vocal folds: two wedges across the top of the trachea, apart by the computed flow
    const gap = 0.6 + 6.2 * opening(phase);
    ctx.fillStyle = css(SRC); ctx.strokeStyle = css(SRC); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(121, 244); ctx.lineTo(131 - gap, 252); ctx.lineTo(121, 260); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(141, 244); ctx.lineTo(131 + gap, 252); ctx.lineTo(141, 260); ctx.closePath(); ctx.fill(); ctx.stroke();
  }

  function air(ctx) {                                          // dots of air: a steady stream below the folds, puffs (or all of it) above
    const speed = 62, spacing = 9;                             // drawing units per second, units between dots
    for (const [pts, acc, off] of [[AIR_A, accA, 0], [AIR_B, accB, 0.5]]) {
      const total = acc[acc.length - 1], fold = acc[FOLD_AT], count = Math.floor(total / spacing);
      for (let i = 0; i < count; i++) {
        const s = (((clock * speed + (i + off) * spacing) % total) + total) % total;
        const above = s > fold;
        if (above) {
          if (off) continue;                                   // the two lung streams are one stream after the trachea
          const crossed = phase - (s - fold) / speed * ANIM_HZ;   // cycle position when this dot met the folds
          if (voiced && opening(crossed) < 0.3) continue;
        }
        let [x, y] = along(pts, acc, s);
        if (above && !voiced) { x += 2.6 * Math.sin(i * 12.9898 + clock * 23); y += 2.6 * Math.cos(i * 78.233 + clock * 19); }   // turbulence
        ctx.beginPath(); ctx.arc(x, y, above ? 2.3 : 1.9, 0, Math.PI * 2);
        ctx.fillStyle = above ? css(SRC) : css('--color-muted', 0.9); ctx.fill();
      }
    }
    // sound leaving the lips: one wavefront per fold closure, or many faint ones for noise
    const fronts = voiced ? 3 : 9;
    for (let k = 0; k < fronts; k++) {
      const t = voiced ? (((phase + 0.55) % 1) + k) / fronts : ((clock * 1.7 + k * 0.618) % 1);
      const r = 8 + t * 44;
      ctx.beginPath(); ctx.arc(232 + SHAPE[vowel].out, 158, r, -0.75, 0.75);
      ctx.strokeStyle = css('--color-ink', (1 - t) * (voiced ? 0.7 : 0.3)); ctx.lineWidth = voiced ? 1.8 : 1; ctx.stroke();
    }
  }

  const v = view2D(view, (ctx, w, h) => {
    if (!model) return;
    const top = 30, k = Math.min((h - top - 8) / 420, (w * 0.5) / 270), ox = 118, oy = top + (h - top - 8 - 420 * k) / 2;
    const X = (x) => ox + x * k, Y = (y) => oy + y * k;
    ctx.save(); ctx.translate(ox, oy); ctx.scale(k, k); body(ctx); air(ctx); ctx.restore();

    // organ names, on the back of the head and the neck
    const organ = (text, lx, ly, tx, ty) => {
      ctx.strokeStyle = css('--color-ink', 0.35); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X(lx) + 3, Y(ly)); ctx.lineTo(X(tx), Y(ty)); ctx.stroke();
      ctx.beginPath(); ctx.arc(X(tx), Y(ty), 2, 0, Math.PI * 2); ctx.fillStyle = css('--color-ink', 0.6); ctx.fill();
      label(ctx, text, X(lx), Y(ly), { align: 'right', baseline: 'middle', size: 12.5 });
    };
    organ('nasal cavity', 8, 96, 170, 121);
    organ('velum: nose shut', 8, 124, 138, 138);
    label(ctx, 'dashed: lowered (m, n)', X(8), Y(124) + 14, { align: 'right', baseline: 'middle', size: 11, color: css('--color-muted') });
    organ('mouth', 8, 152, 206, 150);
    organ('tongue', 8, 180, SHAPE[vowel].hx + 8, SHAPE[vowel].hy + 24);
    organ('pharynx', 8, 208, 127, 212);
    organ('larynx: vocal folds', 8, 252, 122, 252);
    organ('trachea', 8, 290, 124, 290);
    label(ctx, 'lungs', X(84), Y(400), { align: 'center', size: 12.5 });
    label(ctx, 'lungs', X(178), Y(400), { align: 'center', size: 12.5 });

    // the block each organ becomes; the signal runs upward like the air
    const bx = Math.max(X(270) + 46, w * 0.56), bw = w - bx - 14, gapY = 22, bh = (h - top - 10 - 3 * gapY) / 4;
    const blocks = [
      { name: 'RADIATION', sym: 'R(z) = 1 − z⁻¹  →  s[n]', organ: 'lips', color: css(RAD), anchor: [236 + SHAPE[vowel].out, 158], note: 'sound pressure over time' },
      { name: 'FILTER', sym: 'V(z)', organ: 'vocal tract: pharynx + mouth', color: css(FIL), anchor: [200, 190], note: 'gain over frequency, 0 to 5 kHz' },
      { name: 'SOURCE', sym: 'e[n]', organ: voiced ? 'vocal folds: open, shut, open …' : 'vocal folds held apart: hiss', color: css(SRC), anchor: [142, 252], note: voiced ? 'air flow over time' : 'air flow over time: noise' },
      { name: 'POWER', sym: '', organ: 'lungs', color: css('--color-muted'), anchor: [212, 368], note: 'steady pressure, no sound yet' },
    ];
    blocks.forEach((b, i) => {
      const y0 = top + i * (bh + gapY), mid = y0 + bh / 2;
      // leader from the organ to its block
      ctx.save(); ctx.strokeStyle = b.color; ctx.lineWidth = 1.5; ctx.setLineDash([2, 4]); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(X(b.anchor[0]), Y(b.anchor[1])); ctx.lineTo(bx - 6, mid); ctx.stroke(); ctx.restore();
      ctx.beginPath(); ctx.arc(X(b.anchor[0]), Y(b.anchor[1]), 3, 0, Math.PI * 2); ctx.fillStyle = b.color; ctx.fill();
      // the block
      ctx.fillStyle = css('--color-paper-2'); ctx.fillRect(bx, y0, bw, bh);
      ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, y0 + 0.5, bw - 1, bh - 1);
      ctx.fillStyle = b.color; ctx.fillRect(bx, y0, 5, bh);
      label(ctx, b.name, bx + 16, y0 + 19, { bold: true, size: 13, color: css('--color-ink') });
      label(ctx, b.organ, bx + 16 + ctx.measureText(b.name).width * 1.22 + 8, y0 + 19, { size: 12.5 });
      label(ctx, b.sym, bx + bw - 10, y0 + 19, { size: 13, bold: true, color: css('--color-ink'), align: 'right' });
      label(ctx, b.note, bx + bw - 10, y0 + bh - 8, { size: 11, color: css('--color-muted'), align: 'right' });
      // upward arrow to the next block
      if (i > 0) {
        const ax = bx + bw / 2, ay = y0 - gapY;
        ctx.strokeStyle = css('--color-ink', 0.6); ctx.fillStyle = css('--color-ink', 0.6); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(ax, y0 - 3); ctx.lineTo(ax, ay + 9); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ax, ay + 3); ctx.lineTo(ax - 5, ay + 11); ctx.lineTo(ax + 5, ay + 11); ctx.closePath(); ctx.fill();
      }
      // the small picture inside
      const px = bx + 18, pw = bw - 36, py0 = y0 + (i === 1 ? 42 : 30), py1 = y0 + bh - 24, pm = (py0 + py1) / 2, ph = py1 - py0;
      if (i === 3) {
        ctx.strokeStyle = css('--color-ink', 0.25); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px, py1); ctx.lineTo(px + pw, py1); ctx.stroke();
        trace(ctx, 2, (j) => [px + j * pw, py0 + ph * 0.3], { color: b.color, width: 2 });
      } else if (i === 2 || i === 0) {
        const sig = i === 2 ? model.flow : model.out, pk = i === 2 ? flowPeak : outPeak, span = voiced ? 3 * model.P : Math.round(0.025 * FS);
        const yOf = i === 2 ? (s) => py1 - (s / pk) * ph * (voiced ? 1 : 0.5) - (voiced ? 0 : ph / 2) : (s) => pm - (s / pk) * ph / 2;
        ctx.strokeStyle = css('--color-ink', 0.25); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px, i === 2 && voiced ? py1 : pm); ctx.lineTo(px + pw, i === 2 && voiced ? py1 : pm); ctx.stroke();
        trace(ctx, span, (j) => [px + j / (span - 1) * pw, yOf(sig[j % sig.length])], { color: i === 2 ? b.color : css('--color-ink'), width: 1.6 });
        if (voiced) {                                          // where the animation is in the cycle
          const cx = px + ((1 + phase) / 3) * pw, j = Math.floor(phase * model.P);
          ctx.beginPath(); ctx.arc(cx, yOf(sig[j]), 4, 0, Math.PI * 2); ctx.fillStyle = b.color; ctx.fill();
          ctx.strokeStyle = css('--color-paper-2'); ctx.lineWidth = 1.5; ctx.stroke();
        }
      } else {
        const mag = tractMag(vowel), n = 160, db = [];
        let hi = -Infinity;
        for (let j = 0; j < n; j++) { db.push(20 * Math.log10(mag(j / (n - 1) * F_SHOW))); hi = Math.max(hi, db[j]); }
        const yOf = (d) => py0 + Math.min(1, (hi - d) / 60) * ph;
        ctx.strokeStyle = css('--color-ink', 0.25); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px, py1); ctx.lineTo(px + pw, py1); ctx.stroke();
        trace(ctx, n, (j) => [px + j / (n - 1) * pw, yOf(db[j])], { color: b.color, width: 1.8 });
        formants.slice(0, 3).forEach((f, j) => label(ctx, `F${j + 1}`, px + f / F_SHOW * pw, yOf(20 * Math.log10(mag(f))) - 5, { size: 11, bold: true, align: 'center' }));
      }
    });
    label(ctx, 'air', X(131), Y(336), { align: 'center', size: 11, color: css('--color-muted') });
  }, { label: 'Schematic: head in profile, chest from the front · toy voice, textbook average formants' });

  segmented(controls, { label: 'Vocal folds', options: [{ value: 'v', label: 'Vibrating (voiced)' }, { value: 'u', label: 'Held apart (whisper)' }], value: 'v', onChange: (x) => { voiced = x === 'v'; update(); } });
  segmented(controls, { label: 'Vowel (tongue and lips)', options: VOWEL_OPTIONS, value: vowel, onChange: (x) => { vowel = x; update(); } });
  const sound = listen(controls, root, () => model.out);

  // slow-motion loop: runs only while the slide is the current one
  const frame = (now) => {
    raf = 0;
    if (!root.classList.contains('is-current') || document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    clock += dt; phase = (phase + dt * ANIM_HZ) % 1;
    v.redraw();
    raf = requestAnimationFrame(frame);
  };
  const wake = () => { if (!raf && !reducedMotion && root.classList.contains('is-current')) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  new MutationObserver(wake).observe(root, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', wake);
  update();
  wake();
});

/* ------------------------------------------------------------------ */
/* 2. Time domain: the LTI chain, and speech as one shifted response per glottal pulse */
/* ------------------------------------------------------------------ */
const WIN_MS = 40, START_MS = 2, FRAME_MS = 25, FRAME_AT_MS = 12, BURST_MS = 0.5;

demo('sp-voice-time', ({ root, view, controls, readouts }) => {
  const N = Math.round(WIN_MS / 1000 * FS), n0 = Math.round(START_MS / 1000 * FS), BURST = Math.round(BURST_MS / 1000 * FS);
  let f0 = 120, vowel = 'a', P = 0, pulse = null, h = null, hPeak = 1, hClipped = false, resp = null, sums = null, sPeak = 1, count = 0, shown = 0, loopSamples = null;
  const sT0 = stat(readouts, { label: 'Pitch period T0', hot: true });
  const sF0 = stat(readouts, { label: 'F0 = 1 / T0' });
  const sFrame = stat(readouts, { label: `Periods in a ${FRAME_MS} ms frame` });
  const sOrder = stat(readouts, { label: 'Tract poles' });
  const respAt = (n) => (n >= 0 && n < N ? resp[n] : 0);       // what one glottal pulse sends out, n = 0 where the folds start to open

  function update(keepStep = false) {
    P = Math.round(FS / f0);
    pulse = glottalPulse(P);
    const d = new Float32Array(N), one = new Float32Array(N);
    d[0] = 1; one.set(pulse.g.subarray(0, Math.min(P, N)));
    h = runChain(d, vowel);                                    // h = v * r: causal, starts at its impulse
    // an impulse excites every resonance up to FS / 2 at once, so h opens with a very short, very tall burst; the row is scaled
    // to what follows it and the burst is cut at the row's edge (the row says so)
    hPeak = peakAbs(h.subarray(BURST)); hClipped = peakAbs(h) > hPeak;
    resp = runChain(one, vowel);                               // one pulse through h
    count = Math.floor((N - 1 - n0) / P) + 1;
    // sums[k] = the output with the first k pulses (starting from silence): what e * h is, one response at a time
    sums = [new Float32Array(N)];
    for (let k = 0; k < count; k++) {
      const s = Float32Array.from(sums[k]);
      for (let n = n0 + k * P; n < N; n++) s[n] += resp[n - n0 - k * P];
      sums.push(s);
    }
    sPeak = peakAbs(sums[count]);
    loopSamples = synth({ f0, vowel, voiced: true }).out;
    steps.slider.input.max = count;
    if (!keepStep || shown > count) { steps.stop(); steps.slider.value = count; shown = count; }
    sT0.set(fmt(P / FS * 1000, 2), ' ms'); sF0.set(fmt(FS / P, 1), ' Hz');
    sFrame.set(fmt(FRAME_MS / 1000 * FS / P, 1)); sOrder.set(String(2 * sections(vowel).length));
    sound.refresh();
    v.redraw();
  }

  const v = view2D(view, (ctx, w, h_) => {
    if (!h) return;
    const L = 58, R = 18, top = 34, strip = 72, axis = 62, rowH = (h_ - top - strip - axis) / 3, iw = w - L - R;
    const xs = (n) => L + n / (N - 1) * iw, ms = (t) => xs(t / 1000 * FS);
    const src = css(SRC), fil = css(FIL), ink = css('--color-ink'), muted = css('--color-muted');
    const order = 2 * sections(vowel).length;

    // the model as a chain of blocks, coloured like the organs on the slide before
    const boxes = [
      { f: 'impulse train', d: `one per fold cycle, T0 = ${fmt(P / FS * 1000, 1)} ms`, c: SRC, g: 1.25 },
      { f: 'G(z)', d: 'glottal pulse shape', c: SRC, g: 0.95 },
      { f: 'V(z) = A / (1 − Σ aₖ z⁻ᵏ)', d: `vocal tract: all-pole, ${order} poles = ${order / 2} resonances`, c: FIL, g: 1.6 },
      { f: 'R(z) = 1 − z⁻¹', d: 'lip radiation', c: RAD, g: 1 },
    ];
    const arrow = 24, tail = 44, unit = (iw - tail - arrow * (boxes.length - 1)) / boxes.reduce((a, b) => a + b.g, 0), bh = 40;
    let bx = L;
    const edges = [];
    boxes.forEach((b, i) => {
      const bw = b.g * unit;
      ctx.fillStyle = css('--color-paper-2'); ctx.fillRect(bx, top, bw, bh);
      ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, top + 0.5, bw - 1, bh - 1);
      ctx.fillStyle = css(b.c); ctx.fillRect(bx, top, 5, bh);
      label(ctx, b.f, bx + 14, top + 17, { bold: true, size: 13, color: ink });
      label(ctx, b.d, bx + 14, top + 33, { size: 11.5 });
      edges.push([bx, bx + bw]);
      const ax = bx + bw, last = i === boxes.length - 1, ae = ax + (last ? 16 : arrow);
      ctx.strokeStyle = css('--color-ink', 0.6); ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(ax + 3, top + bh / 2); ctx.lineTo(ae - 7, top + bh / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ae - 2, top + bh / 2); ctx.lineTo(ae - 9, top + bh / 2 - 4); ctx.lineTo(ae - 9, top + bh / 2 + 4); ctx.closePath(); ctx.fill();
      if (last) label(ctx, 's[n]', ae + 2, top + bh / 2, { bold: true, size: 13, color: ink, baseline: 'middle' });
      bx += bw + arrow;
    });
    const brace = (a, b, color, text) => {
      const y = top + bh + 5;
      ctx.strokeStyle = color; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(a, y + 5); ctx.lineTo(b, y + 5); ctx.lineTo(b, y); ctx.stroke();
      label(ctx, text, (a + b) / 2, y + 19, { align: 'center', size: 12, bold: true, color: ink });
    };
    brace(edges[0][0], edges[1][1], src, 'source  e[n]: the glottal air flow');
    brace(edges[2][0], edges[3][1], fil, 'linear filter  h[n] = v[n] ∗ r[n]: tract + lips');

    const rows = [0, 1, 2].map((i) => ({ y0: top + strip + i * rowH + 24, y1: top + strip + (i + 1) * rowH - 6 }));
    const titles = [
      ['e[n]', 'source: air flow through the folds, one pulse per cycle; dashed lines = the instants they snap shut'],
      ['h[n]', `impulse response of the tract set for ${vowelLabel(vowel)} plus the lips: its resonances ringing and dying away`],
      ['s[n] = e[n] ∗ h[n]', (shown < count ? `speech so far, ${shown} of ${count} pulses` : `speech, all ${count} pulses`) + ' · linear: the responses add · time-invariant: each pulse gets the same one'],
    ];
    rows.forEach((r, i) => {
      label(ctx, titles[i][0], L, r.y0 - 8, { bold: true, size: 13.5, color: ink });
      label(ctx, titles[i][1], L + ctx.measureText(titles[i][0]).width * 1.3 + 12, r.y0 - 8, { size: 12.5 });
      ctx.strokeStyle = css('--color-ink', 0.22); ctx.lineWidth = 1;
      const base = i === 0 ? r.y1 : (r.y0 + r.y1) / 2;
      ctx.beginPath(); ctx.moveTo(L, base); ctx.lineTo(w - R, base); ctx.stroke();
    });
    label(ctx, '∗', L - 30, rows[1].y0 - 12, { size: 22, color: muted, align: 'center', baseline: 'middle' });
    label(ctx, '=', L - 30, rows[2].y0 - 12, { size: 20, color: muted, align: 'center', baseline: 'middle' });

    // e[n]: the glottal pulses; the ones already used are solid. Closure guides run down to the speech row.
    const r0 = rows[0], eTop = r0.y0 + 22, eY = (g) => r0.y1 - g * (r0.y1 - eTop), nOpen = Math.ceil(pulse.close);
    for (let k = 0; k < count; k++) {
      const start = n0 + k * P, on = k < shown, end = Math.min(N - 1, start + nOpen);
      ctx.beginPath(); ctx.moveTo(xs(start), r0.y1);
      for (let n = start; n <= end; n++) ctx.lineTo(xs(n), eY(pulse.g[n - start]));
      ctx.lineTo(xs(end), r0.y1); ctx.closePath();
      ctx.fillStyle = css(SRC, on ? 0.22 : 0.07); ctx.fill();
      trace(ctx, end - start + 1, (i) => [xs(start + i), eY(pulse.g[i])], { color: css(SRC, on ? 1 : 0.3), width: 2 });
      const xc = xs(start + pulse.close);
      if (on && xc < w - R) { ctx.save(); ctx.strokeStyle = css(SRC, 0.55); ctx.lineWidth = 1; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(xc, r0.y1); ctx.lineTo(xc, rows[2].y1); ctx.stroke(); ctx.restore(); }
    }
    const pxP = xs(P) - xs(0);
    if (pxP > 125) label(ctx, 'open', xs(n0 + OPEN_RISE * P), r0.y1 - 6, { align: 'center', size: 11, color: ink });
    if (pxP > 125) label(ctx, 'shut', xs(n0 + (1 + OPEN_RISE + OPEN_FALL) / 2 * P), r0.y1 - 6, { align: 'center', size: 11, color: muted });
    if (count > 1) {                                            // T0, between the first two pulse onsets
      const a = xs(n0), b = xs(n0 + P), y = r0.y0 + 8;
      ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(a, y - 5); ctx.lineTo(a, y + 5); ctx.moveTo(b, y - 5); ctx.lineTo(b, y + 5); ctx.moveTo(a + 5, y); ctx.lineTo(b - 5, y); ctx.stroke();
      for (const [x, d] of [[a + 1, 1], [b - 1, -1]]) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 6 * d, y - 4); ctx.lineTo(x + 6 * d, y + 4); ctx.closePath(); ctx.fill(); }
      label(ctx, `T0 = 1 / F0 = ${fmt(P / FS * 1000, 1)} ms`, b + 9, y, { baseline: 'middle', bold: true, size: 12.5, color: ink });
    }

    // h[n]: starts at its impulse (drawn where the first pulse starts)
    const r1 = rows[1], m1 = (r1.y0 + r1.y1) / 2, a1 = (r1.y1 - r1.y0) / 2 / hPeak;
    trace(ctx, N - n0, (i) => [xs(n0 + i), Math.max(r1.y0, Math.min(r1.y1, m1 - h[i] * a1))], { color: fil, width: 1.8 });
    ctx.strokeStyle = fil; ctx.fillStyle = fil; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(xs(n0), m1); ctx.lineTo(xs(n0), r1.y1 - 4); ctx.stroke();
    ctx.beginPath(); ctx.arc(xs(n0), r1.y1 - 4, 3, 0, Math.PI * 2); ctx.fill();
    label(ctx, hClipped ? `one impulse in · the first ${BURST_MS} ms, a burst of all ${order / 2} resonances at once, is cut off at the edge of this row` : 'one impulse in', w - R, r1.y1 - 1, { size: 11, color: muted, align: 'right' });
    label(ctx, `${peaksOf(vowel).length} of the ${order / 2} resonances lie below ${F_SHOW / 1000} kHz: the formants F1 … F5`, w - R, r1.y0 + 14, { align: 'right', size: 12, color: muted });

    // s[n]: one response per pulse (thin), the newest in the source colour, and their sum (bold)
    const r2 = rows[2], m2 = (r2.y0 + r2.y1) / 2, a2 = (r2.y1 - r2.y0) / 2 / sPeak;
    const fa = ms(FRAME_AT_MS), fb = ms(FRAME_AT_MS + FRAME_MS);
    ctx.fillStyle = css('--color-ink', 0.07); ctx.fillRect(fa, r2.y0, fb - fa, r2.y1 - r2.y0);
    for (let k = 0; k < shown; k++) {
      const start = n0 + k * P, newest = k === shown - 1 && shown < count;
      trace(ctx, N - start, (i) => [xs(start + i), m2 - respAt(i) * a2], { color: newest ? src : css('--color-ink', 0.28), width: newest ? 1.6 : 1 });
    }
    trace(ctx, N, (i) => [xs(i), m2 - sums[shown][i] * a2], { color: ink, width: 2.2 });

    // time axis and the analysis frame
    const ay = h_ - axis + 2;
    for (let t = 0; t <= WIN_MS; t += 10) label(ctx, `${t} ms`, ms(t), ay + 8, { align: t === WIN_MS ? 'right' : 'center', size: 11.5, color: muted });
    const fy = ay + 20;
    ctx.strokeStyle = css('--color-ink-2'); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(fa, fy - 5); ctx.lineTo(fa, fy); ctx.lineTo(fb, fy); ctx.lineTo(fb, fy - 5); ctx.stroke();
    label(ctx, `one analysis frame, ${FRAME_MS} ms = ${fmt(FRAME_MS / 1000 * FS / P, 1)} pitch periods: the tract is treated as fixed (time-invariant) only this long`, (fa + fb) / 2, fy + 15, { align: 'center', size: 12.5, color: ink });
    label(ctx, 'the tongue and lips keep moving, so the aₖ are estimated again for every frame', (fa + fb) / 2, fy + 31, { align: 'center', size: 12 });
  }, { label: 'Toy synthesiser · textbook average formants' });

  slider(controls, { label: 'Pitch F0', min: 80, max: 300, step: 1, value: f0, format: (x) => `${fmt(FS / Math.round(FS / x), 1)} Hz`, onInput: (x) => { f0 = x; update(); } });
  segmented(controls, { label: 'Vowel', options: VOWEL_OPTIONS, value: vowel, onChange: (x) => { vowel = x; update(true); } });
  const steps = player(controls, { label: 'Pulses used', min: 1, max: 1, pace: 520, format: (x) => `${fmt(x, 0)} of ${count}`, show: (x) => { shown = x; v.redraw(); } });
  const sound = listen(controls, root, () => loopSamples);
  update();
});

/* ------------------------------------------------------------------ */
/* 3. Frequency domain: comb x envelope = output, on one frequency axis  */
/* ------------------------------------------------------------------ */
const DB_RANGE = 80, HEAD = 30;   // dB shown below the top, and px kept free above 0 dB for labels
const ENV_N = 500;                // points of the continuous curves, 0 .. F_SHOW

demo('sp-voice-lti', ({ root, view, controls, readouts }) => {
  let f0 = 120, vowel = 'a', voiced = true, model = null, mag = null, hMax = 1, formants = [];
  let lines = [];              // voiced: [{f, e, s}] dB, measured from one period of the glottal flow and of the audio loop
  let envE = null, envS = null, slope = 0, shownCount = 0;   // voiced: spectrum of one glottal pulse, and that x |H|, in dB
  let noise = null;            // whisper: { e: dB per bin, s: dB per bin, frames }
  const sF0 = stat(readouts, { label: 'F0: comb spacing', hot: true });
  const sCount = stat(readouts, { label: 'Harmonics drawn, to 5 kHz' });
  const sF1 = stat(readouts, { label: 'F1: first tract peak' });
  const sF2 = stat(readouts, { label: 'F2: second tract peak' });
  const envF = (j) => Math.max(10, j / (ENV_N - 1) * F_SHOW);

  function update() {
    model = synth({ f0, vowel, voiced });
    mag = chainMag(vowel);
    hMax = 0;
    for (let f = 20; f <= F_SHOW; f += 5) hMax = Math.max(hMax, mag(f));
    formants = peaksOf(vowel);
    if (voiced) {
      const raw = [];
      for (let k = 1; k * model.f0 <= F_SHOW; k++) raw.push({ k, f: k * model.f0, e: harmonic(model.flow, k), s: harmonic(model.out, k) });
      const eMax = Math.max(...raw.map((l) => l.e)), sMax = Math.max(...raw.map((l) => l.s));
      lines = raw.map((l) => ({ f: l.f, e: 20 * Math.log10(l.e / eMax + 1e-12), s: 20 * Math.log10(l.s / sMax + 1e-12) }));
      shownCount = lines.filter((l) => l.s > -DB_RANGE).length;
      // the source's roll-off: least-squares line through the harmonic levels over log2(frequency)
      let sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const l of lines) { const x = Math.log2(l.f); sx += x; sy += l.e; sxx += x * x; sxy += x * l.e; }
      slope = (lines.length * sxy - sx * sy) / (lines.length * sxx - sx * sx);
      // the spectrum of ONE glottal pulse at every frequency: the harmonics are samples of it
      envE = new Float64Array(ENV_N); envS = new Float64Array(ENV_N);
      for (let j = 0; j < ENV_N; j++) {
        const f = envF(j), a = -2 * Math.PI * f / FS;
        let re = 0, im = 0;
        for (let n = 0; n < model.P; n++) { re += model.flow[n] * Math.cos(a * n); im += model.flow[n] * Math.sin(a * n); }
        const g = Math.hypot(re, im);
        envE[j] = 20 * Math.log10(g / eMax + 1e-12); envS[j] = 20 * Math.log10(g * mag(f) / sMax + 1e-12);
      }
      sF0.set(fmt(model.f0, 1), ' Hz'); sCount.set(String(shownCount));
    } else {
      const pe = averaged(model.flow), ps = averaged(model.out);
      let mean = 0;
      for (let k = 1; k < pe.power.length - 1; k++) mean += pe.power[k] / (pe.power.length - 2);
      noise = {
        frames: pe.frames,
        e: Array.from(pe.power, (p) => 10 * Math.log10(p / mean + 1e-12)),
        s: Array.from(ps.power, (p) => 10 * Math.log10(p / mean / (hMax * hMax) + 1e-12)),
      };
      sF0.set('none'); sCount.set('0');
    }
    sF1.set(fmt(formants[0], 0), ' Hz'); sF2.set(fmt(formants[1], 0), ' Hz');
    sound.refresh();
    v.redraw();
  }

  const v = view2D(view, (ctx, w, h) => {
    if (!model) return;
    const L = 58, R = 18, top = 40, axis = 26, rowH = (h - top - axis) / 3, iw = w - L - R;
    const fx = (f) => L + f / F_SHOW * iw;
    const src = css(SRC), fil = css(FIL), ink = css('--color-ink');
    const rows = [0, 1, 2].map((i) => { const y0 = top + i * rowH + 20, y1 = top + (i + 1) * rowH - 6, z = y0 + HEAD; return { y0, y1, y: (db) => z + Math.min(1, Math.max(0, -db / DB_RANGE)) * (y1 - z) }; });
    const titles = [
      ['E(f)', voiced ? `source, glottal flow: a harmonic at every multiple of F0 = ${fmt(model.f0, 1)} Hz, falling ${fmt(-slope, 0)} dB per octave (fitted)` : `source, hiss at the open folds: white noise, no harmonics, flat on average (${noise.frames} frames averaged)`],
      ['|H(f)|', `filter, tract × lips: all-pole V(z) with ${formants.length} resonances below ${F_SHOW / 1000} kHz, times R(z) = 1 − z⁻¹ · the same for voiced and whisper`],
      ['S(f) = E(f) · H(f)', voiced ? 'speech: each harmonic measured from the audio loop · dashed = source envelope × |H(f)|' : 'speech: measured from the audio loop · dashed = |H(f)|'],
    ];
    // harmonic guides through all three rows: the comb does not move when the vowel changes
    if (voiced) {
      ctx.strokeStyle = css(SRC, 0.16); ctx.lineWidth = 1;
      for (const l of lines) { ctx.beginPath(); ctx.moveTo(fx(l.f), rows[0].y1); ctx.lineTo(fx(l.f), rows[2].y0); ctx.stroke(); }
    }
    rows.forEach((r, i) => {
      label(ctx, titles[i][0], L, r.y0 - 9, { bold: true, size: 13.5, color: ink });
      label(ctx, titles[i][1], L + ctx.measureText(titles[i][0]).width * 1.3 + 12, r.y0 - 9, { size: 12.5 });
      ctx.strokeStyle = css('--color-ink', 0.3); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L, r.y0); ctx.lineTo(L, r.y1 + 0.5); ctx.lineTo(w - R, r.y1 + 0.5); ctx.stroke();
      for (let db = 0; db >= -DB_RANGE; db -= 20) {
        label(ctx, db === 0 ? '0 dB' : String(db), L - 6, r.y(db), { align: 'right', baseline: 'middle', size: 11, color: css('--color-muted') });
        if (db && db > -DB_RANGE) { ctx.strokeStyle = css('--color-ink', 0.07); ctx.beginPath(); ctx.moveTo(L, r.y(db)); ctx.lineTo(w - R, r.y(db)); ctx.stroke(); }
      }
    });
    label(ctx, '×', L - 34, rows[1].y0 - 14, { size: 20, color: css('--color-muted'), align: 'center', baseline: 'middle' });
    label(ctx, '=', L - 34, rows[2].y0 - 14, { size: 20, color: css('--color-muted'), align: 'center', baseline: 'middle' });

    // formant guides from the |H| row down through the output row: the envelope does not move when F0 changes
    const hDb = (f) => 20 * Math.log10(mag(f) / hMax);
    ctx.save(); ctx.strokeStyle = css(FIL, 0.75); ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
    for (const f of formants) { ctx.beginPath(); ctx.moveTo(fx(f), rows[1].y(hDb(f))); ctx.lineTo(fx(f), rows[2].y1); ctx.stroke(); }
    ctx.restore();

    // a continuous curve of ENV_N dB values; the line stops where it leaves the plotted range
    const curve = (r, dbAt, style) => {
      ctx.save(); ctx.strokeStyle = style.color; ctx.lineWidth = style.width; ctx.setLineDash(style.dash || []); ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let j = 0, pen = false; j < ENV_N; j++) {
        const db = dbAt(j);
        if (db < -DB_RANGE) { pen = false; continue; }
        if (pen) ctx.lineTo(fx(envF(j)), r.y(db)); else ctx.moveTo(fx(envF(j)), r.y(db));
        pen = true;
      }
      ctx.stroke(); ctx.restore();
    };
    const stemW = Math.max(1.5, Math.min(3, model.f0 / F_SHOW * iw * 0.3));

    // row 1: the source
    const binHz = FS / AVG_N, kTop = Math.floor(F_SHOW / binHz);
    if (voiced) {
      curve(rows[0], (j) => envE[j], { color: css(SRC, 0.55), width: 1.2, dash: [5, 4] });
      ctx.strokeStyle = src; ctx.fillStyle = src; ctx.lineWidth = stemW;
      for (const l of lines) { ctx.beginPath(); ctx.moveTo(fx(l.f), rows[0].y1); ctx.lineTo(fx(l.f), rows[0].y(l.e)); ctx.stroke(); }
      for (const l of lines) { if (l.e > -DB_RANGE) { ctx.beginPath(); ctx.arc(fx(l.f), rows[0].y(l.e), 2.5, 0, Math.PI * 2); ctx.fill(); } }
      if (lines.length > 3) {                                   // the spacing, marked between two neighbouring harmonics
        const a = fx(lines[0].f), b = fx(lines[1].f), y = rows[0].y(0) - 9;
        ctx.strokeStyle = ink; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(a, y + 4); ctx.lineTo(a, y); ctx.lineTo(b, y); ctx.lineTo(b, y + 4); ctx.stroke();
        label(ctx, 'F0', (a + b) / 2, y - 5, { align: 'center', bold: true, size: 12.5, color: ink });
      }
      label(ctx, 'dashed: the spectrum of one glottal pulse', w - R - 6, rows[0].y(0) - 8, { align: 'right', size: 11.5, color: css('--color-muted') });
    } else {
      trace(ctx, kTop, (k) => [fx((k + 1) * binHz), rows[0].y(noise.e[k + 1])], { color: src, width: 1.6 });
    }

    // row 2: the filter, with its measured peaks
    const r1 = rows[1];
    ctx.beginPath(); ctx.moveTo(L, r1.y1);
    for (let j = 0; j < ENV_N; j++) ctx.lineTo(fx(j / (ENV_N - 1) * F_SHOW), r1.y(hDb(envF(j))));
    ctx.lineTo(w - R, r1.y1); ctx.closePath(); ctx.fillStyle = css(FIL, 0.14); ctx.fill();
    curve(r1, (j) => hDb(envF(j)), { color: fil, width: 2.2 });
    formants.forEach((f, j) => {
      const y = r1.y(hDb(f));
      ctx.beginPath(); ctx.arc(fx(f), y, 3.5, 0, Math.PI * 2); ctx.fillStyle = fil; ctx.fill();
      label(ctx, `F${j + 1}`, fx(f), y - 20, { bold: true, size: 12, color: ink, align: 'center' });
      label(ctx, `${Math.round(f)}`, fx(f), y - 8, { size: 11, color: css('--color-ink-2'), align: 'center' });
    });

    // row 3: the output = the source's comb under the filter's peaks
    if (voiced) {
      ctx.strokeStyle = src; ctx.fillStyle = src; ctx.lineWidth = stemW;
      for (const l of lines) { ctx.beginPath(); ctx.moveTo(fx(l.f), rows[2].y1); ctx.lineTo(fx(l.f), rows[2].y(l.s)); ctx.stroke(); }
      for (const l of lines) { if (l.s > -DB_RANGE) { ctx.beginPath(); ctx.arc(fx(l.f), rows[2].y(l.s), 3, 0, Math.PI * 2); ctx.fill(); } }
      curve(rows[2], (j) => envS[j], { color: ink, width: 1.4, dash: [5, 4] });
    } else {
      trace(ctx, kTop, (k) => [fx((k + 1) * binHz), rows[2].y(noise.s[k + 1])], { color: src, width: 1.6 });
      curve(rows[2], (j) => hDb(envF(j)), { color: ink, width: 1.4, dash: [5, 4] });
    }

    for (let f = 0; f <= F_SHOW; f += 1000) label(ctx, f ? `${f / 1000} kHz` : '0', fx(f), h - 8, { align: f === F_SHOW ? 'right' : 'center', size: 11.5, color: css('--color-muted') });
  }, { label: 'Toy synthesiser · textbook average formants' });

  slider(controls, { label: 'Pitch F0', min: 80, max: 300, step: 1, value: f0, format: (x) => `${fmt(FS / Math.round(FS / x), 1)} Hz`, onInput: (x) => { f0 = x; update(); } });
  segmented(controls, { label: 'Vowel', options: VOWEL_OPTIONS, value: vowel, onChange: (x) => { vowel = x; update(); } });
  segmented(controls, { label: 'Source', options: [{ value: 'v', label: 'Voiced' }, { value: 'u', label: 'Whisper (noise)' }], value: 'v', onChange: (x) => { voiced = x === 'v'; update(); } });
  const sound = listen(controls, root, () => model.out);
  update();
});
