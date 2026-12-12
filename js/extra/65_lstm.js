// Scene "ai-lstm": next-word prediction with a real (tiny) LSTM, unrolled left to right, one cell per word.
// Each cell reads one word and the state from the cell before it, and gives odds for the next word (the bars).
// While the prompt lasts the next input is given; after that the chosen word is fed back as the next input.
// The "Step" slider picks how many cells have run; "Play all" walks through them. Prompt, temperature and the
// draw number fix the whole rollout, so any slider position is a complete state.
// Model and weights: 65_lstm_model.js (forward pass, trainer) and 65_lstm_weights.js (trained once, 8 hidden units).
import { demo, view2D, slider, segmented, button, stat, css, heatCss, fmt, mulberry32 } from '../core.js';
import { VOCAB, cell, pick } from './65_lstm_model.js';
import { WEIGHTS } from './65_lstm_weights.js';

const N = 8, PACE = 1300;                                   // cells drawn; ms per step while playing
const PROMPTS = ['the cat sat', 'the dog sat', 'the'];
const ROWS = [                                              // rows of a cell, top to bottom; each maps a unit to 0..1
  ['forget', (s, k) => s.f[k]], ['input', (s, k) => s.i[k]], ['output', (s, k) => s.o[k]],
  ['cell', (s, k) => 0.5 + 0.5 * Math.tanh(s.c[k])], ['hidden', (s, k) => 0.5 + 0.5 * s.h[k]],
];
const pct = (p) => `${fmt(p * 100, 0)}%`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Run N cells. Returns one record per cell: its state, the odds it gives, the word chosen, whether that word is used. */
function rollout(prompt, T, seed) {
  const given = prompt.split(' ').map((w) => VOCAB.indexOf(w)), rnd = mulberry32(seed), out = [];
  let st = null, x = given[0];
  for (let t = 0; t < N; t++) {
    st = cell(WEIGHTS, x, st);
    const { p, token } = pick(st.y, T, rnd());             // one draw per cell, used or not, so draws stay aligned
    const free = t >= given.length - 1;                     // the prompt has run out: the choice becomes the next input
    out.push({ st, x, p, token, free, fromPrompt: t < given.length });
    x = free ? token : given[t + 1];
  }
  return out;
}

