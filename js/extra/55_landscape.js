// Part 4, landscape. Three scenes on the shared drawing of js/optim.js:
//  "opt-contour"  twin views. Left (3D): the surface z = f(x, y) over a floor carrying the same contour map, a
//                 translucent cutting plane (Height) whose slice is lit on the surface, on the floor and on the map.
//                 Right (2D): drag a point; gradient, minus gradient and the contour tangent through it.
//                 The tangent is traced from f alone (where f returns to f(p) on a small circle), never taken as
//                 a 90 degree turn of the gradient, so the angle readout is a real measurement.
//  "opt-convex"   a 1D curve and the chord between two draggable points; the worst chord dip over all sampled
//                 pairs and the local minima are found by scanning the function.
//  "opt-cond"     the rotated quadratic bowl with a condition-number slider: Hessian eigen-axes from a 2x2
//                 symmetric eigen solve, and plain gradient descent run to |x| < 1e-3 with the best fixed step.
import { demo, view2D, view3D, plot, slider, segmented, stat, css, rgb, color, heatRgb, toLinear, clearGroup, fmt, fmtInt, THREE } from '../core.js';
import { FUNCS, frame, grid, levels, heat, contours, path, arrow, dot } from '../optim.js';

const TOP = 30;   // room for the view label

/** An arrow with a paper-coloured under-stroke, so it reads on any heat band. */
function arrowOn(ctx, x1, y1, x2, y2, color) {
  arrow(ctx, x1, y1, x2, y2, { color: css('--color-paper'), width: 5, head: 13 });
  arrow(ctx, x1, y1, x2, y2, { color, width: 2.5, head: 11 });
}

/** Text with a paper halo. */
function label(ctx, text, x, y, { color = css('--color-ink'), align = 'left', baseline = 'middle', weight = 600, w = 0, h = 0 } = {}) {
  ctx.save();
  ctx.font = `${weight} 13px ${getComputedStyle(document.body).fontFamily}`;
  ctx.textBaseline = baseline;
  ctx.fillStyle = css('--color-paper', 0.85);
  const m = ctx.measureText(text).width;
  let x0 = align === 'center' ? x - m / 2 : align === 'right' ? x - m : x;
  if (w) x0 = Math.max(6, Math.min(w - m - 6, x0));   // kept inside the view when its size is given
  if (h) y = Math.max(12, Math.min(h - 12, y));
  ctx.textAlign = 'left';
  ctx.fillRect(x0 - 3, y - 9, m + 6, 18);
  ctx.fillStyle = color; ctx.fillText(text, x0, y);
  ctx.restore();
}

/**
 * Direction of the level line of f through (x, y), traced numerically: scan a circle of radius r around the point
 * for the angles where f crosses f(x, y), refine each by bisection, and return the unit chord between the two
 * crossings. null when the count is not two (a minimum, a maximum or a saddle).
 */
function traceLevel(f, x, y, r) {
  const f0 = f(x, y), N = 720, roots = [];
  const g = (t) => f(x + r * Math.cos(t), y + r * Math.sin(t)) - f0;
  let prev = g(0);
  for (let i = 1; i <= N; i++) {
    const t = (2 * Math.PI * i) / N, v = g(t);
    if ((prev < 0) !== (v < 0)) {
      let a = (2 * Math.PI * (i - 1)) / N, b = t, va = prev;
      for (let k = 0; k < 50; k++) { const m = (a + b) / 2, vm = g(m); if ((va < 0) !== (vm < 0)) b = m; else { a = m; va = vm; } }
      roots.push((a + b) / 2);
    }
    prev = v;
  }
  if (roots.length !== 2) return null;
  const tx = Math.cos(roots[1]) - Math.cos(roots[0]), ty = Math.sin(roots[1]) - Math.sin(roots[0]), n = Math.hypot(tx, ty);
  return n > 1e-9 ? [tx / n, ty / n] : null;
}

/* ---- 4.1 a contour map is the surface seen from above; the gradient is perpendicular to the contour ---- */

