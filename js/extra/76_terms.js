// Part 7, the vocabulary of sound. Four scenes:
//   sp-terms-pitch    one synthesised harmonic tone; only F0 moves   (period on the left, harmonic spacing on the right)
//   sp-terms-loud     the same tone; only the level moves            (every harmonic shifts by the same number of dB)
//   sp-terms-timbre   same F0, same RMS level; only the spectral envelope changes (instrument-like presets, two vowels)
//   sp-terms-voice    the real clip: 0-8 kHz spectrogram; below it an autocorrelation F0 estimate on a log axis, a
//                     voiced / unvoiced / silent strip, the level contour and word durations
// The three tone scenes share toneLab(): one array of harmonic amplitudes is the single source of truth. It is drawn
// (waveform = sum of the sines, spectrum = the stems) and played through an OscillatorNode with a PeriodicWave built
// from the same numbers (disableNormalization, so the level on screen is the level you hear). Sound starts only on a
// click and stops when the slide is left. The voice scene decodes the <audio> clip in its panel (src/content/76_terms.py)
// and computes everything from its samples on load.
import { demo, view2D, plot, slider, segmented, button, stat, css, heatRgb, fmt } from '../core.js';

/* ------------------------------------------------------------------ */
/* Shared audio context and stop-on-leave                               */
/* ------------------------------------------------------------------ */
let actx = null;
const audio = () => {
  actx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
  return actx;
};
/** Calls stop() when the slide stops being the current one, scrolls off screen, or the tab is hidden. */
function stopOnLeave(root, isOn, stop) {
  new MutationObserver(() => { if (isOn() && !root.classList.contains('is-current')) stop(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  new IntersectionObserver((entries) => { if (isOn() && entries.some((e) => !e.isIntersecting)) stop(); }).observe(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden && isOn()) stop(); });
}

/** Text on a paper-coloured halo, so it reads over stems, curves and the spectrogram in both themes. */
function label(ctx, text, x, y, { color = css('--color-ink'), align = 'left', baseline = 'middle', bold = false } = {}) {
  ctx.save();
  if (bold) ctx.font = `600 ${ctx.font}`;
  ctx.textAlign = align; ctx.textBaseline = baseline;
  ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = css('--color-paper', 0.85); ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
  ctx.restore();
}
/** A dimension bracket between x0 and x1 at height y, with the text above it. */
function hBracket(ctx, x0, x1, y, text, color) {
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x0, y - 5); ctx.lineTo(x0, y + 5); ctx.moveTo(x1, y - 5); ctx.lineTo(x1, y + 5);
  ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  ctx.restore();
  const tw = ctx.measureText(text).width * 1.1, cx = Math.max(x0, (x0 + x1) / 2 - tw / 2);   // never off the left edge
  label(ctx, text, cx, y - 12, { color, bold: true });
}

/* ------------------------------------------------------------------ */
/* The tone: harmonic amplitudes for each timbre preset                 */
/* ------------------------------------------------------------------ */
const F_VIEW = 4000;        // Hz shown on the spectrum
const F_SYN = 8000;         // highest harmonic synthesised
const T_VIEW = 20;          // ms of waveform shown: a fixed window, so a higher pitch shows more periods
const Y_WAVE = 0.6;         // fixed amplitude axis, so a louder tone is visibly bigger
const DB_FLOOR = -80;       // spectrum axis: dB re full scale, per harmonic (amplitude of each sine)
// textbook average formants of an adult male voice (Hz) and their bandwidths; a toy vocal tract, not a measurement.
// Same values as the voice-production slides (js/extra/75_voice.js): F1-F3 per vowel, one fixed F4.
const FORMANTS = { 'Vowel /a/': [[730, 60], [1090, 90], [2440, 150]], 'Vowel /i/': [[270, 60], [2290, 90], [3010, 150]] };
const HIGHER = [[3500, 200]];
const PRESETS = [
  { value: 'Sine', label: 'Sine', note: 'one harmonic only' },
  { value: 'Flute-like', label: 'Flute', note: 'flute-like (toy): −12 dB per harmonic' },
  { value: 'Clarinet-like', label: 'Clarinet', note: 'clarinet-like (toy): odd harmonics, 1/k' },
  { value: 'Sawtooth', label: 'Saw', note: 'sawtooth: every harmonic, 1/k' },
  { value: 'Vowel /a/', label: '/a/', note: 'vowel /a/ (toy): 1/k source × formants (F4 fixed)' },
  { value: 'Vowel /i/', label: '/i/', note: 'vowel /i/ (toy): 1/k source × formants (F4 fixed)' },
];
const noteOf = (p) => PRESETS.find((o) => o.value === p).note;

/** Gain of a cascade of two-pole resonators (one per formant) at f Hz, 1 at 0 Hz. */
function formantGain(f, formants) {
  const w = 2 * Math.PI * f;
  let g = 1;
  for (const [fc, bw] of formants) {
    const s = Math.PI * bw, w0 = 2 * Math.PI * fc;
    g *= (s * s + w0 * w0) / Math.sqrt((s * s + (w0 - w) ** 2) * (s * s + (w0 + w) ** 2));
  }
  return g;
}
/** Relative amplitude of the preset's spectral envelope at f Hz for fundamental f0 (before normalisation). */
function envelope(preset, f, f0) {
  const k = f / f0;
  switch (preset) {
    case 'Sine': return k < 1.5 ? 1 : 0;
    case 'Flute-like': return 10 ** (-12 * (k - 1) / 20);
    case 'Clarinet-like': case 'Sawtooth': return 1 / k;
    default: return formantGain(f, FORMANTS[preset].concat(HIGHER)) / k;
  }
}
/**
 * The tone for (preset, f0): harmonic numbers and amplitudes, scaled to RMS 1 (so the level control alone sets the
 * RMS), plus what the readouts need. amp[i] is the amplitude of sin(2π k f0 t) for k = ks[i].
 */
