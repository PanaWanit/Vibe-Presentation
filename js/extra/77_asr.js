// Scenes "ai-asr" and "ai-asr-zoom": word timestamps from a speech recogniser, shown karaoke style, with the
// spectrogram and the phonemes of each word under it.
// The transcript is written by src/content/77_asr.py with each word's start / end / confidence and its phonemes
// (IPA + sound class) on its <span>. The hidden <audio> element plays the clip; while it plays, a
// requestAnimationFrame loop reads audio.currentTime, marks the word being spoken (.is-now) and the ones already
// said (.is-past), and moves the playhead.
// The clip is decoded once from the element's own URL (http in the dev build, a data: URI in the single-file build).
// From the samples the page computes the spectrogram (own FFT, js/extra/77_align.js) and places the phonemes on it:
// the phoneme boundaries are estimated here from the spectrum, and the slide says so. A word then runs from its first
// phoneme to its last, and that span drives the highlight, so the lit word always sits over its own sounds; Whisper's
// word times are drawn as a reference row and the gap between the two is measured and shown.
// If decoding fails the transcript and Whisper's word bands still work.
import { demo, view2D, segmented, button, stat, css, heatRgb, fmt } from '../core.js';
import { stft, align, proportional, measure, CLASSES } from './77_align.js';

const F_MAX = 8000;      // Hz shown: formants sit below 3.5 kHz, the hiss of s / z above 4 kHz
const RANGE_DB = 50;     // dB below the loudest bin that still gets colour
const TILT = { from: 500, max: 15 };   // display only: +6 dB per octave above 500 Hz (pre-emphasis, as phoneticians do), so upper formants show
const PAD = { l: 56, r: 14, top: 26 };
const AXIS_H = 18;
// Sound classes as colours (tokens only), the same on both slides: [token, alpha, legend name]. Stops take the ink
// colour (a gap), so their label is drawn in the paper colour.
const LOOK = {
  vowel: ['--heat-4', 0.62, 'vowel'], approximant: ['--heat-2', 0.95, 'liquid / nasal'], nasal: ['--heat-2', 0.95, 'liquid / nasal'],
  sibilant: ['--color-success', 0.62, 'hiss: s, z'], fricative: ['--color-muted', 0.3, 'weak fricative'],
  stop: ['--color-ink', 0.8, 'stop: gap, burst'], vstop: ['--color-ink', 0.8, 'stop: gap, burst'],
};
const LEGEND = ['vowel', 'approximant', 'sibilant', 'fricative', 'stop'];
const fillOf = (cls) => css(LOOK[cls][0], LOOK[cls][1]);
const inkOf = (cls) => css(LOOK[cls][0] === '--color-ink' ? '--color-paper' : '--color-ink');
// The zoom slide's two analysis windows (samples at the clip's rate): short = wideband (sharp in time, bursts show),
// long = narrowband (sharp in frequency, harmonics show).
const WINDOWS = { short: { win: 128, n: 512, hop: 32 }, long: { win: 512, n: 1024, hop: 32 } };
const LOUD = document.documentElement.dataset.theme === 'dark' ? 'brighter' : 'darker';   // the heat ramp runs the other way in the dark theme
const bare = (w) => w.replace(/[.,!?;:]+$/, '');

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

function readWords(root) {
  const spans = [...root.querySelectorAll('.asr__w')];
  const words = spans.map((s) => ({
    w: s.dataset.w, start: Number(s.dataset.s), end: Number(s.dataset.e), p: Number(s.dataset.p),
    phones: (s.dataset.ph || '').split(' ').filter(Boolean).map((x) => { const i = x.lastIndexOf(':'); return { ipa: x.slice(0, i), cls: x.slice(i + 1) }; }),
  }));
  return { spans, words };
}

/* ---- the clip, decoded and analysed once for both slides ---- */
const clips = new Map();
function loadClip(audio, words) {
  const url = audio.currentSrc || audio.src;
  if (!clips.has(url)) clips.set(url, (async () => {
    const bytes = await clipBytes(url);
    const blobUrl = url.startsWith('data:') ? '' : URL.createObjectURL(new Blob([bytes.slice(0)], { type: 'audio/mpeg' }));
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const buffer = await new Offline(1, 1, 22050).decodeAudioData(bytes);   // decoding detaches bytes; the blob has its own copy
    const samples = new Float32Array(buffer.length);
    for (let c = 0; c < buffer.numberOfChannels; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < d.length; i++) samples[i] += d[i] / buffer.numberOfChannels; }
    const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-6), sr = buffer.sampleRate;
    const S = stft(samples, sr);
    let segs = null, estimated = true;
    try { segs = align(S, words); } catch (err) { console.warn('ai-asr: phoneme placement failed', err); }
    if (!segs) { segs = proportional(words); estimated = false; }
    segs.forEach((s) => { s.m = measure(S, s); });
    // a word, as heard: from its first phoneme to its last
    const own = words.map((w, i) => { const g = segs.filter((x) => x.word === i); return g.length ? { start: g[0].start, end: g[g.length - 1].end } : { start: w.start, end: w.end }; });
    return { samples, sr, dur: buffer.duration, peak, S, top: specTop(S), segs, own, estimated, blobUrl, fine: {} };
  })());
  return clips.get(url);
}

