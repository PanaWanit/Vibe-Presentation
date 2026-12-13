// Scenes "opt-lagrange", "opt-kkt", "opt-barrier": one problem family on all three slides.
// Objective: the tilted bowl of js/optim.js (condition number 3) shifted to a centre c, f(p) = bowl(p - c).
// Constraint: a circle or disc, g(p) = |p - o|^2 - r^2 (g = 0 on the circle, g <= 0 inside).
// Every optimum is solved in the page and every readout is computed from it:
//   opt-lagrange  best point on the circle: dense scan of the angle, then Newton on d f / d angle;
//                 lambda from grad f = -lambda grad g by least squares, angle between the gradients by atan2
//   opt-kkt       projected gradient on the disc (independent of the scan), then lambda, g, lambda g, |grad f + lambda grad g|
//   opt-barrier   damped Newton on f - mu log(-g) for a sweep of mu (central path, warm started), and the
//                 quadratic penalty f + rho max(0, g)^2 for rho = 1 / mu (path from outside)
import { demo, view2D, slider, button, checkbox, stat, css, fmt } from '../core.js';
import { FUNCS, frame, grid, levels, heat, contours, path, arrow, dot } from '../optim.js';

const BOWL = FUNCS.bowl(3);
const H = BOWL.hess();
const BOX = [[-2.4, 2.6], [-2.1, 2.3]];

/** The objective centred at c: value, gradient, Hessian (constant). */
const objective = (c) => ({
  f: (x, y) => BOWL.f(x - c[0], y - c[1]),
  grad: (x, y) => BOWL.grad(x - c[0], y - c[1]),
});
/** Circle / disc constraint g(p) = |p - o|^2 - r^2. */
const disc = (o, r) => ({
  g: (x, y) => (x - o[0]) ** 2 + (y - o[1]) ** 2 - r * r,
  grad: (x, y) => [2 * (x - o[0]), 2 * (y - o[1])],
});

/** Minimise f on the circle |p - o| = r: scan the angle, then Newton on phi'(t) = 0. */
function circleMin(F, o, r) {
  const at = (t) => [o[0] + r * Math.cos(t), o[1] + r * Math.sin(t)];
  let best = 0, bv = Infinity;
  const N = 720;
  for (let i = 0; i < N; i++) { const t = (2 * Math.PI * i) / N, v = F.f(...at(t)); if (v < bv) { bv = v; best = t; } }
  let t = best;
  for (let k = 0; k < 40; k++) {
    const p = at(t), gf = F.grad(...p), u1 = [-r * Math.sin(t), r * Math.cos(t)];
    const d1 = gf[0] * u1[0] + gf[1] * u1[1];
    const hu = [H[0][0] * u1[0] + H[0][1] * u1[1], H[1][0] * u1[0] + H[1][1] * u1[1]];
    const d2 = u1[0] * hu[0] + u1[1] * hu[1] - (gf[0] * (p[0] - o[0]) + gf[1] * (p[1] - o[1]));
    if (!(d2 > 0)) break;                     // only refine inside a convex bracket around the scan's best
    const dt = -d1 / d2;
    t += Math.max(-0.01, Math.min(0.01, dt));
    if (Math.abs(dt) < 1e-15) break;
  }
  return at(t);
}

/** Projected gradient on the disc |p - o| <= r, step 1 / L with L the largest curvature of the bowl. */
function projectedGradient(F, o, r, start) {
  const L = Math.max(...eig2(H)), proj = ([x, y]) => {
    const dx = x - o[0], dy = y - o[1], d = Math.hypot(dx, dy);
    return d <= r ? [x, y] : [o[0] + (dx * r) / d, o[1] + (dy * r) / d];
  };
  let p = proj(start), iters = 0;
  for (; iters < 20000; iters++) {
    const g = F.grad(...p), q = proj([p[0] - g[0] / L, p[1] - g[1] / L]);
    const moved = Math.hypot(q[0] - p[0], q[1] - p[1]);
    p = q;
    if (moved < 1e-15) break;
  }
  return { p, iters };
}
const eig2 = ([[a, b], [, d]]) => { const m = (a + d) / 2, s = Math.hypot((a - d) / 2, b); return [m - s, m + s]; };