function tone(preset, f0) {
  const ks = [], amp = [];
  for (let k = 1; k * f0 <= F_SYN; k++) {
    if (preset === 'Sine' && k > 1) break;
    if (preset === 'Clarinet-like' && k % 2 === 0) continue;
    ks.push(k); amp.push(envelope(preset, k * f0, f0));
  }
  const norm = 1 / Math.sqrt(amp.reduce((s, a) => s + a * a / 2, 0));
  for (let i = 0; i < amp.length; i++) amp[i] *= norm;
  let peak = 0;   // largest |x| over one period, sampled finely
  for (let j = 0; j < 1024; j++) {
    const ph = 2 * Math.PI * j / 1024;
    let x = 0;
    for (let i = 0; i < ks.length; i++) x += amp[i] * Math.sin(ks[i] * ph);
    peak = Math.max(peak, Math.abs(x));
  }
  let num = 0, den = 0;   // amplitude-weighted spectral centroid (a strong H1 pulls it down, e.g. /i/ with F1 near F0)
  for (let i = 0; i < ks.length; i++) { num += ks[i] * f0 * amp[i]; den += amp[i]; }
  return { preset, f0, ks, amp, norm, peak, centroid: num / den };
}
const sample = (t, f0, gain, tn) => {   // the waveform at time t (s)
  let x = 0;
  for (let i = 0; i < tn.ks.length; i++) x += tn.amp[i] * Math.sin(2 * Math.PI * tn.ks[i] * f0 * t);
  return gain * x;
};
const dbOf = (a) => 20 * Math.log10(Math.max(a, 1e-9));
const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
function noteName(f) {
  const m = 69 + 12 * Math.log2(f / 440), r = Math.round(m), c = Math.round((m - r) * 100);
  return `${NOTES[((r % 12) + 12) % 12]}${Math.floor(r / 12) - 1}${c ? ` ${c > 0 ? '+' : '−'}${Math.abs(c)} ct` : ''}`;
}

/**
 * One tone playground. focus: 'pitch' | 'loud' | 'timbre' says which property has a control and gets highlighted.
 * A grey ghost shows the reference (pitch, loudness) or the previous preset (timbre), so the change reads in a still.
 */
