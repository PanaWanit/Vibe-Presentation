// Part 7 scenes on one set of toy word vectors (built and learned in src/content/64_embed.py, passed in as JSON
// in the panel: words, vectors, word groups, corpus sizes):
//   nlp-embed-lookup   token -> id -> row of the embedding table; on the right every other word placed at its angle
//                      from the selected one (cosine similarity, computed here in the full 12-D)
//   nlp-embed-analogy  A - B + C: the parallelogram in the plane through B, A, C (an exact linear projection),
//                      and the nearest words to the result by cosine, the three input words left out
// Every number on screen is computed here from the vectors.
import { demo, view2D, segmented, stat, css, fmt, reducedMotion } from '../core.js';

/* ---- vector maths ---- */
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const norm = (a) => Math.sqrt(dot(a, a));
const sub = (a, b) => a.map((x, i) => x - b[i]);
const add = (a, b) => a.map((x, i) => x + b[i]);
const scale = (a, k) => a.map((x) => x * k);
const cosine = (a, b) => dot(a, b) / (norm(a) * norm(b) || 1);
const deg = (c) => (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;

function load(root) {
  const d = JSON.parse(root.querySelector('.embed-data').textContent);
  d.index = Object.fromEntries(d.words.map((w, i) => [w, i]));
  d.vec = (w) => d.vecs[d.index[w]];
  /** Words ranked by cosine to q, best first: [{word, cos}]. skip: words left out. */
  d.ranked = (q, skip = []) => d.words.filter((w) => !skip.includes(w)).map((w) => ({ word: w, cos: cosine(q, d.vec(w)) })).sort((a, b) => b.cos - a.cos);
  return d;
}

/* ---- drawing helpers ---- */
const GROUP_TOKENS = ['--color-accent', '--color-success', '--color-ink-2'];
const groupCss = (g, alpha = 1) => css(GROUP_TOKENS[g], alpha);
const setFont = (ctx, px, weight = 400) => { ctx.font = `${weight} ${px}px ${getComputedStyle(document.body).fontFamily}`; };
function text(ctx, s, x, y, { size = 12, weight = 400, color = css('--color-ink'), align = 'left', base = 'middle' } = {}) {
  setFont(ctx, size, weight); ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(s, x, y);
}
/** Text on a paper plate so it reads over lines and dots. */
function plate(ctx, s, x, y, { size = 12, weight = 500, color = css('--color-ink'), align = 'left' } = {}) {
  setFont(ctx, size, weight);
  const tw = ctx.measureText(s).width, left = align === 'center' ? x - tw / 2 : align === 'right' ? x - tw : x;
  ctx.fillStyle = css('--color-paper', 0.85); ctx.fillRect(left - 3, y - size * 0.7, tw + 6, size * 1.4);
  text(ctx, s, left, y, { size, weight, color });
  return { x0: left - 3, y0: y - size * 0.7, x1: left + tw + 3, y1: y + size * 0.7 };
}
/** Plate box for s at (x, y), without drawing it. */
function plateBox(ctx, s, x, y, { size = 12, weight = 500, align = 'left' } = {}) {
  setFont(ctx, size, weight);
  const tw = ctx.measureText(s).width, left = align === 'center' ? x - tw / 2 : align === 'right' ? x - tw : x;
  return { x0: left - 3, y0: y - size * 0.7, x1: left + tw + 3, y1: y + size * 0.7 };
}
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const alignFor = (ux) => (ux > 0.35 ? 'left' : ux < -0.35 ? 'right' : 'center');
/** Candidate spots around point p at distance dist, starting at angle th0 and fanning out both ways. */
const around = (p, dist, th0) => [0, 1, -1, 2, -2, 3, -3, 4].map((k) => {
  const th = th0 + (k * Math.PI) / 4, ux = Math.cos(th), uy = Math.sin(th);
  return { x: p[0] + ux * dist, y: p[1] + uy * (dist + 2), align: alignFor(ux) };
});
/** Draw s at the first candidate that stays on the canvas and clear of every box already taken (else the first). */
function placeLabel(ctx, taken, w, h, s, cands, opt) {
  const fits = (b) => b.x0 >= 2 && b.y0 >= 24 && b.x1 <= w - 2 && b.y1 <= h - 26 && !taken.some((t) => overlaps(b, t));
  const pick = cands.find((c) => fits(plateBox(ctx, s, c.x, c.y, { ...opt, align: c.align }))) || cands[0];
  taken.push(plate(ctx, s, pick.x, pick.y, { ...opt, align: pick.align }));
}
function dotAt(ctx, x, y, r, fill, ring = null) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  if (ring) { ctx.lineWidth = 2; ctx.strokeStyle = ring; ctx.stroke(); }
}
function arrow(ctx, x0, y0, x1, y1, color, { width = 2.5, dash = [], head = 10 } = {}) {
  const a = Math.atan2(y1 - y0, x1 - x0), len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 2) return;
  const ex = x1 - Math.cos(a) * Math.min(head * 0.8, len / 2), ey = y1 - Math.sin(a) * Math.min(head * 0.8, len / 2);
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(ex, ey); ctx.stroke();
  ctx.setLineDash([]); ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - head * Math.cos(a - 0.4), y1 - head * Math.sin(a - 0.4));
  ctx.lineTo(x1 - head * Math.cos(a + 0.4), y1 - head * Math.sin(a + 0.4));
  ctx.closePath(); ctx.fill();
  ctx.restore();
}
function groupLegend(ctx, d, x, y) {
  d.groups.forEach((g, i) => {
    dotAt(ctx, x + 5, y + i * 18, 5, groupCss(i));
    text(ctx, g, x + 15, y + i * 18, { size: 12, color: css('--color-muted') });
  });
}