/* ---- spectrogram picture: one pixel per (frame, bin) up to F_MAX, colour = dB below `top` ---- */
let LUT = null;
const tiltOf = (f) => Math.min(TILT.max, Math.max(0, 20 * Math.log10(Math.max(f, 1) / TILT.from)));
/** Loudest displayed value of a spectrum, after the display tilt: the 0 dB of the colour scale. */
function specTop(S) {
  const hz = S.sr / S.n, rows = Math.min(S.bins, Math.round(F_MAX / hz) + 1);
  let top = -Infinity;
  for (let k = 0; k < rows; k++) { const g = tiltOf(k * hz); for (let f = 0; f < S.frames; f++) { const v = S.db[f * S.bins + k] + g; if (v > top) top = v; } }
  return top;
}
function specImage(S, top) {
  if (!LUT) {
    LUT = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) { const c = heatRgb(i / 255); LUT[i * 3] = c[0] * 255; LUT[i * 3 + 1] = c[1] * 255; LUT[i * 3 + 2] = c[2] * 255; }
  }
  const hz = S.sr / S.n, rows = Math.min(S.bins, Math.round(F_MAX / hz) + 1);
  const cv = document.createElement('canvas');
  cv.width = S.frames; cv.height = rows;
  const c2 = cv.getContext('2d'), image = c2.createImageData(S.frames, rows), px = image.data;
  for (let k = 0; k < rows; k++) {
    const g = tiltOf(k * hz) - top + RANGE_DB;
    for (let f = 0; f < S.frames; f++) {
      const t = Math.max(0, Math.min(1, (S.db[f * S.bins + k] + g) / RANGE_DB));
      const c = Math.round(t * 255) * 3, o = ((rows - 1 - k) * S.frames + f) * 4;   // row 0 is the highest frequency
      px[o] = LUT[c]; px[o + 1] = LUT[c + 1]; px[o + 2] = LUT[c + 2]; px[o + 3] = 255;
    }
  }
  c2.putImageData(image, 0, 0);
  return { cv, rows, fTop: (rows - 0.5) * hz, dt: S.hop / S.sr };
}
/** A finer spectrogram of the whole clip for one of WINDOWS, made on first use: { img, ms (window length) }. */
function fineSpec(clip, kind) {
  if (!clip.fine[kind]) { const S = stft(clip.samples, clip.sr, WINDOWS[kind]); clip.fine[kind] = { img: specImage(S, specTop(S)), ms: S.win / S.sr * 1000 }; }
  return clip.fine[kind];
}
/** Draw the part of a spectrogram picture between times a and b (seconds from its first frame) into a box. */
function drawSpec(ctx, img, a, b, x, y, w, h) {
  const fa = a / img.dt + 0.5, fb = b / img.dt + 0.5;            // frame f covers (f - 0.5 .. f + 0.5) * dt
  const sa = Math.max(0, fa), sb = Math.min(img.cv.width, fb);
  if (sb <= sa) return;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img.cv, sa, 0, sb - sa, img.rows, x + (sa - fa) / (fb - fa) * w, y, (sb - sa) / (fb - fa) * w, h);
}
function freqAxis(ctx, img, x, y, h) {
  ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let k = 0; k * 1000 <= F_MAX; k += 2) {
    const yy = y + h - k * 1000 / img.fTop * h;
    ctx.fillText(k === F_MAX / 1000 ? `${k} kHz` : `${k}`, x - 7, Math.max(y + 6, Math.min(y + h - 5, yy)));
    ctx.fillRect(x - 4, yy - 0.5, 4, 1);
  }
}
/** If the spectrum could not place the phonemes, the credit line must not claim that it did. */
function creditFor(root, clip) {
  const p = root.querySelector('.asr__credit');
  if (p && !clip.estimated) p.textContent = p.textContent.replace(/phoneme edges:[^·]*/, 'phoneme edges: each word split evenly by sound type (spectrum placement failed) ');
}
const describe = (seg, kind = 'long') => `${CLASSES[seg.cls].name}: ${(kind === 'short' && CLASSES[seg.cls].hintShort) || CLASSES[seg.cls].hint}`;
/** The legend of sound-class colours on one line from x; returns the x after it. */
function legend(ctx, x, y, font) {
  ctx.font = font; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  for (const cls of LEGEND) {
    ctx.fillStyle = fillOf(cls); ctx.fillRect(x, y - 5, 12, 10);
    ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y - 4.5, 11, 9);
    ctx.fillStyle = css('--color-muted'); ctx.fillText(LOOK[cls][2], x + 16, y + 0.5);
    x += 16 + ctx.measureText(LOOK[cls][2]).width + 14;
  }
  return x;
}
const measured = (seg) => `${fmt((seg.end - seg.start) * 1000, 0)} ms, energy centred at ${fmt(seg.m.centroid / 1000, 1)} kHz`;