demo('ai-lstm', ({ views, controls, readouts }) => {
  let prompt = PROMPTS[2], T = 0, seed = 1, step = 1, run = rollout(prompt, T, seed);

  const sStep = stat(readouts, { label: 'Step' });
  const sWord = stat(readouts, { label: 'Chosen word' });
  const sProb = stat(readouts, { label: 'Its probability', hot: true });
  const sText = stat(readouts, { label: 'Text so far' });

  const view = view2D(views[0], (ctx, w, h) => {
    const font = getComputedStyle(document.body).fontFamily;
    const ink = css('--color-ink'), muted = css('--color-muted'), hot = css('--heat-4'), hotInk = css('--heat-5');
    const L = 48, Rm = 10, colW = (w - L - Rm) / N, cx = (t) => L + colW * (t + 0.5);
    // vertical bands, bottom up: input word, cell, small odds chart, chosen word, then the large chart on top
    const rest = Math.max(60, h - 166);   // 34 px more at the top keeps clear of the view label
    const cellH = clamp(rest * 0.38, 30, 88), miniH = clamp(rest * 0.2, 16, 60), bigH = Math.max(20, rest - cellH - miniH);
    const inH = 22, inY = h - 8 - inH, cellY = inY - 14 - cellH, miniY = cellY - 14 - miniH, wordY = miniY - 13;
    const bigTop = 58, bigBase = bigTop + bigH;
    const boxW = Math.min(colW - 20, 66), rowH = (cellH - 8) / ROWS.length, sq = clamp((colW - 30) / WEIGHTS.H, 3, rowH), cellW = sq * WEIGHTS.H + 8;
    const now = step - 1, cur = run[now];

    const head = (x, y, dx, dy, color) => {                 // arrow head at (x, y) pointing along (dx, dy)
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * 6 - dy * 3.5, y - dy * 6 + dx * 3.5); ctx.lineTo(x - dx * 6 + dy * 3.5, y - dy * 6 - dx * 3.5); ctx.closePath();
      ctx.fillStyle = color; ctx.fill();
    };
    const arrow = (x0, y0, x1, y1, color, width = 1.5) => {
      const d = Math.hypot(x1 - x0, y1 - y0) || 1, dx = (x1 - x0) / d, dy = (y1 - y0) / d;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - dx * 4, y1 - dy * 4); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
      head(x1, y1, dx, dy, color);
    };

    // the column being computed sits on a tinted band
    ctx.fillStyle = css('--heat-4', 0.1); ctx.fillRect(cx(now) - colW / 2 + 2, wordY - 12, colW - 4, h - wordY + 8);

    // row names, once, on the left
    ctx.font = `10px ${font}`; ctx.fillStyle = muted; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ROWS.forEach(([name], r) => ctx.fillText(name, L - 4, cellY + 4 + rowH * (r + 0.5)));
    ctx.fillText('odds', L - 4, miniY + miniH / 2);
    ctx.fillText('word in', L - 4, inY + inH / 2);

    for (let t = 0; t < N; t++) {
      const c = run[t], x = cx(t), done = t <= now, known = c.fromPrompt || t <= now + 1;   // the next input is known once chosen
      // input word
      const fedBack = !c.fromPrompt;
      ctx.fillStyle = css('--color-paper-2'); ctx.fillRect(x - boxW / 2, inY, boxW, inH);
      ctx.lineWidth = t === now + 1 && fedBack ? 2.5 : 1.5;
      ctx.strokeStyle = !known ? css('--color-ink', 0.18) : fedBack ? hot : css('--color-ink', 0.7);
      ctx.strokeRect(x - boxW / 2, inY, boxW, inH);
      if (known) {
        ctx.font = `600 13px ${font}`; ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(VOCAB[c.x], x, inY + inH / 2 + 0.5);
      }
      // the cell: one row per gate / state, one square per hidden unit
      ctx.fillStyle = css('--color-paper-2'); ctx.fillRect(x - cellW / 2, cellY, cellW, cellH);
      if (done) {
        ROWS.forEach(([, value], r) => {
          for (let k = 0; k < WEIGHTS.H; k++) {
            ctx.fillStyle = heatCss(value(c.st, k));
            ctx.fillRect(x - cellW / 2 + 4 + k * sq + 0.5, cellY + 4 + r * rowH + 0.5, sq - 1, rowH - 1);
          }
        });
        arrow(x, inY - 1, x, cellY + cellH + 2, css('--color-ink', 0.55));
        if (t > 0) arrow(cx(t - 1) + cellW / 2 + 2, cellY + 4 + rowH * 4, x - cellW / 2 - 2, cellY + 4 + rowH * 4, css('--color-ink', 0.55));   // state from the left
      }
      ctx.lineWidth = t === now ? 2.5 : 1.5;
      ctx.strokeStyle = t === now ? hot : css('--color-ink', done ? 0.6 : 0.18);
      ctx.strokeRect(x - cellW / 2, cellY, cellW, cellH);
      if (!done) continue;
      // small odds chart: every word in the vocabulary, in a fixed order; the chosen one lit when it is used
      arrow(x, cellY - 1, x, miniY + miniH + 3, css('--color-ink', 0.55));
      const mw = Math.min(colW - 24, cellW + 8), bw = mw / WEIGHTS.V;
      ctx.fillStyle = css('--color-ink', 0.3); ctx.fillRect(x - mw / 2, miniY + miniH, mw, 1);
      c.p.forEach((p, v) => {
        ctx.fillStyle = c.free && v === c.token ? hot : css('--color-ink', c.free ? 0.4 : 0.22);
        ctx.fillRect(x - mw / 2 + v * bw + 0.5, miniY + miniH * (1 - p), Math.max(1, bw - 1), miniH * p);
      });
      if (!c.free) continue;                                // prompt still running: the guess is not used
      // chosen word, and its way back down to the next input
      const label = colW >= 74 ? `${VOCAB[c.token]} ${pct(c.p[c.token])}` : VOCAB[c.token];
      ctx.font = `600 12px ${font}`; ctx.fillStyle = t === now ? hotInk : ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, x, wordY);
      if (t === N - 1) continue;
      const tw = ctx.measureText(label).width, xb = x + colW / 2, gap = (colW - boxW) / 2, r = clamp(gap - 4, 2, 6), yIn = inY + inH / 2;
      const col = t === now ? hot : css('--heat-4', 0.45);
      ctx.beginPath();
      ctx.moveTo(Math.min(x + tw / 2 + 3, xb - r), wordY);
      ctx.lineTo(xb - r, wordY); ctx.quadraticCurveTo(xb, wordY, xb, wordY + r);
      ctx.lineTo(xb, yIn - r); ctx.quadraticCurveTo(xb, yIn, xb + r, yIn);
      ctx.lineTo(xb + gap - 4, yIn);
      ctx.strokeStyle = col; ctx.lineWidth = t === now ? 2.5 : 1.5; ctx.setLineDash([5, 3]); ctx.stroke(); ctx.setLineDash([]);
      head(xb + gap, yIn, 1, 0, col);
    }

    // large chart: the odds the current cell gives for the next word, every word named
    const bx0 = L, bW = w - L - Rm, slot = bW / WEIGHTS.V;
    ctx.font = `11px ${font}`; ctx.fillStyle = muted; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(`Cell ${step}: odds for word ${step + 1}${cur.free ? '' : ' (prompt goes on, guess unused)'}`, bx0, 38);
    ctx.fillStyle = css('--color-ink', 0.3); ctx.fillRect(bx0, bigBase, bW, 1);
    cur.p.forEach((p, v) => {
      const x = bx0 + slot * (v + 0.5), chosen = cur.free && v === cur.token, bw = Math.min(slot * 0.6, 44);
      ctx.fillStyle = chosen ? hot : css('--color-ink', 0.35);
      ctx.fillRect(x - bw / 2, bigBase - (bigH - 14) * p, bw, (bigH - 14) * p);
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.font = `${chosen ? '600 ' : ''}12px ${font}`; ctx.fillStyle = chosen ? hotInk : p >= 0.005 ? ink : muted;
      ctx.fillText(VOCAB[v], x, bigBase + 4);
      if (p >= 0.005) { ctx.font = `11px ${font}`; ctx.textBaseline = 'bottom'; ctx.fillText(pct(p), x, bigBase - (bigH - 14) * p - 2); }
    });
  }, { label: 'An LSTM unrolled over time: bars are its odds for the next word, the dashed arrow feeds the chosen word back in' });

  function update() {
    const c = run[step - 1], words = run.slice(0, step).map((r) => VOCAB[r.x]);   // every word read so far
    if (c.free) words.push(VOCAB[c.token]);                                        // and the one just chosen
    sStep.set(`${step} of ${N}`);
    sWord.set(c.free ? VOCAB[c.token] : '–');
    sProb.set(c.free ? pct(c.p[c.token]) : '–');
    sText.set(words.join(' '));
    view.redraw();
  }
  const reroll = () => { stop(); run = rollout(prompt, T, seed); update(); };

  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (s) => { step = s; pick_.value = s; update(); };
  segmented(controls, { label: 'Prompt', options: PROMPTS, value: prompt, onChange: (v) => { prompt = v; reroll(); } });
  slider(controls, { label: 'Temperature', min: 0, max: 2, step: 0.1, value: T, format: (v) => (v > 0 ? fmt(v, 1) : '0 (greedy)'), onInput: (v) => { T = v; reroll(); } });
  const pick_ = slider(controls, { label: 'Step', min: 1, max: N, step: 1, value: step, format: (s) => `${fmt(s, 0)} of ${N}`, onInput: (s) => { stop(); step = s; update(); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(1);
    const tick = () => { if (step >= N) { stop(); return; } go(step + 1); timer = setTimeout(tick, PACE); };
    timer = setTimeout(tick, PACE);
  } });
  button(controls, { label: 'New draw', onClick: () => { seed += 1; reroll(); } });
  update();
});
