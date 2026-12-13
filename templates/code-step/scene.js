// Template "code-step" (templates/code-step/slide.py): the loop in the listing runs once here with a recorder in it;
// player() scrubs the recording, and each event lights its line, writes the caption and draws the variables.
// Lines are found by a fragment of their code and the array is parsed from the listing, so the two cannot drift.
import { demo, view2D, player, stat, css, fmtInt } from '../../js/core.js';

demo('tpl-code-step', ({ root, views, controls, readouts }) => {
  const rows = [...root.querySelectorAll('.code__line')];
  const text = rows.map((r) => r.textContent.slice(r.querySelector('.code__no').textContent.length));
  const line = (frag) => { const i = text.findIndex((t) => t.includes(frag)); if (i < 0) throw new Error(`listing has no line with "${frag}"`); return i + 1; };
  const L = { arr: line('const xs'), sum: line('let sum'), loop: line('for (let i'), add: line('sum = sum +'), log: line('console.log') };
  const xs = JSON.parse(text[L.arr - 1].match(/\[[^\]]*\]/)[0]), n = xs.length;
  const cap = root.querySelector('.walk__cap');

  // run the listing's loop, recording every line it executes: { line, i, sum, say }
  const events = [];
  let i, sum;
  const mark = (ln, say) => events.push({ line: L[ln], i, sum, say });
  mark('arr', `Make an array of ${n} numbers`);
  sum = 0; mark('sum', 'Start the total at 0');
  for (i = 0; ; i++) {
    mark('loop', i < n ? `${i} < ${n}: run the body` : `${i} < ${n} is false: leave the loop`);
    if (i >= n) break;
    const before = sum; sum = sum + xs[i];
    mark('add', `sum = ${before} + ${xs[i]} = ${sum}`);
  }
  mark('log', `Print ${sum}`);

  const sI = stat(readouts, { label: 'i' });
  const sSum = stat(readouts, { label: 'sum', hot: true });
  let k = 0;

  const view = view2D(views[0], (ctx, w, h) => {
    const e = events[k], mono = getComputedStyle(document.documentElement).getPropertyValue('--font-outlier').trim() || 'monospace';
    const cell = Math.min(96, (w - 80) / (n + 1)), x0 = (w - cell * n) / 2, y0 = Math.max(56, (h - cell - 140) / 2);   // n + 1: room for the pointer one past the end
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    xs.forEach((v, j) => {   // the array: the box i points at is lit, boxes already added are faded
      const x = x0 + j * cell, live = e.i === j, used = e.i !== undefined && j < e.i;
      ctx.fillStyle = live ? css('--color-accent') : css(used ? '--color-paper-3' : '--color-paper-2');
      ctx.fillRect(x + 3, y0, cell - 6, cell - 6);
      ctx.fillStyle = live ? css('--color-accent-ink') : css(used ? '--color-muted' : '--color-ink');
      ctx.font = `600 ${cell * 0.34}px ${mono}`; ctx.fillText(String(v), x + cell / 2, y0 + (cell - 6) / 2);
      ctx.fillStyle = css('--color-muted'); ctx.font = `12px ${mono}`; ctx.fillText(String(j), x + cell / 2, y0 - 12);
    });
    if (e.i !== undefined) {   // the i pointer; it ends one past the last box, where the test fails
      const px = x0 + (e.i + 0.5) * cell, py = y0 + cell + 4;
      ctx.fillStyle = css(e.i < n ? '--color-accent' : '--color-error');
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 8, py + 12); ctx.lineTo(px + 8, py + 12); ctx.fill();
      ctx.font = `600 14px ${mono}`; ctx.fillText(`i = ${e.i}`, px, py + 28);
    }
    const bw = 180, bh = 60, by = y0 + cell + 80, hot = e.line === L.add || e.line === L.sum;   // the sum box
    ctx.fillStyle = css(hot ? '--color-accent' : '--color-paper-2'); ctx.fillRect((w - bw) / 2, by, bw, bh);
    ctx.fillStyle = css(hot ? '--color-accent-ink' : '--color-ink'); ctx.font = `600 20px ${mono}`;
    ctx.fillText(`sum = ${e.sum ?? '–'}`, w / 2, by + bh / 2);
  }, { label: 'The array, the counter i and the running sum at this step' });

  const pl = player(controls, { label: 'Step', frames: events.length - 1, fps: 1.5, step: false, onFrame: (f) => {
    k = f;
    const e = events[k];
    rows.forEach((r, j) => r.classList.toggle('is-hot', j + 1 === e.line));
    cap.textContent = e.say;
    sI.set(e.i === undefined ? '–' : fmtInt(e.i)); sSum.set(e.sum === undefined ? '–' : fmtInt(e.sum));
    view.redraw();
  } });
  new MutationObserver(() => { if (!root.classList.contains('is-current')) pl.stop(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  pl.go(0);
});
