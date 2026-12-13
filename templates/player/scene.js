// Template "player" (templates/player/slide.py): bubble sort of seeded bars, played frame by frame with player().
// The sort runs once up front with a recorder in it. Each frame is a full snapshot (bars, compared pair, counters), so
// onFrame(k) only reads frames[k]: scrubbing back and forth always lands on a complete, correct state.
import { demo, view2D, player, button, stat, css, fmtInt, mulberry32 } from '../../js/core.js';

// run bubble sort on a copy of a, recording one frame per compare (and one more after each swap)
function record(a) {
  a = [...a];
  const frames = [{ a: [...a], pair: null, swapped: false, comps: 0, swaps: 0, done: 0 }];   // frame 0: untouched
  let comps = 0, swaps = 0;
  for (let end = a.length - 1; end > 0; end--) {
    for (let j = 0; j < end; j++) {
      comps++;
      const out = a[j] > a[j + 1];
      frames.push({ a: [...a], pair: j, swapped: false, comps, swaps, done: a.length - 1 - end });
      if (out) { [a[j], a[j + 1]] = [a[j + 1], a[j]]; swaps++; frames.push({ a: [...a], pair: j, swapped: true, comps, swaps, done: a.length - 1 - end }); }
    }
  }
  frames.push({ a: [...a], pair: null, swapped: false, comps, swaps, done: a.length });   // last frame: all sorted
  return frames;
}

demo('tpl-player', ({ root, views, controls, readouts }) => {
  const N = 14;
  let seed = 1, frames = [], k = 0;
  const bars = () => { const rnd = mulberry32(seed); return Array.from({ length: N }, () => 1 + Math.floor(rnd() * 20)); };

  const sComp = stat(readouts, { label: 'Comparisons' });
  const sSwap = stat(readouts, { label: 'Swaps', hot: true });
  const sDone = stat(readouts, { label: 'In final place' });

  const view = view2D(views[0], (ctx, w, h) => {
    const f = frames[k], top = 76, base = h - 40, slot = (w - 80) / N, max = Math.max(...f.a);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    f.a.forEach((v, i) => {
      const x = 40 + i * slot, bh = ((base - top) * v) / max, lit = f.pair !== null && (i === f.pair || i === f.pair + 1);
      const settled = i >= N - f.done;
      ctx.fillStyle = lit ? css(f.swapped ? '--color-success' : '--color-accent') : settled ? css('--color-ink-2') : css('--color-muted', 0.45);
      ctx.fillRect(x + slot * 0.12, base - bh, slot * 0.76, bh);
      ctx.fillStyle = css(lit ? '--color-ink' : '--color-muted');
      ctx.fillText(String(v), x + slot / 2, base + 8);
    });
    const say = f.pair === null ? (k ? 'Sorted' : 'Start') : f.swapped ? 'Swapped' : 'Compare';
    ctx.textAlign = 'left'; ctx.fillStyle = css('--color-ink'); ctx.font = `600 15px ${getComputedStyle(document.body).fontFamily}`;
    ctx.fillText(say, 40, 44);   // top-aligned, below the view label
  }, { label: 'Bars: compared pair lit (green after a swap), settled bars dark' });

  const pl = player(controls, { label: 'Frame', fps: 6, onFrame: (i) => {
    k = Math.min(i, frames.length - 1);
    const f = frames[k];
    sComp.set(fmtInt(f.comps)); sSwap.set(fmtInt(f.swaps)); sDone.set(`${fmtInt(f.done)} of ${N}`);
    view.redraw();
  } });
  const run = () => { frames = record(bars()); pl.frames = frames.length - 1; pl.go(0); };
  button(controls, { label: 'New bars', onClick: () => { seed += 1; run(); } });
  // stop playing when the presenter leaves the slide mid-run
  new MutationObserver(() => { if (!root.classList.contains('is-current')) pl.stop(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  run();
});