/* ---- playback: the <audio> element, started only by a click, stopped when the slide is left ---- */
function clipPlayer(root, audio, { paint, fallbackDur, range = () => null }) {
  let rate = 1, raf = 0, blobUrl = '', clipDur = 0, btn = null, idle = 'Play';
  const dur = () => clipDur || (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fallbackDur);
  const now = () => Math.max(0, Math.min(dur(), audio.currentTime || 0));
  const playing = () => !audio.paused && !audio.ended;
  const loop = () => {
    raf = 0;
    const r = range();
    if (r && playing() && audio.currentTime >= r[1]) audio.pause();   // a word at a time: stop at its end
    paint();
    if (playing()) raf = requestAnimationFrame(loop);
  };
  const sync = () => {
    if (btn) btn.textContent = playing() ? 'Pause' : idle;
    if (!audio.paused && !raf) raf = requestAnimationFrame(loop);
    paint();
  };
  function setRate(r) {
    rate = r;
    audio.defaultPlaybackRate = r; audio.playbackRate = r;
    if ('preservesPitch' in audio) audio.preservesPitch = true;
  }
  // The dev server does not answer Range requests, and some browsers will not seek such a stream, so once the bytes
  // are here the element plays them from memory instead. Only swapped while paused, keeping the position.
  function useBlob() {
    if (!blobUrl || audio.src === blobUrl || !audio.paused) return;
    const t = audio.currentTime || 0;
    audio.src = blobUrl;
    setRate(rate);
    if (t > 0) audio.currentTime = t;
  }
  function seek(t) {
    useBlob();
    try { audio.currentTime = Math.max(0, Math.min(dur() - 0.01, t)); } catch (err) { console.warn('ai-asr: cannot seek yet', err); }
    paint();
  }
  function toggle(onError) {
    if (playing()) { audio.pause(); return; }
    useBlob();
    const r = range();
    if (r) { if (now() < r[0] - 0.005 || now() >= r[1] - 0.03) audio.currentTime = r[0]; }
    else if (audio.ended || now() >= dur() - 0.03) audio.currentTime = 0;
    setRate(rate);
    const p = audio.play();
    if (p && p.catch) p.catch((err) => { console.error('ai-asr: could not play the clip', err); if (onError) onError(err); sync(); });
  }
  for (const type of ['play', 'playing', 'pause', 'ended', 'seeked', 'loadedmetadata']) audio.addEventListener(type, sync);
  audio.addEventListener('pause', useBlob);

  // leaving the slide stops the sound: the deck drops .is-current (and hides the slide), a scrolling page moves it off screen
  const leave = () => { if (!audio.paused) audio.pause(); };
  new MutationObserver(() => { if (!root.classList.contains('is-current')) leave(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  new IntersectionObserver((entries) => { if (entries.some((e) => !e.isIntersecting)) leave(); }).observe(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });

  return {
    dur, now, playing, seek, toggle, setRate, sync,
    bind(b, label) { btn = b; idle = label; },
    loaded(clip) { clipDur = clip.dur; blobUrl = clip.blobUrl; useBlob(); },
  };
}

/** Min / max of the samples per pixel column between two sample positions. */
function envelope(samples, i0, i1, cols) {
  const lo = new Float32Array(cols), hi = new Float32Array(cols), per = (i1 - i0) / cols;
  for (let c = 0; c < cols; c++) {
    let a = 1, b = -1;
    for (let i = Math.max(0, Math.floor(i0 + c * per)), e = Math.min(samples.length, Math.floor(i0 + (c + 1) * per) + 1); i < e; i++) { const v = samples[i]; if (v < a) a = v; if (v > b) b = v; }
    if (a > b) { a = 0; b = 0; }
    lo[c] = a; hi[c] = b;
  }
  return { cols, lo, hi };
}
/** The envelope between columns a and b as one filled outline. */
function waveShape(ctx, e, a, b, x0, iw, mid, amp, fill) {
  if (b <= a) return;
  ctx.beginPath();
  for (let c = a; c <= b; c++) { const i = Math.min(c, e.cols - 1), y = mid - e.hi[i] * amp - 0.5; if (c === a) ctx.moveTo(x0 + c * iw / e.cols, y); else ctx.lineTo(x0 + c * iw / e.cols, y); }
  for (let c = b; c >= a; c--) { const i = Math.min(c, e.cols - 1); ctx.lineTo(x0 + c * iw / e.cols, mid - e.lo[i] * amp + 0.5); }
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
/** A line of text made of [text, colour, bold] runs, left to right. */
function runs(ctx, x, y, parts, font) {
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  for (const [text, fill, bold] of parts) {
    ctx.font = bold ? `bold ${font}` : font; ctx.fillStyle = fill;
    ctx.fillText(text, x, y); x += ctx.measureText(text).width;
  }
  ctx.font = font;
}

/* ================================ slide 1: the whole clip ================================ */
demo('ai-asr', ({ root, views, controls, readouts }) => {
  const audio = root.querySelector('audio');
  const { spans, words } = readWords(root);
  const lastEnd = words.length ? words[words.length - 1].end : 1;
  const SND_H = 28, WORD_H = 20, WH_H = 16, LEG_H = 20;
  let clip = null, img = null, note = 'Decoding the clip…', shown = -2, hover = -1, env = null;
  let own = words.map((w) => ({ start: w.start, end: w.end }));   // each word's span; Whisper's until the sounds are placed
  let apart = null;                                                // { median, max } ms between Whisper's word edges and the sounds'

  const sWord = stat(readouts, { label: 'Current word', hot: true });
  const sSpan = stat(readouts, { label: 'Its sounds run' });
  const sWh = stat(readouts, { label: 'Whisper says' });
  const sConf = stat(readouts, { label: 'Whisper confidence' });

  const wordAt = (t) => own.findIndex((o) => t >= o.start && t < o.end);
  const whisperAt = (t) => words.findIndex((w) => t >= w.start && t < w.end);
  const segAt = (t) => (clip ? clip.segs.findIndex((s) => t >= s.start && t < s.end) : -1);
  const paint = () => { mark(); wave.redraw(); };
  const P = clipPlayer(root, audio, { paint, fallbackDur: lastEnd + 0.2 });
  const { dur, now } = P;
  const atRest = (t) => audio.paused && t === 0;                         // before Play, nothing is lit
  const current = (t) => (atRest(t) ? -1 : wordAt(t));

  /* ---- transcript and readouts follow the playback time: the word that owns the sound being played ---- */
  function mark() {
    const t = now(), at = current(t);
    spans.forEach((s, i) => {
      s.classList.toggle('is-now', i === at);
      s.classList.toggle('is-past', i !== at && own[i].end <= t);
    });
    if (at >= 0 && at !== shown) {   // between words the tiles keep the last word spoken
      shown = at;
      const w = words[at];
      sWord.set(bare(w.w));
      sSpan.set(`${fmt(own[at].start, 2)} – ${fmt(own[at].end, 2)}`, ' s');
      sWh.set(`${fmt(w.start, 2)} – ${fmt(w.end, 2)}`, ' s');
      sConf.set(fmt(w.p * 100, 0), ' %');
    }
    return at;
  }

  // one layout for drawing and for hit-testing: waveform, spectrogram, phoneme tier, word tier, Whisper's words, time axis, legend
  const layout = (w, h) => {
    const x0 = PAD.l, iw = Math.max(1, w - PAD.l - PAD.r);
    const legY = h - LEG_H, whY = legY - AXIS_H - WH_H, wdY = whY - 2 - WORD_H, phY = wdY - 2 - SND_H, free = phY - 2 - PAD.top - 6;
    const waveH = Math.max(26, Math.min(46, free * 0.16)), y0 = PAD.top, y1 = y0 + waveH, sY = y1 + 6, sH = Math.max(10, phY - 2 - sY);
    return { x0, iw, y0, y1, sY, sH, phY, wdY, whY, legY, xOf: (t) => x0 + t / dur() * iw, tOf: (x) => Math.max(0, Math.min(dur(), (x - x0) / iw * dur())) };
  };

  const wave = view2D(views[0], (ctx, w, h) => {
    const L = layout(w, h), t = now(), at = current(t), font = ctx.font, big = font.replace('12px', '14px'), small = font.replace('12px', '11px');
    const mid = (L.y0 + L.y1) / 2;
    const live = atRest(t) ? -1 : segAt(t), pick = hover >= 0 ? hover : live;   // the phoneme the hint talks about

    // the word being spoken, as a column through the waveform
    if (at >= 0) {
      const a = L.xOf(own[at].start), b = L.xOf(own[at].end);
      ctx.fillStyle = css('--heat-4', 0.14); ctx.fillRect(a, L.y0, b - a, L.y1 - L.y0);
    }

    if (clip) {
      const amp = (L.y1 - L.y0) / 2 / clip.peak, cols = Math.max(2, Math.round(L.iw));
      if (!env || env.cols !== cols) env = envelope(clip.samples, 0, dur() * clip.sr, cols);
      const split = Math.min(cols, Math.round(t / dur() * cols));
      waveShape(ctx, env, 0, split, L.x0, L.iw, mid, amp, css('--heat-4'));
      waveShape(ctx, env, split, cols, L.x0, L.iw, mid, amp, css('--color-muted'));

      // spectrogram, on the same time axis
      drawSpec(ctx, img, 0, dur(), L.x0, L.sY, L.iw, L.sH);
      ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.strokeRect(L.x0 - 0.5, L.sY - 0.5, L.iw + 1, L.sH + 1);
      freqAxis(ctx, img, L.x0, L.sY, L.sH);
      if (pick >= 0) {                           // the phoneme in question: a frame on its piece of the spectrogram
        const s = clip.segs[pick], a = L.xOf(s.start), b = L.xOf(s.end);
        ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.strokeRect(a, L.sY + 1, b - a, L.sH - 2);
      }
    } else {
      ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(note, w / 2, (L.y0 + L.phY) / 2);
    }

    // one band per phoneme, right under its piece of the spectrogram, coloured by sound class
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    if (clip) clip.segs.forEach((s, i) => {
      const a = L.xOf(s.start), b = L.xOf(s.end), bw = Math.max(1, b - a - 0.75), on = i === pick;
      ctx.fillStyle = fillOf(s.cls); ctx.fillRect(a, L.phY, bw, SND_H);
      ctx.font = on ? `bold ${big}` : big;
      if (ctx.measureText(s.ipa).width <= bw + 1) { ctx.fillStyle = inkOf(s.cls); ctx.fillText(s.ipa, a + bw / 2, L.phY + SND_H / 2 + 0.5); }
    });
    if (clip && pick >= 0) {                     // the phoneme in question: an outline, so its class colour stays visible
      const s = clip.segs[pick], a = L.xOf(s.start), b = L.xOf(s.end);
      ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2; ctx.strokeRect(a - 0.5, L.phY + 1, Math.max(3, b - a), SND_H - 2);
    }

    // one band per word, from its first sound to its last; the label goes inside when it fits
    let late = null;
    own.forEach((o, i) => {
      const a = L.xOf(o.start), b = L.xOf(o.end), bw = Math.max(1, b - a - 1), on = i === at;
      ctx.fillStyle = on ? css('--heat-4') : css('--color-ink', i % 2 ? 0.1 : 0.18);
      ctx.fillRect(a, L.wdY, bw, WORD_H);
      const label = bare(words[i].w);
      ctx.font = on ? `bold ${font}` : font;
      if (ctx.measureText(label).width <= bw - 3) {
        ctx.fillStyle = on ? css('--color-paper') : css('--color-ink-2');
        ctx.fillText(label, (a + b) / 2, L.wdY + WORD_H / 2 + 0.5);
      } else if (on) late = { label, x: (a + b) / 2 };
    });
    if (late) {                                  // too narrow for its label: the current word's label spills over its neighbours
      ctx.font = `bold ${font}`;
      const lw = ctx.measureText(late.label).width + 8;
      ctx.fillStyle = css('--heat-4'); ctx.fillRect(late.x - lw / 2, L.wdY, lw, WORD_H);
      ctx.fillStyle = css('--color-paper'); ctx.fillText(late.label, late.x, L.wdY + WORD_H / 2 + 0.5);
    }

    // for reference: where the recogniser put each word
    ctx.font = small;
    words.forEach((wd, i) => {
      const a = L.xOf(wd.start), b = L.xOf(wd.end), bw = Math.max(1, b - a - 1);
      ctx.fillStyle = css('--color-ink', i % 2 ? 0.05 : 0.1); ctx.fillRect(a, L.whY, bw, WH_H);
      ctx.strokeStyle = css('--color-ink', 0.3); ctx.lineWidth = 1; ctx.strokeRect(a + 0.5, L.whY + 0.5, bw - 1, WH_H - 1);
      const label = bare(wd.w);
      if (ctx.measureText(label).width <= bw - 4) { ctx.fillStyle = css('--color-muted'); ctx.fillText(label, (a + b) / 2, L.whY + WH_H / 2 + 0.5); }
    });
    ctx.font = font;

    // row names and the time axis
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText('sounds', L.x0 - 7, L.phY + SND_H / 2 + 0.5);
    ctx.fillText('words', L.x0 - 7, L.wdY + WORD_H / 2 + 0.5);
    ctx.fillText('Whisper', L.x0 - 7, L.whY + WH_H / 2 + 0.5);
    ctx.textBaseline = 'top';
    for (let s = 0; s <= dur(); s++) {
      ctx.textAlign = s === 0 ? 'left' : 'center';
      ctx.fillText(`${s} s`, L.xOf(s), L.whY + WH_H + 4);
    }
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(`${fmt(t, 2)} / ${fmt(dur(), 2)} s`, w - PAD.r, 16);

    if (clip) {
      // what the colours of the phoneme tier mean, and how far the recogniser's word edges sit from the sounds
      legend(ctx, 8, L.legY + LEG_H / 2 + 1, font);
      if (apart) {
        ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText(`Whisper's word edges vs the sounds: median ${fmt(apart.median, 0)} ms apart, up to ${fmt(apart.max, 0)} ms`, w - PAD.r, L.legY + LEG_H / 2 + 1.5);
      }
      // the hint: what the phoneme under the mouse (or the playhead) looks like, with what was measured on it
      if (pick >= 0) {
        const s = clip.segs[pick];
        runs(ctx, 8, 16, [[`/${s.ipa}/`, css('--heat-4'), true], [` in “${bare(words[s.word].w)}”  ·  `, css('--color-muted')], [describe(s), css('--color-ink'), true], [`  ·  ${measured(s)}`, css('--color-muted')]], font);
      } else runs(ctx, 8, 16, [[`Spectrogram: time across, frequency up, ${LOUD} = louder. Point at a sound; click a word to jump.`, css('--color-muted')]], font);
    }

    // playhead through every row
    const px = L.xOf(t);
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, L.y0 - 3); ctx.lineTo(px, L.whY + WH_H); ctx.stroke();
    ctx.textAlign = 'left';
  });
  wave.canvas.setAttribute('aria-label', 'Waveform and spectrogram of the clip, with one band per phoneme, one per word, and the recogniser\'s word times');

  const play = button(controls, { label: 'Play', primary: true, onClick: () => P.toggle((err) => { note = `Could not play the clip: ${err.message}`; }) });
  P.bind(play, 'Play');
  segmented(controls, { label: 'Speed', options: ['0.5x', '1x'], value: '1x', onChange: (v) => P.setRate(parseFloat(v)) });

  // click a word in the transcript: jump to its first sound (a hair inside, so it is the current word at once)
  spans.forEach((s, i) => s.addEventListener('click', () => P.seek(own[i].start + 0.001)));

  // click a band: jump to that phoneme or word; click or drag higher up: scrub; moving over a phoneme explains it
  wave.onPointer(({ x, y, type, down }) => {
    const { width, height } = wave.size(), L = layout(width, height), t = L.tOf(x);
    if (type === 'leave') { if (hover !== -1) { hover = -1; wave.redraw(); } return; }
    const over = clip && x >= L.x0 && x <= L.x0 + L.iw && y >= L.sY && y <= L.phY + SND_H ? segAt(t) : -1;
    if (over !== hover) { hover = over; wave.redraw(); }
    if (type !== 'down' && !(type === 'move' && down)) return;
    if (type === 'down' && y >= L.phY && y <= L.phY + SND_H) {
      const i = segAt(t);
      if (i >= 0) { P.seek(clip.segs[i].start + 0.001); return; }
    }
    if (type === 'down' && y >= L.wdY && y <= L.wdY + WORD_H) {
      const i = wordAt(t);
      if (i >= 0) { P.seek(own[i].start + 0.001); return; }
    }
    if (type === 'down' && y >= L.whY && y <= L.whY + WH_H) {
      const i = whisperAt(t);
      if (i >= 0) { P.seek(words[i].start + 0.001); return; }
    }
    P.seek(t);
  });

  paint();

  loadClip(audio, words).then((c) => {
    clip = c; img = specImage(c.S, c.top);
    own = c.own; shown = -2;
    if (c.estimated) {                           // how far Whisper's word edges are from the first / last sound of each word
      const d = words.flatMap((w, i) => [Math.abs(own[i].start - w.start), Math.abs(own[i].end - w.end)]).sort((a, b) => a - b);
      apart = { median: (d[Math.floor((d.length - 1) / 2)] + d[Math.ceil((d.length - 1) / 2)]) / 2 * 1000, max: d[d.length - 1] * 1000 };
    }
    creditFor(root, c);
    P.loaded(c);
  }).catch((err) => {
    console.error('ai-asr: could not decode the clip', err);
    note = `Could not draw the waveform: ${err.message}`;
  }).finally(paint);
});

/* ================================ slide 2: one word, large ================================ */
demo('ai-asr-zoom', ({ root, views, controls, readouts }) => {
  const audio = root.querySelector('audio');
  const { spans, words } = readWords(root);
  const MARGIN = 0.045, MIN_SPAN = 0.4;          // seconds of context kept on each side of the word; shortest stretch shown
  let clip = null, note = 'Decoding the clip…', kind = 'short';
  let wi = Math.max(0, words.findIndex((w) => /recordings/i.test(w.w)));   // starts on a word with a bit of everything: vowels, k, d, a nasal, z
  let win = null;                                // { a, b, play: [from, to], segs (every phoneme in view), env } for the chosen word
  let sel = 0, hover = -1;                       // index into win.segs

  const sWord = stat(readouts, { label: 'Word', hot: true });
  const sSound = stat(readouts, { label: 'Sound' });
  const sLen = stat(readouts, { label: 'Length' });
  const sCen = stat(readouts, { label: 'Energy centred at' });

  const paint = () => { mark(); view.redraw(); };
  const P = clipPlayer(root, audio, { paint, fallbackDur: words[words.length - 1].end + 0.2, range: () => (win ? win.play : null) });
  const inWin = (t) => (win ? win.segs.findIndex((s) => t >= s.start && t < s.end) : -1);

  function choose(i) {
    wi = i;
    spans.forEach((s, k) => s.classList.toggle('is-now', k === wi));
    if (clip) {
      const o = clip.own[wi];
      let a = o.start - MARGIN, b = o.end + MARGIN;
      if (b - a < MIN_SPAN) { const grow = (MIN_SPAN - (b - a)) / 2; a -= grow; b += grow; }   // a short word is shown with some of its neighbours
      a = Math.max(0, a); b = Math.min(clip.dur, b);
      // every phoneme in view, the neighbours' too; "Play word" plays the chosen word only
      win = { a, b, play: [Math.max(a, o.start - MARGIN), Math.min(b, o.end + MARGIN)], segs: clip.segs.filter((s) => s.end > a && s.start < b), env: null };
      sel = Math.max(0, win.segs.findIndex((s) => s.word === wi)); hover = -1;
      if (P.playing()) audio.pause();
      P.seek(win.play[0]);
    }
    paint();
  }

  function mark() {
    if (!win) return;
    const live = P.playing() ? inWin(P.now()) : -1;
    if (live >= 0 && win.segs[live].word === wi) sel = live;
    const s = win.segs[hover >= 0 ? hover : sel];
    sWord.set(bare(words[s.word].w));
    sSound.set(`/${s.ipa}/ ${CLASSES[s.cls].short}`);
    sLen.set(fmt((s.end - s.start) * 1000, 0), ' ms');
    sCen.set(fmt(s.m.centroid / 1000, 1), ' kHz');
  }

  const IPA_H = 38, CLS_H = 16, WORD_H = 18, WH_H = 16;
  const layout = (w, h) => {
    const x0 = PAD.l, iw = Math.max(1, w - PAD.l - PAD.r);
    const whY = h - AXIS_H - WH_H, wdY = whY - 2 - WORD_H, clsY = wdY - 2 - CLS_H, ipaY = clsY - IPA_H, free = ipaY - 2 - PAD.top - 6;
    const waveH = Math.max(26, Math.min(56, free * 0.18)), y0 = PAD.top, y1 = y0 + waveH, sY = y1 + 6, sH = Math.max(10, ipaY - 2 - sY);
    const a = win ? win.a : 0, b = win ? win.b : 1;
    return { x0, iw, y0, y1, sY, sH, ipaY, clsY, wdY, whY, xOf: (t) => x0 + (t - a) / (b - a) * iw, tOf: (x) => Math.max(a, Math.min(b, a + (x - x0) / iw * (b - a))) };
  };

  const view = view2D(views[0], (ctx, w, h) => {
    const L = layout(w, h), font = ctx.font, small = font.replace('12px', '11px'), t = P.now();
    if (!win) {
      ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(note, w / 2, h / 2); ctx.textAlign = 'left';
      return;
    }
    const pick = hover >= 0 ? hover : sel, mid = (L.y0 + L.y1) / 2, xr = L.x0 + L.iw, clipX = (x) => Math.max(L.x0, Math.min(xr, x));
    const fine = fineSpec(clip, kind), o = clip.own[wi];

    // waveform of the stretch
    const cols = Math.max(2, Math.round(L.iw));
    if (!win.env || win.env.cols !== cols) win.env = envelope(clip.samples, win.a * clip.sr, win.b * clip.sr, cols);
    waveShape(ctx, win.env, 0, cols, L.x0, L.iw, mid, (L.y1 - L.y0) / 2 / clip.peak, css('--color-muted'));

    // spectrogram
    drawSpec(ctx, fine.img, win.a, win.b, L.x0, L.sY, L.iw, L.sH);
    // what is not the chosen word steps back behind a veil
    ctx.fillStyle = css('--color-paper', 0.5);
    for (const [u, v] of [[win.a, o.start], [o.end, win.b]]) if (v > u) ctx.fillRect(L.xOf(u), L.y0, L.xOf(v) - L.xOf(u), L.sY + L.sH - L.y0);
    ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.strokeRect(L.x0 - 0.5, L.sY - 0.5, L.iw + 1, L.sH + 1);
    freqAxis(ctx, fine.img, L.x0, L.sY, L.sH);

    // phoneme boundaries: through the waveform, and as ticks at the top and bottom of the spectrogram, so a burst
    // sitting next to a boundary is not drawn over; a frame on the chosen phoneme
    const edges = new Set(win.segs.flatMap((s) => [s.start, s.end]).filter((e) => e > win.a && e < win.b));
    ctx.strokeStyle = css('--color-ink', 0.7); ctx.lineWidth = 1;
    for (const e of edges) {
      const x = Math.round(L.xOf(e)) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, L.y0); ctx.lineTo(x, L.sY + 9); ctx.moveTo(x, L.sY + L.sH - 9); ctx.lineTo(x, L.ipaY); ctx.stroke();
    }
    { const s = win.segs[pick], a = clipX(L.xOf(s.start)), b = clipX(L.xOf(s.end)); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2; ctx.strokeRect(a, L.sY + 1, b - a, L.sH - 2); }

    // one band per phoneme, coloured by sound class: the IPA symbol large, its class under it when it fits;
    // the neighbouring words' phonemes are there too, smaller and faded
    win.segs.forEach((s, i) => {
      const a = clipX(L.xOf(s.start)), b = clipX(L.xOf(s.end)), bw = Math.max(1, b - a - 1), mine = s.word === wi;
      ctx.globalAlpha = mine ? 1 : 0.6;
      ctx.fillStyle = fillOf(s.cls); ctx.fillRect(a, L.ipaY, bw, IPA_H);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = font.replace('12px', !mine || bw < 26 ? '15px' : '22px');
      if (ctx.measureText(s.ipa).width <= bw - 1) { ctx.fillStyle = inkOf(s.cls); ctx.fillText(s.ipa, a + bw / 2, L.ipaY + IPA_H / 2 + 1); }
      ctx.font = small;
      const name = CLASSES[s.cls].short;
      ctx.fillStyle = css(i === pick ? '--color-ink' : '--color-muted');
      if (ctx.measureText(name).width <= bw - 2) ctx.fillText(name, a + bw / 2, L.clsY + CLS_H / 2 + 1);
      ctx.globalAlpha = 1;
    });
    { const s = win.segs[pick], a = clipX(L.xOf(s.start)), b = clipX(L.xOf(s.end)); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2; ctx.strokeRect(a, L.ipaY + 1, Math.max(3, b - a - 1), IPA_H - 2); }

    // the words in view, each from its first sound to its last
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const k of new Set(win.segs.map((s) => s.word))) {
      const a = clipX(L.xOf(clip.own[k].start)), b = clipX(L.xOf(clip.own[k].end)), bw = Math.max(1, b - a - 1), mine = k === wi;
      ctx.fillStyle = mine ? css('--heat-4') : css('--color-ink', 0.1); ctx.fillRect(a, L.wdY, bw, WORD_H);
      ctx.font = mine ? `bold ${font}` : font;
      const label = bare(words[k].w);
      if (ctx.measureText(label).width <= bw - 4) { ctx.fillStyle = css(mine ? '--color-paper' : '--color-muted'); ctx.fillText(label, a + bw / 2, L.wdY + WORD_H / 2 + 0.5); }
    }
    ctx.font = font;

    // where the recogniser put this word, for comparison
    {
      const wd = words[wi], a = clipX(L.xOf(wd.start)), b = clipX(L.xOf(wd.end)), bw = Math.max(1, b - a);
      ctx.fillStyle = css('--color-ink', 0.1); ctx.fillRect(a, L.whY, bw, WH_H);
      ctx.strokeStyle = css('--color-ink', 0.3); ctx.lineWidth = 1; ctx.strokeRect(a + 0.5, L.whY + 0.5, bw - 1, WH_H - 1);
      ctx.fillStyle = css('--color-muted'); ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      const label = `“${bare(wd.w)}” ${fmt(wd.start, 2)} – ${fmt(wd.end, 2)} s`;
      if (ctx.measureText(label).width <= b - a - 6) ctx.fillText(label, (a + b) / 2, L.whY + WH_H / 2 + 0.5);
    }

    // row names and the time axis (seconds in the clip)
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText('sounds', L.x0 - 7, L.ipaY + IPA_H / 2 + 1);
    ctx.fillText('word', L.x0 - 7, L.wdY + WORD_H / 2 + 0.5);
    ctx.fillText('Whisper', L.x0 - 7, L.whY + WH_H / 2 + 0.5);
    ctx.textBaseline = 'top'; ctx.textAlign = 'center';
    const stepT = win.b - win.a > 0.5 ? 0.1 : 0.05;
    for (let k = Math.ceil(win.a / stepT - 1e-6); k * stepT <= win.b + 1e-6; k++) {
      const x = L.xOf(k * stepT);
      ctx.fillRect(x - 0.5, L.whY + WH_H, 1, 3);
      ctx.fillText(`${fmt(k * stepT, 2)} s`, Math.max(L.x0 + 14, Math.min(xr - 14, x)), L.whY + WH_H + 5);
    }

    // the hint: what the chosen phoneme looks like with this analysis window
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(`analysis window ${fmt(fine.ms, 1)} ms`, w - PAD.r, 16);
    { const s = win.segs[pick]; runs(ctx, 8, 16, [[`/${s.ipa}/`, css('--heat-4'), true], [s.word === wi ? '  ·  ' : ` in “${bare(words[s.word].w)}”  ·  `, css('--color-muted')], [describe(s, kind), css('--color-ink'), true], [`  ·  ${measured(s)}`, css('--color-muted')]], font); }

    // playhead
    if (P.playing() || (t > win.play[0] + 0.002 && t < win.b)) {
      const px = L.xOf(Math.max(win.a, Math.min(win.b, t)));
      ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(px, L.y0 - 3); ctx.lineTo(px, L.whY + WH_H); ctx.stroke();
    }
    ctx.textAlign = 'left';
  });
  view.canvas.setAttribute('aria-label', 'One word of the clip: waveform, spectrogram and one band per phoneme');

  const play = button(controls, { label: 'Play word', primary: true, onClick: () => win && P.toggle((err) => { note = `Could not play the clip: ${err.message}`; }) });
  P.bind(play, 'Play word');
  segmented(controls, { label: 'Speed', options: ['0.5x', '1x'], value: '0.5x', onChange: (v) => P.setRate(parseFloat(v)) });
  // short window: sharp in time, a stop's burst shows; long window: sharp in frequency, the harmonics show
  segmented(controls, { label: 'Window', options: ['short', 'long'], value: 'short', onChange: (v) => { kind = v; paint(); } });
  P.setRate(0.5);

  spans.forEach((s, i) => s.addEventListener('click', () => choose(i)));

  // moving over a phoneme explains it; a click keeps it and puts the playhead at its start; a neighbour's phoneme switches word
  view.onPointer(({ x, type }) => {
    if (!win) return;
    if (type === 'leave') { if (hover !== -1) { hover = -1; paint(); } return; }
    const { width, height } = view.size(), L = layout(width, height);
    const over = x >= L.x0 && x <= L.x0 + L.iw ? inWin(L.tOf(x)) : -1;
    if (type === 'move' && over !== hover) { hover = over; paint(); }
    if (type === 'down' && over >= 0) {
      const s = win.segs[over];
      if (s.word !== wi) { choose(s.word); return; }
      sel = over; hover = -1; P.seek(s.start + 0.001);
    }
  });

  choose(wi);

  loadClip(audio, words).then((c) => {
    clip = c;
    creditFor(root, c);
    P.loaded(c);
    choose(wi);
  }).catch((err) => {
    console.error('ai-asr-zoom: could not decode the clip', err);
    note = `Could not draw the spectrogram: ${err.message}`;
  }).finally(paint);
});