function toneLab(focus) {
  return ({ root, views, controls, readouts }) => {
    const F0_REF = 220, LEVEL_REF = -24;
    let f0 = F0_REF, level = focus === 'loud' ? LEVEL_REF : -24;
    let preset = focus === 'timbre' ? 'Vowel /a/' : 'Sawtooth', prev = focus === 'timbre' ? 'Sine' : null;
    let tn = tone(preset, f0);
    const hot = css('--heat-4'), hotDeep = css('--heat-3'), ghostC = css('--color-muted', 0.55);
    const gainOf = (db) => 10 ** (db / 20);   // level is RMS in dB re full scale (a full-scale sine is −3 dBFS RMS)

    /* ---- sound ---- */
    let osc = null, amp = null;
    const wave = (c) => {
      const n = tn.ks[tn.ks.length - 1] + 1, re = new Float32Array(n + 1), im = new Float32Array(n + 1);
      tn.ks.forEach((k, i) => { im[k] = tn.amp[i]; });
      return c.createPeriodicWave(re, im, { disableNormalization: true });
    };
    function start() {
      const c = audio();
      osc = c.createOscillator(); amp = c.createGain();
      osc.setPeriodicWave(wave(c)); osc.frequency.value = f0; waveKey = `${preset}|${f0}`;
      amp.gain.setValueAtTime(0, c.currentTime); amp.gain.setTargetAtTime(gainOf(level), c.currentTime, 0.015);
      osc.connect(amp).connect(c.destination); osc.start();
      play.textContent = 'Stop';
    }
    function stop() {
      if (!osc) return;
      const c = actx, o = osc, g = amp;
      g.gain.setTargetAtTime(0, c.currentTime, 0.015);
      o.stop(c.currentTime + 0.1); o.onended = () => { o.disconnect(); g.disconnect(); };
      osc = amp = null;
      play.textContent = 'Play';
    }
    let waveKey = '';
    function sound() {   // follow the state while playing, with short glides instead of clicks
      if (!osc) return;
      const key = `${preset}|${f0}`;
      const c = actx, t = c.currentTime;
      osc.frequency.setTargetAtTime(f0, t, 0.01);
      amp.gain.setTargetAtTime(gainOf(level), t, 0.015);
      if (key !== waveKey) { waveKey = key; osc.setPeriodicWave(wave(c)); }   // a level change keeps the wave
    }
    const play = button(controls, { label: 'Play', primary: true, onClick: () => (osc ? stop() : start()) });
    stopOnLeave(root, () => !!osc, stop);

    /* ---- readouts ---- */
    const tiles = focus === 'pitch'
      ? [stat(readouts, { label: 'F0 (fundamental)', hot: true }), stat(readouts, { label: 'Period T = 1/F0' }), stat(readouts, { label: 'Nearest note' })]
      : focus === 'loud'
        ? [stat(readouts, { label: 'Level (RMS)', hot: true }), stat(readouts, { label: 'vs. reference' }), stat(readouts, { label: 'Peak amplitude' })]
        : [stat(readouts, { label: 'Spectral centroid (amplitude-weighted)', hot: true }), stat(readouts, { label: 'F0' }), stat(readouts, { label: 'Level (RMS)' })];
    function update() {
      tn = tone(preset, f0);
      if (focus === 'pitch') {
        tiles[0].set(fmt(f0, 1), ' Hz'); tiles[1].set(fmt(1000 / f0, 2), ' ms'); tiles[2].set(noteName(f0));
      } else if (focus === 'loud') {
        const d = level - LEVEL_REF;
        tiles[0].set(fmt(level, 0), ' dBFS');
        tiles[1].set(`${d > 0 ? '+' : d < 0 ? '−' : ''}${fmt(Math.abs(d), 0)} dB`, ` = ×${fmt(10 ** (d / 20), 2)} amplitude`);
        tiles[2].set(fmt(gainOf(level) * tn.peak, 3));
      } else {
        tiles[0].set(fmt(tn.centroid, 0), ' Hz'); tiles[1].set(fmt(f0, 0), ' Hz'); tiles[2].set(fmt(level, 0), ' dBFS');
      }
      sound(); left.redraw(); right.redraw();
    }

    /* ---- controls: one property each ---- */
    if (focus === 'pitch' || focus === 'timbre') {
      const semi = (f) => 12 * Math.log2(f / 55);
      slider(controls, { label: 'F0 (log scale, semitone steps)', min: 0, max: 48, step: 1, value: semi(f0), format: (v) => `${fmt(55 * 2 ** (v / 12), 1)} Hz`, onInput: (v) => { f0 = 55 * 2 ** (v / 12); update(); } });
    }
    if (focus === 'loud') {
      slider(controls, { label: 'Level (RMS, dB re full scale)', min: -54, max: -12, step: 1, value: level, format: (v) => `${fmt(v, 0)} dBFS`, onInput: (v) => { level = v; update(); } });
    }
    if (focus === 'timbre') {
      segmented(controls, { label: 'Timbre (same F0, same RMS level)', options: PRESETS, value: preset, onChange: (v) => { if (v !== preset) { prev = preset; preset = v; } update(); } });
    }

    /* ---- left: the waveform over a fixed 20 ms ---- */
    const left = view2D(views[0], (ctx, w, h) => {
      const p = plot(ctx, w, h, { x: [0, T_VIEW], y: [-Y_WAVE, Y_WAVE], xLabel: 'time (ms)', xTicks: 4, yTicks: 4, pad: { l: 48, r: 16, t: 60, b: 36 }, xFormat: (v) => fmt(v, 0), yFormat: (v) => fmt(v, 1) });
      label(ctx, 'pressure (× full scale)', 8, 44, { color: css('--color-muted') });
      ctx.save(); ctx.beginPath(); ctx.rect(p.pad.l, p.pad.t, p.iw, p.ih); ctx.clip();
      const trace = (fq, gain, t_, color, width) => {
        const pts = [];
        for (let i = 0; i <= 600; i++) { const ms = T_VIEW * i / 600; pts.push([ms, sample(ms / 1000, fq, gain, t_)]); }
        p.line(pts, { color, width });
      };
      // the grey ghost: the reference (pitch, loudness) or the previous preset (timbre)
      if (focus === 'pitch' && Math.abs(f0 - F0_REF) > 0.5) trace(F0_REF, gainOf(level), tone(preset, F0_REF), ghostC, 1.5);
      if (focus === 'loud' && level !== LEVEL_REF) trace(f0, gainOf(LEVEL_REF), tn, ghostC, 1.5);
      if (focus === 'timbre' && prev) trace(f0, gainOf(level), tone(prev, f0), ghostC, 1.5);
      trace(f0, gainOf(level), tn, focus === 'loud' ? hot : css('--color-ink'), 2);
      ctx.restore();
      const g = gainOf(level);
      if (focus === 'pitch') {   // one period, measured from the tone itself: it starts at t = 0 (all sines start there)
        const T = 1000 / f0;
        if (T <= T_VIEW) {
          ctx.save(); ctx.fillStyle = css('--heat-4', 0.16); ctx.fillRect(p.sx(0), p.pad.t, p.sx(T) - p.sx(0), p.ih); ctx.restore();
          hBracket(ctx, p.sx(0), p.sx(T), p.pad.t + 14, `T = ${fmt(T, 2)} ms`, hotDeep);
        }
        label(ctx, `${fmt(T_VIEW / T, 1)} periods in ${T_VIEW} ms`, w - 16, 44, { align: 'right', color: css('--color-muted') });
      } else if (focus === 'loud') {   // RMS level as a pair of dashed lines, and the peak
        const r = g;
        ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = hotDeep; ctx.lineWidth = 1.5;
        for (const s of [1, -1]) { const y = p.sy(s * Math.min(r, Y_WAVE)); ctx.beginPath(); ctx.moveTo(p.pad.l, y); ctx.lineTo(w - 16, y); ctx.stroke(); }
        ctx.restore();
        label(ctx, `dashed: ±RMS = ${fmt(r, 3)}`, w - 16, 44, { align: 'right', color: hotDeep, bold: true });   // above the plot: always clear
        label(ctx, 'grey: reference level', w - 16, 16, { align: 'right', color: css('--color-muted') });
      } else {
        label(ctx, `grey: ${prev}`, w - 16, 16, { align: 'right', color: css('--color-muted') });
      }
      if (focus === 'pitch' && Math.abs(f0 - F0_REF) > 0.5) label(ctx, `grey: ${F0_REF} Hz reference`, w - 16, 16, { align: 'right', color: css('--color-muted') });
    }, { label: 'Waveform: 20 ms of the tone' });

    /* ---- right: the spectrum, one stem per harmonic, dB re full scale ---- */
    const right = view2D(views[1], (ctx, w, h) => {
      const p = plot(ctx, w, h, { x: [0, F_VIEW], y: [DB_FLOOR, 0], xLabel: 'frequency (Hz)', xTicks: 4, yTicks: 4, pad: { l: 48, r: 16, t: 60, b: 36 }, xFormat: (v) => fmt(v, 0), yFormat: (v) => fmt(v, 0) });
      const g = gainOf(level);
      label(ctx, 'dB re full scale, per harmonic', 8, 44, { color: css('--color-muted') });
      const ticks = (t_, fq, gain, color) => {   // a grey dash at each harmonic's reference height
        ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 3;
        t_.ks.forEach((k, i) => {
          const f = k * fq; if (f > F_VIEW) return;
          const y = p.sy(Math.max(DB_FLOOR, dbOf(gain * t_.amp[i])));
          ctx.beginPath(); ctx.moveTo(p.sx(f) - 6, y); ctx.lineTo(p.sx(f) + 6, y); ctx.stroke();
        });
        ctx.restore();
      };
      const stems = (t_, fq, gain, color, width, dots) => {
        ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width;
        t_.ks.forEach((k, i) => {
          const f = k * fq; if (f > F_VIEW) return;
          const y = p.sy(Math.max(DB_FLOOR, dbOf(gain * t_.amp[i])));
          ctx.beginPath(); ctx.moveTo(p.sx(f), p.sy(DB_FLOOR)); ctx.lineTo(p.sx(f), y); ctx.stroke();
          if (dots) { ctx.beginPath(); ctx.arc(p.sx(f), y, 3, 0, 2 * Math.PI); ctx.fill(); }
        });
        ctx.restore();
      };
      const curve = (pre, fq, t_, gain, color, width, dash = []) => {
        if (pre === 'Sine') return;
        const pts = [];
        for (let f = FORMANTS[pre] ? Math.min(0.7 * fq, 150) : 0.7 * fq; f <= F_VIEW; f += 10) pts.push([f, Math.max(DB_FLOOR, dbOf(gain * t_.norm * envelope(pre, f, fq)))]);
        ctx.save(); ctx.beginPath(); ctx.rect(p.pad.l, p.pad.t, p.iw, p.ih); ctx.clip();
        p.line(pts, { color, width, dash }); ctx.restore();
      };
      if (focus === 'pitch') {
        if (Math.abs(f0 - F0_REF) > 0.5) {
          stems(tone(preset, F0_REF), F0_REF, g, ghostC, 1, false);
          label(ctx, `grey: ${F0_REF} Hz reference`, w - 16, 16, { align: 'right', color: css('--color-muted') });
        }
        stems(tn, f0, g, css('--color-ink'), 2, true);
        // the spacing between neighbouring harmonics, which is F0 itself
        // too narrow to see at low F0: bracket n spacings instead (n = 1, 2, 5 or 10, the first that is >= 18 px wide)
        const gap = p.sx(2 * f0) - p.sx(f0), nSp = [1, 2, 5, 10].find((m) => m * gap >= 18) ?? 10;
        const y = Math.max(p.pad.t + 14, p.sy(dbOf(g * tn.amp[0])) - 28), a = p.sx(f0), b = p.sx((1 + nSp) * f0);
        const txt = nSp === 1 ? `spacing = F0 = ${fmt(f0, 0)} Hz` : `${nSp} spacings = ${nSp}·F0 = ${fmt(nSp * f0, 0)} Hz`;
        if ((1 + nSp) * f0 <= F_VIEW) hBracket(ctx, a, b, y, txt, hotDeep);
        ctx.save(); ctx.strokeStyle = css('--heat-4', 0.9); ctx.lineWidth = 2.5;
        for (const f of [f0, (1 + nSp) * f0]) if (f <= F_VIEW) { ctx.beginPath(); ctx.moveTo(p.sx(f), p.sy(DB_FLOOR)); ctx.lineTo(p.sx(f), y + 6); ctx.stroke(); }
        ctx.restore();
        const n = tn.ks.filter((k) => k * f0 <= F_VIEW).length;
        label(ctx, `${n} harmonics below ${F_VIEW / 1000} kHz`, w - 16, 44, { align: 'right', color: css('--color-muted') });
      } else if (focus === 'loud') {
        stems(tn, f0, g, hot, 2, true);
        if (level !== LEVEL_REF) ticks(tn, f0, gainOf(LEVEL_REF), css('--color-muted'));
        const d = level - LEVEL_REF, y0 = p.sy(dbOf(gainOf(LEVEL_REF) * tn.amp[0])), y1 = p.sy(dbOf(g * tn.amp[0])), x = p.sx(f0) + 14;
        if (d !== 0) {
          ctx.save(); ctx.strokeStyle = hotDeep; ctx.fillStyle = hotDeep; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke();
          const s = y1 < y0 ? 1 : -1;
          ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x - 4, y1 + 7 * s); ctx.lineTo(x + 4, y1 + 7 * s); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
        // above the highest stem or reference dash (the first harmonic is the tallest of both), clear of everything
        label(ctx, d === 0 ? 'reference level' : `every harmonic ${d > 0 ? '+' : '−'}${fmt(Math.abs(d), 0)} dB`, x - 4, Math.max(p.pad.t + 8, Math.min(y0, y1) - 16), { color: hotDeep, bold: true });
        label(ctx, 'grey: reference level', w - 16, 16, { align: 'right', color: css('--color-muted') });
      } else {
        if (prev) { stems(tone(prev, f0), f0, g, ghostC, 3, false); curve(prev, f0, tone(prev, f0), g, ghostC, 1.5, [5, 4]); }
        curve(preset, f0, tn, g, hot, 2.5);
        stems(tn, f0, g, css('--color-ink'), 2, true);
        if (FORMANTS[preset]) {
          FORMANTS[preset].forEach(([fc], i) => {
            const x = p.sx(fc);
            ctx.save(); ctx.setLineDash([3, 4]); ctx.strokeStyle = hotDeep; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(x, p.pad.t + 8 + 16 * (i % 2) + 8); ctx.lineTo(x, p.sy(DB_FLOOR)); ctx.stroke(); ctx.restore();
            label(ctx, `F${i + 1} ${fc} Hz`, x, p.pad.t + 2 + 16 * (i % 2), { align: 'center', color: hotDeep, bold: true });
          });
        }
        label(ctx, noteOf(preset), w - 16, 44, { align: 'right', color: hotDeep, bold: true });
        if (prev) label(ctx, `grey: ${prev}`, w - 16, 16, { align: 'right', color: css('--color-muted') });
      }
    }, { label: 'Spectrum: one stem per harmonic' });

    update();
  };
}
demo('sp-terms-pitch', toneLab('pitch'));
demo('sp-terms-loud', toneLab('loud'));
demo('sp-terms-timbre', toneLab('timbre'));

