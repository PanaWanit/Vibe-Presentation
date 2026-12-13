// Scenes "nlp-kv" and "nlp-kv-cost": why a KV cache makes generation faster, and what it costs.
// A toy attention layer (one layer, one head, d = 4, random weights) runs twice in the page:
//   no cache: at step t, project q, k, v for all t tokens and fill the whole causal t x t score triangle;
//   KV cache: at step t, project q, k, v for the newest token only, append k, v, score one 1 x t row.
// Every count on screen is incremented inside those two functions while they run; nothing is typed in.
// The outputs for the newest token are compared to show the cache changes no result.
import { demo, view2D, plot, slider, segmented, button, stat, css, fmt, fmtInt, mulberry32, gaussian } from '../core.js';

const mono = () => getComputedStyle(document.documentElement).getPropertyValue('--font-outlier').trim() || 'monospace';

/* ---- the toy model ---- */
const D = 4;
const TOKENS = ['<s>', 'the', 'cat', 'sat', 'on', 'the', 'mat', '.'];
const T = TOKENS.length;
const rng = mulberry32(68);
const matrix = () => Array.from({ length: D }, () => Array.from({ length: D }, () => gaussian(rng) * 0.7));
const WQ = matrix(), WK = matrix(), WV = matrix();
const vocab = {};
const embed = TOKENS.map((word, i) => {
  vocab[word] ??= Array.from({ length: D }, () => gaussian(rng));
  // word vector + a small sinusoidal position code, so the two "the" tokens differ
  return vocab[word].map((v, j) => v + 0.5 * (j % 2 ? Math.cos(i / 10 ** (j / D)) : Math.sin(i / 10 ** ((j - 1) / D))));
});

/** x W: one row projected (D x D multiply-adds); counted. */
function project(x, W, cnt) {
  cnt.proj++;
  const out = new Array(D).fill(0);
  for (let i = 0; i < D; i++) for (let j = 0; j < D; j++) out[j] += x[i] * W[i][j];
  return out;
}
/** One attention row: q against keys 0..n-1 (the causal mask stops at n), softmax, weighted sum of values. */
function attendRow(q, K, V, n, cnt) {
  const s = [];
  for (let j = 0; j < n; j++) {
    cnt.score++;
    let dot = 0;
    for (let i = 0; i < D; i++) dot += q[i] * K[j][i];
    s.push(dot / Math.sqrt(D));
  }
  const m = Math.max(...s), e = s.map((v) => Math.exp(v - m)), z = e.reduce((a, b) => a + b, 0);
  const w = e.map((v) => v / z);
  const out = new Array(D).fill(0);
  for (let j = 0; j < n; j++) for (let i = 0; i < D; i++) out[i] += w[j] * V[j][i];
  return { w, out };
}
/** Without a cache: the step that reads token t (1-based) runs the whole prefix again. */
function stepNoCache(t) {
  const cnt = { proj: 0, score: 0 };
  const Q = [], K = [], V = [];
  for (let i = 0; i < t; i++) { Q.push(project(embed[i], WQ, cnt)); K.push(project(embed[i], WK, cnt)); V.push(project(embed[i], WV, cnt)); }
  const A = [];
  for (let i = 0; i < t; i++) A.push(attendRow(Q[i], K, V, i + 1, cnt).w);
  return { Q, K, V, A, out: attendRow(Q[t - 1], K, V, t, { proj: 0, score: 0 }).out, cnt };
}
/** With a cache: only the newest token is projected; its k, v go on the end of the cache. */
function stepCache(t, cache) {
  const cnt = { proj: 0, score: 0 };
  const x = embed[t - 1];
  const q = project(x, WQ, cnt);
  cache.K.push(project(x, WK, cnt)); cache.V.push(project(x, WV, cnt));
  const { w, out } = attendRow(q, cache.K, cache.V, t, cnt);
  return { q, K: cache.K.slice(), V: cache.V.slice(), w, out, cnt };
}

