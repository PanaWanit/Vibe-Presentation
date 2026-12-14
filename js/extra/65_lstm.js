// Next-word prediction with a real (tiny) word-level LSTM, told as a loop. Two scenes:
//  "ai-lstm"       the loop: text so far -> the last word goes in -> LSTM (memory carries the rest) -> odds of
//                  the next word -> pick the top bar -> append it -> read it back. A "Words written" slider
//                  and "Play all" walk the loop one word at a time; each change animates the bars and flies the pick.
//  "ai-lstm-temp"  temperature: the same odds, softmax(scores / T), with the T = 1 odds as a dashed outline, and
//                  eight sentences the model writes at that temperature.
// Model and weights: 65_lstm_model.js (forward pass, trainer) and 65_lstm_weights.js (trained once, 8 hidden units).
import { demo, view2D, slider, segmented, button, stat, css, heatCss, fmt, mulberry32, reducedMotion } from '../core.js';
import { VOCAB, COUNTS, CORPUS, cell, softmax } from './65_lstm_model.js';
import { WEIGHTS } from './65_lstm_weights.js';

const V = VOCAB.length, H = WEIGHTS.H;
const idx = (w) => VOCAB.indexOf(w);
const pct = (p) => `${fmt(p * 100, 0)}%`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const argmax = (a) => a.indexOf(Math.max(...a));
const fontOf = () => getComputedStyle(document.body).fontFamily;

/** Odds at temperature T: softmax(scores / T); T = 0 is the limit, all mass on the top score (greedy). */
function oddsAt(y, T) {
  if (!(T > 0)) { const k = argmax(y); return y.map((_, v) => (v === k ? 1 : 0)); }
  return softmax(y, T);
}
/** Index from a draw u in [0, 1) under odds p. */
function draw(p, u) {
  let acc = 0;
  for (let v = 0; v < p.length; v++) { acc += p[v]; if (u < acc) return v; }
  return p.length - 1;
}