/* ------------------------------------------------------------------ */
/* sp-terms-voice: the same words, measured on real speech              */
/* ------------------------------------------------------------------ */
const HOP_S = 0.01;          // one analysis frame every 10 ms
const F0_MIN = 60, F0_MAX = 400;
const VOICE_DB = 35;         // a frame within this many dB of the loudest is sound (voiced or unvoiced), else silent
const SPEC_TOP = 8000;       // Hz shown: the whole band where speech has energy, fricative hiss included
const SPEC_N = 512;          // FFT size for the spectrogram (23 ms at 22.05 kHz)
const HI_HZ = 3000, HI_SHARE = 0.3;   // a frame without F0 is "hiss" when >= 30 % of its power lies above 3 kHz
const F0_TICKS = [50, 60, 75, 100, 125, 150, 200, 250, 300, 400];
const VOICE_PAD = { l: 48, r: 16 };

/** In-place radix-2 FFT of re/im (length a power of two). */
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
async function clipBytes(url) {
  try { return await (await fetch(url)).arrayBuffer(); }
  catch (err) {   // a data: URI can always be unpacked by hand
    const m = /^data:[^,]*;base64,(.*)$/s.exec(url);
    if (!m) throw err;
    const bin = atob(m[1]), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
}

/**
 * Frame-by-frame F0 estimate by normalised autocorrelation (40 ms frames, 10 ms hop, 60-400 Hz), on the clip
 * decimated by 2. A frame is voiced when its best normalised correlation is at least 0.6 and its level is within
 * 35 dB of the loudest frame. Octave guard: a lag at 1/2 or 1/3 of the best that correlates almost as well wins.
 * Then a 5-frame median over voiced neighbours, and voiced runs shorter than 40 ms are dropped.
 * Returns { f0: Float32Array (0 = unvoiced), db: Float32Array (frame RMS, dBFS), corr }.
 */
function analyseVoice(x, sr) {
  const r = sr / 2, n = Math.floor(x.length / 2), d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = 0.25 * (x[Math.max(0, 2 * i - 1)] + 2 * x[2 * i] + x[Math.min(x.length - 1, 2 * i + 1)]);
  const hop = HOP_S * r, W = Math.round(0.04 * r), lagLo = Math.floor(r / F0_MAX), lagHi = Math.ceil(r / F0_MIN);
  const frames = Math.floor(x.length / sr / HOP_S) + 1;
  const f0 = new Float32Array(frames), db = new Float32Array(frames), corr = new Float32Array(frames);
  const seg = new Float32Array(W + lagHi), rr = new Float32Array(lagHi + 2);
  for (let f = 0; f < frames; f++) {
    const s0 = Math.round(f * hop - W / 2);
    let mean = 0;
    for (let i = 0; i < seg.length; i++) { const j = s0 + i; seg[i] = j >= 0 && j < n ? d[j] : 0; mean += seg[i]; }
    mean /= seg.length;
    let e0 = 0;
    for (let i = 0; i < seg.length; i++) seg[i] -= mean;
    for (let i = 0; i < W; i++) e0 += seg[i] * seg[i];
    // frame level from the full-rate signal over the same 40 ms
    let ss = 0, cnt = 0;
    for (let j = Math.max(0, 2 * s0), e = Math.min(x.length, 2 * (s0 + W)); j < e; j++) { ss += x[j] * x[j]; cnt++; }
    db[f] = 10 * Math.log10(ss / Math.max(1, cnt) + 1e-12);
    let et = 0;
    for (let i = lagLo; i < lagLo + W; i++) et += seg[i] * seg[i];
    let best = -1, bestLag = 0;
    for (let lag = lagLo; lag <= lagHi; lag++) {
      let c = 0;
      for (let i = 0; i < W; i++) c += seg[i] * seg[i + lag];
      rr[lag] = c / Math.sqrt(e0 * et + 1e-12);
      if (rr[lag] > best) { best = rr[lag]; bestLag = lag; }
      et += seg[lag + W] * seg[lag + W] - seg[lag] * seg[lag];   // energy of the window shifted one more sample
    }
    for (const div of [3, 2]) {   // octave guard: prefer the shortest lag that does nearly as well
      const l = Math.round(bestLag / div);
      if (l < lagLo) continue;
      let m = l;
      for (let k = Math.max(lagLo, l - 2); k <= Math.min(lagHi, l + 2); k++) if (rr[k] > rr[m]) m = k;
      if (rr[m] >= 0.9 * best) { bestLag = m; best = rr[m]; break; }
    }
    let lag = bestLag;   // parabolic interpolation around the peak
    if (bestLag > lagLo && bestLag < lagHi) {
      const a = rr[bestLag - 1], b = rr[bestLag], c = rr[bestLag + 1], den = a - 2 * b + c;
      if (den < 0) lag += 0.5 * (a - c) / den;
    } else best = 0;   // the peak sits on a search bound (60 or 400 Hz): not a real period, so no F0 for this frame
    corr[f] = best;
    f0[f] = r / lag;
  }
  const top = db.reduce((m, v) => Math.max(m, v), -Infinity);
  const voiced = (f) => corr[f] >= 0.6 && db[f] > top - VOICE_DB;
  const raw = f0.map((v, f) => (voiced(f) ? v : 0));
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    if (!raw[f]) continue;
    const near = [];
    for (let k = f - 2; k <= f + 2; k++) if (k >= 0 && k < frames && raw[k]) near.push(raw[k]);
    near.sort((a, b) => a - b);
    out[f] = near[near.length >> 1];
  }
  for (let f = 0; f < frames;) {   // drop voiced runs shorter than 4 frames
    if (!out[f]) { f++; continue; }
    let e = f; while (e < frames && out[e]) e++;
    if (e - f < 4) out.fill(0, f, e);
    f = e;
  }
  return { f0: out, db, corr, top };
}
/** Spectrogram 0-SPEC_TOP Hz (SPEC_N-point Hann window), one column per 10 ms frame, drawn into an offscreen canvas.
 *  Also returns, per frame, the share of the power that lies above HI_HZ (where fricative hiss lives). */