// run both for every step once; the slider only picks which snapshot to draw
const NO = [null], KV = [null];
const cache = { K: [], V: [] };
for (let t = 1; t <= T; t++) { NO.push(stepNoCache(t)); KV.push(stepCache(t, cache)); }
const cum = (runs, key) => { let s = 0; return runs.map((r) => (r ? (s += r.cnt[key]) : 0)); };
const TOTAL = { noProj: cum(NO, 'proj'), kvProj: cum(KV, 'proj'), noScore: cum(NO, 'score'), kvScore: cum(KV, 'score') };
const maxDiff = (t) => Math.max(...NO[t].out.map((v, i) => Math.abs(v - KV[t].out[i])));

// per-step counts for long contexts (slide 2): the loop bounds of the two functions above, checked against the counted toy
const perStep = (t) => ({ noProj: 3 * t, noScore: (t * (t + 1)) / 2, kvProj: 3, kvScore: t });
for (let t = 1; t <= T; t++) {
  const p = perStep(t);
  if (p.noProj !== NO[t].cnt.proj || p.noScore !== NO[t].cnt.score || p.kvProj !== KV[t].cnt.proj || p.kvScore !== KV[t].cnt.score) {
    throw new Error(`kv cache: count formula disagrees with the toy at t = ${t}`);
  }
}