/** Marching squares on a grid from optim.js grid(): the level-set segments in world units, [[x1, y1, x2, y2], ...]. */
function levelSegments(g, level) {
  const out = [];
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const a = g.at(i, j) - level, b = g.at(i + 1, j) - level, c = g.at(i + 1, j + 1) - level, e = g.at(i, j + 1) - level;
    const xl = g.x0 + i * g.d, yt = g.y1 - j * g.d, cut = [];
    if ((a < 0) !== (b < 0)) cut.push([xl + (a / (a - b)) * g.d, yt]);
    if ((b < 0) !== (c < 0)) cut.push([xl + g.d, yt - (b / (b - c)) * g.d]);
    if ((e < 0) !== (c < 0)) cut.push([xl + (e / (e - c)) * g.d, yt - g.d]);
    if ((a < 0) !== (e < 0)) cut.push([xl, yt - (a / (a - e)) * g.d]);
    for (let k = 0; k + 1 < cut.length; k += 2) out.push([cut[k][0], cut[k][1], cut[k + 1][0], cut[k + 1][1]]);
  }
  return out;
}

demo('opt-contour', ({ views, controls, readouts }) => {
  const MAKE = { Bowl: () => FUNCS.bowl(4), Himmelblau: FUNCS.himmelblau };
  const START = { Bowl: [1.4, 1.1], Himmelblau: [0.6, -1.4] };
  // height drawn in 3D: f itself for the bowl; log(1 + f) for Himmelblau, whose corners are 100 times higher than its pits
  const HGT = { Bowl: { h: (f) => f, inv: (y) => y, text: 'height = f, top cut off' },
    Himmelblau: { h: Math.log1p, inv: Math.expm1, text: 'height = log(1 + f)' } };
  const SPAN = 0.95, FLOOR = -0.9, TOPS = 0.92;   // world units: surface height range, floor level, highest slice (share of SPAN)
  let name = 'Bowl', F = MAKE[name](), P = [...START[name]], D = null, fr = null, s = 0.3;

  /** One sample grid and one level list per function, shared by the map, the surface and the floor. */
  function data() {
    const g = grid(F.f, { view: F.box }, 70), H = HGT[name];
    const lv = name === 'Bowl' ? levels(g.lo, g.hi * 0.6, 11) : levels(g.lo, g.hi * 0.5, 13, { log: true });
    // the bowl's square corners tower over its round part: the surface is clipped a little above the top contour
    const cap = name === 'Bowl' ? lv[lv.length - 1] * 1.2 : g.hi;
    const h0 = H.h(g.lo), h1 = H.h(cap), half = (F.box[0][1] - F.box[0][0]) / 2;
    const cx = (F.box[0][0] + F.box[0][1]) / 2, cy = (F.box[1][0] + F.box[1][1]) / 2;
    // a finer grid for the lit slice and the point's level line: small pit rings stay round and close to f = c
    const fine = grid(F.f, { view: F.box }, 240);
    return { g, fine, lv, H, h0, h1, cap,
      Y: (f) => (SPAN * (H.h(f) - h0)) / (h1 - h0),                 // f -> world height
      c: (share) => H.inv(h0 + share * (h1 - h0)),                   // slider share of SPAN -> the level c it cuts
      X: (x) => (x - cx) / half, Z: (y) => -(y - cy) / half };       // map (x, y) -> three.js (X, Z), +Y is up
  }

  const sF = stat(readouts, { label: 'f(x, y)' });
  const sG = stat(readouts, { label: '|grad f|' });
  const sA = stat(readouts, { label: 'Angle: gradient to contour', hot: true });
  const sC = stat(readouts, { label: 'Slice height c' });

  /* ---- left: the surface z = f(x, y), the floor carrying its contour map, the cutting plane ---- */
  const v = view3D(views[0], { camera: [4.4, 3.7, 0.6], target: [0, -0.05, 0], fov: 36, light: false, label: 'x' });
  const lum = (t) => { const [r, g, b] = rgb(t); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const LIGHT = lum('--color-paper') > lum('--color-ink') ? '--color-paper' : '--color-ink';   // the brighter of the two, either theme
  v.scene.add(new THREE.HemisphereLight(color(LIGHT), color('--color-muted'), 1.6));
  const key = new THREE.DirectionalLight(color(LIGHT), 1.5); key.position.set(2, 4, 3); v.scene.add(key);
  const world = new THREE.Group(), slice = new THREE.Group(), mark = new THREE.Group();
  v.scene.add(world, slice, mark);
  v.renderer.localClippingEnabled = true;
  const label3 = views[0].querySelector('.view__label');

  const lineMat = (token, opacity, extra = {}) => new THREE.LineBasicMaterial({ color: color(token), transparent: opacity < 1, opacity, ...extra });
  /** Level-set segments as 1 px lines at world height y. */
  function lines(segs, y, mat) {
    const pos = new Float32Array(segs.length * 6);
    segs.forEach(([x1, y1, x2, y2], k) => pos.set([D.X(x1), y, D.Z(y1), D.X(x2), y, D.Z(y2)], k * 6));
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return new THREE.LineSegments(geo, mat);
  }
  /** Level-set segments as a flat ribbon of width w at world height y (WebGL lines are only 1 px). */
  function ribbon(segs, y, w, mat) {
    const pos = new Float32Array(segs.length * 18);
    segs.forEach(([x1, y1, x2, y2], k) => {
      const ax = D.X(x1), az = D.Z(y1), bx = D.X(x2), bz = D.Z(y2), L = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / L) * w / 2, nz = ((bx - ax) / L) * w / 2;
      pos.set([ax - nx, y, az - nz, bx - nx, y, bz - nz, bx + nx, y, bz + nz, ax - nx, y, az - nz, bx + nx, y, bz + nz, ax + nx, y, az + nz], k * 18);
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return new THREE.Mesh(geo, mat);
  }
  /** The banded map colour of heat() in optim.js: heat ramp mixed over paper by alpha, low values bright. */
  function bandRgb(val, alpha) {
    const paper = rgb('--color-paper'), lv = D.lv;
    let b = 0; while (b < lv.length && val > lv[b]) b++;
    return heatRgb(1 - b / lv.length).map((c, i) => paper[i] + (c - paper[i]) * alpha);
  }

  function buildWorld() {
    clearGroup(world);
    const { g } = D, n = (g.nx + 1) * (g.ny + 1);
    const top = new Float32Array(n * 3), flat = new Float32Array(n * 3), col = new Float32Array(n * 3), colTop = new Float32Array(n * 3), idx = [];
    for (let j = 0; j <= g.ny; j++) for (let i = 0; i <= g.nx; i++) {
      const k = j * (g.nx + 1) + i, x = g.x0 + i * g.d, y = g.y1 - j * g.d, val = g.at(i, j);
      top.set([D.X(x), D.Y(val), D.Z(y)], k * 3); flat.set([D.X(x), FLOOR, D.Z(y)], k * 3);
      const avg = (val + g.at(Math.min(i + 1, g.nx), j) + g.at(i, Math.min(j + 1, g.ny)) + g.at(Math.min(i + 1, g.nx), Math.min(j + 1, g.ny))) / 4;
      col.set(bandRgb(avg, 0.55), k * 3); colTop.set(bandRgb(avg, 0.8), k * 3);   // floor exactly as the map; surface a little stronger
    }
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const k = j * (g.nx + 1) + i, a = k + g.nx + 1; idx.push(k, a, k + 1, k + 1, a, a + 1); }
    const mesh = (pos, lin, mat) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(lin, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      return new THREE.Mesh(geo, mat);
    };
    // floor: the same banded map as the right view, unlit; surface: the same colours, lit, a little see-through so the floor shows
    world.add(mesh(flat, toLinear(col), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
    // (top side lit; underside, seen over a steep near wall, unlit in the same colours so it never goes black)
    const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), SPAN + 1e-3)], common = { vertexColors: true, transparent: true, opacity: 0.86,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, clippingPlanes: clip };
    const surf = mesh(top, toLinear(colTop), new THREE.MeshStandardMaterial({ ...common, roughness: 0.8, metalness: 0, side: THREE.FrontSide }));
    const under = new THREE.Mesh(surf.geometry, new THREE.MeshBasicMaterial({ ...common, side: THREE.BackSide }));
    surf.renderOrder = 1; under.renderOrder = 1; world.add(under, surf);
    const onSurf = lineMat('--color-ink', 0.55), onFloor = lineMat('--color-ink', 0.4);
    for (const level of D.lv) {
      const segs = levelSegments(g, level);
      world.add(lines(segs, D.Y(level), onSurf), lines(segs, FLOOR + 0.002, onFloor));
    }
    // floor outline
    const [[x0, x1], [y0, y1]] = F.box, pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    world.add(lines(pts.map((p, k) => [...p, ...pts[(k + 1) % 4]]), FLOOR, lineMat('--color-ink', 0.5)));
    label3.textContent = `Surface, ${HGT[name].text}; floor: its contour map`;
    v.renderer.domElement.setAttribute('aria-label', label3.textContent);
  }

  function buildSlice() {
    clearGroup(slice);
    const c = D.c(s * TOPS), yc = s * TOPS * SPAN, segs = levelSegments(D.fine, c);
    const blue = (opacity, off) => new THREE.MeshBasicMaterial({ color: color('--channel-b'), side: THREE.DoubleSide, transparent: opacity < 1, opacity,
      depthWrite: opacity >= 1, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off });
    const r1 = ribbon(segs, yc + 0.003, 0.022, blue(1, -4)), r2 = ribbon(segs, FLOOR + 0.004, 0.022, blue(1, -4));
    r1.renderOrder = 2; slice.add(r1, r2);
    // the cutting plane, translucent, with an outlined edge
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1).rotateX(-Math.PI / 2).translate(0, yc, 0), blue(0.08, 0));
    plane.renderOrder = 3; slice.add(plane);
    const e = 1.05, rim = [[-e, -e], [e, -e], [e, e], [-e, e]].map(([a, b]) => new THREE.Vector3(a, yc, b));
    slice.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(rim), lineMat('--channel-b', 0.7)));
    // dashed drops from points of the slice to their copies on the floor: one per 30 degree sector around the centre
    const seen = new Set(), drop = [];
    for (const [x1, y1, x2, y2] of segs) {
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, X = D.X(mx), Z = D.Z(my), sec = Math.floor((Math.atan2(Z, X) + Math.PI) / (Math.PI / 6));
      if (seen.has(sec)) continue; seen.add(sec); drop.push(X, yc, Z, X, FLOOR, Z);
    }
    if (drop.length) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(drop), 3));
      const l = new THREE.LineSegments(geo, new THREE.LineDashedMaterial({ color: color('--channel-b'), dashSize: 0.035, gapSize: 0.025, transparent: true, opacity: 0.9 }));
      l.computeLineDistances(); slice.add(l);
    }
    sC.set(fmt(c, 2));
    v.invalidate();
    return c;
  }

  function buildMark() {
    clearGroup(mark);
    const [x, y] = P, f0 = F.f(x, y), X = D.X(x), Z = D.Z(y), above = f0 > D.cap, Yp = above ? SPAN : D.Y(f0);   // above the cut: no surface there
    const ink = new THREE.MeshBasicMaterial({ color: color('--color-ink') });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.035, 20, 14), ink); ball.position.set(X, Yp, Z); ball.renderOrder = 4;
    const foot = new THREE.Mesh(new THREE.CircleGeometry(0.03, 24).rotateX(-Math.PI / 2), ink); foot.position.set(X, FLOOR + 0.006, Z);
    const dropGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(X, Yp, Z), new THREE.Vector3(X, FLOOR, Z)]);
    const dropLine = new THREE.Line(dropGeo, new THREE.LineDashedMaterial({ color: color('--color-ink'), dashSize: 0.035, gapSize: 0.025 }));
    dropLine.computeLineDistances();
    // the point's own level line, on the surface and on the floor, as on the map
    const segs = levelSegments(D.fine, f0), m = lineMat('--color-ink', 1);
    mark.add(foot, dropLine, lines(segs, FLOOR + 0.005, m));
    if (!above) mark.add(ball, lines(segs, Yp + 0.004, m));
    v.invalidate();
  }

  /* ---- right: the contour map, the dragged point, gradient, minus gradient and traced tangent ---- */
  const view = view2D(views[1], (ctx, w, h) => {
    fr = frame(w, h, F.box, { top: TOP });
    heat(ctx, D.g, fr, D.lv);
    contours(ctx, D.g, fr, D.lv);
    // the slice of the left view, lit: one contour is one height
    const c = D.c(s * TOPS);
    contours(ctx, D.fine, fr, [c], { color: css('--color-paper'), width: 5 });
    contours(ctx, D.fine, fr, [c], { color: css('--channel-b'), width: 3 });
    const [x, y] = P, f0 = F.f(x, y), [gx, gy] = F.grad(x, y), gn = Math.hypot(gx, gy);
    // the level line through the point, picked out
    contours(ctx, D.fine, fr, [f0], { color: css('--color-ink', 0.9), width: 2 });
    const px = fr.X(x), py = fr.Y(y), L = 64;
    // at (or a pixel from) a minimum there is no downhill and no single contour direction: draw neither
    const flat = gn < 1e-3;
    // trace radius shrinks with |grad| / curvature, so the circle never reaches around a nearby minimum
    const [[hxx, hxy], [, hyy]] = F.hess(x, y), lam = Math.abs((hxx + hyy) / 2) + Math.hypot((hxx - hyy) / 2, hxy);
    const r = Math.min(1e-3 * (F.box[0][1] - F.box[0][0]), (0.05 * gn) / Math.max(lam, 1e-9));
    const t = flat ? null : traceLevel(F.f, x, y, r);
    if (t) {   // tangent, as traced (screen y points down)
      const T = 70;   // paper under-stroke, so the dashes stand off the highlighted level line beneath them
      ctx.save(); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(px - t[0] * T, py + t[1] * T); ctx.lineTo(px + t[0] * T, py - t[1] * T);
      ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 6; ctx.stroke();
      ctx.lineCap = 'butt'; ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2; ctx.setLineDash([7, 5]); ctx.stroke(); ctx.restore();
    }
    if (!flat) {
      const ux = gx / gn, uy = gy / gn;
      if (t) {   // right-angle mark built from the two measured directions: a square only if they are perpendicular
        const q = 11, sg = Math.sign(t[0] * uy - t[1] * ux) || 1, tx = t[0] * sg, ty = t[1] * sg;
        ctx.save(); ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.5; ctx.beginPath();
        ctx.moveTo(px + tx * q, py - ty * q); ctx.lineTo(px + (tx + ux) * q, py - (ty + uy) * q); ctx.lineTo(px + ux * q, py - uy * q); ctx.stroke(); ctx.restore();
      }
      arrowOn(ctx, px, py, px - ux * L, py + uy * L, css('--color-accent'));
      arrowOn(ctx, px, py, px + ux * L, py - uy * L, css('--color-ink'));
      label(ctx, 'gradient', px + ux * (L + 12), py - uy * (L + 12), { align: ux >= 0 ? 'left' : 'right', w, h });
      label(ctx, 'minus gradient', px - ux * (L + 12), py + uy * (L + 12), { align: ux >= 0 ? 'right' : 'left', color: css('--color-accent'), w, h });
    }
    dot(ctx, fr, x, y, { r: 7, color: css('--color-ink') });

    sF.set(fmt(f0, 2));
    sG.set(fmt(gn, 2));
    if (t && !flat) {
      const cs = Math.abs(t[0] * gx + t[1] * gy) / gn;
      sA.set(fmt((Math.acos(Math.min(1, cs)) * 180) / Math.PI, 2), '°');
    } else sA.set('–');
  }, { label: 'Contour map: drag the point; dashed: tangent' });

  view.onPointer(({ x, y, type, down }) => {
    if (!fr || !(type === 'down' || (type === 'move' && down))) return;
    const [[x0, x1], [y0, y1]] = F.box;
    P = [Math.max(x0, Math.min(x1, fr.ix(x))), Math.max(y0, Math.min(y1, fr.iy(y)))];
    view.redraw(); buildMark();
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'crosshair';

  function rebuild() { D = data(); buildWorld(); buildSlice(); buildMark(); view.redraw(); }
  segmented(controls, { label: 'Function', options: ['Bowl', 'Himmelblau'], value: name,
    onChange: (val) => { name = val; F = MAKE[val](); P = [...START[val]]; rebuild(); } });
  slider(controls, { label: 'Height', min: 0.02, max: 1, step: 0.005, value: s, format: (val) => `${fmt(val * 100, 0)}% up`,
    onInput: (val) => { s = val; buildSlice(); view.redraw(); } });
  rebuild();
});