function spectrogram(x, sr, frames) {
  const n = SPEC_N, bins = Math.min(n / 2, Math.round(SPEC_TOP / (sr / n))) + 1, hop = HOP_S * sr, hiBin = Math.round(HI_HZ / (sr / n));
  const win = new Float32Array(n);
  for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
  const re = new Float32Array(n), im = new Float32Array(n), db = new Float32Array(frames * bins), hiFrac = new Float32Array(frames);
  let top = -Infinity;
  for (let f = 0; f < frames; f++) {
    const s0 = Math.round(f * hop - n / 2);
    for (let i = 0; i < n; i++) { const j = s0 + i; re[i] = j >= 0 && j < x.length ? x[j] * win[i] : 0; im[i] = 0; }
    fft(re, im);
    let all = 1e-20, hi = 0;
    for (let k = 1; k < bins; k++) {
      const pw = re[k] * re[k] + im[k] * im[k], v = 10 * Math.log10(pw + 1e-18);
      db[f * bins + k] = v; if (v > top) top = v;
      all += pw; if (k >= hiBin) hi += pw;
    }
    db[f * bins] = db[f * bins + 1];
    hiFrac[f] = hi / all;
  }
  const range = 60, canvas = document.createElement('canvas');
  canvas.width = frames; canvas.height = bins;
  const c2 = canvas.getContext('2d'), img = c2.createImageData(frames, bins), px = img.data;
  for (let f = 0; f < frames; f++) for (let k = 0; k < bins; k++) {
    const t = Math.max(0, Math.min(1, (db[f * bins + k] - top + range) / range)), c = heatRgb(t), o = ((bins - 1 - k) * frames + f) * 4;
    px[o] = c[0] * 255; px[o + 1] = c[1] * 255; px[o + 2] = c[2] * 255; px[o + 3] = 255;
  }
  c2.putImageData(img, 0, 0);
  canvas.shown = (bins - 1) * sr / n;
  canvas.hiFrac = hiFrac;
  return canvas;
}