/* ---- 6.1 lookup: the table, and every word at its angle from the selected one ---- */
demo('nlp-embed-lookup', ({ root, views, readouts }) => {
  const d = load(root), n = d.words.length, dims = d.dims;
  let sel = d.index.queen, from = null, to = null, t0 = 0, anim = 0;
  const big = Math.max(...d.vecs.flat().map(Math.abs));

  const sId = stat(readouts, { label: 'Token id' });
  const sNear = stat(readouts, { label: 'Nearest word', hot: true });
  const sCos = stat(readouts, { label: 'Cosine' });
  const sAng = stat(readouts, { label: 'Angle' });

  let tableBox = null;   // where the rows are, for clicks
  const table = view2D(views[0], (ctx, w, h) => {
    const word = d.words[sel], v = d.vecs[sel];
    // token -> id
    const top = 44;
    plate(ctx, `"${word}"`, 24, top + 10, { size: 15, weight: 600 });
    setFont(ctx, 15, 600);
    const tw = ctx.measureText(`"${word}"`).width;
    arrow(ctx, 30 + tw + 6, top + 10, 30 + tw + 40, top + 10, css('--color-muted'), { width: 1.5, head: 7 });
    text(ctx, `id ${sel}`, 30 + tw + 48, top + 10, { size: 15, weight: 600, color: css('--color-accent') });
    text(ctx, `→ row ${sel} of the ${n} × ${dims} table`, 30 + tw + 100, top + 10, { size: 12, color: css('--color-muted') });

    // the table
    const labelW = 86, foot = 136, y0 = top + 34, rowH = Math.max(6, (h - y0 - foot) / n);
    const cellW = Math.min(28, (w - labelW - 24 - 8) / dims), x0 = labelW + 8;
    tableBox = { x0: 0, x1: w, y0, rowH };
    for (let r = 0; r < n; r++) {
      const y = y0 + r * rowH, on = r === sel;
      if (rowH >= 10) text(ctx, `${r}  ${d.words[r]}`, labelW, y + rowH / 2, { size: Math.min(12, rowH - 2), align: 'right', weight: on ? 700 : 400, color: on ? css('--color-ink') : css('--color-muted') });
      for (let c = 0; c < dims; c++) {
        const x = d.vecs[r][c], a = Math.abs(x) / big;
        ctx.fillStyle = x >= 0 ? css('--heat-4', 0.08 + 0.92 * a) : css('--color-ink', 0.06 + 0.7 * a);
        ctx.globalAlpha = on ? 1 : 0.75;
        ctx.fillRect(x0 + c * cellW + 0.5, y + 0.5, cellW - 1, rowH - 1);
        ctx.globalAlpha = 1;
      }
    }
    ctx.lineWidth = 2.5; ctx.strokeStyle = css('--color-accent');
    ctx.strokeRect(x0 - 2, y0 + sel * rowH - 1.5, dims * cellW + 4, rowH + 3);

    // the row it returns, as numbers
    const vy = y0 + n * rowH + 22;
    text(ctx, `vector for "${word}" (${dims} numbers):`, 24, vy, { size: 12, color: css('--color-muted') });
    ctx.fillStyle = css('--heat-4'); ctx.fillRect(w - 128, vy - 5, 10, 10); text(ctx, '+', w - 114, vy, { size: 12 });
    ctx.fillStyle = css('--color-ink', 0.76); ctx.fillRect(w - 94, vy - 5, 10, 10); text(ctx, '−', w - 80, vy, { size: 12 });
    const perRow = (w - 48) / dims >= 44 ? dims : Math.ceil(dims / 2), nw = (w - 48) / perRow;   // two rows of cells when narrow
    for (let c = 0; c < dims; c++) {
      const x = v[c], a = Math.abs(x) / big, cx = 24 + (c % perRow) * nw, cy = vy + 12 + Math.floor(c / perRow) * 26;
      ctx.fillStyle = x >= 0 ? css('--heat-4', 0.08 + 0.92 * a) : css('--color-ink', 0.06 + 0.7 * a);
      ctx.fillRect(cx + 1, cy, nw - 2, 24);
      text(ctx, fmt(x, 2), cx + nw / 2, cy + 12, { size: 12, align: 'center', color: a > 0.6 ? css('--color-paper') : css('--color-ink') });
    }
    text(ctx, `Toy rows: co-occurrence in ${d.sentences} made-up sentences → PPMI → SVD`, 24, h - 30, { size: 12, color: css('--color-muted') });
    text(ctx, 'A neural model learns the same kind of table by backprop.', 24, h - 12, { size: 12, color: css('--color-muted') });
  }, { label: 'Lookup: token → id → one row of the embedding table (toy)' });
  table.onPointer(({ y, type }) => {
    if (type !== 'down' || !tableBox) return;
    const r = Math.floor((y - tableBox.y0) / tableBox.rowH);
    if (r >= 0 && r < n) choose(r);
  });

  // right: every word at its angle from the selected one. Radius = angle (exact); direction = word group, spread evenly.
  const place = (s) => {
    const out = [], q = d.vecs[s], counts = [0, 0, 0], seen = [0, 0, 0];
    d.group.forEach((g, i) => { if (i !== s) counts[g]++; });
    d.words.forEach((_, i) => {
      if (i === s) { out.push({ ang: 0, th: 0 }); return; }
      const g = d.group[i], k = seen[g]++, spread = (Math.PI * 2) / 3 * 0.8;
      const th = -Math.PI / 2 + g * (Math.PI * 2) / 3 + (counts[g] > 1 ? (k / (counts[g] - 1) - 0.5) * spread : 0);
      out.push({ ang: deg(cosine(q, d.vecs[i])), th });
    });
    return out;
  };
  let pos = place(sel), hit = [];
  const MAXANG = 120;
  const radar = view2D(views[1], (ctx, w, h) => {
    const R = Math.min(w / 2 - 36, (h - 150) / 2), cx = w / 2, cy = Math.max(44 + R, (40 + h - 76) / 2);
    const t = from ? Math.min(1, (performance.now() - t0) / 450) : 1, e = t * t * (3 - 2 * t);
    const cur = pos.map((p, i) => (from ? { ang: from[i].ang + (p.ang - from[i].ang) * e, th: from[i].th + (p.th - from[i].th) * e } : p));
    // rings: equal angle steps (their cosines are listed in the note below)
    const ringBoxes = [];
    for (const a of [30, 60, 90, 120]) {
      ctx.beginPath(); ctx.arc(cx, cy, (a / MAXANG) * R, 0, Math.PI * 2);
      ctx.lineWidth = a === 90 ? 1.5 : 1; ctx.strokeStyle = css('--color-rule'); ctx.setLineDash(a === 90 ? [] : [3, 4]); ctx.stroke(); ctx.setLineDash([]);
      ringBoxes.push(plate(ctx, `${a}°`, cx, cy + (a / MAXANG) * R, { size: 11, weight: 400, color: css('--color-muted'), align: 'center' }));   // straight down: the gap between two word groups
    }
    const near = d.ranked(d.vecs[sel], [d.words[sel]]).slice(0, 3).map((x) => x.word);
    hit = [];
    const labels = [];
    cur.forEach((p, i) => {
      if (i === sel) return;
      const r = (Math.min(p.ang, MAXANG) / MAXANG) * R, x = cx + r * Math.cos(p.th), y = cy + r * Math.sin(p.th);
      const top3 = near.includes(d.words[i]);
      if (top3) { ctx.strokeStyle = css('--color-accent', 0.6); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke(); }
      dotAt(ctx, x, y, top3 ? 6 : 4.5, groupCss(d.group[i]));
      labels.push({ i, x, y, top3, right: Math.cos(p.th) >= -0.05 });
      hit.push({ i, x, y });
    });
    // labels: the three nearest first; each tries its own side, then the other side, then a line up or down
    const taken = [{ x0: cx - 30, y0: cy - 10, x1: cx + 30, y1: cy + 30 }, ...ringBoxes, ...hit.map((p) => ({ x0: p.x - 5, y0: p.y - 5, x1: p.x + 5, y1: p.y + 5 }))];
    labels.sort((p, q) => q.top3 - p.top3).forEach(({ i, x, y, top3, right }) => {
      const s = top3 ? `${d.words[i]} ${fmt(cosine(d.vecs[sel], d.vecs[i]), 2)}` : d.words[i];
      const side = (rt, dy) => ({ x: x + (rt ? 8 : -8), y: y + dy, align: rt ? 'left' : 'right' });
      placeLabel(ctx, taken, w, h + 26, s, [side(right, 0), side(!right, 0), side(right, -13), side(right, 13), side(!right, -13), side(!right, 13)],
        { size: 12, weight: top3 ? 700 : 400, color: top3 ? css('--color-ink') : css('--color-ink-2') });
    });
    dotAt(ctx, cx, cy, 8, groupCss(d.group[sel]), css('--color-ink'));
    plate(ctx, d.words[sel], cx, cy + 20, { size: 14, weight: 700, align: 'center' });
    groupLegend(ctx, d, 14, h - 46);
    const cosOf = (a) => { const c = Math.cos((a * Math.PI) / 180); return Math.abs(c) < 0.005 ? '0' : fmt(c, 2); };
    const note = { size: 12, color: css('--color-muted'), align: 'right' };
    text(ctx, 'distance from centre = angle between the vectors (12-D)', w - 14, h - 46, note);
    text(ctx, 'ring cos: ' + [30, 60, 90, 120].map((a) => `${a}° ${cosOf(a)}`).join(' · '), w - 14, h - 28, note);
    text(ctx, 'direction around: grouped by word type only (no meaning)', w - 14, h - 10, note);
    text(ctx, 'click a word to centre it', w - 14, h - 64, note);
    if (from && t >= 1) from = null;
    if (from) anim = requestAnimationFrame(() => radar.redraw());
  }, { label: 'Every word at its angle from the centre word (cosine similarity, toy vectors)' });
  radar.onPointer(({ x, y, type }) => {
    if (type !== 'down') return;
    let best = null, bd = 22;
    for (const p of hit) { const dd = Math.hypot(p.x - x, p.y - y); if (dd < bd) { bd = dd; best = p.i; } }
    if (best != null) choose(best);
  });

  function choose(i) {
    if (i === sel) return;
    const old = pos;
    sel = i; pos = place(sel);
    // the old centre moves out from the middle, the new one moves in
    from = reducedMotion ? null : old.map((p, k) => (k === sel ? { ang: p.ang, th: pos[k].th } : p));
    t0 = performance.now();
    update();
  }
  function update() {
    const best = d.ranked(d.vecs[sel], [d.words[sel]])[0];
    sId.set(String(sel)); sNear.set(best.word); sCos.set(fmt(best.cos, 2)); sAng.set(fmt(deg(best.cos), 0), '°');
    cancelAnimationFrame(anim);
    table.redraw(); radar.redraw();
  }
  update();
});