/** Step slider + "Play all" (the js/extra/30_code.js pattern). */
function player(root, controls, { label, min, max, pace, format, show }) {
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (v) => { pick.value = v; show(v); };
  const pick = slider(controls, { label, min, max, step: 1, value: max, format, onInput: (v) => { stop(); show(v); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(min);
    const tick = () => { if (!root.classList.contains('is-current') && !root.offsetParent) { stop(); return; } if (pick.value >= max) { stop(); return; } go(pick.value + 1); timer = setTimeout(tick, pace); };
    timer = setTimeout(tick, pace);
  } });
  new MutationObserver(() => { if (timer && !root.classList.contains('is-current')) stop(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
  return { go, stop, slider: pick };
}

// cell values in a neutral ink scale (so both sides visibly hold the same numbers); hue is kept for state
/** Bytes in binary units, named as such (a 7B-class cache at 4,096 tokens is exactly 2 GiB, about 2.15 GB). */
function fmtBin(b) {
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let k = 0; while (b >= 1024 && k < u.length - 1) { b /= 1024; k++; }
  return `${fmt(b, k === 0 || Number.isInteger(b) ? 0 : 1)} ${u[k]}`;
}

const valueCss = (v) => css('--color-ink', 0.08 + 0.8 * (0.5 + 0.5 * Math.tanh(v * 0.8)));
const weightCss = (w) => css('--color-ink', 0.06 + 0.86 * Math.sqrt(w));
const NOCACHE = '--color-error', CACHED = '--color-success', NOW = '--color-accent';

/* ---- 6.6: the race ---- */
demo('nlp-kv', ({ root, views, controls, readouts }) => {
  let t = T;

  const view = view2D(views[0], (ctx, W, H) => {
    const f = mono(), m = 14;
    ctx.translate(m, m - 2);
    const w = W - 2 * m, h = H - 2 * m + 4;
    ctx.textBaseline = 'middle';
    const gap = 28, hw = (w - gap) / 2;
    const labW = 40, blockGap = 9, gridTop = 72, foot = 62;
    const chartH = Math.max(110, Math.min(150, h * 0.22));
    const roomH = h - gridTop - 66 - chartH - foot;
    // cells may be taller than wide: width is set by the half's width, height by the room left
    const c = Math.max(10, Math.min(34, (hw - labW - 3 * blockGap - 6) / (3 * D + T)));
    const r = Math.max(c, Math.min(34, roomH / T));

    // state marks: new work (solid accent outline), wasted repeat (red wash + dashed outline), cache read (green outline)
    const markNew = (x, y, ww, hh) => { ctx.strokeStyle = css(NOW); ctx.lineWidth = 3; ctx.setLineDash([]); ctx.strokeRect(x, y, ww, hh); };
    const markAgain = (x, y, ww, hh) => { ctx.fillStyle = css(NOCACHE, 0.16); ctx.fillRect(x, y, ww, hh); ctx.strokeStyle = css(NOCACHE); ctx.lineWidth = 2; ctx.setLineDash([5, 3]); ctx.strokeRect(x, y, ww, hh); ctx.setLineDash([]); };
    const markCached = (x, y, ww, hh) => { ctx.strokeStyle = css(CACHED); ctx.lineWidth = 2; ctx.setLineDash([]); ctx.strokeRect(x, y, ww, hh); };

    const half = (x0, nocache) => {
      const run = nocache ? NO[t] : KV[t];
      const tint = nocache ? NOCACHE : CACHED;
      ctx.textAlign = 'left'; ctx.fillStyle = css(tint); ctx.font = `600 19px ${f}`;
      ctx.fillText(nocache ? 'No cache' : 'KV cache', x0, 12);
      ctx.fillStyle = css('--color-ink-2'); ctx.font = `14px ${f}`;
      ctx.fillText(nocache ? (t > 1 ? `step ${t}: project all ${t} tokens again` : 'step 1: project token 1') : `step ${t}: project token ${t} only, append k, v`, x0, 36);

      const bx = [0, 1, 2, 3].map((k) => x0 + labW + k * (D * c + blockGap));
      ctx.font = `600 15px ${f}`; ctx.fillStyle = css('--color-ink-2');
      ['Q', 'K', 'V'].forEach((s, k) => { ctx.textAlign = 'center'; ctx.fillText(s, bx[k] + (D * c) / 2, gridTop - 12); });
      ctx.textAlign = 'left'; ctx.font = `600 14px ${f}`; ctx.fillText(nocache ? 'softmax(QKᵀ/√d)' : 'softmax(q·Kᵀ/√d)', bx[3], gridTop - 12);

      for (let i = 0; i < T; i++) {
        const y = gridTop + i * r, live = i < t, newest = i === t - 1;
        ctx.textAlign = 'right'; ctx.font = `${newest ? 600 : 400} 14px ${f}`;
        ctx.fillStyle = live ? css(newest ? '--color-ink' : '--color-ink-2') : css('--color-muted', 0.4);
        ctx.fillText(TOKENS[i], x0 + labW - 7, y + r / 2);
        ctx.strokeStyle = css('--color-ink', 0.1); ctx.lineWidth = 1;
        for (let k = 0; k < 3; k++) ctx.strokeRect(bx[k] + 0.5, y + 0.5, D * c - 1, r - 1);
        for (let j = 0; j <= i; j++) ctx.strokeRect(bx[3] + j * c + 0.5, y + 0.5, c - 1, r - 1);
        if (!live) continue;
        for (let k = 0; k < 3; k++) {
          let row = null;
          if (nocache) row = [run.Q, run.K, run.V][k][i];
          else if (k === 0) row = newest ? run.q : null;   // a query is used once, so it is never cached
          else row = (k === 1 ? run.K : run.V)[i];
          if (!row) continue;
          for (let j = 0; j < D; j++) { ctx.fillStyle = valueCss(row[j]); ctx.fillRect(bx[k] + j * c + 1, y + 1, c - 2, r - 2); }
        }
        const wRow = nocache ? run.A[i] : (newest ? run.w : null);
        if (wRow) for (let j = 0; j <= i; j++) { ctx.fillStyle = weightCss(wRow[j]); ctx.fillRect(bx[3] + j * c + 1, y + 1, c - 2, r - 2); }
      }

      // state: rows done before this step (no cache: done again for nothing; cache: read back), and the new work
      if (t > 1) {
        const y0 = gridTop, y1 = gridTop + (t - 1) * r;
        for (const k of nocache ? [0, 1, 2] : [1, 2]) (nocache ? markAgain : markCached)(bx[k] - 2.5, y0 - 2.5, D * c + 5, y1 - y0 + 1);
        if (nocache) {   // the old attention rows too: a staircase outline with the same wash
          ctx.beginPath(); ctx.moveTo(bx[3] - 2.5, y0 - 2.5);
          for (let i = 0; i < t - 1; i++) { ctx.lineTo(bx[3] + (i + 1) * c + 2.5, gridTop + i * r - 2.5); ctx.lineTo(bx[3] + (i + 1) * c + 2.5, gridTop + (i + 1) * r - 1.5); }
          ctx.lineTo(bx[3] - 2.5, y1 - 1.5); ctx.closePath();
          ctx.fillStyle = css(NOCACHE, 0.16); ctx.fill();
          ctx.strokeStyle = css(NOCACHE); ctx.lineWidth = 2; ctx.setLineDash([5, 3]); ctx.stroke(); ctx.setLineDash([]);
        } else {   // old queries: used once, never stored
          const rot = y1 - y0 > 88;
          ctx.save(); ctx.translate(bx[0] + (D * c) / 2, (y0 + y1) / 2); if (rot) ctx.rotate(-Math.PI / 2);
          ctx.fillStyle = css('--color-muted'); ctx.font = `13px ${f}`; ctx.textAlign = 'center';
          ctx.fillText(rot ? 'q not kept' : 'not kept', 0, 0); ctx.restore();
        }
      }
      const yN = gridTop + (t - 1) * r;
      for (let k = 0; k < 3; k++) markNew(bx[k] - 1.5, yN - 1.5, D * c + 3, r + 3);
      markNew(bx[3] - 1.5, yN - 1.5, t * c + 3, r + 3);

      // this step / running totals, counted while the toy ran
      const ty = gridTop + T * r + 22;
      const P = nocache ? TOTAL.noProj[t] : TOTAL.kvProj[t], S = nocache ? TOTAL.noScore[t] : TOTAL.kvScore[t];
      ctx.textAlign = 'left'; ctx.fillStyle = css('--color-muted'); ctx.font = `14px ${f}`;
      ctx.fillText('this step', x0, ty); ctx.fillText('total so far', x0 + hw * 0.5, ty);
      ctx.fillStyle = css('--color-ink'); ctx.font = `600 16px ${f}`;
      ctx.fillText(`${run.cnt.proj} rows · ${run.cnt.score} scores`, x0, ty + 22);
      ctx.fillStyle = css(tint);
      ctx.fillText(`${fmtInt(P)} rows · ${fmtInt(S)} scores`, x0 + hw * 0.5, ty + 22);
      return ty + 22;
    };
    half(0, true);
    const end = half(hw + gap, false);
    ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(hw + gap / 2 + 0.5, 4); ctx.lineTo(hw + gap / 2 + 0.5, end + 10); ctx.stroke();

    // cumulative work, two small charts
    const cy = end + 24, ch = h - foot - cy, cw = (w - gap) / 2;
    const chart = (x0, title, no, kv) => {
      ctx.save(); ctx.translate(x0, cy);
      const p = plot(ctx, cw, ch, { x: [1, T], y: [0, no[T]], xTicks: T - 1, yTicks: 2, xFormat: (v) => fmt(v, 0), yFormat: (v) => fmt(v, 0), pad: { l: 40, r: 12, t: 24, b: 24 }, xLabel: '' });
      ctx.fillStyle = css('--color-ink-2'); ctx.font = `600 13px ${f}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(title, p.pad.l + 4, 8);
      const pts = (arr, upto) => arr.slice(1, upto + 1).map((v, i) => [i + 1, v]);
      p.line(pts(no, T), { color: css(NOCACHE, 0.3), width: 1.5, dash: [3, 3] }).line(pts(kv, T), { color: css(CACHED, 0.3), width: 1.5, dash: [3, 3] });
      p.line(pts(no, t), { color: css(NOCACHE), width: 2.5 }).line(pts(kv, t), { color: css(CACHED), width: 2.5 });
      p.dots([[t, no[t]]], { color: css(NOCACHE), r: 4 }).dots([[t, kv[t]]], { color: css(CACHED), r: 4 });
      p.text('no cache', T, no[T], { color: css(NOCACHE), align: 'right', dx: -12, dy: 2 });
      p.text('KV cache', T, kv[T], { color: css(CACHED), align: 'right', dx: -8, dy: -12 });
      ctx.restore();
    };
    chart(0, 'q, k, v rows projected, cumulative', TOTAL.noProj, TOTAL.kvProj);
    chart(cw + gap, 'q·k scores, cumulative', TOTAL.noScore, TOTAL.kvScore);

    // legend and footnote
    let lx = 0; const ly = h - foot + 14;
    ctx.font = `14px ${f}`; ctx.textAlign = 'left';
    const key = (label, draw) => { draw(lx, ly); lx += 26; ctx.fillStyle = css('--color-ink-2'); ctx.fillText(label, lx, ly); lx += ctx.measureText(label).width + 26; };
    key('computed new this step', (x, y) => markNew(x + 1, y - 7, 16, 14));
    key('computed again, unchanged', (x, y) => markAgain(x, y - 8, 18, 16));
    key('read from the cache', (x, y) => markCached(x, y - 8, 18, 16));
    ctx.fillStyle = css('--color-muted'); ctx.font = `13px ${f}`;
    ctx.fillText('Toy operation count, not a benchmark: 1 layer, 1 head, d = 4, random weights; counts per layer.', 0, h - 24);
    ctx.fillText('No cache: every layer but the last must redo all positions, since the next layer\'s K, V come from them.', 0, h - 6);
  });
  view.canvas.setAttribute('aria-label', 'Generating one token per step, without and with a KV cache: what is computed, what is reused, and the running counts');

  const sProj = stat(readouts, { label: 'Rows projected, no cache ÷ cache', hot: true });
  const sScore = stat(readouts, { label: 'Scores, no cache ÷ cache' });
  const sDiff = stat(readouts, { label: 'Newest output, max |difference|' });
  const sMem = stat(readouts, { label: 'Cache holds (toy, fp32)' });

  function show(v) {
    t = v;
    sProj.set(`${fmt(TOTAL.noProj[t] / TOTAL.kvProj[t], 1)}×`);
    sScore.set(`${fmt(TOTAL.noScore[t] / TOTAL.kvScore[t], 1)}×`);
    const d = maxDiff(t);
    sDiff.set(d === 0 ? '0' : d.toExponential(1), d === 0 ? ' identical' : '');
    const floats = KV[t].K.length * D + KV[t].V.length * D;
    sMem.set(`${fmtInt(floats)} floats`, ` ${fmtBin(floats * 4)}`);
    view.redraw();
  }
  player(root, controls, { label: 'Step (tokens so far)', min: 1, max: T, pace: 1100, format: (v) => `${fmt(v, 0)} of ${T}`, show });
  show(T);
});

/* ---- nlp-kv-cost: the cost, at real lengths ---- */
// example shapes (layers x kv_heads x d_head, bytes per number); only the memory is computed from them
const CONFIGS = {
  toy: { label: 'Toy (1×1×4)', layers: 1, kvHeads: 1, dHead: 4, bytes: 4 },
  mha: { label: '7B, no GQA (32×32×128)', layers: 32, kvHeads: 32, dHead: 128, bytes: 2 },
  gqa: { label: '7B, GQA (32×8×128)', layers: 32, kvHeads: 8, dHead: 128, bytes: 2 },
};
const bytesPerToken = (c) => 2 * c.layers * c.kvHeads * c.dHead * c.bytes;

demo('nlp-kv-cost', ({ root, views, controls, readouts }) => {
  let N = 4096, cfg = CONFIGS.mha;
  const MAXN = 8192;
  // cumulative per-layer, per-head counts from the per-step formula (checked against the toy at load)
  const sums = { noProj: [0], kvProj: [0], noScore: [0], kvScore: [0] };
  for (let t = 1; t <= MAXN; t++) { const p = perStep(t); for (const k in sums) sums[k].push(sums[k][t - 1] + p[k]); }
  const decade = (k) => ['1', '10', '100', '1k', '10k', '100k', '1M', '10M', '100M', '1G', '10G', '100G'][k];
  const big = (v) => (v >= 1e9 ? `${fmt(v / 1e9, 1)}G` : v >= 1e6 ? `${fmt(v / 1e6, 1)}M` : v >= 1e3 ? `${fmt(v / 1e3, 0)}k` : fmt(v, 0));

  const work = view2D(views[0], (ctx, W, H) => {
    const m = 12; ctx.translate(m, m);
    const w = W - 2 * m, h = H - 2 * m;
    const f = mono(), ph = (h - 16 - 38) / 2;
    // log-log axes: both curves keep their shape, and a power law N^k is a straight line of slope k
    const LX = Math.log10(MAXN), LY = 11;   // x: 1 .. 8,192 tokens; y: 1 .. 10^11 operations (no-cache scores at 8,192 are 9.2e10)
    const sub = (y0, title, no, kv, powNo, powKv) => {
      ctx.save(); ctx.translate(0, y0);
      const p = plot(ctx, w, ph, { x: [0, LX], y: [0, LY], xTicks: 1, yTicks: LY, xFormat: () => '', yFormat: (v) => (Math.round(v) % 2 ? '' : decade(Math.round(v))), pad: { l: 46, r: 14, t: 30, b: 28 }, xLabel: '' });
      ctx.fillStyle = css('--color-muted'); ctx.font = `12px ${f}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (const k of [0, 1, 2, 3]) ctx.fillText(decade(k), p.sx(k), ph - p.pad.b + 6);
      ctx.fillText(big(MAXN), p.sx(LX), ph - p.pad.b + 6);
      ctx.fillStyle = css('--color-ink-2'); ctx.font = `600 13px ${f}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(title, p.pad.l + 4, 8);
      // the chosen length: a vertical marker, curves drawn solid up to it and faint beyond
      const xN = p.sx(Math.log10(N));
      ctx.strokeStyle = css('--color-ink', 0.25); ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(xN + 0.5, p.pad.t); ctx.lineTo(xN + 0.5, ph - p.pad.b); ctx.stroke(); ctx.setLineDash([]);
      const pts = (arr, upto) => { const out = []; for (let t = 1; t < upto; t = Math.max(t + 1, Math.round(t * 1.05))) out.push([Math.log10(t), Math.log10(arr[t])]); out.push([Math.log10(upto), Math.log10(arr[upto])]); return out; };
      p.line(pts(no, MAXN), { color: css(NOCACHE, 0.25), width: 1.5 }).line(pts(kv, MAXN), { color: css(CACHED, 0.25), width: 1.5 });
      p.line(pts(no, N), { color: css(NOCACHE), width: 2.5 }).line(pts(kv, N), { color: css(CACHED), width: 2.5 });
      p.dots([[Math.log10(N), Math.log10(no[N])]], { color: css(NOCACHE) }).dots([[Math.log10(N), Math.log10(kv[N])]], { color: css(CACHED) });
      // end values as a key in the empty top-left corner (on log-log the curves stay low on the left)
      ctx.font = `600 13px ${f}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      [[NOCACHE, `no cache ${big(no[N])} (∝ N${powNo})`], [CACHED, `KV cache ${big(kv[N])} (∝ N${powKv})`]].forEach(([tok, label], i) => {
        const y = p.pad.t + 12 + i * 20, x = p.pad.l + 10;
        ctx.strokeStyle = css(tok); ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 18, y); ctx.stroke();
        ctx.fillStyle = css(tok); ctx.fillText(label, x + 26, y);
      });
      ctx.restore();
    };
    sub(0, 'q, k, v rows projected, cumulative, by tokens (log-log)', sums.noProj, sums.kvProj, '²', '');
    sub(ph + 16, 'q·k scores, cumulative, by tokens (log-log)', sums.noScore, sums.kvScore, '³', '²');
    ctx.fillStyle = css('--color-muted'); ctx.font = `13px ${f}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('Slope = growth power. Counts per layer and head,', 0, h - 24);
    ctx.fillText('from the toy\'s loops (checked up to 8 tokens). Not timings.', 0, h - 6);
  });
  work.canvas.setAttribute('aria-label', 'Cumulative work against tokens generated, without and with a KV cache');

  const mem = view2D(views[1], (ctx, W, H) => {
    const m = 12; ctx.translate(m, m);
    const w = W - 2 * m, h = H - 2 * m;
    const f = mono(), perTok = bytesPerToken(cfg);
    // fixed axes (the largest shape at the longest length), so the slider and the shape choice visibly change the area
    const yMax = Math.max(...Object.values(CONFIGS).map(bytesPerToken)) * MAXN;
    const p = plot(ctx, w, h - 74, { x: [0, MAXN], y: [0, yMax], xTicks: 4, yTicks: 4, xFormat: (v) => big(v), yFormat: (v) => fmtBin(v), pad: { l: 70, r: 14, t: 34, b: 30 }, xLabel: 'tokens in context' });
    ctx.fillStyle = css('--color-ink-2'); ctx.font = `600 13px ${f}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('KV cache memory (one sequence)', p.pad.l + 4, 8);
    // every shape, faint, for scale; the chosen one solid up to the chosen length
    for (const k in CONFIGS) if (CONFIGS[k] !== cfg) p.line([[0, 0], [MAXN, bytesPerToken(CONFIGS[k]) * MAXN]], { color: css('--color-ink', 0.18), width: 1.5, dash: [4, 3] });
    p.line([[0, 0], [MAXN, perTok * MAXN]], { color: css(CACHED, 0.3), width: 1.5 });
    p.area([[0, 0], [N, perTok * N]], { color: css(CACHED, 0.2) }).line([[0, 0], [N, perTok * N]], { color: css(CACHED), width: 2.5 });
    p.dots([[N, perTok * N]], { color: css(CACHED) });
    const near = p.sx(N) > w - 150;
    ctx.font = `600 14px ${f}`;
    p.text(fmtBin(perTok * N), N, perTok * N, { color: css('--color-ink'), align: near ? 'right' : 'left', dx: near ? -10 : 10, dy: -14 });
    // the formula, filled in with the chosen config
    ctx.textAlign = 'left'; ctx.fillStyle = css('--color-muted'); ctx.font = `13px ${f}`; ctx.textBaseline = 'middle';
    ctx.fillText('2 (K and V) × layers × kv_heads × d_head × bytes × tokens', 8, h - 46);
    ctx.fillStyle = css('--color-ink'); ctx.font = `600 14px ${f}`;
    ctx.fillText(`2 × ${cfg.layers} × ${cfg.kvHeads} × ${cfg.dHead} × ${cfg.bytes} B × ${fmtInt(N)} = ${fmtBin(perTok * N)}`, 8, h - 22);
    ctx.fillStyle = css('--color-muted'); ctx.font = `13px ${f}`;
    ctx.fillText('7B-class shapes: examples, fp16. GQA: 8 shared K, V heads.', 8, h - 2);
  });
  mem.canvas.setAttribute('aria-label', 'KV cache memory against tokens in context');

  const sWork = stat(readouts, { label: 'Projections, no cache ÷ cache', hot: true });
  const sScore = stat(readouts, { label: 'Scores, no cache ÷ cache' });
  const sTok = stat(readouts, { label: 'Cache per token' });
  const sMem = stat(readouts, { label: 'Cache at this length' });
  const update = () => {
    const perTok = bytesPerToken(cfg);
    sWork.set(`${fmt(sums.noProj[N] / sums.kvProj[N], 0)}×`);
    sScore.set(`${fmt(sums.noScore[N] / sums.kvScore[N], 0)}×`);
    sTok.set(fmtBin(perTok));
    sMem.set(fmtBin(perTok * N));
    work.redraw(); mem.redraw();
  };
  slider(controls, { label: 'Tokens', min: 64, max: MAXN, step: 64, value: N, format: (v) => fmtInt(v), onInput: (v) => { N = v; update(); } });
  segmented(controls, { label: 'Model shape (layers × kv_heads × d_head)', options: Object.entries(CONFIGS).map(([value, c]) => ({ value, label: c.label })), value: 'mha', onChange: (k) => { cfg = CONFIGS[k]; update(); } });
  update();
});