/* ---- 4.2 convex: every chord stays above the curve ---- */
const CURVES = {
  Convex: (x) => 0.05 * x ** 4 + 0.25 * x * x - 0.3 * x,          // f'' = 0.6 x^2 + 0.5 > 0
  'Non-convex': (x) => 0.1 * x ** 4 - 0.8 * x * x + 0.3 * x,      // a tilted double well
};
const XR = [-3, 3];

/** What the scan finds: y range, local minima (sorted by value) and the worst chord dip over all sampled pairs. */
function survey(f) {
  const N = 600, xs = [], fs = [];
  for (let i = 0; i <= N; i++) { const x = XR[0] + ((XR[1] - XR[0]) * i) / N; xs.push(x); fs.push(f(x)); }
  const mins = [];
  for (let i = 1; i < N; i++) if (fs[i] < fs[i - 1] && fs[i] <= fs[i + 1]) mins.push([xs[i], fs[i]]);
  mins.sort((a, b) => a[1] - b[1]);
  // every pair (i, j) on a coarser grid, every sample k between them: how far the curve rises above the chord
  const M = 120, gx = [], gf = [];
  for (let i = 0; i <= M; i++) { const x = XR[0] + ((XR[1] - XR[0]) * i) / M; gx.push(x); gf.push(f(x)); }
  let worst = -Infinity;
  for (let i = 0; i <= M; i++) for (let j = i + 2; j <= M; j++) for (let k = i + 1; k < j; k++) {
    const d = gf[k] - (gf[i] + ((gf[j] - gf[i]) * (k - i)) / (j - i));
    if (d > worst) worst = d;
  }
  const lo = Math.min(...fs), hi = Math.max(...fs), padY = (hi - lo) * 0.08;
  return { mins, worst: Math.max(0, worst), y: [lo - padY, hi + padY] };
}

