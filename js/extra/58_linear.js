// Scenes "opt-hull" and "opt-lp": convex hull by Andrew's monotone chain, and a two-variable linear program solved by
// a simplex walk along the vertices of its feasible polygon. Both animations are index-driven: the whole trace is computed
// up front, the shared player() (Play / Step / Reset and a scrub slider) only moves an index through it, and any drag
// recomputes the trace and jumps to its end.
// All geometry runs in world coordinates (y up), so the sign of a cross product means the same turn it shows on screen.
import { demo, view2D, stat, css, fmt, fmtInt, mulberry32 } from '../core.js';
import { frame, path, arrow, dot, player } from '../optim.js';

// paper-coloured plate behind a left-aligned, alphabetic-baseline label so lines under it do not cross the text
function plate(ctx, text, x, y) {
  const m = ctx.measureText(text), up = m.actualBoundingBoxAscent || 10, down = m.actualBoundingBoxDescent || 3;
  ctx.save(); ctx.fillStyle = css('--color-paper', 0.85);
  ctx.fillRect(x - 5, y - up - 5, m.width + 10, up + down + 8); ctx.restore();
}

// cross product of (a - o) and (b - o): > 0 is a left (counter-clockwise) turn, < 0 a right turn
const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/* ---- convex hull: Andrew's monotone chain, recorded as a trace of frames ---- */
// Each frame: {kind: 'test' | 'pop' | 'done', cand, chain (point indexes drawn as the stack), removed, tested, pops, phase}.
// A right turn (or a straight line, cross <= 0) at the top of the stack pops it.
function hullTrace(pts) {
  const order = pts.map((_, i) => i).sort((i, j) => pts[i].x - pts[j].x || pts[i].y - pts[j].y);
  const frames = [];
  let tested = 0, pops = 0, lower = [];
  const half = (seq, phase, prefix) => {
    const st = [];
    for (const i of seq) {
      tested++;
      frames.push({ kind: 'test', cand: i, chain: [...prefix, ...st], tested, pops, phase });
      while (st.length >= 2 && cross(pts[st[st.length - 2]], pts[st[st.length - 1]], pts[i]) <= 0) {
        const removed = st.pop(); pops++;
        frames.push({ kind: 'pop', cand: i, removed, prev: st[st.length - 1], chain: [...prefix, ...st], tested, pops, phase });
      }
      st.push(i);
    }
    return st;
  };
  lower = half(order, 'lower', []);
  const upper = half([...order].reverse(), 'upper', lower.slice(0, -1));
  const hull = pts.length < 3 ? order.slice() : [...lower.slice(0, -1), ...upper.slice(0, -1)];   // counter-clockwise
  frames.push({ kind: 'done', chain: hull, tested, pops });
  return { frames, hull };
}

// self-check, independent of the chain's own test: every point is left of (or on) every hull edge
function allInside(pts, hull) {
  if (hull.length < 3) return true;
  for (const p of pts) for (let e = 0; e < hull.length; e++) {
    const a = pts[hull[e]], b = pts[hull[(e + 1) % hull.length]];
    if (cross(a, b, p) < -1e-9) return false;
  }
  return true;
}

function seedPoints(n = 20, seed = 7) {
  const rnd = mulberry32(seed), out = [];
  while (out.length < n) {
    const x = rnd() * 2 - 1, y = rnd() * 2 - 1;
    if (x * x + y * y <= 0.92) out.push({ x: x * 1.55, y });   // an oval cloud, wider than tall, to fill a wide panel
  }
  return out;
}

