// Template "synced-text" (templates/synced-text/slide.py): a transcript whose spoken word lights up (.is-on), over the same
// words as bars on a time axis (width: when the word is spoken; height: the recogniser's confidence) with a playhead.
// The word times are written onto each word's <span> at build time (data-s / data-e / data-p), so nothing is fetched or decoded:
// the scene only reads the panel's <audio>.currentTime. Click a word to play from it, or click / drag the timeline to seek.
import { demo, view2D, plot, button, stat, css, fmt, fmtInt } from '../../js/core.js';

demo('tpl-synced-text', ({ root, views, controls, readouts }) => {
  const clip = root.querySelector('audio');
  const words = [...root.querySelectorAll('.sync__w')].map((el) => ({ el, s: +el.dataset.s, e: +el.dataset.e, p: +el.dataset.p }));
  const last = words[words.length - 1].e;
  const dur = () => (Number.isFinite(clip.duration) ? clip.duration : last);   // NaN until the clip's metadata has loaded
  const PAD = { l: 48, r: 14, t: 84, b: 30 };   // t leaves room for the view label and two rows of word labels
  let on = -1, raf = 0;

  const sWord = stat(readouts, { label: 'Word', hot: true });
  const sConf = stat(readouts, { label: 'Confidence' });
  stat(readouts, { label: 'Pace' }).set(fmtInt((words.length / (last - words[0].s)) * 60), ' words/min');

  const view = view2D(views[0], (ctx, w, h) => {
    const T = dur(), t = clip.currentTime;
    const p = plot(ctx, w, h, { x: [0, T], y: [0, 1], xTicks: 1, xFormat: () => '', yTicks: 2, yFormat: (v) => `${fmt(v * 100, 0)}%`, pad: PAD });
    for (let s = 0; s <= T; s++) p.text(`${s} s`, s, 0, { color: css('--color-muted'), align: 'center', baseline: 'top', dy: 6 });
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.font = `14px ${getComputedStyle(document.body).fontFamily}`;
    words.forEach((wd, i) => {
      const x0 = p.sx(wd.s), x1 = p.sx(wd.e), y = p.sy(wd.p);
      ctx.fillStyle = i === on ? css('--color-accent') : wd.e <= t ? css('--color-ink-2', 0.55) : css('--color-muted', 0.3);   // now / said / to come
      ctx.fillRect(x0 + 1, y, Math.max(1, x1 - x0 - 2), p.sy(0) - y);
      ctx.fillStyle = css(i === on ? '--color-ink' : '--color-ink-2');
      ctx.fillText(wd.el.textContent, (x0 + x1) / 2, y - 6 - (i % 2) * 18);   // alternate rows, so short neighbours never collide
    });
    p.vline(t, { color: css('--color-ink'), dash: [] });
  }, { label: 'Words on a time axis; bar height = confidence' });

  function update() {
    const t = clip.currentTime, now = words.findIndex((wd) => t >= wd.s && t < wd.e);   // -1 in a pause between words
    if (now !== on) { words[on]?.el.classList.remove('is-on'); words[now]?.el.classList.add('is-on'); on = now; }
    sWord.set(on < 0 ? '–' : words[on].el.textContent);
    sConf.set(on < 0 ? '–' : fmt(words[on].p * 100, 0), on < 0 ? '' : '%');
    view.redraw();
  }

  // leaving the slide stops the sound: the deck drops .is-current (watched here) and hides the slide (offsetParent null in the loop)
  new MutationObserver(() => { if (!root.classList.contains('is-current')) clip.pause(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  const tick = () => { raf = 0; if (!root.offsetParent) clip.pause(); update(); if (!clip.paused) raf = requestAnimationFrame(tick); };
  const start = () => clip.play().catch(() => {});   // a pause before the sound starts rejects play(); nothing to undo
  const play = button(controls, { label: 'Play', primary: true, onClick: () => (clip.paused ? start() : clip.pause()) });
  clip.addEventListener('play', () => { play.textContent = 'Pause'; if (!raf) raf = requestAnimationFrame(tick); });
  for (const type of ['pause', 'ended']) clip.addEventListener(type, () => { play.textContent = 'Play'; update(); });
  for (const type of ['seeked', 'loadedmetadata']) clip.addEventListener(type, update);

  for (const wd of words) wd.el.addEventListener('click', () => { clip.currentTime = wd.s; update(); start(); });
  view.onPointer(({ x, down }) => {
    if (!down) return;
    clip.currentTime = Math.max(0, Math.min(1, (x - PAD.l) / (view.size().width - PAD.l - PAD.r))) * dur();
    update();
  });
  update();
});
