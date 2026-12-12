// Scene "code-walk": a plain for loop on the left, its memory on the right.
// The loop runs once with a recorder in it; the "Step" slider scrubs the recording and "Play all" runs through it.
// Lines are found by their code and the array is read from the listing itself (src/content/30_code.py), so the
// two cannot drift apart. Everything on screen is derived from the step number alone.
import { demo, view2D, slider, button, stat, css, fmt, fmtInt } from '../core.js';

const mono = () => getComputedStyle(document.documentElement).getPropertyValue('--font-outlier').trim() || 'monospace';

demo('code-walk', ({ root, views, controls, readouts }) => {
  const rows = [...root.querySelectorAll('.code__line')];
  const text = rows.map((r) => r.textContent.slice(r.querySelector('.code__no')?.textContent.length ?? 0));
  const line = (frag) => {
    const i = text.findIndex((t) => t.includes(frag));
    if (i < 0) throw new Error(`listing has no line with "${frag}"`);
    return i + 1;
  };
  const cap = root.querySelector('.trace__cap');
  const L = { arr: line('const prices'), total: line('let total'), loop: line('for (let i'), add: line('total = total +'), log: line('console.log') };
  const prices = JSON.parse(text[L.arr - 1].match(/\[[^\]]*\]/)[0]);
  const n = prices.length;

  // run the listing's loop with a recorder in it
  const events = [];
  let i, total, out = null;
  const lineOf = { init: 'loop', test: 'loop', inc: 'loop' };
  const mark = (kind, more = {}) => events.push({ kind, line: L[lineOf[kind] || kind], i, total, out, ...more });
  mark('arr');
  total = 0; mark('total');
  i = 0; mark('init');
  for (;;) {
    const yes = i < n; mark('test', { yes });
    if (!yes) break;
    const before = total;
    total = total + prices[i]; mark('add', { before });
    i++; mark('inc');
  }
  out = total; mark('log');

  const say = {
    arr: () => `Make an array of ${n} prices`,
    total: () => 'Start the running total at 0',
    init: () => 'Start the counter: i = 0',
    test: (e) => (e.yes ? `${e.i} < ${n} is true: run the body` : `${e.i} < ${n} is false: leave the loop`),
    add: (e) => `total = ${e.before} + ${prices[e.i]} = ${e.total}`,
    inc: (e) => `i++ makes i ${e.i}`,
    log: (e) => `Print ${e.out}`,
  };

  const sStep = stat(readouts, { label: 'Step' });
  const sI = stat(readouts, { label: 'i' });
  const sTotal = stat(readouts, { label: 'total', hot: true });
  let at = 0;

  const view = view2D(views[0], (ctx, w, h) => {
    const e = events[at], f = mono();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    // the array: one box per element, the one i points at lit, the ones already added faded
    const cell = Math.min(64, (w - 80) / n), x0 = (w - cell * n) / 2, y0 = h * 0.28;
    ctx.fillStyle = css('--color-muted'); ctx.font = `12px ${f}`;
    ctx.textAlign = 'left'; ctx.fillText('prices', x0 + 3, y0 - 30); ctx.textAlign = 'center';
    prices.forEach((p, k) => {
      const x = x0 + k * cell, live = e.i === k && (e.kind === 'test' || e.kind === 'add'), used = e.i !== undefined && k < e.i;
      ctx.fillStyle = live ? css('--color-accent') : css(used ? '--color-paper-3' : '--color-paper-2');
      ctx.fillRect(x + 3, y0, cell - 6, cell - 6);
      ctx.strokeStyle = css('--color-muted', 0.6); ctx.lineWidth = 1; ctx.strokeRect(x + 3, y0, cell - 6, cell - 6);
      ctx.fillStyle = live ? css('--color-accent-ink') : css(used ? '--color-muted' : '--color-ink');
      ctx.font = `600 ${cell * 0.36}px ${f}`; ctx.fillText(String(p), x + cell / 2, y0 + (cell - 6) / 2);
      ctx.fillStyle = css('--color-muted'); ctx.font = `11px ${f}`; ctx.fillText(String(k), x + cell / 2, y0 - 10);
    });
    // the i pointer (it ends one past the last box, where the test fails)
    if (e.i !== undefined) {
      const px = x0 + (e.i + 0.5) * cell, py = y0 + cell + 2;
      ctx.fillStyle = css(e.kind === 'test' && !e.yes ? '--color-error' : '--color-accent');
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 8, py + 12); ctx.lineTo(px + 8, py + 12); ctx.fill();
      ctx.font = `600 14px ${f}`; ctx.fillText(`i = ${e.i}`, px, py + 26);
    }

    // the loop test, then total and the console
    const by = y0 + cell + 84, bw = Math.min(200, (w - 60) / 2), gap = 20, bx = (w - 2 * bw - gap) / 2, bh = 56;
    if (e.kind === 'test') {
      ctx.fillStyle = css(e.yes ? '--heat-5' : '--color-error'); ctx.font = `600 15px ${f}`;
      ctx.fillText(`${e.i} < ${n}  →  ${e.yes}`, w / 2, by - 20);
    }
    const box = (x, label, value, hot) => {
      ctx.fillStyle = css(hot ? '--color-accent' : '--color-paper-2'); ctx.fillRect(x, by, bw, bh);
      ctx.strokeStyle = css('--color-muted', 0.6); ctx.lineWidth = 1; ctx.strokeRect(x, by, bw, bh);
      ctx.fillStyle = css(hot ? '--color-accent-ink' : '--color-muted'); ctx.font = `11px ${f}`;
      ctx.textAlign = 'left'; ctx.fillText(label, x + 8, by + 12);
      ctx.textAlign = 'center'; ctx.fillStyle = css(hot ? '--color-accent-ink' : '--color-ink'); ctx.font = `600 20px ${f}`;
      ctx.fillText(value, x + bw / 2, by + bh / 2 + 6);
    };
    box(bx, 'total', e.total === undefined ? '–' : String(e.total), e.kind === 'add' || e.kind === 'total');
    box(bx + bw + gap, 'console', e.out === null ? '' : String(e.out), e.kind === 'log');
  }, { label: 'The array, the counter i, the running total and the console at this step' });

  function show(k) {
    at = k;
    const e = events[k];
    rows.forEach((r, j) => r.classList.toggle('is-hot', j + 1 === e.line));
    cap.textContent = say[e.kind](e);
    sStep.set(`${fmtInt(k + 1)} of ${fmtInt(events.length)}`);
    sI.set(e.i === undefined ? '–' : fmtInt(e.i));
    sTotal.set(e.total === undefined ? '–' : fmtInt(e.total));
    view.redraw();
  }

  const LAST = events.length, PACE = 900;   // ms per step while playing
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (k) => { pick.value = k; show(k - 1); };
  const pick = slider(controls, { label: 'Step', min: 1, max: LAST, step: 1, value: 1, format: (x) => `${fmt(x, 0)} of ${LAST}`, onInput: (x) => { stop(); show(x - 1); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    if (pick.value >= LAST) go(1);
    const tick = () => { if (!root.offsetParent || pick.value >= LAST) { stop(); return; } go(pick.value + 1); timer = setTimeout(tick, PACE); };
    timer = setTimeout(tick, PACE);
  } });
  show(0);
});