/* ---- 6.2 analogy: A - B + C, drawn in the plane through B, A and C ---- */
demo('nlp-embed-analogy', ({ root, views, controls, readouts }) => {
  const d = load(root);
  const names = d.presets.map((p) => `${p.a} − ${p.b}`);
  let preset = 0, { a: A, b: B, c: C } = d.presets[0];

  const sRes = stat(readouts, { label: 'Nearest word', hot: true });
  const sCos = stat(readouts, { label: 'Cosine to the result' });
  const sPar = stat(readouts, { label: 'Offsets agree (cosine)' });

  let plus = null;
  segmented(controls, { label: 'Take away', options: names, value: names[0], onChange: (v) => { preset = names.indexOf(v); ({ a: A, b: B, c: C } = d.presets[preset]); buildPlus(); update(); } });
  function buildPlus() {
    // only words in B's role (built from the word traits in the content file), so every choice is a real analogy
    if (plus) plus.field.remove();
    plus = segmented(controls, { label: 'Add', options: d.presets[preset].add, value: C, onChange: (v) => { C = v; update(); } });
  }
  buildPlus();

  function solve() {
    const a = d.vec(A), b = d.vec(B), c = d.vec(C), q = add(sub(a, b), c);
    const ranked = d.ranked(q, [A, B, C]), best = ranked[0];
    // plane through B spanned by C - B and A - B (Gram-Schmidt); any linear projection keeps the parallelogram exact
    const u = sub(c, b), e1 = scale(u, 1 / norm(u));
    const v = sub(a, b), w2 = sub(v, scale(e1, dot(v, e1))), e2 = scale(w2, 1 / (norm(w2) || 1));
    const proj = (x) => { const r = sub(x, b); return [dot(r, e1), dot(r, e2)]; };
    const off = (x) => { const r = sub(x, b), p = proj(x); return Math.sqrt(Math.max(0, dot(r, r) - p[0] ** 2 - p[1] ** 2)); };
    const miss = norm(sub(q, d.vec(best.word)));   // full 12-D distance from the computed point to the word
    return { q, ranked, best, proj, off, miss, inputs: [A, B, C].map((w) => ({ word: w, cos: cosine(q, d.vec(w)) })) };
  }
  let S = solve();

  const plane = view2D(views[0], (ctx, w, h) => {
    const W = S.best.word;
    const P = { A: S.proj(d.vec(A)), B: [0, 0], C: S.proj(d.vec(C)), D: S.proj(S.q), W: S.proj(d.vec(W)) };
    const pts = Object.values(P), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const padL = 80, padR = 120, padT = 80, padB = 84;
    const k = Math.min((w - padL - padR) / (x1 - x0 || 1), (h - padT - padB) / (y1 - y0 || 1));
    const ox = padL + ((w - padL - padR) - (x1 - x0) * k) / 2, oy = padB + ((h - padT - padB) - (y1 - y0) * k) / 2;
    const X = (p) => ox + (p[0] - x0) * k, Y = (p) => h - (oy + (p[1] - y0) * k);   // y up
    const [a, b, c, dd, wv] = [P.A, P.B, P.C, P.D, P.W].map((p) => [X(p), Y(p)]);
    const gcol = groupCss(d.group[d.index[A]]);
    const cen = [(a[0] + b[0] + c[0] + dd[0]) / 4, (a[1] + b[1] + c[1] + dd[1]) / 4];
    const ang = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]);
    const gap = Math.hypot(wv[0] - dd[0], wv[1] - dd[1]);

    // the copied offset: B -> A, and the same arrow again from C to the computed point D
    ctx.fillStyle = css('--color-accent', 0.07);
    ctx.beginPath(); ctx.moveTo(...b); ctx.lineTo(...a); ctx.lineTo(...dd); ctx.lineTo(...c); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = css('--color-muted', 0.6); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(...b); ctx.lineTo(...c); ctx.stroke();   // just an edge
    arrow(ctx, ...b, ...a, css('--color-accent'), { width: 3 });
    arrow(ctx, ...c, ...dd, css('--color-accent'), { width: 3 });
    // the real offset C -> nearest word, in ink: if the analogy holds it runs along the copied one
    arrow(ctx, ...c, ...wv, css('--color-ink', 0.85), { width: 2, dash: [8, 4], head: 9 });
    if (gap > 4) { ctx.strokeStyle = css('--color-ink', 0.6); ctx.lineWidth = 1; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(...dd); ctx.lineTo(...wv); ctx.stroke(); ctx.setLineDash([]); }
    dotAt(ctx, ...wv, 8, gcol, css('--color-ink'));
    for (const p of [b, a, c]) dotAt(ctx, ...p, 6.5, gcol);
    ctx.lineWidth = 2.5; ctx.strokeStyle = css('--color-ink');   // the computed point: a hollow ring
    ctx.beginPath(); ctx.arc(...dd, 11, 0, Math.PI * 2); ctx.stroke();

    // labels, most important first, each kept clear of the dots and of the labels already placed
    const taken = [[b, 10], [a, 10], [c, 10], [wv, 10], [dd, 14]].map(([p, r]) => ({ x0: p[0] - r, y0: p[1] - r, x1: p[0] + r, y1: p[1] + r }));
    const word = { size: 15, weight: 600 };
    for (const [p, s] of [[b, B], [a, A], [c, C]]) placeLabel(ctx, taken, w, h, s, around(p, 18, ang(cen, p)), word);
    placeLabel(ctx, taken, w, h, W, around(wv, 18, gap > 4 ? ang(dd, wv) : ang(cen, wv)), { ...word, weight: 700 });
    placeLabel(ctx, taken, w, h, `${A} − ${B} + ${C}`, around(dd, 22, gap > 4 ? ang(wv, dd) : ang(cen, dd) + Math.PI / 2), { size: 12, weight: 500 });
    const edge = (p, q, s, opt) => {   // along the middle of an edge, inside the shape first, then outside
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], th = ang(m, cen);
      placeLabel(ctx, taken, w, h, s, [...around(m, 14, th).slice(0, 3), ...around(m, 14, th + Math.PI).slice(0, 3)], opt);
    };
    edge(b, a, `${A} − ${B}`, { size: 12, weight: 600, color: css('--color-accent') });
    edge(c, dd, `${A} − ${B}, copied`, { size: 12, weight: 600, color: css('--color-accent') });
    if (gap > 4) {
      const m = [(dd[0] + wv[0]) / 2, (dd[1] + wv[1]) / 2], th = ang(dd, wv) + Math.PI / 2;
      placeLabel(ctx, taken, w, h, `miss ${fmt(S.miss, 2)}`, [...around(m, 14, th), ...around(m, 14, th + Math.PI), ...around(m, 26, th)], { size: 12, weight: 500, color: css('--color-ink-2') });
    }

    text(ctx, `Dashed: ${W} − ${C}, the real offset. Miss: 12-D distance.`, 14, h - 34, { size: 12, color: css('--color-muted') });
    text(ctx, `Flat view through ${B}, ${A}, ${C}; ${W} sits ${fmt(S.off(d.vec(W)), 2)} off it.`, 14, h - 14, { size: 12, color: css('--color-muted') });
  }, { label: 'Copy the offset: does it land on a word? (toy 12-D vectors, flat view)' });

  const bars = view2D(views[1], (ctx, w, h) => {
    const top = 54, list = S.ranked.slice(0, 10), rowH = Math.min(40, (h - top - 90) / list.length);
    const lx = 96, bw = w - lx - 64;
    text(ctx, `cosine( ${A} − ${B} + ${C} , word )`, 16, top - 12, { size: 12, color: css('--color-muted') });
    list.forEach((r, i) => {
      const y = top + i * rowH, len = Math.max(0, r.cos) * bw;
      text(ctx, r.word, lx - 10, y + rowH / 2, { size: 13, weight: i === 0 ? 700 : 400, align: 'right' });
      ctx.fillStyle = i === 0 ? css('--color-accent') : groupCss(d.group[d.index[r.word]], 0.35);
      ctx.fillRect(lx, y + rowH * 0.18, len, rowH * 0.64);
      ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.strokeRect(lx, y + rowH * 0.18, bw, rowH * 0.64);
      text(ctx, fmt(r.cos, 2), lx + bw + 8, y + rowH / 2, { size: 12, weight: i === 0 ? 700 : 400 });
    });
    const yb = top + list.length * rowH + 22;
    text(ctx, 'Left out (the inputs): ' + S.inputs.map((r) => `${r.word} ${fmt(r.cos, 2)}`).join(', '), 16, yb, { size: 12, color: css('--color-muted') });
    text(ctx, 'cos = a·b / (|a| |b|), in all 12 dimensions', 16, yb + 20, { size: 12, color: css('--color-muted') });
  }, { label: 'Nearest words to the result (toy vectors)' });

  function update() {
    S = solve();
    const off1 = sub(d.vec(A), d.vec(B)), off2 = sub(d.vec(S.best.word), d.vec(C));
    sRes.set(S.best.word); sCos.set(fmt(S.best.cos, 3)); sPar.set(fmt(cosine(off1, off2), 3));
    plane.redraw(); bars.redraw();
  }
  update();
});