/** KKT quantities at x: lambda by least squares from grad f = -lambda grad g. */
function multiplier(F, G, x) {
  const gf = F.grad(...x), gg = G.grad(...x), nn = gg[0] ** 2 + gg[1] ** 2;
  return { gf, gg, lambda: nn > 0 ? -(gf[0] * gg[0] + gf[1] * gg[1]) / nn : 0 };
}

/* ---- formatting: small numbers in exponent form so 1e-9 does not read as 0.00 ---- */
const num = (v, d = 3) => {
  if (!Number.isFinite(v)) return '–';
  if (v === 0 || Object.is(v, -0)) return '0';
  const a = Math.abs(v);
  const s = (a < 1e-3 || a >= 1e5) ? ((m, e) => `${m}e${Number(e)}`)(...v.toExponential(1).split('e')) : fmt(v, a < 0.1 ? 4 : d);
  return s.replace(/-/g, '\u2212');   // typographic minus: a hyphen is easy to miss in the display serif
};

/* ---- shared drawing ---- */
const LEVELS = 11;
function landscape(ctx, w, h, F) {
  const fr = frame(w, h, BOX, { top: 34 });
  const g = grid(F.f, fr, 70);
  // levels by sqrt so the rings are evenly spaced in distance near the minimum
  const lv = levels(0, Math.sqrt(g.hi), LEVELS).map((v) => v * v);
  heat(ctx, g, fr, lv, { alpha: 0.45 });
  contours(ctx, g, fr, lv);
  return { fr, g };
}
function drawCircle(ctx, fr, o, r, { fill = 0, width = 2.5, dash = [] } = {}) {
  ctx.save(); ctx.beginPath(); ctx.arc(fr.X(o[0]), fr.Y(o[1]), r * fr.s, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = css('--color-ink', fill); ctx.fill(); }
  ctx.setLineDash(dash); ctx.lineWidth = width; ctx.strokeStyle = css('--color-ink'); ctx.stroke(); ctx.restore();
}
/** The free (unconstrained) minimum: a cross in a ring. */
function freeMin(ctx, fr, c) {
  const x = fr.X(c[0]), y = fr.Y(c[1]);
  ctx.save(); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke();
  ctx.restore();
}
/** A gradient arrow of fixed screen length from world point p along world direction v, with a label at the tip. */
function gradArrow(ctx, fr, p, v, len, color, label, side = 1) {
  const n = Math.hypot(v[0], v[1]);
  if (!(n > 1e-12)) return;
  const x1 = fr.X(p[0]), y1 = fr.Y(p[1]), x2 = x1 + (v[0] / n) * len, y2 = y1 - (v[1] / n) * len;
  arrow(ctx, x1, y1, x2, y2, { color, width: 3, head: 12 });
  ctx.save(); ctx.font = `600 15px ${getComputedStyle(document.body).fontFamily}`; ctx.fillStyle = color;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = css('--color-paper', 0.85);
  const ux = v[0] / n, uy = -v[1] / n;   // screen direction; the label sits past the tip, nudged to one side so two labels never collide
  const lx = x2 + ux * 18 - uy * side * 14, ly = y2 + uy * 18 + ux * side * 14;
  ctx.strokeText(label, lx, ly); ctx.fillText(label, lx, ly);
  ctx.restore();
}
/** Keys drawn at the top right of the view: [{label, color, kind: 'line' | 'dash' | 'dot' | 'ring'}]. */
function keys(ctx, w, items) {
  ctx.save(); ctx.font = `13px ${getComputedStyle(document.body).fontFamily}`; ctx.textBaseline = 'middle';
  let x = w - 12; const y = 16;
  for (const it of [...items].reverse()) {
    const tw = ctx.measureText(it.label).width;
    x -= tw; ctx.fillStyle = css('--color-ink-2'); ctx.fillText(it.label, x, y);
    x -= 26;
    ctx.strokeStyle = it.color; ctx.fillStyle = it.color; ctx.lineWidth = 3;
    if (it.kind === 'dot') { ctx.beginPath(); ctx.arc(x + 10, y, 5, 0, Math.PI * 2); ctx.fill(); }
    else if (it.kind === 'ring') { ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x + 10, y, 6, 0, Math.PI * 2); ctx.stroke(); }
    else { ctx.setLineDash(it.kind === 'dash' ? [5, 4] : []); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 20, y); ctx.stroke(); ctx.setLineDash([]); }
    x -= 18;
  }
  ctx.restore();
}
/** Drag helper: grab the nearest of several world handles (or a default), move it with the pointer. */
function dragger(view, getFrame, handles, onMove) {
  let grabbed = null, off = [0, 0];
  view.onPointer(({ x, y, type, down }) => {
    const fr = getFrame();
    if (!fr) return;
    const wx = fr.ix(x), wy = fr.iy(y);
    if (type === 'down') {
      grabbed = null; let bestD = Infinity;
      for (const h of handles()) {
        const d = h.dist(wx, wy) * fr.s;
        if (d < h.radius && d < bestD) { bestD = d; grabbed = h; }
      }
      if (grabbed) { const p = grabbed.get(); off = [p[0] - wx, p[1] - wy]; }
    } else if (type === 'move' && down && grabbed) {
      const clamp = (v, [a, b]) => Math.max(a + 0.1, Math.min(b - 0.1, v));
      grabbed.set([clamp(wx + off[0], BOX[0]), clamp(wy + off[1], BOX[1])]);
      onMove();
    } else if (type === 'up' || type === 'leave') grabbed = null;
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'grab';
}

/* ---- 4.10 Lagrange: equality constraint on a circle ---- */
demo('opt-lagrange', ({ views, controls, readouts }) => {
  const C = [1.3, 0.9], F = objective(C);
  const S = { o: [-0.7, -0.5], r: 1.3, x: null, fr: null };
  const sL = stat(readouts, { label: 'λ (∇f = −λ ∇g)', hot: true });
  const sA = stat(readouts, { label: 'Angle between ∇f and ∇g' });
  const sF = stat(readouts, { label: 'f at the best point' });

  function solve() {
    const G = disc(S.o, S.r);
    S.x = circleMin(F, S.o, S.r);
    const { gf, gg, lambda } = multiplier(F, G, S.x);
    S.gf = gf; S.gg = gg;
    const nf = Math.hypot(...gf);
    sL.set(nf > 1e-9 ? num(lambda) : '–');
    const ang = (Math.atan2(Math.abs(gf[0] * gg[1] - gf[1] * gg[0]), gf[0] * gg[0] + gf[1] * gg[1]) * 180) / Math.PI;
    sA.set(nf > 1e-9 ? fmt(ang, 3) : '–', nf > 1e-9 ? '°' : '');
    sF.set(num(F.f(...S.x)));
    view.redraw();
  }
  const view = view2D(views[0], (ctx, w, h) => {
    const { fr, g } = landscape(ctx, w, h, F);
    S.fr = fr;
    drawCircle(ctx, fr, S.o, S.r);
    contours(ctx, g, fr, [F.f(...S.x)], { color: css('--color-accent'), width: 2.5 });   // the level that just touches the circle
    freeMin(ctx, fr, C);
    gradArrow(ctx, fr, S.x, S.gf, 84, css('--color-accent'), '∇f');
    gradArrow(ctx, fr, S.x, S.gg, 52, css('--color-ink'), '∇g', -1);
    dot(ctx, fr, ...S.x, { r: 7, color: css('--color-accent') });
    keys(ctx, w, [{ label: 'constraint g = 0', color: css('--color-ink'), kind: 'line' }, { label: 'contour through best point', color: css('--color-accent'), kind: 'line' }, { label: 'free minimum', color: css('--color-ink'), kind: 'ring' }]);
  }, { label: 'Drag the circle' });
  dragger(view, () => S.fr, () => [{ radius: Infinity, dist: () => 0, get: () => S.o, set: (p) => { S.o = p; } }], solve);
  slider(controls, { label: 'Radius', min: 0.6, max: 2.4, step: 0.05, value: S.r, format: (v) => fmt(v, 2), onInput: (v) => { S.r = v; solve(); } });
  button(controls, { label: 'Reset', onClick: () => { S.o = [-0.7, -0.5]; solve(); } });
  solve();
});

/* ---- 4.11 KKT: inequality constraint, a disc ---- */
demo('opt-kkt', ({ views, controls, readouts }) => {
  const O = [-0.4, -0.3], R = 1.5, G = disc(O, R), C0 = [1.9, 1.4];
  const S = { c: [...C0], fr: null };
  const sAct = stat(readouts, { label: 'Constraint' });
  const sL = stat(readouts, { label: 'λ', hot: true });
  const sG = stat(readouts, { label: 'g(x*)' });
  const sCS = stat(readouts, { label: 'λ · g(x*)' });
  const sRes = stat(readouts, { label: '|∇f + λ∇g|' });

  function solve() {
    const F = objective(S.c);
    S.F = F;
    const { p } = projectedGradient(F, O, R, S.c);
    S.x = p;
    const gx = G.g(...p);
    S.active = gx > -1e-9;
    const m = multiplier(F, G, p);
    S.lambda = S.active ? Math.max(0, m.lambda) : 0;
    S.gf = m.gf; S.gg = m.gg;
    const res = Math.hypot(m.gf[0] + S.lambda * m.gg[0], m.gf[1] + S.lambda * m.gg[1]);
    sAct.set(S.active ? 'Active' : 'Inactive');
    sL.set(num(S.lambda));
    sG.set(num(gx));
    sCS.set(num(S.lambda * gx));
    sRes.set(num(res));
    view.redraw();
  }
  const view = view2D(views[0], (ctx, w, h) => {
    const { fr } = landscape(ctx, w, h, S.F);
    S.fr = fr;
    drawCircle(ctx, fr, O, R, { fill: 0.08 });
    freeMin(ctx, fr, S.c);
    if (S.active) {
      gradArrow(ctx, fr, S.x, S.gf, 84, css('--color-accent'), '∇f');
      gradArrow(ctx, fr, S.x, S.gg, 52, css('--color-ink'), '∇g', -1);
    }
    dot(ctx, fr, ...S.x, { r: 7, color: css('--color-accent') });
    keys(ctx, w, [{ label: 'feasible: g ≤ 0', color: css('--color-ink'), kind: 'line' }, { label: 'free minimum', color: css('--color-ink'), kind: 'ring' }, { label: 'x*', color: css('--color-accent'), kind: 'dot' }]);
  }, { label: 'Drag the free minimum' });
  dragger(view, () => S.fr, () => [{ radius: Infinity, dist: () => 0, get: () => S.c, set: (p) => { S.c = p; } }], solve);
  button(controls, { label: 'Outside', onClick: () => { S.c = [...C0]; solve(); } });
  button(controls, { label: 'Inside', onClick: () => { S.c = [-0.9, 0.3]; solve(); } });
  solve();
});

/* ---- 4.12 Barrier: central path from inside, penalty path from outside ---- */
demo('opt-barrier', ({ root, views, controls, readouts }) => {
  const O = [-0.4, -0.3], R = 1.5, G = disc(O, R), C = [1.9, 1.4], F = objective(C);
  const LMAX = 1, LMIN = -5, STEP = 0.02;
  const xStar = circleMin(F, O, R), fStar = F.f(...xStar);

  // damped Newton on f - mu log(-g); every trial point must stay strictly inside (g < 0)
  const phi = (p, mu) => { const g = G.g(...p); return g < 0 ? F.f(...p) - mu * Math.log(-g) : Infinity; };
  function barrierMin(mu, start) {
    let p = [...start];
    for (let k = 0; k < 100; k++) {
      const g = G.g(...p), gf = F.grad(...p), gg = G.grad(...p);
      const d = [gf[0] - (mu * gg[0]) / g, gf[1] - (mu * gg[1]) / g];
      if (Math.hypot(...d) < 1e-13) break;
      const a = mu / (g * g), b = (-2 * mu) / g;       // Hessian: H + mu gg gg^T / g^2 - mu * 2I / g
      const h11 = H[0][0] + a * gg[0] * gg[0] + b, h12 = H[0][1] + a * gg[0] * gg[1], h22 = H[1][1] + a * gg[1] * gg[1] + b;
      const det = h11 * h22 - h12 * h12, s = [-(h22 * d[0] - h12 * d[1]) / det, -(h11 * d[1] - h12 * d[0]) / det];
      let t = 1; const v0 = phi(p, mu), slope = d[0] * s[0] + d[1] * s[1];
      while (t > 1e-12 && !(phi([p[0] + t * s[0], p[1] + t * s[1]], mu) <= v0 + 1e-4 * t * slope)) t /= 2;
      const q = [p[0] + t * s[0], p[1] + t * s[1]];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-16) break;
      p = q;
    }
    return p;
  }
  // Newton on f + rho max(0, g)^2 (piecewise smooth, so with backtracking)
  const psi = (p, rho) => F.f(...p) + rho * Math.max(0, G.g(...p)) ** 2;
  function penaltyMin(rho, start) {
    let p = [...start];
    for (let k = 0; k < 100; k++) {
      const g = G.g(...p), gp = Math.max(0, g), gf = F.grad(...p), gg = G.grad(...p);
      const d = [gf[0] + 2 * rho * gp * gg[0], gf[1] + 2 * rho * gp * gg[1]];
      if (Math.hypot(...d) < 1e-12) break;
      const a = g > 0 ? 2 * rho : 0, b = 4 * rho * gp;
      const h11 = H[0][0] + a * gg[0] * gg[0] + b, h12 = H[0][1] + a * gg[0] * gg[1], h22 = H[1][1] + a * gg[1] * gg[1] + b;
      const det = h11 * h22 - h12 * h12, s = [-(h22 * d[0] - h12 * d[1]) / det, -(h11 * d[1] - h12 * d[0]) / det];
      let t = 1; const v0 = psi(p, rho), slope = d[0] * s[0] + d[1] * s[1];
      while (t > 1e-12 && !(psi([p[0] + t * s[0], p[1] + t * s[1]], rho) <= v0 + 1e-4 * t * slope)) t /= 2;
      p = [p[0] + t * s[0], p[1] + t * s[1]];
    }
    return p;
  }
  // both paths on the slider grid of log10(mu), warm started from the previous point; the penalty weight is
  // rho = K / mu, so one slider drives both (K = 0.01 lets the penalty path start near the free minimum)
  const K = 0.01;
  const steps = Math.round((LMAX - LMIN) / STEP);
  const central = [], penalty = [];
  let pb = [...O], pp = [...C];
  for (let i = 0; i <= steps; i++) {
    const e = LMAX - i * STEP;
    pb = barrierMin(10 ** e, pb); central.push(pb);
    pp = penaltyMin(K * 10 ** -e, pp); penalty.push(pp);
  }

  const S = { e: 0, fr: null, showPen: true };
  const sMu = stat(readouts, { label: 'μ' });
  const sD = stat(readouts, { label: 'Distance to optimum', hot: true });
  const sG = stat(readouts, { label: 'g at barrier min (< 0)' });
  const sGap = stat(readouts, { label: 'f gap (≤ μ)' });
  const idx = () => Math.max(0, Math.min(steps, Math.round((LMAX - S.e) / STEP)));

  function update() {
    const i = idx(), mu = 10 ** S.e, p = barrierMin(mu, central[i]);
    S.p = p; S.q = penaltyMin(K / mu, penalty[i]);
    sMu.set(num(mu));
    sD.set(num(Math.hypot(p[0] - xStar[0], p[1] - xStar[1])));
    sG.set(num(G.g(...p)));
    sGap.set(num(F.f(...p) - fStar));
    view.redraw();
  }
  const view = view2D(views[0], (ctx, w, h) => {
    const { fr } = landscape(ctx, w, h, F);
    S.fr = fr;
    drawCircle(ctx, fr, O, R, { fill: 0.08 });
    freeMin(ctx, fr, C);
    const i = idx();
    path(ctx, fr, central, { color: css('--color-ink', 0.3), width: 2 });
    path(ctx, fr, central.slice(0, i + 1), { color: css('--color-accent'), width: 3.5 });
    if (S.showPen) {
      path(ctx, fr, penalty, { color: css('--color-success', 0.45), width: 2, dash: [6, 5] });
      path(ctx, fr, penalty.slice(0, i + 1), { color: css('--color-success'), width: 3, dash: [6, 5] });
      dot(ctx, fr, ...S.q, { r: 6, color: css('--color-success') });
    }
    // the true optimum: a ring
    ctx.save(); ctx.beginPath(); ctx.arc(fr.X(xStar[0]), fr.Y(xStar[1]), 10, 0, Math.PI * 2);
    ctx.lineWidth = 2.5; ctx.strokeStyle = css('--color-ink'); ctx.stroke(); ctx.restore();
    dot(ctx, fr, ...S.p, { r: 7, color: css('--color-accent') });
    const ks = [{ label: 'central path', color: css('--color-accent'), kind: 'line' }];
    if (S.showPen) ks.push({ label: 'penalty path', color: css('--color-success'), kind: 'dash' });
    ks.push({ label: 'true optimum', color: css('--color-ink'), kind: 'ring' });
    keys(ctx, w, ks);
  }, { label: 'Barrier minimiser for the current μ' });

  const mu = slider(controls, { label: 'Barrier μ', min: LMIN, max: LMAX, step: STEP, value: S.e, format: (e) => num(10 ** e), onInput: (e) => { run.stop(); S.e = e; update(); } });
  const play = button(controls, { label: 'Play', primary: true, onClick: () => {
    if (run.on) { run.stop(); return; }
    if (S.e <= LMIN + 1e-9) { S.e = LMAX; mu.value = S.e; update(); }
    run.start();
  } });
  checkbox(controls, { label: 'Penalty path', checked: S.showPen, onChange: (v) => { S.showPen = v; view.redraw(); } });
  // Play: mu shrinks by 1.5 decades a second; stops at the smallest value or when the slide is left
  const run = (() => {
    let id = 0, last = 0, clock = 0;
    const stop = () => { cancelAnimationFrame(id); id = 0; play.textContent = 'Play'; };
    const loop = (now) => {
      id = 0;
      if (!root.classList.contains('is-current')) { stop(); return; }
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      clock = Math.max(LMIN, clock - 1.5 * dt); mu.value = clock; S.e = mu.value; update();   // tile and slider show the same (snapped) mu
      if (clock <= LMIN) { stop(); return; }
      id = requestAnimationFrame(loop);
    };
    return { stop, start() { play.textContent = 'Stop'; clock = S.e; last = performance.now(); id = requestAnimationFrame(loop); }, get on() { return id !== 0; } };
  })();
  update();
});