/* ---- small drawing helpers ---- */
function head(ctx, x, y, dx, dy, color, s = 7) {     // arrow head at (x, y) pointing along unit (dx, dy)
  ctx.beginPath(); ctx.moveTo(x, y);
  ctx.lineTo(x - dx * s - dy * s * 0.55, y - dy * s + dx * s * 0.55);
  ctx.lineTo(x - dx * s + dy * s * 0.55, y - dy * s - dx * s * 0.55);
  ctx.closePath(); ctx.fillStyle = color; ctx.fill();
}
/** Orthogonal path through points with rounded corners, ending in an arrow head. */
function path(ctx, pts, color, { width = 2, dash = [], r = 8 } = {}) {
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  const n = pts.length, [ax, ay] = pts[n - 2], [bx, by] = pts[n - 1], d = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / d, uy = (by - ay) / d;
  for (let i = 1; i < n - 1; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const d0 = Math.hypot(x1 - x0, y1 - y0) || 1, d1 = Math.hypot(x2 - x1, y2 - y1) || 1, rr = Math.min(r, d0 / 2, d1 / 2);
    ctx.lineTo(x1 - ((x1 - x0) / d0) * rr, y1 - ((y1 - y0) / d0) * rr);
    ctx.quadraticCurveTo(x1, y1, x1 + ((x2 - x1) / d1) * rr, y1 + ((y2 - y1) / d1) * rr);
  }
  ctx.lineTo(bx - ux * 5, by - uy * 5);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.stroke(); ctx.setLineDash([]);
  head(ctx, bx, by, ux, uy, color);
}
/** Point at fraction t (0..1) of the length of a polyline. */
function along(pts, t) {
  const seg = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
  let d = t * seg.reduce((u, v) => u + v, 0);
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i] || i === seg.length - 1) {
      const f = seg[i] ? clamp(d / seg[i], 0, 1) : 1;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
    }
    d -= seg[i];
  }
  return pts[pts.length - 1];
}
function box(ctx, x, y, w, h, { fill, stroke, width = 1.5, dash = [] }) {
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
  if (stroke) { ctx.setLineDash(dash); ctx.lineWidth = width; ctx.strokeStyle = stroke; ctx.strokeRect(x, y, w, h); ctx.setLineDash([]); }
}
function text(ctx, s, x, y, { size = 12, weight = '', color, align = 'left', base = 'middle', font }) {
  ctx.font = `${weight ? weight + ' ' : ''}${size}px ${font}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base;
  ctx.fillText(s, x, y);
}

/* =========================================================================================
   the loop
   ========================================================================================= */
const N = 8, PACE = 1700, ANIM = 900;                     // most words written (the walk stops at '.'); ms per word while playing; ms per transition
const FORCED = 0.97;                                       // odds above this: only one word fits (the toy grammar allows nothing else)
const SWAP = { cat: 'dog', dog: 'cat' };
const PROMPTS = ['the', 'the cat', 'the dog'];

/** Odds after reading a list of word ids from a fresh state. */
function oddsAfterIds(ids) {
  let st = null;
  for (const v of ids) st = cell(WEIGHTS, v, st);
  return softmax(st.y);
}
/**
 * Memory check: swap the animal (cat <-> dog) earlier in the text and re-run the model. If the odds move, the
 * difference can only have come through the memory (h, c), since the input word is the same.
 */
function memoryCheck(ids, p) {
  const last = ids.length - 1;
  const k = ids.findIndex((v, i) => i < last && SWAP[VOCAB[v]]);
  if (k < 0) return null;
  const alt = oddsAfterIds(ids.map((v) => (SWAP[VOCAB[v]] ? idx(SWAP[VOCAB[v]]) : v)));
  const shift = Math.max(...p.map((v, i) => Math.abs(v - alt[i])));
  if (shift < 0.1) return null;
  return { word: VOCAB[ids[k]], other: SWAP[VOCAB[ids[k]]], back: last - k, alt, top: argmax(p), altTop: argmax(alt) };
}

/**
 * Read the prompt, then write greedily until '.' (at most N words). Returns one record per loop turn s = 0..N-1 (word s + 1 is picked):
 * the words so far, the hidden state after reading the last of them, the odds for the next word and the pick.
 */
function rollout(prompt) {
  const words = prompt.split(' ').map(idx), turns = [];
  let st = null;
  for (let t = 0; t < words.length - 1; t++) st = cell(WEIGHTS, words[t], st);   // all but the last prompt word, read silently
  for (let s = 0; s < N; s++) {
    st = cell(WEIGHTS, words[words.length - 1], st);
    const p = softmax(st.y), token = argmax(st.y);
    turns.push({ words: words.slice(), h: st.h, c: st.c, p, token, mem: memoryCheck(words, p) });
    words.push(token);
    if (VOCAB[token] === '.') break;
  }
  return { given: prompt.split(' ').length, turns };
}

demo('ai-lstm', ({ root, views, controls, readouts }) => {
  let prompt = PROMPTS[0], run = rollout(prompt), s = 0;   // s: turn index; the slider shows s + 1 words written
  let anim = { from: run.turns[0].p, t0: 0, fly: false }, raf = 0, a = 1;   // a: 0..1 progress of the current transition

  const sWords = stat(readouts, { label: 'Words written' });
  const sPick = stat(readouts, { label: 'Picked word' });
  const sOdds = stat(readouts, { label: 'Its odds', hot: true });

  const view = view2D(views[0], (ctx, w, h) => {
    const font = fontOf(), ink = css('--color-ink'), muted = css('--color-muted'), hot = css('--heat-4'), hotInk = css('--heat-5');
    const cur = run.turns[s], e = ease(clamp(a / 0.45, 0, 1)), given = run.given;
    const p = cur.p.map((v, k) => anim.from[k] + (v - anim.from[k]) * e), settled = a >= 0.5;   // bars move in the first half; numbers only once they rest

    /* -- row 1: the text so far, as chips; the last one is the input; a dashed slot waits for the pick -- */
    const top = 44, chipH = 32, chipY = top + 14, pad = 12, gap = 8;
    text(ctx, 'Text so far', 24, top, { size: 13, color: muted, font });
    const lg = [['given (prompt)', css('--color-paper-2'), css('--color-ink', 0.55)], ['written by the model', css('--heat-4', 0.16), hot]];
    let lx = w - 24;
    ctx.font = `12px ${font}`;
    for (let k = lg.length - 1; k >= 0; k--) {
      const tw = ctx.measureText(lg[k][0]).width; lx -= tw;
      text(ctx, lg[k][0], lx, top, { size: 12, color: muted, font });
      box(ctx, lx - 18, top - 6, 12, 12, { fill: lg[k][1], stroke: lg[k][2], width: 1.5 });
      lx -= 34;
    }
    ctx.font = `600 15px ${font}`;
    const widths = cur.words.map((v) => ctx.measureText(VOCAB[v]).width + 2 * pad);
    const slotW = Math.max(56, ctx.measureText(VOCAB[cur.token]).width + 2 * pad);
    const xs = [];
    let x = 24;
    widths.forEach((cw) => { xs.push(x); x += cw + gap; });
    const slotX = x, last = cur.words.length - 1;
    cur.words.forEach((v, k) => {
      const isGiven = k < given, isInput = k === last;
      box(ctx, xs[k], chipY, widths[k], chipH, {
        fill: isGiven ? css('--color-paper-2') : css('--heat-4', 0.16),
        stroke: isGiven ? css('--color-ink', isInput ? 0.9 : 0.55) : hot, width: isInput ? 3 : 1.5,
      });
      text(ctx, VOCAB[v], xs[k] + widths[k] / 2, chipY + chipH / 2 + 0.5, { size: 15, weight: '600', color: ink, align: 'center', font });
    });

    /* -- row 2: input now -> LSTM -> odds of the next word -- */
    const midTop = chipY + chipH + 66, midBot = h - 26, midC = (midTop + midBot) / 2;
    const linkY = chipY + chipH + 24;
    const inX = 24, inW = 110, inH = 44, inY = midC - inH / 2;
    const own = last >= given;                              // the input is the model's own earlier pick
    text(ctx, 'input now', inX + inW / 2, inY - 12, { size: 13, color: muted, align: 'center', font });
    box(ctx, inX, inY, inW, inH, own ? { fill: css('--heat-4', 0.16), stroke: hot, width: 3 } : { fill: css('--color-paper-2'), stroke: css('--color-ink', 0.9), width: 3 });
    if (own) text(ctx, 'its own pick', inX + inW / 2, inY + inH + 14, { size: 12, color: hotInk, align: 'center', font });
    text(ctx, VOCAB[cur.words[last]], inX + inW / 2, midC + 0.5, { size: 17, weight: '600', color: ink, align: 'center', font });
    const lastC = xs[last] + widths[last] / 2;
    path(ctx, [[lastC, chipY + chipH + 3], [lastC, linkY], [inX + inW / 2, linkY], [inX + inW / 2, inY - 26]], css('--color-ink', 0.6), { width: 2 });

    // the model
    const mX = inX + inW + 56, mW = clamp(w * 0.25, 210, 260), mH = 200, mY = midC - mH / 2 - 10;
    path(ctx, [[inX + inW + 3, midC], [mX - 3, midC]], css('--color-ink', 0.6), { width: 2 });
    box(ctx, mX, mY, mW, mH, { fill: css('--color-paper-2'), stroke: css('--color-ink', 0.6), width: 1.5 });
    text(ctx, 'LSTM', mX + mW / 2, mY + 24, { size: 17, weight: '600', color: ink, align: 'center', font });
    text(ctx, `toy: ${H} units, ${COUNTS.length} distinct sentences`, mX + mW / 2, mY + 44, { size: 12, color: muted, align: 'center', font });
    text(ctx, `(${CORPUS.length} with repeats)`, mX + mW / 2, mY + 58, { size: 12, color: muted, align: 'center', font });
    // memory: hidden state h and cell state c, one square per unit (colour = value, squashed to -1..1)
    const sq = Math.min(20, (mW - 60) / H), sqX = mX + (mW - sq * H) / 2 + 8, sqY = mY + 72;
    [['h', cur.h], ['c', cur.c.map(Math.tanh)]].forEach(([name, vals], r) => {
      const y = sqY + r * (sq + 5);
      text(ctx, name, sqX - 10, y + sq / 2, { size: 13, weight: '600', color: muted, align: 'right', font });
      for (let k = 0; k < H; k++) { ctx.fillStyle = heatCss(0.5 + 0.5 * vals[k]); ctx.fillRect(sqX + k * sq + 1, y, sq - 2, sq); }
    });
    // colour key for the squares: value -1 .. +1 (c squashed by tanh)
    const kY = sqY + 2 * sq + 12, kW = 9, kN = 9, kX = mX + (mW - kN * kW) / 2;
    for (let k = 0; k < kN; k++) { ctx.fillStyle = heatCss(k / (kN - 1)); ctx.fillRect(kX + k * kW, kY, kW, 8); }
    text(ctx, '−1', kX - 6, kY + 4.5, { size: 11, color: muted, align: 'right', font });
    text(ctx, '+1', kX + kN * kW + 6, kY + 4.5, { size: 11, color: muted, font });
    text(ctx, `memory: ${2 * H} numbers that`, mX + mW / 2, kY + 24, { size: 12, color: muted, align: 'center', font });
    text(ctx, 'sum up the earlier words', mX + mW / 2, kY + 38, { size: 12, color: muted, align: 'center', font });
    const loopY = mY + mH + 22;
    path(ctx, [[mX + mW * 0.75, mY + mH + 2], [mX + mW * 0.75, loopY], [mX + mW * 0.25, loopY], [mX + mW * 0.25, mY + mH + 3]], css('--color-ink', 0.45), { width: 1.5 });
    text(ctx, 'h and c go to the next turn', mX + mW / 2, loopY + 12, { size: 12, color: muted, align: 'center', font });

    // the odds
    const bX = mX + mW + 64, labW = 46, bL = bX + labW, bR = w - 92, bW = bR - bL;
    const rowsTop = midTop + 6, rowH = (midBot - rowsTop) / V, barH = Math.min(16, rowH - 6);
    path(ctx, [[mX + mW + 3, midC], [bX - 6, midC]], css('--color-ink', 0.6), { width: 2 });
    text(ctx, 'scores', (mX + mW + bX) / 2, midC - 12, { size: 12, color: muted, align: 'center', font });
    text(ctx, '→ softmax', (mX + mW + bX) / 2, midC + 14, { size: 12, color: muted, align: 'center', font });
    let ctxWords = cur.words.map((v) => VOCAB[v]).join(' ');
    if (ctxWords.length > 26) ctxWords = '…' + ctxWords.slice(-25);
    text(ctx, `Odds of the next word, given “${ctxWords}”`, bX, midTop - 14, { size: 14, weight: '600', color: ink, font });
    ctx.fillStyle = css('--color-ink', 0.25); ctx.fillRect(bL, rowsTop, 1, rowH * V);
    let pickY = 0, pickEnd = 0;
    const mem = settled ? cur.mem : null;                  // the same input word, the other animal earlier: odds as a dashed outline
    for (let v = 0; v < V; v++) {
      const y = rowsTop + rowH * (v + 0.5), picked = v === cur.token && a >= 0.5, bw = Math.max(0, bW * p[v]);
      const aw = mem ? bW * mem.alt[v] : 0;
      text(ctx, VOCAB[v], bL - 8, y, { size: 14, weight: picked ? '600' : '', color: picked ? hotInk : p[v] >= 0.005 ? ink : muted, align: 'right', font });
      ctx.fillStyle = picked ? hot : css('--color-ink', 0.3);
      ctx.fillRect(bL + 1, y - barH / 2, bw, barH);
      if (mem && mem.alt[v] >= 0.005) box(ctx, bL + 1, y - barH / 2, aw, barH, { stroke: css('--color-ink', 0.75), width: 1.5, dash: [4, 3] });
      if (settled && p[v] >= 0.005) text(ctx, pct(p[v]), bL + Math.max(bw, aw) + 6, y, { size: 13, weight: picked ? '600' : '', color: picked ? hotInk : muted, font });
      if (v === cur.token) { pickY = y; pickEnd = bL + Math.max(bw, aw) + 44; }
    }
    text(ctx, 'pick: the highest odds (greedy)', bX, midBot + 4, { size: 12, color: muted, font, base: 'top' });
    // a note in the empty lower right of the chart: why this turn's bars look the way they do
    const noteX = bL + bW * 0.3, noteY = rowsTop + rowH * (V - 2.6);
    if (mem) {
      text(ctx, `memory at work: “${mem.word}” was ${mem.back} words back`, noteX, noteY, { size: 13, weight: '600', color: ink, font });
      box(ctx, noteX, noteY + 16, 18, 10, { stroke: css('--color-ink', 0.75), width: 1.5, dash: [4, 3] });
      text(ctx, `same input, “${mem.other}” instead: ${VOCAB[mem.altTop]} ${pct(mem.alt[mem.altTop])}`, noteX + 26, noteY + 21, { size: 13, color: muted, font });
    } else if (settled && cur.p[cur.token] > FORCED) {
      text(ctx, 'only one word fits here', noteX, noteY, { size: 13, weight: '600', color: muted, font });
      text(ctx, '(the toy grammar allows no other)', noteX, noteY + 20, { size: 13, color: muted, font });
    }

    /* -- the pick goes back up into the text: arrow from the picked bar to the slot, chip flying along it -- */
    const fly = anim.fly ? clamp((a - 0.45) / 0.55, 0, 1) : 1;
    const loopX = w - 30;
    if (a >= 0.5) {
      path(ctx, [[Math.min(pickEnd, loopX - 12), pickY], [loopX, pickY], [loopX, linkY], [slotX + slotW / 2, linkY], [slotX + slotW / 2, chipY + chipH + 3]], hot, { width: 2.5, dash: [6, 4] });
      text(ctx, 'append, then read it back', loopX - 6, linkY - 5, { size: 12, color: hotInk, align: 'right', font, base: 'bottom' });
    }
    box(ctx, slotX, chipY, slotW, chipH, { stroke: css('--heat-4', 0.7), width: 1.5, dash: [4, 3] });
    if (a >= 0.5) {
      // the chip's centre travels the same loop as the dashed arrow, by arc length
      const route = [[Math.min(pickEnd, loopX - 12), pickY], [loopX, pickY], [loopX, linkY], [slotX + slotW / 2, linkY], [slotX + slotW / 2, chipY + chipH / 2]];
      const [cx, cy] = along(route, ease(fly)), t = ease(fly), fx = Math.min(cx, w - 4 - slotW / 2) - slotW / 2, fy = cy - chipH / 2;
      box(ctx, fx, fy, slotW, chipH, { fill: css('--heat-4', 0.16 + 0.2 * (1 - t)), stroke: hot, width: 2 });
      text(ctx, VOCAB[cur.token], fx + slotW / 2, fy + chipH / 2 + 0.5, { size: 15, weight: '600', color: hotInk, align: 'center', font });
    } else {
      text(ctx, '?', slotX + slotW / 2, chipY + chipH / 2 + 0.5, { size: 15, weight: '600', color: css('--heat-4', 0.7), align: 'center', font });
    }
  }, { label: 'Next-word prediction as a loop: the picked word is appended to the text and read back in' });

  function frame(now) {
    a = clamp((now - anim.t0) / ANIM, 0, 1);
    view.redraw();
    raf = a < 1 ? requestAnimationFrame(frame) : 0;
  }
  function show(next, { animate = true, flyIn = false } = {}) {
    const shown = run.turns[s].p.map((v, k) => anim.from[k] + (v - anim.from[k]) * ease(clamp(a / 0.45, 0, 1)));   // bars as drawn right now (same easing as draw)
    const fly = flyIn || next === s + 1;
    s = next;
    const cur = run.turns[s];
    sWords.set(`${s + 1} of ${run.turns.length}`);
    sPick.set(VOCAB[cur.token]);
    sOdds.set(pct(cur.p[cur.token]));
    cancelAnimationFrame(raf); raf = 0;
    if (!animate || reducedMotion) { anim = { from: cur.p, t0: 0, fly: false }; a = 1; view.redraw(); return; }
    anim = { from: fly ? run.turns[Math.max(0, s - 1)].p : shown, t0: performance.now(), fly };
    a = 0; raf = requestAnimationFrame(frame);
  }

  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (v, opts) => { pickS.value = v + 1; show(v, opts); };
  segmented(controls, { label: 'Prompt', options: PROMPTS, value: prompt, onChange: (v) => {
    stop(); prompt = v; run = rollout(prompt); s = 0; anim = { from: run.turns[0].p, t0: 0, fly: false }; a = 1;
    pickS.input.max = run.turns.length; pickS.value = 1; show(0, { animate: false });
  } });
  const pickS = slider(controls, { label: 'Words written', min: 1, max: run.turns.length, step: 1, value: 1, format: (v) => `${fmt(v, 0)} of ${run.turns.length}`, onInput: (v) => { stop(); show(v - 1); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(0, { flyIn: true });
    const tick = () => { if (s >= run.turns.length - 1) { stop(); return; } go(s + 1); timer = setTimeout(tick, PACE); };
    timer = setTimeout(tick, PACE);
  } });
  // leaving the slide stops the player and any transition (the deck drops .is-current)
  new MutationObserver(() => {
    if (root.classList.contains('is-current')) return;
    stop();
    if (raf) { cancelAnimationFrame(raf); raf = 0; a = 1; view.redraw(); }
  }).observe(root, { attributes: true, attributeFilter: ['class'] });
  show(0, { animate: false });
});

/* =========================================================================================
   temperature
   ========================================================================================= */
const CONTEXTS = ['the', 'the cat', 'the cat sat on the'];
const SAMPLES = 8, LEN = 7, RARE = 0.05;                  // sentences drawn, new words each, "rare" = odds under RARE at T = 1

/** Cell state (with the scores y) after reading a context. */
function scoresAfter(words) {
  let st = null;
  for (const w of words.split(' ')) st = cell(WEIGHTS, idx(w), st);
  return st;
}
/** SAMPLES continuations of the context, LEN new words each, drawn at temperature T; each word keeps its T = 1 odds. */
function sentences(context, T, seed) {
  const rnd = mulberry32(seed), out = [];
  for (let n = 0; n < SAMPLES; n++) {
    let st = scoresAfter(context);
    const words = context.split(' ').map((w) => ({ v: idx(w), given: true }));
    for (let t = 0; t < LEN; t++) {
      const v = draw(oddsAt(st.y, T), rnd());
      words.push({ v, p1: softmax(st.y)[v] });
      st = cell(WEIGHTS, v, st);
    }
    out.push(words);
  }
  return out;
}

demo('ai-lstm-temp', ({ views, controls, readouts }) => {
  let T = 2, context = CONTEXTS[2], seed = 1, st = scoresAfter(context), sents = sentences(context, T, seed);

  const sTop = stat(readouts, { label: 'Top word odds', hot: true });
  const sDiff = stat(readouts, { label: 'Different sentences' });
  const sRare = stat(readouts, { label: `Rare picks (<${pct(RARE)} at T=1)` });

  const bars = view2D(views[0], (ctx, w, h) => {
    const font = fontOf(), ink = css('--color-ink'), muted = css('--color-muted'), hot = css('--heat-4'), hotInk = css('--heat-5');
    const p = oddsAt(st.y, T), p1 = softmax(st.y), top = argmax(st.y);
    text(ctx, `Odds of the next word after “${context}”`, 20, 46, { size: 13, weight: '600', color: ink, font });
    text(ctx, T > 0 ? `p = softmax(scores / ${fmt(T, 1)})` : 'T = 0: all odds on the top score', 20, 66, { size: 12, color: muted, font });
    const labW = 46, bL = 20 + labW, bR = w - 60, bW = bR - bL, rowsTop = 86, rowsBot = h - 40, rowH = (rowsBot - rowsTop) / V, barH = Math.min(18, rowH - 6);
    ctx.fillStyle = css('--color-ink', 0.25); ctx.fillRect(bL, rowsTop, 1, rowH * V);
    for (let v = 0; v < V; v++) {
      const y = rowsTop + rowH * (v + 0.5), isTop = v === top;
      text(ctx, VOCAB[v], bL - 8, y, { size: 13, weight: isTop ? '600' : '', color: p[v] >= 0.005 ? ink : muted, align: 'right', font });
      ctx.fillStyle = isTop ? hot : css('--heat-4', 0.45);
      ctx.fillRect(bL + 1, y - barH / 2, bW * p[v], barH);
      if (p1[v] >= 0.005) box(ctx, bL + 1, y - barH / 2, bW * p1[v], barH, { stroke: css('--color-ink', 0.7), width: 1.25, dash: [3, 3] });
      if (p[v] >= 0.005) text(ctx, pct(p[v]), bL + bW * Math.max(p[v], p1[v]) + 6, y, { size: 12, weight: isTop ? '600' : '', color: isTop ? hotInk : muted, font });
    }
    box(ctx, 20, h - 26, 14, 10, { fill: hot });
    text(ctx, `at T = ${fmt(T, 1)}`, 40, h - 21, { size: 11, color: muted, font });
    box(ctx, 110, h - 26, 14, 10, { stroke: css('--color-ink', 0.7), width: 1.25, dash: [3, 3] });
    text(ctx, 'the model’s own odds (T = 1)', 130, h - 21, { size: 11, color: muted, font });
  }, { label: 'Odds at temperature T' });

  const list = view2D(views[1], (ctx, w, h) => {
    const font = fontOf(), ink = css('--color-ink'), muted = css('--color-muted'), hotInk = css('--heat-5');
    text(ctx, `${SAMPLES} continuations it writes at T = ${fmt(T, 1)}`, 20, 46, { size: 13, weight: '600', color: ink, font });
    text(ctx, `grey: the context; boxed: a word under ${pct(RARE)} at T = 1 (rare pick)`, 20, 66, { size: 12, color: muted, font });
    const rowsTop = 86, rowH = Math.min(40, (h - rowsTop - 16) / SAMPLES);
    sents.forEach((words, n) => {
      const y = rowsTop + rowH * (n + 0.5);
      let x = 20;
      ctx.font = `15px ${font}`;
      for (const wd of words) {
        const s = VOCAB[wd.v], tw = ctx.measureText(s).width, rare = !wd.given && wd.p1 < RARE;
        if (x + tw > w - 12) break;
        if (rare) box(ctx, x - 3, y - 12, tw + 6, 24, { fill: css('--heat-4', 0.22), stroke: css('--heat-4'), width: 1.25 });
        text(ctx, s, x, y + 0.5, { size: 15, weight: rare ? '600' : '', color: wd.given ? muted : rare ? hotInk : ink, font });
        x += tw + 9;
      }
    });
  }, { label: 'Sampled sentences' });

  function update() {
    st = scoresAfter(context);
    sents = sentences(context, T, seed);
    sTop.set(pct(Math.max(...oddsAt(st.y, T))));
    sDiff.set(`${new Set(sents.map((ws) => ws.map((wd) => wd.v).join(','))).size} of ${SAMPLES}`);
    sRare.set(String(sents.reduce((n, ws) => n + ws.filter((wd) => !wd.given && wd.p1 < RARE).length, 0)));
    bars.redraw(); list.redraw();
  }
  slider(controls, { label: 'Temperature', min: 0, max: 3, step: 0.1, value: T, format: (v) => (v > 0 ? fmt(v, 1) : '0 (greedy)'), onInput: (v) => { T = v; update(); } });
  segmented(controls, { label: 'Context', options: CONTEXTS, value: context, onChange: (v) => { context = v; update(); } });
  button(controls, { label: 'New draws', onClick: () => { seed += 1; update(); } });
  update();
});
