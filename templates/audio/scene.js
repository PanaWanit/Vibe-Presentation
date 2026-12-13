// Template "audio" (templates/audio/slide.py): a voice clip as a waveform strip over its loudness (RMS level per 20 ms, in dB),
// with one playhead that follows audio.currentTime. Playback is the panel's hidden <audio> element itself; its samples are
// decoded once from that element's own src (its http URL in the dev build, the inlined data: URI in the single-file build).
// Click or drag on either view to seek. The sound stops when the slide is left.
import { demo, view2D, plot, button, stat, css, heatCss, fmt } from '../../js/core.js';

const RATE = 22050;   // Hz to decode at: this clip's own rate (audio/NOTICE.md); set it to your clip's
const FRAME = 0.02;   // seconds per loudness bar
const FLOOR = -60;    // dB at the bottom of the loudness chart
const COLS = 360;     // waveform columns (min / max of the samples in each)
const PAD = { l: 56, r: 14, t: 52, b: 30 };   // both views share l / r, so the playheads line up; t clears the view label

async function clipBytes(url) {
  const m = /^data:[^,]*;base64,(.*)$/s.exec(url);   // single-file build: the clip is inlined, so unpack it here
  if (m) return Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)).buffer;
  return (await fetch(url)).arrayBuffer();           // dev build: the element's own http URL
}
const dB = (v) => 20 * Math.log10(Math.max(v, 1e-6));   // amplitude (1 = full scale) to dBFS

demo('tpl-audio', ({ root, views, controls, readouts }) => {
  const clip = root.querySelector('audio');
  let dur = 0, lo, hi, level, top = 0, peak = 1, raf = 0, status = 'Decoding the clip…';

  const sTime = stat(readouts, { label: 'Time', hot: true });
  const sLevel = stat(readouts, { label: 'Level at the playhead' });
  const sPeak = stat(readouts, { label: 'Peak level' });

  const now = () => Math.min(clip.currentTime || 0, dur);
  const xOf = (t, w) => PAD.l + (t / dur) * (w - PAD.l - PAD.r);
  const message = (ctx, w, h) => { ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.fillText(status, w / 2, h / 2); };

  const wave = view2D(views[0], (ctx, w, h) => {
    if (!lo) return message(ctx, w, h);
    const y0 = 34, y1 = h - 8, mid = (y0 + y1) / 2, amp = (y1 - y0) / 2 / (peak || 1), cw = (w - PAD.l - PAD.r) / COLS, t = now();
    const played = css('--heat-4'), ahead = css('--color-muted', 0.6);
    for (let c = 0; c < COLS; c++) {   // one thin rect per column, played part in colour
      ctx.fillStyle = (c + 0.5) / COLS * dur <= t ? played : ahead;
      ctx.fillRect(PAD.l + c * cw, mid - hi[c] * amp, cw + 0.3, Math.max(1, (hi[c] - lo[c]) * amp));
    }
    ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(xOf(t, w), y0); ctx.lineTo(xOf(t, w), y1); ctx.stroke();
  }, { label: 'Waveform' });

  const loud = view2D(views[1], (ctx, w, h) => {
    if (!level) return message(ctx, w, h);
    const t = now();
    const p = plot(ctx, w, h, { x: [0, dur], y: [FLOOR, top], xTicks: 1, xFormat: () => '', yTicks: (top - FLOOR) / 10, yFormat: (v) => `${fmt(v, 0)} dB`, pad: PAD });
    for (let s = 0; s <= dur; s++) p.text(`${s} s`, s, FLOOR, { color: css('--color-muted'), align: 'center', baseline: 'top', dy: 6 });
    // bar colour = its own loudness; bars after the playhead are faded
    p.bars(level.map((v, i) => [(i + 0.5) * FRAME, Math.max(v, FLOOR)]), { bw: FRAME, base: FLOOR,
      color: (i) => heatCss(Math.max(0, (level[i] - FLOOR) / (top - FLOOR)), (i + 0.5) * FRAME <= t ? 1 : 0.45) });
    p.vline(t, { color: css('--color-ink'), dash: [] });
  }, { label: `Loudness: RMS level per ${fmt(FRAME * 1000, 0)} ms` });

  function redraw() {
    if (!level) return;
    const t = now();
    sTime.set(`${fmt(t, 1)} / ${fmt(dur, 1)}`, ' s');
    const here = level[Math.min(level.length - 1, Math.floor(t / FRAME))];
    sLevel.set(here < FLOOR ? `below ${FLOOR}` : fmt(here, 0), ' dB');
    wave.redraw(); loud.redraw();
  }

  // leaving the slide stops the sound: the deck drops .is-current (watched here) and hides the slide (offsetParent null in the loop)
  new MutationObserver(() => { if (!root.classList.contains('is-current')) clip.pause(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  const tick = () => { raf = 0; if (!root.offsetParent) clip.pause(); redraw(); if (!clip.paused) raf = requestAnimationFrame(tick); };
  const play = button(controls, { label: 'Play', primary: true, onClick: () => (clip.paused ? clip.play().catch(() => {}) : clip.pause()) });   // catch: a quick pause rejects play()
  play.disabled = true;
  clip.addEventListener('play', () => { play.textContent = 'Pause'; if (!raf) raf = requestAnimationFrame(tick); });
  for (const type of ['pause', 'ended']) clip.addEventListener(type, () => { play.textContent = 'Play'; redraw(); });
  clip.addEventListener('seeked', redraw);

  for (const v of [wave, loud]) {   // click or drag to seek; playback carries on from there
    v.canvas.style.cursor = 'pointer'; v.canvas.style.touchAction = 'none';
    v.onPointer(({ x, down }) => {
      if (!down || !dur) return;
      clip.currentTime = Math.max(0, Math.min(1, (x - PAD.l) / (v.size().width - PAD.l - PAD.r))) * dur;
      redraw();
    });
  }

  (async () => {
    try {
      // decodeAudioData resamples to the context's rate and keeps the clip's channels
      const buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await clipBytes(clip.currentSrc || clip.src));
      const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
      const N = buf.length, n = Math.round(FRAME * buf.sampleRate), sq = new Float64Array(Math.ceil(N / n));
      lo = new Float32Array(COLS); hi = new Float32Array(COLS); peak = 0;
      for (let i = 0; i < N; i++) {   // one pass: mix to mono, min / max per waveform column, sum of squares per frame
        const v = chans.reduce((s, ch) => s + ch[i], 0) / chans.length, c = Math.floor(i * COLS / N);
        lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); peak = Math.max(peak, Math.abs(v));
        sq[Math.floor(i / n)] += v * v;
      }
      dur = buf.duration;
      level = Array.from(sq, (s, f) => dB(Math.sqrt(s / Math.min(n, N - f * n))));   // the last frame may be short
      top = Math.max(FLOOR + 10, Math.ceil(level.reduce((a, b) => Math.max(a, b)) / 10) * 10);   // chart top: the loudest bar, rounded up to 10 dB
      sPeak.set(fmt(dB(peak), 1), ' dBFS');
      play.disabled = false;
      redraw();
    } catch (err) {
      console.error('audio template: could not decode the clip', err);
      status = `Could not decode the clip: ${err.message}`;
      wave.redraw(); loud.redraw();
    }
  })();
});