demo('opt-hull', ({ views, controls, readouts }) => {
  const BOX = [[-1.7, 1.7], [-1.12, 1.12]], MAXP = 40;
  let pts = seedPoints(), T = hullTrace(pts);
  let S = null;   // the player, made once the view exists
  const sHull = stat(readouts, { label: 'Hull vertices', hot: true });
  const sTest = stat(readouts, { label: 'Points tested' });
  const sPop = stat(readouts, { label: 'Pops' });
  const sCheck = stat(readouts, { label: 'All points inside hull' });

  const view = view2D(views[0], (ctx, w, h) => {
    const fr = frame(w, h, BOX, { top: 30, pad: 16 }), F = T.frames[S ? S.k : T.frames.length - 1] || T.frames[T.frames.length - 1];
    const P = (i) => [pts[i].x, pts[i].y];
    const done = F.kind === 'done';
    // sweep line at the candidate's x
    if (!done) {
      const X = fr.X(pts[F.cand].x);
      ctx.save(); ctx.strokeStyle = css('--color-muted', 0.6); ctx.lineWidth = 1; ctx.setLineDash([3, 5]);
      ctx.beginPath(); ctx.moveTo(X, fr.Y(fr.view[1][1])); ctx.lineTo(X, fr.Y(fr.view[1][0])); ctx.stroke(); ctx.restore();
    }
    if (done && F.chain.length >= 3) {
      ctx.beginPath(); F.chain.forEach((i, t) => (t ? ctx.lineTo(fr.X(pts[i].x), fr.Y(pts[i].y)) : ctx.moveTo(fr.X(pts[i].x), fr.Y(pts[i].y)))); ctx.closePath();
      ctx.fillStyle = css('--heat-4', 0.14); ctx.fill();
      ctx.strokeStyle = css('--heat-4'); ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
    } else path(ctx, fr, F.chain.map(P), { color: css('--heat-4'), width: 2.5 });
    // the edge under test: stack top to candidate
    if (!done && F.chain.length) {
      const top = F.kind === 'pop' ? F.prev : F.chain[F.chain.length - 1];
      if (F.kind === 'pop') {   // the segments that just went: prev -> removed -> candidate
        path(ctx, fr, [P(F.prev), P(F.removed), P(F.cand)], { color: css('--color-error', 0.8), width: 2, dash: [5, 4] });
      }
      if (top !== undefined) path(ctx, fr, [P(top), P(F.cand)], { color: css('--color-ink', 0.55), width: 1.5, dash: [4, 4] });
    }
    // points
    const onChain = new Set(F.chain);
    pts.forEach((p, i) => dot(ctx, fr, p.x, p.y, onChain.has(i) ? { r: 6, color: css('--heat-4') } : { r: 4.5, color: css('--color-ink', 0.75) }));
    if (!done) {
      const c = pts[F.cand];
      ctx.save(); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(fr.X(c.x), fr.Y(c.y), 11, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      if (F.kind === 'pop') {   // a cross on the point that left the stack
        const X = fr.X(pts[F.removed].x), Y = fr.Y(pts[F.removed].y), r = 7;
        ctx.save(); ctx.strokeStyle = css('--color-error'); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(X - r, Y - r); ctx.lineTo(X + r, Y + r); ctx.moveTo(X + r, Y - r); ctx.lineTo(X - r, Y + r); ctx.stroke(); ctx.restore();
      }
    }
    // status line, bottom left
    const msg = done ? `Done: ${T.hull.length} of ${pts.length} points on the hull`
      : `${F.phase === 'lower' ? 'Lower' : 'Upper'} hull: ${F.kind === 'pop' ? 'right turn, pop' : 'test the turn'}`;
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    plate(ctx, msg, 12, h - 10);
    ctx.fillStyle = css('--color-muted'); ctx.fillText(msg, 12, h - 10);
  }, { label: 'Drag a point, click empty space to add one' });

  function show(k) {
    const F = T.frames[k], done = F.kind === 'done';
    sHull.set(done ? fmtInt(T.hull.length) : fmtInt(F.chain.length), done ? '' : 'on stack');
    sTest.set(fmtInt(F.tested));
    sPop.set(fmtInt(F.pops));
    sCheck.set(done ? (allInside(pts, T.hull) ? 'yes' : 'NO') : '–');
    view.redraw();
  }
  S = player(controls, { frames: T.frames.length - 1, onFrame: show, label: 'Frame', fps: 10 });
  const slide = document.getElementById('opt-hull');   // stop Play when the presenter leaves the slide mid-animation
  if (slide) new MutationObserver(() => { if (!slide.classList.contains('is-current')) S.stop(); })
    .observe(slide, { attributes: true, attributeFilter: ['class'] });
  const recompute = () => { S.stop(); T = hullTrace(pts); S.frames = T.frames.length - 1; S.go(S.frames); };

  let grabbed = -1;
  view.onPointer(({ x, y, type, down }) => {
    const { width, height } = view.size(), fr = frame(width, height, BOX, { top: 30, pad: 16 });
    const wx = fr.ix(x), wy = fr.iy(y);
    const e = 0.02, [[x0, x1], [y0, y1]] = fr.view.map(([a, b]) => [a + e, b - e]);   // the whole visible area takes clicks
    if (type === 'down') {
      let best = -1, dist = 14 / fr.s;
      pts.forEach((p, i) => { const r = Math.hypot(p.x - wx, p.y - wy); if (r < dist) { dist = r; best = i; } });
      grabbed = best;
      if (best < 0 && pts.length < MAXP && wx > x0 && wx < x1 && wy > y0 && wy < y1) { pts.push({ x: wx, y: wy }); grabbed = pts.length - 1; recompute(); }
    } else if (type === 'move' && down && grabbed >= 0) {
      pts[grabbed] = { x: Math.max(x0, Math.min(x1, wx)), y: Math.max(y0, Math.min(y1, wy)) };
      recompute();
    } else if (type === 'up' || type === 'leave') grabbed = -1;
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'crosshair';
  S.go(S.frames);   // open on the finished hull; Play replays the sweep
});

/* ---- linear program: maximise c·x over a polygon cut out by half-planes a·x <= b ---- */
const CONS = [[-1, 0, 0], [0, -1, 0], [1, 2, 8], [2, 1, 8], [-1, 1, 3], [1, -1, 3]];   // [a1, a2, b]
const inside = (p, eps = 1e-9) => CONS.every(([a1, a2, b]) => a1 * p[0] + a2 * p[1] <= b + eps);

// Sutherland-Hodgman: clip a large square by each half-plane in turn; keeps counter-clockwise order
function feasible() {
  let poly = [[-100, -100], [100, -100], [100, 100], [-100, 100]];
  for (const [a1, a2, b] of CONS) {
    const g = (p) => a1 * p[0] + a2 * p[1] - b, out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], gp = g(p), gq = g(q);
      if (gp <= 0) out.push(p);
      if ((gp < 0 && gq > 0) || (gp > 0 && gq < 0)) { const t = gp / (gp - gq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
    }
    poly = out;
  }
  return poly.filter((p, i) => Math.hypot(p[0] - poly[(i + 1) % poly.length][0], p[1] - poly[(i + 1) % poly.length][1]) > 1e-9);
}

// simplex walk on the polygon: from the start vertex, move to the neighbour that raises c·x most; stop when none does
function simplexWalk(poly, c, start) {
  const val = (i) => c[0] * poly[i][0] + c[1] * poly[i][1], n = poly.length, walk = [start];
  let cur = start;
  for (let guard = 0; guard < n; guard++) {
    let best = -1, gain = 1e-9;
    for (const j of [(cur + 1) % n, (cur + n - 1) % n]) if (val(j) - val(cur) > gain) { gain = val(j) - val(cur); best = j; }
    if (best < 0) break;
    walk.push(cur = best);
  }
  return walk;
}

// brute force, independent of the clipping: every pair of constraint lines, keep feasible crossings, take the max of c·x
function bruteMax(c) {
  let best = -Infinity;
  for (let i = 0; i < CONS.length; i++) for (let j = i + 1; j < CONS.length; j++) {
    const [a, b, e] = CONS[i], [p, q, r] = CONS[j], det = a * q - b * p;
    if (Math.abs(det) < 1e-12) continue;
    const x = [(e * q - b * r) / det, (a * r - e * p) / det];
    if (inside(x)) best = Math.max(best, c[0] * x[0] + c[1] * x[1]);
  }
  return best;
}

demo('opt-lp', ({ views, controls, readouts }) => {
  const BOX = [[-0.7, 4.5], [-0.7, 4.5]], LAY = { top: 30, pad: 16 };
  const poly = feasible();
  const start = poly.reduce((bi, p, i) => (Math.hypot(...p) < Math.hypot(...poly[bi]) ? i : bi), 0);   // the origin
  const cen = poly.reduce((s, p) => [s[0] + p[0] / poly.length, s[1] + p[1] / poly.length], [0, 0]);
  let ang = (30 * Math.PI) / 180, c, walk;
  let S = null;   // the player, made once the view exists
  const solve = () => { c = [Math.cos(ang), Math.sin(ang)]; walk = simplexWalk(poly, c, start); };
  solve();
  const val = (p) => c[0] * p[0] + c[1] * p[1];

  const sVert = stat(readouts, { label: 'Optimum vertex', hot: true });
  const sVal = stat(readouts, { label: 'c·x there' });
  const sVis = stat(readouts, { label: 'Vertices visited' });
  const sCheck = stat(readouts, { label: 'Brute-force max agrees' });

  // a line a1 x + a2 y = b, cut to the visible box (no canvas clip: it would not survive the vector export)
  function lineInView(fr, a1, a2, b) {
    const [[x0, x1], [y0, y1]] = fr.view, out = [];
    if (Math.abs(a2) > 1e-12) for (const x of [x0, x1]) { const y = (b - a1 * x) / a2; if (y >= y0 - 1e-9 && y <= y1 + 1e-9) out.push([x, y]); }
    if (Math.abs(a1) > 1e-12) for (const y of [y0, y1]) { const x = (b - a2 * y) / a1; if (x > x0 + 1e-9 && x < x1 - 1e-9) out.push([x, y]); }
    return out.length >= 2 ? out.slice(0, 2) : null;
  }

  const view = view2D(views[0], (ctx, w, h) => {
    const fr = frame(w, h, BOX, LAY), k = S ? S.k : walk.length - 1, cur = poly[walk[k]], done = k === walk.length - 1;
    // constraint walls, thin
    for (const [a1, a2, b] of CONS) { const L = lineInView(fr, a1, a2, b); if (L) path(ctx, fr, L, { color: css('--color-muted', 0.55), width: 1, dash: [2, 4] }); }
    // level lines of c·x, faint, one unit apart
    const corners = [[fr.view[0][0], fr.view[1][0]], [fr.view[0][1], fr.view[1][0]], [fr.view[0][0], fr.view[1][1]], [fr.view[0][1], fr.view[1][1]]].map(val);
    for (let v = Math.ceil(Math.min(...corners)); v <= Math.floor(Math.max(...corners)); v++) {
      const L = lineInView(fr, c[0], c[1], v); if (L) path(ctx, fr, L, { color: css('--color-muted', 0.3), width: 1 });
    }
    // feasible region
    ctx.beginPath(); poly.forEach(([x, y], i) => (i ? ctx.lineTo(fr.X(x), fr.Y(y)) : ctx.moveTo(fr.X(x), fr.Y(y)))); ctx.closePath();
    ctx.fillStyle = css('--heat-4', 0.16); ctx.fill(); ctx.strokeStyle = css('--color-muted'); ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke();
    // level line through the current vertex
    const L = lineInView(fr, c[0], c[1], val(cur)); if (L) path(ctx, fr, L, { color: css('--color-ink'), width: 2, dash: [8, 5] });
    // the walk so far
    path(ctx, fr, walk.slice(0, k + 1).map((i) => poly[i]), { color: css('--heat-4'), width: 4 });
    for (const p of poly) dot(ctx, fr, p[0], p[1], { r: 4.5, color: css('--color-ink-2') });
    walk.slice(0, k).forEach((i) => dot(ctx, fr, poly[i][0], poly[i][1], { r: 5.5, color: css('--heat-4') }));
    const win = done ? css('--color-success') : css('--heat-4');   // the optimum turns green once no neighbour improves
    dot(ctx, fr, cur[0], cur[1], { r: done ? 10 : 8, color: win });
    if (done) { ctx.save(); ctx.strokeStyle = win; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(fr.X(cur[0]), fr.Y(cur[1]), 16, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
    // c·x at every corner, pushed outward from the centre so it sits outside the region
    const font = getComputedStyle(document.body).fontFamily;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    poly.forEach((p, i) => {
      const v = val(p), dx = p[0] - cen[0], dy = p[1] - cen[1], d = Math.hypot(dx, dy) || 1, isCur = i === walk[k];
      const tx = fr.X(p[0]) + (dx / d) * 30, ty = fr.Y(p[1]) - (dy / d) * 22;
      const text = (done && isCur ? 'max ' : '') + fmt(Math.abs(v) < 5e-3 ? 0 : v, 2);
      ctx.font = `${isCur ? 'bold ' : ''}${done && isCur ? 15 : 13}px ${font}`;
      const m = ctx.measureText(text).width;
      ctx.save(); ctx.fillStyle = done && isCur ? win : css('--color-paper', 0.85);
      ctx.fillRect(tx - m / 2 - 5, ty - 10, m + 10, 20); ctx.restore();
      ctx.fillStyle = done && isCur ? css('--color-paper') : isCur ? css('--color-ink') : css('--color-muted');
      ctx.fillText(text, tx, ty);
    });
    // c as an arrow from the centre of the region; drag anywhere to turn it
    const R = 0.85, ax = fr.X(cen[0]), ay = fr.Y(cen[1]), bx = fr.X(cen[0] + R * c[0]), by = fr.Y(cen[1] + R * c[1]);
    arrow(ctx, ax, ay, bx, by, { color: css('--color-ink'), width: 2.5, head: 12 });
    ctx.fillStyle = css('--color-ink'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold 14px ${getComputedStyle(document.body).fontFamily}`;
    const lx = fr.X(cen[0] + (R / 2) * c[0] - 0.2 * c[1]), ly = fr.Y(cen[1] + (R / 2) * c[1] + 0.2 * c[0]);
    ctx.save(); ctx.fillStyle = css('--color-paper', 0.85); ctx.beginPath(); ctx.arc(lx, ly, 9, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.fillText('c', lx, ly);
    // axes labels
    ctx.font = `12px ${getComputedStyle(document.body).fontFamily}`; ctx.fillStyle = css('--color-muted');
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const msg = `${done ? 'Done, no neighbour is higher: ' : ''}c·x = ${fmt(Math.abs(val(cur)) < 5e-3 ? 0 : val(cur), 2)} at (${fmt(cur[0], 2)}, ${fmt(cur[1], 2)})`;
    plate(ctx, msg, 12, h - 10);
    ctx.fillStyle = css('--color-muted'); ctx.fillText(msg, 12, h - 10);
  }, { label: 'Drag to turn c; dashed line: equal c·x through the corner' });

  function show(k) {
    const done = k === walk.length - 1, p = poly[walk[k]];
    sVert.label(done ? 'Optimum vertex' : 'Current vertex');
    sVert.set(`(${fmt(p[0], 2)}, ${fmt(p[1], 2)})`);
    sVal.set(fmt(Math.abs(val(p)) < 5e-4 ? 0 : val(p), 3));
    sVis.set(fmtInt(k + 1));
    sCheck.set(done ? (Math.abs(bruteMax(c) - val(p)) < 1e-9 ? 'yes' : 'NO') : '–', done ? ` (${fmt(bruteMax(c), 3)})` : '');
    view.redraw();
  }
  S = player(controls, { frames: walk.length - 1, onFrame: show, label: 'Pivot', fps: 1 / 0.7 });
  const slide = document.getElementById('opt-lp');   // stop Play when the presenter leaves the slide mid-animation
  if (slide) new MutationObserver(() => { if (!slide.classList.contains('is-current')) S.stop(); })
    .observe(slide, { attributes: true, attributeFilter: ['class'] });

  view.onPointer(({ x, y, type, down }) => {
    if (!(type === 'down' || (type === 'move' && down))) return;
    const { width, height } = view.size(), fr = frame(width, height, BOX, LAY);
    const dx = fr.ix(x) - cen[0], dy = fr.iy(y) - cen[1];
    if (Math.hypot(dx, dy) < 0.15) return;
    ang = Math.atan2(dy, dx); S.stop(); solve(); S.frames = walk.length - 1; S.go(S.frames);
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'grab';
  S.go(S.frames);   // open on the finished walk; Play replays it
});