demo('sp-terms-voice', ({ root, views, controls, readouts }) => {
  const clip = root.querySelector('audio');
  const words = JSON.parse(clip.dataset.words || '[]').map(([w, s, e]) => ({ w: w.replace(/[.,!?;:]+$/, ''), s, e }));
  let buffer = null, dur = 0, A = null, spec = null, status = 'Decoding the clip…', state = null, fAxis = null;
  let source = null, playing = false, pos = 0, t0 = 0, p0 = 0, raf = 0;

  const sF0 = stat(readouts, { label: 'F0 here (estimate)', hot: true });
  const sDb = stat(readouts, { label: 'Level here' });
  const sRange = stat(readouts, { label: 'F0 range (5–95 %)' });
  const sRate = stat(readouts, { label: 'Speaking rate' });

  const now = () => (playing ? Math.min(dur, p0 + actx.currentTime - t0) : pos);
  const xOf = (t, w) => VOICE_PAD.l + (dur ? t / dur : 0) * (w - VOICE_PAD.l - VOICE_PAD.r);
  const frameAt = (t) => Math.max(0, Math.min(A.f0.length - 1, Math.round(t / HOP_S)));
  const message = (ctx, w, h) => label(ctx, status, w / 2, h / 2, { align: 'center', color: css('--color-muted') });
  const playhead = (ctx, w, y0, y1) => {
    const px = xOf(now(), w);
    ctx.save(); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, y0); ctx.lineTo(px, y1); ctx.stroke(); ctx.restore();
  };
  // one classifier for the strip and the readouts (see classify() below)
  const STATES = { v: 'voiced', u: 'unvoiced (hiss)', n: 'no pitch found', s: 'silent' };
  const stateColor = (k) => (k === 'v' ? css('--color-ink') : k === 'u' ? css('--heat-4') : k === 'n' ? css('--color-ink', 0.35) : css('--color-ink', 0.1));

  /* ---- top: the spectrogram over the whole band, so the hiss of unvoiced sounds shows ---- */
  const top = view2D(views[0], (ctx, w, h) => {
    if (!spec) { message(ctx, w, h); return; }
    const y0 = 46, y1 = h - 8, iw = w - VOICE_PAD.l - VOICE_PAD.r, yOf = (hz) => y1 - hz / spec.shown * (y1 - y0);
    const colW = iw * HOP_S / dur;
    ctx.save(); ctx.beginPath(); ctx.rect(VOICE_PAD.l, y0, iw, y1 - y0); ctx.clip();
    ctx.drawImage(spec, VOICE_PAD.l - colW / 2, yOf(spec.shown) - (y1 - y0) / (spec.height - 1) / 2, spec.width * colW, (y1 - y0) * spec.height / (spec.height - 1));
    ctx.restore();
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (let k = 0; k <= spec.shown / 1000 + 1e-6; k += 2) ctx.fillText(`${k}`, VOICE_PAD.l - 6, yOf(k * 1000));
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    playhead(ctx, w, y0, y1);
  }, { label: `Spectrogram, frequency 0–${SPEC_TOP / 1000} kHz (${Math.round(SPEC_N / 22.05)} ms window): unvoiced = noise above ${HI_HZ / 1000} kHz, no F0` });

  /* ---- bottom: F0 on its own log axis, voicing, level and word durations (all vector) ---- */
  const bottom = view2D(views[1], (ctx, w, h) => {
    if (!A) { message(ctx, w, h); return; }
    const iw = w - VOICE_PAD.l - VOICE_PAD.r, wy = h - 38, wh = 20, fy0 = 44, room = wy - 8 - fy0;
    const fy1 = fy0 + Math.round(room * 0.55), vy = fy1 + 10, vh = 12, ly0 = vy + vh + 10, ly1 = wy - 8;
    const colW = iw * HOP_S / dur + 0.5;
    // legend for the strip, top right
    ctx.font = ctx.font.replace(/^600 /, '');
    let lx = w - VOICE_PAD.r;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    for (const k of ['s', 'n', 'u', 'v']) {
      ctx.fillStyle = css('--color-ink-2'); ctx.fillText(STATES[k], lx, 18);
      lx -= ctx.measureText(STATES[k]).width + 6;
      ctx.fillStyle = stateColor(k); ctx.fillRect(lx - 10, 13, 10, 10);
      if (k === 's') { ctx.strokeStyle = css('--color-ink', 0.3); ctx.lineWidth = 1; ctx.strokeRect(lx - 9.5, 13.5, 9, 9); }
      lx -= 22;
    }
    // F0 contour on a log axis: equal heights are equal musical intervals
    const [lo, hi] = fAxis, fOf = (hz) => fy1 - Math.log(hz / lo) / Math.log(hi / lo) * (fy1 - fy0);
    ctx.lineWidth = 1;
    for (const hz of F0_TICKS) {
      if (hz < lo || hz > hi) continue;
      const y = Math.round(fOf(hz)) + 0.5;
      ctx.strokeStyle = css('--color-ink', 0.1); ctx.beginPath(); ctx.moveTo(VOICE_PAD.l, y); ctx.lineTo(w - VOICE_PAD.r, y); ctx.stroke();
      ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'right'; ctx.fillText(`${hz}`, VOICE_PAD.l - 6, y);
    }
    ctx.strokeStyle = css('--color-ink', 0.3); ctx.beginPath(); ctx.moveTo(VOICE_PAD.l + 0.5, fy0); ctx.lineTo(VOICE_PAD.l + 0.5, fy1); ctx.stroke();
    ctx.save(); ctx.beginPath(); ctx.rect(VOICE_PAD.l, fy0 - 4, iw, fy1 - fy0 + 8); ctx.clip();
    ctx.beginPath();
    let on = false;
    for (let f = 0; f < A.f0.length; f++) {
      const v = A.f0[f];
      if (!v) { on = false; continue; }
      const x = xOf(f * HOP_S, w), y = fOf(v);
      if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      on = true;
    }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.lineWidth = 7; ctx.strokeStyle = css('--color-paper', 0.9); ctx.stroke();
    ctx.lineWidth = 3.5; ctx.strokeStyle = css('--heat-3'); ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'left';
    // voiced / unvoiced / silent strip
    for (let f = 0; f < state.length; f++) { ctx.fillStyle = stateColor(state[f]); ctx.fillRect(xOf((f - 0.5) * HOP_S, w), vy, colW, vh); }
    // level contour
    const dLo = Math.ceil((A.top - 50) / 10) * 10, yOf = (v) => ly1 - Math.max(0, Math.min(1, (v - dLo) / (A.top - dLo))) * (ly1 - ly0);
    ctx.beginPath(); ctx.moveTo(xOf(0, w), ly1);
    for (let f = 0; f < A.db.length; f++) ctx.lineTo(xOf(f * HOP_S, w), yOf(A.db[f]));
    ctx.lineTo(xOf((A.db.length - 1) * HOP_S, w), ly1); ctx.closePath();
    ctx.fillStyle = css('--heat-4', 0.4); ctx.fill();
    ctx.beginPath();
    for (let f = 0; f < A.db.length; f++) { const x = xOf(f * HOP_S, w), y = yOf(A.db[f]); if (f) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.strokeStyle = css('--heat-3'); ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText(`${fmt(A.top, 0)}`, VOICE_PAD.l - 6, yOf(A.top));
    ctx.fillText(`${fmt(dLo, 0)}`, VOICE_PAD.l - 6, ly1);
    ctx.textAlign = 'left';
    label(ctx, 'level (dBFS)', xOf(2.02, w), (ly0 + ly1) / 2, { color: css('--color-ink-2') });   // in the pause between the sentences
    // word bands: duration
    ctx.font = `600 ${ctx.font}`;
    words.forEach((wd, i) => {
      const a = xOf(wd.s, w), b = xOf(wd.e, w);
      ctx.fillStyle = i % 2 ? css('--color-ink', 0.14) : css('--color-ink', 0.24);
      ctx.fillRect(a + 0.5, wy, Math.max(1, b - a - 1), wh);
      ctx.save(); ctx.beginPath(); ctx.rect(a, wy, b - a, wh); ctx.clip();
      ctx.fillStyle = css('--color-ink'); ctx.textAlign = 'center'; ctx.fillText(wd.w, (a + b) / 2, wy + wh / 2);
      ctx.restore();
    });
    ctx.font = ctx.font.replace('600 ', '');
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    for (let s = 0; s <= dur; s++) ctx.fillText(`${s} s`, xOf(s, w), h - 4);
    playhead(ctx, w, fy0, wy + wh);
    const f = frameAt(now());
    if (A.f0[f]) { ctx.fillStyle = css('--color-ink'); ctx.beginPath(); ctx.arc(xOf(now(), w), fOf(A.f0[f]), 4.5, 0, 2 * Math.PI); ctx.fill(); }
  }, { label: 'F0 estimate in Hz (log axis), voicing, level, words' });

  function readHere() {
    if (!A) return;
    const f = frameAt(now()), v = A.f0[f];
    if (v) sF0.set(fmt(v, 0), ' Hz'); else sF0.set(STATES[state[f]]);
    if (state[f] === 's') sDb.set('silent'); else sDb.set(fmt(A.db[f], 0), ' dBFS');
  }
  const redraw = () => { readHere(); top.redraw(); bottom.redraw(); };

  /* ---- playback, as in js/extra/45_audio.js: started only by a click, stopped when the slide is left ---- */
  const loop = () => { raf = 0; if (!playing) return; redraw(); raf = requestAnimationFrame(loop); };
  function halt() {
    if (!playing) return;
    pos = now(); playing = false;
    source.onended = null; source.stop(); source.disconnect(); source = null;
    cancelAnimationFrame(raf); raf = 0;
  }
  function start() {
    if (!buffer || playing) return;
    const c = audio();
    if (pos >= dur - 0.02) pos = 0;
    const node = c.createBufferSource();
    node.buffer = buffer; node.connect(c.destination);
    node.onended = () => { if (source === node) { halt(); pos = dur; idle(); } };
    source = node; p0 = pos; t0 = c.currentTime; playing = true;
    node.start(0, pos);
    play.textContent = 'Pause';
    if (!raf) raf = requestAnimationFrame(loop);
  }
  function idle() { play.textContent = 'Play'; redraw(); }
  function pause() { halt(); idle(); }
  const play = button(controls, { label: 'Play', primary: true, onClick: () => (playing ? pause() : start()) });
  play.disabled = true;
  stopOnLeave(root, () => playing, pause);

  for (const v of [top, bottom]) {   // click or drag to seek
    v.canvas.style.cursor = 'ew-resize'; v.canvas.style.touchAction = 'none';
    let resume = false, held = false;
    const letGo = () => { if (held && resume) start(); held = resume = false; };
    v.onPointer(({ x, type, down }) => {
      if (!A) return;
      if (type === 'down') { held = true; resume = playing; halt(); }
      if (type === 'up' || type === 'leave') { letGo(); return; }
      if (!down || !held) return;
      const { width } = v.size();
      pos = Math.max(0, Math.min(dur, (x - VOICE_PAD.l) / (width - VOICE_PAD.l - VOICE_PAD.r) * dur));
      redraw();
    });
    v.canvas.addEventListener('pointercancel', letGo);
  }

  (async () => {
    try {
      const bytes = await clipBytes(clip.currentSrc || clip.src);
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      buffer = await new Offline(1, 1, 22050).decodeAudioData(bytes);
      const sr = buffer.sampleRate, x = new Float32Array(buffer.length);
      for (let c = 0; c < buffer.numberOfChannels; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < d.length; i++) x[i] += d[i] / buffer.numberOfChannels; }
      dur = buffer.duration;
      const t = performance.now();
      A = analyseVoice(x, sr);
      spec = spectrogram(x, sr, A.f0.length);
      // voiced: an F0 was found. silent: more than VOICE_DB below the loudest frame (the estimator's own level gate).
      // In between, no F0: unvoiced when at least HI_SHARE of the power is above HI_HZ (fricative hiss), otherwise
      // 'no pitch found' (onsets, decays, creak, closures: the estimator declined, which is not the same as unvoiced)
      state = Array.from(A.f0, (v, f) => (v ? 'v' : A.db[f] <= A.top - VOICE_DB ? 's' : spec.hiFrac[f] >= HI_SHARE ? 'u' : 'n'));
      root.dataset.analyseMs = Math.round(performance.now() - t);
      const vs = [...A.f0].filter((v) => v > 0).sort((a, b) => a - b);
      if (vs.length) {
        const q = (p) => vs[Math.min(vs.length - 1, Math.floor(p * vs.length))], a = q(0.05), b = q(0.95);
        sRange.set(`${fmt(a, 0)}–${fmt(b, 0)}`, ` Hz (${fmt(12 * Math.log2(b / a), 0)} semitones)`);
        // the F0 axis: the measured range with a margin, so the contour fills the strip
        fAxis = [Math.max(F0_MIN * 0.9, Math.min(q(0.01), a / 1.15) / 1.1), Math.min(F0_MAX * 1.1, Math.max(q(0.99), b * 1.15) * 1.1)];
      } else fAxis = [F0_MIN, F0_MAX];
      if (words.length) sRate.set(fmt(words.length / (words[words.length - 1].e - words[0].s), 1), ' words/s');
      play.disabled = false;
      redraw();
    } catch (err) {
      console.error('sp-terms-voice: could not decode the clip', err);
      status = `Could not decode the clip: ${err.message}`;
      redraw();
    }
  })();
});
