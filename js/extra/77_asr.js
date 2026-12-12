// Scene "ai-asr": word timestamps from a speech recogniser, shown karaoke style.
// The transcript is written by src/content/77_asr.py with each word's start / end / confidence on its <span>.
// The hidden <audio> element plays the clip; while it plays, a requestAnimationFrame loop reads audio.currentTime,
// marks the word being spoken (.is-now) and the ones already said (.is-past), and moves the playhead on the waveform.
// The waveform is decoded once from the element's own URL (http in the dev build, a data: URI in the single-file
// build); if that fails the transcript and the word bands still work.
import { demo, view2D, segmented, button, stat, css, fmt } from '../core.js';

const PAD = { l: 16, r: 16, top: 38 };
const BAND_H = 24, AXIS_H = 22;   // the row of word bands under the waveform, and the time axis under that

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

demo('ai-asr', ({ root, views, controls, readouts }) => {
  const audio = root.querySelector('audio');
  const spans = [...root.querySelectorAll('.asr__w')];
  const words = spans.map((s) => ({ w: s.dataset.w, start: Number(s.dataset.s), end: Number(s.dataset.e), p: Number(s.dataset.p) }));
  const lastEnd = words.length ? words[words.length - 1].end : 1;
  let samples = null, peak = 1, clipDur = 0, note = 'Decoding the clip…';
  let rate = 1, raf = 0, shown = -2, blobUrl = '';

  const sWord = stat(readouts, { label: 'Current word', hot: true });
  const sSpan = stat(readouts, { label: 'Start – end' });
  const sConf = stat(readouts, { label: 'Confidence' });

  const dur = () => clipDur || (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : lastEnd + 0.2);
  const now = () => Math.max(0, Math.min(dur(), audio.currentTime || 0));
  const wordAt = (t) => words.findIndex((w) => t >= w.start && t < w.end);
  const current = (t) => (audio.paused && t === 0 ? -1 : wordAt(t));   // at rest, before Play, no word is lit

  /* ---- transcript and readouts follow the playback time ---- */
  function mark() {
    const t = now(), at = current(t);
    spans.forEach((s, i) => {
      s.classList.toggle('is-now', i === at);
      s.classList.toggle('is-past', i !== at && words[i].end <= t);
    });
    if (at >= 0 && at !== shown) {   // between words the tiles keep the last word spoken
      shown = at;
      const w = words[at];
      sWord.set(w.w.replace(/[.,!?;:]+$/, ''));
      sSpan.set(`${fmt(w.start, 2)} – ${fmt(w.end, 2)}`, ' s');
      sConf.set(fmt(w.p * 100, 0), ' %');
    }
    return at;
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

  // one layout for drawing and for hit-testing
  const layout = (w, h) => {
    const x0 = PAD.l, iw = Math.max(1, w - PAD.l - PAD.r), bandY = h - AXIS_H - BAND_H, y0 = PAD.top, y1 = bandY - 18;
    return { x0, iw, y0, y1, bandY, xOf: (t) => x0 + t / dur() * iw, tOf: (x) => Math.max(0, Math.min(dur(), (x - x0) / iw * dur())) };
  };

  const wave = view2D(views[0], (ctx, w, h) => {
    const L = layout(w, h), t = now(), at = current(t), font = ctx.font;
    const mid = (L.y0 + L.y1) / 2;

    // the word being spoken, as a column through the waveform
    if (at >= 0) {
      const a = L.xOf(words[at].start), b = L.xOf(words[at].end);
      ctx.fillStyle = css('--heat-4', 0.14); ctx.fillRect(a, L.y0, b - a, L.bandY - L.y0);
    }

    if (samples) {
      const amp = (L.y1 - L.y0) / 2 / peak, cols = Math.max(2, Math.round(L.iw)), e = envelope(cols), split = Math.round(t / dur() * cols);
      const shape = (a, b, fill) => {            // the envelope between columns a and b as one filled outline
        if (b <= a) return;
        ctx.beginPath();
        for (let c = a; c <= b; c++) { const i = Math.min(c, cols - 1), y = mid - e.hi[i] * amp - 0.5; if (c === a) ctx.moveTo(L.x0 + c * L.iw / cols, y); else ctx.lineTo(L.x0 + c * L.iw / cols, y); }
        for (let c = b; c >= a; c--) { const i = Math.min(c, cols - 1); ctx.lineTo(L.x0 + c * L.iw / cols, mid - e.lo[i] * amp + 0.5); }
        ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
      };
      shape(0, Math.min(split, cols), css('--heat-4'));
      shape(Math.min(split, cols), cols, css('--color-muted'));
    } else {
      ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(note, w / 2, mid);
    }

    // one band per word, from its start to its end; the label goes inside when it fits
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    words.forEach((wd, i) => {
      const a = L.xOf(wd.start), b = L.xOf(wd.end), bw = Math.max(1, b - a - 1), on = i === at;
      ctx.fillStyle = on ? css('--heat-4') : css('--color-ink', i % 2 ? 0.1 : 0.18);
      ctx.fillRect(a, L.bandY, bw, BAND_H);
      const label = wd.w.replace(/[.,!?;:]+$/, '');
      ctx.font = on ? font.replace(/^/, 'bold ') : font;
      if (ctx.measureText(label).width <= bw - 4) {
        ctx.fillStyle = on ? css('--color-paper') : css('--color-ink-2');
        ctx.fillText(label, (a + b) / 2, L.bandY + BAND_H / 2 + 0.5);
      } else if (on) {                           // too narrow: the current word's label sits just above its band
        ctx.fillStyle = css('--color-ink');
        ctx.fillText(label, (a + b) / 2, L.bandY - 9);
      }
    });
    ctx.font = font;

    // time axis
    ctx.fillStyle = css('--color-muted'); ctx.textBaseline = 'top';
    for (let s = 0; s <= dur(); s++) {
      ctx.textAlign = s === 0 ? 'left' : 'center';
      ctx.fillText(`${s} s`, L.xOf(s), L.bandY + BAND_H + 5);
    }
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(`${fmt(t, 2)} / ${fmt(dur(), 2)} s`, w - PAD.r, 22);

    // playhead
    const px = L.xOf(t);
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, L.y0 - 4); ctx.lineTo(px, L.bandY + BAND_H); ctx.stroke();
    ctx.textAlign = 'left';
  }, { label: 'Waveform; one band per recognised word' });

  const paint = () => { mark(); wave.redraw(); };

  /* ---- playback: the <audio> element, started only by a click ---- */
  const loop = () => { raf = 0; paint(); if (!audio.paused && !audio.ended) raf = requestAnimationFrame(loop); };
  const sync = () => {
    play.textContent = audio.paused || audio.ended ? 'Play' : 'Pause';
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
  function toggle() {
    if (!audio.paused && !audio.ended) { audio.pause(); return; }
    useBlob();
    if (audio.ended || now() >= dur() - 0.03) audio.currentTime = 0;
    setRate(rate);
    const p = audio.play();
    if (p && p.catch) p.catch((err) => { console.error('ai-asr: could not play the clip', err); note = `Could not play the clip: ${err.message}`; sync(); });
  }

  const play = button(controls, { label: 'Play', primary: true, onClick: toggle });
  segmented(controls, { label: 'Speed', options: ['0.5x', '1x'], value: '1x', onChange: (v) => setRate(parseFloat(v)) });

  for (const type of ['play', 'playing', 'pause', 'ended', 'seeked', 'loadedmetadata']) audio.addEventListener(type, sync);
  audio.addEventListener('pause', useBlob);

  // click a word in the transcript: jump to its start (a hair inside, so it is the current word at once)
  spans.forEach((s, i) => s.addEventListener('click', () => seek(words[i].start + 0.001)));

  // click a band: jump to that word; click or drag on the waveform: scrub
  wave.onPointer(({ x, y, type, down }) => {
    if (type !== 'down' && !(type === 'move' && down)) return;
    const { width, height } = wave.size(), L = layout(width, height), t = L.tOf(x);
    if (type === 'down' && y >= L.bandY && y <= L.bandY + BAND_H) {
      const i = wordAt(t);
      if (i >= 0) { seek(words[i].start + 0.001); return; }
    }
    seek(t);
  });

  // leaving the slide stops the sound: the deck drops .is-current (and hides the slide), a scrolling page moves it off screen
  const leave = () => { if (!audio.paused) audio.pause(); };
  new MutationObserver(() => { if (!root.classList.contains('is-current')) leave(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  new IntersectionObserver((entries) => { if (entries.some((e) => !e.isIntersecting)) leave(); }).observe(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });

  paint();

  (async () => {
    try {
      const url = audio.currentSrc || audio.src;
      const bytes = await clipBytes(url);
      if (!url.startsWith('data:')) { blobUrl = URL.createObjectURL(new Blob([bytes.slice(0)], { type: 'audio/mpeg' })); useBlob(); }
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const buffer = await new Offline(1, 1, 22050).decodeAudioData(bytes);   // decoding detaches bytes; the blob has its own copy
      const mix = new Float32Array(buffer.length);
      for (let c = 0; c < buffer.numberOfChannels; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < d.length; i++) mix[i] += d[i] / buffer.numberOfChannels; }
      peak = mix.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-6);
      clipDur = buffer.duration; samples = mix;
    } catch (err) {
      console.error('ai-asr: could not decode the clip', err);
      note = `Could not draw the waveform: ${err.message}`;
    }
    paint();
  })();
});