demo('opt-convex', ({ views, controls, readouts }) => {
  let name = 'Convex', f = CURVES[name], S = survey(f), A = -2.4, B = 2.2, pl = null;
  const sMin = stat(readouts, { label: 'Local minima found' });
  const sThis = stat(readouts, { label: 'This chord dips below by' });
  const sWorst = stat(readouts, { label: 'Worst dip, all chords', hot: true });

  const view = view2D(views[0], (ctx, w, h) => {
    const p = pl = plot(ctx, w, h, { x: XR, y: S.y, xTicks: 6, yTicks: 4, pad: { l: 44, r: 18, t: TOP + 18, b: 30 } });
    const curve = [];
    for (let i = 0; i <= 300; i++) { const x = XR[0] + ((XR[1] - XR[0]) * i) / 300; curve.push([x, f(x)]); }
    p.line(curve, { color: css('--color-ink'), width: 2.5 });

    // the chord, sampled: lit where it is on or above the curve, error colour where the curve rises over it
    const fa = f(A), fb = f(B), n = 160, seg = [];
    let dip = 0;
    for (let i = 0; i <= n; i++) {
      const x = A + ((B - A) * i) / n, c = fa + ((fb - fa) * i) / n, d = f(x) - c;
      if (d > dip) dip = d;
      seg.push([x, c, d > 1e-9]);
    }
    // gap between curve and chord where the chord is below
    ctx.save(); ctx.fillStyle = css('--color-error', 0.2);
    for (let i = 0; i < n; i++) {
      if (!seg[i][2] && !seg[i + 1][2]) continue;
      const [x0, c0] = seg[i], [x1, c1] = seg[i + 1];
      ctx.beginPath(); ctx.moveTo(p.sx(x0), p.sy(c0)); ctx.lineTo(p.sx(x1), p.sy(c1));
      ctx.lineTo(p.sx(x1), p.sy(Math.max(c1, f(x1)))); ctx.lineTo(p.sx(x0), p.sy(Math.max(c0, f(x0)))); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    for (let i = 0; i < n; i++) {
      const bad = seg[i][2] || seg[i + 1][2];
      p.line([seg[i].slice(0, 2), seg[i + 1].slice(0, 2)], { color: css(bad ? '--color-error' : '--color-success'), width: 3.5 });
    }
    // local minima found by the scan; the lowest is the global one
    S.mins.forEach(([x, y], i) => {
      ctx.save(); ctx.beginPath(); ctx.arc(p.sx(x), p.sy(y), 6, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = css('--color-ink'); ctx.fillStyle = css('--color-paper'); ctx.fill(); ctx.stroke(); ctx.restore();
      label(ctx, i === 0 ? 'global min' : 'local min', p.sx(x), p.sy(y) + 20, { align: 'center', weight: 500 });
    });
    p.dots([[A, fa], [B, fb]], { color: css('--color-accent'), r: 8 });

    sMin.set(fmtInt(S.mins.length));
    sThis.set(fmt(dip, 2));
    sWorst.set(fmt(S.worst, 2));
  }, { label: 'Drag the chord’s ends; red: the chord dips below the curve' });

  let grabbed = null;
  view.onPointer(({ x, type, down }) => {
    if (!pl) return;
    const xv = Math.max(XR[0], Math.min(XR[1], pl.ix(x)));
    if (type === 'down') grabbed = Math.abs(pl.sx(A) - x) <= Math.abs(pl.sx(B) - x) ? 'A' : 'B';
    if ((type === 'down' || (type === 'move' && down)) && grabbed) {
      if (grabbed === 'A') A = xv; else B = xv;
      view.redraw();
    }
    if (type === 'up' || type === 'leave') grabbed = null;
  });
  view.canvas.style.touchAction = 'none';
  view.canvas.style.cursor = 'ew-resize';

  segmented(controls, { label: 'Function', options: Object.keys(CURVES), value: name,
    onChange: (v) => { name = v; f = CURVES[v]; S = survey(f); view.redraw(); } });
});

/* ---- 4.3 condition number: eigen-axes of the Hessian and the cost of descent ---- */
/** Eigenvalues (ascending) and the angle of the eigenvector of the larger one, for [[a, b], [b, d]]. */
function eig2([[a, b], [, d]]) {
  const m = (a + d) / 2, r = Math.hypot((a - d) / 2, b);
  return { lo: m - r, hi: m + r, theta: 0.5 * Math.atan2(2 * b, a - d) };
}

/** Plain gradient descent on 1/2 x'Hx with step 2 / (lo + hi): the path, until |x| < tol (capped). */
function descend(H, step, x0, tol = 1e-3, cap = 5000) {
  let [x, y] = x0;
  const pts = [[x, y]];
  while (Math.hypot(x, y) >= tol && pts.length <= cap) {
    const gx = H[0][0] * x + H[0][1] * y, gy = H[1][0] * x + H[1][1] * y;
    x -= step * gx; y -= step * gy; pts.push([x, y]);
  }
  return pts;
}

demo('opt-cond', ({ views, controls, readouts }) => {
  const X0 = [-2.4, -1.0], R = 2.4;   // near the shallow axis, a little off it
  // fixed contour levels (f = r^2 / 2 along the shallow axis), so a larger k thins the picture instead of rescaling it
  const LV = Array.from({ length: 11 }, (_, i) => ((0.3 * (i + 1)) ** 2) / 2);
  const KS = [1, 1.5, 2, 3, 4, 5, 7, 10, 15, 20, 30, 40, 50];
  let k = 10, cache = null;

  const sEig = stat(readouts, { label: 'Hessian eigenvalues' });
  const sRatio = stat(readouts, { label: 'Ratio, largest / smallest' });
  const sSteps = stat(readouts, { label: 'Descent steps to |x| < 0.001', hot: true });

  const view = view2D(views[0], (ctx, w, h) => {
    const F = FUNCS.bowl(k), fr = frame(w, h, F.box, { top: TOP });
    const key = `${k} ${w} ${h}`;
    if (!cache || cache.key !== key) cache = { key, g: grid(F.f, fr, 80) };
    heat(ctx, cache.g, fr, LV);
    contours(ctx, cache.g, fr, LV);

    const H = F.hess(), E = eig2(H);
    const vHi = [Math.cos(E.theta), Math.sin(E.theta)], vLo = [-vHi[1], vHi[0]];
    // the level ellipse f = c whose long radius is R; its radii are sqrt(2c / eigenvalue)
    const c = (E.lo * R * R) / 2, rLo = Math.sqrt((2 * c) / E.lo), rHi = Math.sqrt((2 * c) / E.hi);
    const ell = [];
    for (let i = 0; i <= 120; i++) { const a = (2 * Math.PI * i) / 120; ell.push([rLo * Math.cos(a) * vLo[0] + rHi * Math.sin(a) * vHi[0], rLo * Math.cos(a) * vLo[1] + rHi * Math.sin(a) * vHi[1]]); }
    path(ctx, fr, ell, { color: css('--color-ink', 0.9), width: 2 });

    // descent path from a fixed start
    const pts = descend(H, 2 / (E.lo + E.hi), X0);
    path(ctx, fr, pts, { color: css('--color-paper'), width: 4.5 });
    path(ctx, fr, pts, { color: css('--color-accent'), width: 2, dots: 2.5 });
    dot(ctx, fr, X0[0], X0[1], { r: 6, color: css('--color-accent') });
    label(ctx, 'start', fr.X(X0[0]), fr.Y(X0[1]) - 16, { align: 'center', color: css('--color-accent') });

    // the two eigen-axes, as semi-axes of that ellipse
    const ox = fr.X(0), oy = fr.Y(0);
    for (const [v, r, l] of [[vLo, rLo, E.lo], [vHi, rHi, E.hi]]) {
      const ex = fr.X(v[0] * r), ey = fr.Y(v[1] * r);
      arrowOn(ctx, ox, oy, ex, ey, css('--color-ink'));
      const ux = (ex - ox) / Math.max(1, Math.hypot(ex - ox, ey - oy)), uy = (ey - oy) / Math.max(1, Math.hypot(ex - ox, ey - oy));
      if (Math.abs(ux) < 0.3) label(ctx, `λ = ${fmt(l, 1)}`, ex + 14, ey + uy * 4, { align: 'left' });   // near-vertical: beside the tip
      else label(ctx, `λ = ${fmt(l, 1)}`, ex + ux * 16, ey + uy * 16, { align: ux > 0 ? 'left' : 'right' });
    }

    sEig.set(`${fmt(E.lo, 2)}, ${fmt(E.hi, 2)}`);
    sRatio.set(fmt(E.hi / E.lo, 2));
    const n = pts.length - 1;
    sSteps.set(n > 5000 ? '> 5,000' : fmtInt(n));
  }, { label: 'Arrows: the Hessian’s eigen-axes; orange: gradient descent, best fixed step' });

  // a roughly logarithmic ladder of condition numbers; the slider picks an index
  slider(controls, { label: 'Condition number', min: 0, max: KS.length - 1, step: 1, value: KS.indexOf(k),
    format: (i) => fmt(KS[i], KS[i] % 1 ? 1 : 0), onInput: (i) => { k = KS[i]; view.redraw(); } });
});
