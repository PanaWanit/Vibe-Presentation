// Scene "sig-audio": a real voice clip as a waveform (top) and a spectrogram (bottom) with one shared playhead.
// The clip is the hidden <audio> element in the panel (src/content/45_audio.py); its bytes are fetched from that
// element's URL (http in the dev build, a data: URI in the single-file build) and decoded once.
// Play / Pause runs the decoded samples through Web Audio, started only by a click and paused when the slide is left.
// "FFT size" recomputes the spectrogram (our own FFT below) into an offscreen canvas; draw() only blits it.
import { demo, view2D, segmented, button, stat, css, heatRgb, fmt, fmtInt } from '../core.js';

const RATE = 22050;      // decode at the clip's own rate (audio/NOTICE.md); every number on screen uses buffer.sampleRate
const F_MAX = 5000;      // Hz shown: speech lives down here, so the harmonics get the room
const RANGE_DB = 70;     // dB below the loudest bin that still gets colour
const PAD = { l: 40, r: 14, top: 36 };   // both views share the same horizontal mapping, so the playheads line up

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

demo('sig-audio', ({ root, views, controls, readouts }) => {
  const clip = root.querySelector('audio');
  let buffer = null, samples = null, sr = RATE, dur = 0, peak = 1, status = 'Decoding the clip…';
  let size = 1024, taper = 'Hann';
  let spec = null, frames = 0, hop = 0;        // spec: offscreen canvas, one pixel per (frame, bin)
  let actx = null, source = null, playing = false, pos = 0, t0 = 0, p0 = 0, raf = 0;

  const sWin = stat(readouts, { label: 'Window length', hot: true });
  const sRes = stat(readouts, { label: 'Frequency resolution' });
  const sFrames = stat(readouts, { label: 'Frames' });

  const now = () => (playing ? Math.min(dur, p0 + actx.currentTime - t0) : pos);
  const xOf = (t, w) => PAD.l + (dur ? t / dur : 0) * (w - PAD.l - PAD.r);
  const message = (ctx, w, h) => { ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.fillText(status, w / 2, h / 2); ctx.textAlign = 'left'; };

  /* ---- spectrogram: one column per frame, one row per bin up to F_MAX, colour = dB below the loudest bin ---- */
  function analyse() {
    if (!samples) return;
    const n = size, bins = Math.min(n / 2, Math.round(F_MAX / (sr / n))) + 1;
    hop = n / 2;
    frames = Math.floor(samples.length / hop) + 1;
    const win = new Float32Array(n);
    let gain = 0;
    for (let i = 0; i < n; i++) { win[i] = taper === 'Hann' ? 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n) : 1; gain += win[i]; }
    const re = new Float32Array(n), im = new Float32Array(n), db = new Float32Array(frames * bins);
    let top = -Infinity;
    for (let f = 0; f < frames; f++) {
      const start = f * hop - n / 2;             // frame f is centred on sample f * hop
      for (let i = 0; i < n; i++) { const s = start + i; re[i] = s >= 0 && s < samples.length ? samples[s] * win[i] : 0; im[i] = 0; }
      fft(re, im);
      for (let k = 0; k < bins; k++) {
        const v = 20 * Math.log10(Math.hypot(re[k], im[k]) / gain + 1e-9);
        db[f * bins + k] = v;
        if (v > top) top = v;
      }
    }
    const lut = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) { const c = heatRgb(i / 255); lut[i * 3] = c[0] * 255; lut[i * 3 + 1] = c[1] * 255; lut[i * 3 + 2] = c[2] * 255; }
    spec = document.createElement('canvas');
    spec.width = frames; spec.height = bins;
    const sctx = spec.getContext('2d'), image = sctx.createImageData(frames, bins), px = image.data;
    for (let f = 0; f < frames; f++) for (let k = 0; k < bins; k++) {
      const t = Math.max(0, Math.min(1, (db[f * bins + k] - top + RANGE_DB) / RANGE_DB));
      const c = Math.round(t * 255) * 3, o = ((bins - 1 - k) * frames + f) * 4;   // row 0 is the highest frequency
      px[o] = lut[c]; px[o + 1] = lut[c + 1]; px[o + 2] = lut[c + 2]; px[o + 3] = 255;
    }
    sctx.putImageData(image, 0, 0);
    spec.shown = (bins - 1) * sr / n;            // Hz at the centre of the top row
    sWin.set(fmt(n / sr * 1000, 1), ' ms');
    sRes.set(fmt(sr / n, 1), ' Hz');
    sFrames.set(fmtInt(frames));
    redraw();
  }

  /* ---- waveform: min / max per pixel column, kept until the width changes ---- */
  let env = null;
  function envelope(cols) {
    if (env && env.cols === cols) return env;
    const lo = new Float32Array(cols), hi = new Float32Array(cols), per = samples.length / cols;
    for (let c = 0; c < cols; c++) {
      let a = 1, b = -1;
      for (let i = Math.floor(c * per), e = Math.min(samples.length, Math.floor((c + 1) * per) + 1); i < e; i++) { const v = samples[i]; if (v < a) a = v; if (v > b) b = v; }
      lo[c] = a; hi[c] = b;
    }
    return (env = { cols, lo, hi });
  }

  const wave = view2D(views[0], (ctx, w, h) => {
    if (!samples) { message(ctx, w, h); return; }
    const x0 = PAD.l, iw = w - PAD.l - PAD.r, y0 = PAD.top, y1 = h - 10, mid = (y0 + y1) / 2, amp = (y1 - y0) / 2 / peak;
    const cols = Math.max(2, Math.round(iw)), e = envelope(cols), t = now(), split = Math.round(t / dur * cols);
    const shape = (a, b, fill) => {              // the envelope between columns a and b as one filled outline
      if (b <= a) return;
      ctx.beginPath();
      for (let c = a; c <= b; c++) { const i = Math.min(c, cols - 1), y = mid - e.hi[i] * amp - 0.5; if (c === a) ctx.moveTo(x0 + c * iw / cols, y); else ctx.lineTo(x0 + c * iw / cols, y); }
      for (let c = b; c >= a; c--) { const i = Math.min(c, cols - 1); ctx.lineTo(x0 + c * iw / cols, mid - e.lo[i] * amp + 0.5); }
      ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    };
    shape(0, split, css('--heat-4'));
    shape(split, cols, css('--color-muted'));
    // the analysis window, to scale, around the playhead: what one spectrogram column listens to
    const px = xOf(t, w), half = Math.max(1, size / sr / dur * iw / 2);
    ctx.fillStyle = css('--heat-4', 0.28); ctx.fillRect(px - half, y0, 2 * half, y1 - y0);
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, y0); ctx.lineTo(px, y1); ctx.stroke();
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'right';
    ctx.fillText(`${fmt(t, 1)} / ${fmt(dur, 1)} s`, w - PAD.r, 20);
    ctx.textAlign = 'left';
  }, { label: 'Waveform; the band is one FFT window' });

  const gram = view2D(views[1], (ctx, w, h) => {
    if (!spec) { message(ctx, w, h); return; }
    const x0 = PAD.l, iw = w - PAD.l - PAD.r, y0 = PAD.top, y1 = h - 24, ih = y1 - y0;
    const colW = hop / sr / dur * iw, rowH = ih / (spec.height - 1), yOf = (hz) => y1 - hz / spec.shown * ih;
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, iw, ih); ctx.clip();
    ctx.imageSmoothingEnabled = false;           // keep the cells: their shape is the time / frequency trade-off
    ctx.drawImage(spec, x0 - colW / 2, y0 - rowH / 2, frames * colW, spec.height * rowH);
    ctx.restore();
    ctx.fillStyle = css('--color-muted'); ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    for (let hz = 0; hz <= spec.shown + sr / size / 2; hz += 1000) ctx.fillText(`${fmt(hz / 1000, 0)}k`, x0 - 6, yOf(hz) + 4);
    ctx.textAlign = 'center';
    for (let s = 0; s <= dur; s++) ctx.fillText(`${s} s`, xOf(s, w), h - 8);
    ctx.textAlign = 'left';
    const px = xOf(now(), w);
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, y0); ctx.lineTo(px, y1); ctx.stroke();
  }, { label: 'Spectrogram: frequency (Hz) over time, colour = dB' });

  const redraw = () => { wave.redraw(); gram.redraw(); };

  /* ---- playback: only ever started by the Play button or by a drag that interrupted playing ---- */
  const loop = () => { raf = 0; if (!playing) return; redraw(); raf = requestAnimationFrame(loop); };
  function halt() {                              // stop the sound, keep the position
    if (!playing) return;
    pos = now(); playing = false;
    source.onended = null; source.stop(); source.disconnect(); source = null;
    cancelAnimationFrame(raf); raf = 0;
  }
  function start() {
    if (!buffer || playing) return;
    actx ??= new (window.AudioContext || window.webkitAudioContext)();
    actx.resume();
    if (pos >= dur - 0.02) pos = 0;
    const node = actx.createBufferSource();
    node.buffer = buffer; node.connect(actx.destination);
    node.onended = () => { if (source === node) { halt(); pos = dur; idle(); } };
    source = node; p0 = pos; t0 = actx.currentTime; playing = true;
    node.start(0, pos);
    play.textContent = 'Pause';
    if (!raf) raf = requestAnimationFrame(loop);
  }
  function idle() { play.textContent = 'Play'; if (actx) actx.suspend(); redraw(); }
  function pause() { halt(); idle(); }

  const play = button(controls, { label: 'Play', primary: true, onClick: () => { if (playing) pause(); else start(); } });
  play.disabled = true;
  segmented(controls, { label: 'FFT size', options: ['256', '512', '1024', '2048'], value: String(size), onChange: (v) => { size = Number(v); analyse(); } });
  segmented(controls, { label: 'Window', options: ['Hann', 'Rect'], value: taper, onChange: (v) => { taper = v; analyse(); } });

  // click or drag on either view to seek; sound stops while dragging and comes back on release
  for (const v of [wave, gram]) {
    let resume = false, held = false;
    const let_go = () => { if (held && resume) start(); held = resume = false; };
    v.onPointer(({ x, type, down }) => {
      if (!samples) return;
      if (type === 'down') { held = true; resume = playing; halt(); }
      if (type === 'up' || type === 'leave') { let_go(); return; }
      if (!down || !held) return;
      const { width } = v.size();
      pos = Math.max(0, Math.min(dur, (x - PAD.l) / (width - PAD.l - PAD.r) * dur));
      redraw();
    });
    v.canvas.addEventListener('pointercancel', let_go);
  }

  // leaving the slide stops the sound: the deck drops .is-current (and hides the slide), a scrolling page moves it off screen
  new MutationObserver(() => { if (playing && !root.classList.contains('is-current')) pause(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  new IntersectionObserver((entries) => { if (playing && entries.some((e) => !e.isIntersecting)) pause(); }).observe(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) pause(); });

  (async () => {
    try {
      const bytes = await clipBytes(clip.currentSrc || clip.src);
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      buffer = await new Offline(1, 1, RATE).decodeAudioData(bytes);
      sr = buffer.sampleRate; dur = buffer.duration;
      samples = new Float32Array(buffer.length);
      for (let c = 0; c < buffer.numberOfChannels; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < d.length; i++) samples[i] += d[i] / buffer.numberOfChannels; }
      peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-6);
      play.disabled = false;
      analyse();
    } catch (err) {
      console.error('sig-audio: could not decode the clip', err);
      status = `Could not decode the clip: ${err.message}`;
      redraw();
    }
  })();
});
