// Ray tracing and path tracing, four slides on one box scene. Every image is computed by 37_rays_core.js, and
// every ray drawn in a 3D view is a segment that same tracer followed for the picked pixel.
//   3d-ray-cast     one ray per pixel, nearest hit only: the loop of the pipeline turned inside out
//   3d-ray-trace    Whitted ray tracing: a shadow ray to the light and a mirror ray at each hit
//   3d-path         path tracing: random bounces, averaged; noise measured as samples add up
//   3d-compare      the same box by both, side by side, with the light's size as the control
// On screen images are scaled up from a small offscreen canvas; for the PDF they are drawn as rects (vector).
import { demo, view3D, view2D, plot, slider, button, checkbox, stat, css, rgb, color, toLinear, fmt, fmtInt, mulberry32, THREE } from '../core.js';
import { RES, CAM, FRONT, OBJECTS, BALLS, makeScene, intersect, camRay, whitted, firstHit, pathSample, renderWhitted, accumulator, toByte } from './37_rays_core.js';

// ---------------------------------------------------------------- shared
const WHITE = [0.72, 0.72, 0.72];
/** Albedos from the theme: the coloured walls and the matte ball follow tokens, the white walls stay neutral. */
function albedo() {
  const lin = (t, k) => [...toLinear(rgb(t))].map((x) => x * k);
  return { white: WHITE, left: lin('--channel-r', 0.85), right: lin('--channel-b', 0.85), ball: lin('--heat-4', 0.9) };
}
const SIDE = (half) => 2 * half;   // light side length, in box units (the box is 2 wide)

/** Where the square image sits in a view: below the label, leaving `below` px for a plot. */
function frame(w, h, below = 0, above = 0) {
  const top = 34 + above, side = Math.max(40, Math.min(w - 24, h - top - below - 8));
  return { x: (w - side) / 2, y: top, side, py: top + side + 8 };
}

/**
 * A small side-view sketch of what one pixel does, drawn in the band (x, y, w, h) above an image on 3d-compare.
 * Same parts in both: the eye, the floor, the light in the ceiling and the red wall; the lines are the rays.
 *   'ray':  eye > floor point > one dashed shadow ray to the light's centre. Lit or not: a hard edge.
 *   'path': eye > floor point > dashed shadow rays to random points of the light, and a random bounce off the red
 *           wall that then asks the light too (its colour comes back with it). Many paths, averaged: soft edges, and red light reaching the floor.
 */
function drawIcon(ctx, x, y, w, h, kind) {
  const sw = Math.min(w * 0.5, h * 2.2);                       // the sketch; the words sit to its right
  const X = (u) => x + u * sw, Y = (v) => y + v * h;
  const line = (pts, color, width, dash = []) => {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineCap = 'round';
    ctx.beginPath(); pts.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v)))); ctx.stroke(); ctx.restore();
  };
  const dot = (u, v, r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(u), Y(v), r, 0, 2 * Math.PI); ctx.fill(); };
  const ink = css('--color-ink'), muted = css('--color-muted'), accent = css('--color-accent'), red = css('--channel-r');
  // room: floor, red wall, light
  line([[0.02, 0.9], [0.86, 0.9]], muted, 1.5);
  line([[0.88, 0.12], [0.88, 0.9]], red, 4);
  line([[0.4, 0.1], [0.66, 0.1]], css('--heat-4'), 5);
  // eye
  dot(0.05, 0.3, 5, ink);
  line([[0.05, 0.3], [0.45, 0.9]], accent, 2);                 // camera ray to the floor point P
  const P = [0.45, 0.9];
  if (kind === 'ray') {
    line([P, [0.53, 0.14]], ink, 1.5, [4, 3]);                 // one shadow ray, to the centre
    dot(0.53, 0.14, 2.5, ink);
  } else {
    for (const u of [0.42, 0.5, 0.63]) { line([P, [u, 0.14]], ink, 1.2, [4, 3]); dot(u, 0.14, 2, ink); }
    line([P, [0.86, 0.5]], red, 2);                             // bounce off the red wall: red light comes back
    line([[0.86, 0.5], [0.6, 0.14]], ink, 1.2, [4, 3]);
    dot(0.86, 0.5, 2.5, red);
  }
  dot(P[0], P[1], 3.5, accent);
  // words
  const tx = x + sw + 14, lines = kind === 'ray'
    ? [['One shadow ray to one point', ink], ['lit or dark: hard edge', muted], ['no bounces: flat ambient', muted]]
    : [['Many random paths, averaged', ink], ['parts of the light: soft edge', muted], ['bounce off red: tinted floor', muted]];
  ctx.save(); ctx.textBaseline = 'middle';
  lines.forEach(([t, c], i) => { ctx.fillStyle = c; ctx.font = `${i ? 400 : 600} 12px ${getComputedStyle(document.body).fontFamily}`; ctx.fillText(t, tx, y + h * (0.28 + 0.24 * i)); });
  ctx.restore();
}
const ICON_H = 84;
/**
 * Paint the image: at(i) gives linear rgb for pixel i, or null for "nothing here" (drawn as the page colour).
 * On screen the pixels go through a small offscreen canvas, scaled up smoothly in one drawImage. For the PDF
 * (SvgContext, no drawImage) the same pixels are rects, equal neighbours in a row merged, so the page stays vector.
 */
let buf = null;
function paintImage(ctx, f, at) {
  const bg = rgb('--color-paper-3').map((v) => Math.round(v * 255));
  if (typeof CanvasRenderingContext2D !== 'undefined' && ctx instanceof CanvasRenderingContext2D) {
    if (!buf) { buf = document.createElement('canvas'); buf.width = buf.height = RES; buf.ctx = buf.getContext('2d'); buf.data = buf.ctx.createImageData(RES, RES); }
    const px = buf.data.data;
    for (let i = 0; i < RES * RES; i++) {
      const v = at(i), k = 4 * i;
      if (v) { px[k] = toByte(v[0]); px[k + 1] = toByte(v[1]); px[k + 2] = toByte(v[2]); } else { px[k] = bg[0]; px[k + 1] = bg[1]; px[k + 2] = bg[2]; }
      px[k + 3] = 255;
    }
    buf.ctx.putImageData(buf.data, 0, 0);
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(buf, f.x, f.y, f.side, f.side);
    ctx.restore();
  } else {
    const c = f.side / RES, blank = `rgb(${bg[0]},${bg[1]},${bg[2]})`;
    for (let y = 0; y < RES; y++) {
      let x0 = 0, cur = null;
      for (let x = 0; x <= RES; x++) {
        let col = null;
        if (x < RES) { const v = at(y * RES + x); col = v ? `rgb(${toByte(v[0])},${toByte(v[1])},${toByte(v[2])})` : blank; }
        if (col !== cur) {
          // each run reaches a little into the next cell and row, painted after it: no hairline seams in the PDF
          if (cur) { ctx.fillStyle = cur; ctx.fillRect(f.x + x0 * c, f.y + y * c, (x - x0) * c + (x < RES ? 0.6 : 0), c + (y < RES - 1 ? 0.6 : 0)); }
          x0 = x; cur = col;
        }
      }
    }
  }
  ctx.lineWidth = 1; ctx.strokeStyle = css('--color-ink', 0.3); ctx.strokeRect(f.x, f.y, f.side, f.side);
}
function markPixel(ctx, f, px, py) {
  const c = f.side / RES, m = Math.max(c, 7), bx = f.x + px * c - (m - c) / 2, by = f.y + py * c - (m - c) / 2;
  ctx.lineWidth = 4; ctx.strokeStyle = css('--color-paper'); ctx.strokeRect(bx, by, m, m);
  ctx.lineWidth = 2; ctx.strokeStyle = css('--color-accent'); ctx.strokeRect(bx, by, m, m);
}
/** Click or drag on the image picks a pixel: onPick(ix, iy). */
function pickable(view, below, onPick) {
  view.onPointer(({ x, y, type, down }) => {
    if (type !== 'down' && !(type === 'move' && down)) return;
    const { width, height } = view.size(), f = frame(width, height, below(height));
    const ix = Math.floor(((x - f.x) / f.side) * RES), iy = Math.floor(((y - f.y) / f.side) * RES);
    if (ix >= 0 && iy >= 0 && ix < RES && iy < RES) onPick(ix, iy);
  });
}
const pixelRay = (px, py) => camRay((px + 0.5) / RES, (py + 0.5) / RES);
const LABEL = { 'mirror ball': 'Mirror ball', 'matte ball': 'Matte ball', floor: 'Floor', ceiling: 'Ceiling', 'back wall': 'Back wall', 'left wall': 'Left wall', 'right wall': 'Right wall', light: 'Light' };

// segment kinds of the tracer, and how the 3D view draws them
const KINDS = {
  eye: { token: '--color-accent', opacity: 1 },
  mirror: { token: '--channel-g', opacity: 1 },
  bounce: { token: '--color-accent', opacity: 0.55 },
  shadow: { token: '--color-ink', opacity: 0.55 },
  blocked: { token: '--color-muted', opacity: 0.9 },
  fan: { token: '--color-muted', opacity: 0.35 },
};

/**
 * The box in a 3D view, with the camera, its frustum, and line sets for the tracer's segments.
 * Walls face inward and are one-sided, so from outside the near walls vanish and the inside stays in view.
 * Returns { v, setLight(half), setSegments(segs), setDots(points) }.
 */
function boxView(mount, alb, label) {
  const L = FRONT + 1, zc = (FRONT - 1) / 2;   // room length and middle
  const v = view3D(mount, { camera: [4.8, 4.0, 7.0], target: [0, 0.8, 1.3], fov: 38, label, hint: 'drag to orbit' });
  // flat colours, a little darker on walls that face away from the room's light, so the shape reads at a glance
  const flat = (a, k) => new THREE.Color().setRGB(a[0] * k, a[1] * k, a[2] * k);   // albedos are linear already
  const wall = (mat, k, w, h, rot, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: flat(alb[mat], k), side: THREE.FrontSide }));
    m.rotation.set(...rot); m.position.set(...pos);
    v.scene.add(m);
  };
  wall('white', 1, 2, L, [-Math.PI / 2, 0, 0], [0, 0, zc]);          // floor, facing up
  wall('white', 0.55, 2, L, [Math.PI / 2, 0, 0], [0, 2, zc]);        // ceiling, facing down
  wall('white', 0.8, 2, 2, [0, 0, 0], [0, 1, -1]);                   // back, facing +z
  wall('white', 0.8, 2, 2, [0, Math.PI, 0], [0, 1, FRONT]);          // front, facing -z
  wall('left', 0.85, L, 2, [0, Math.PI / 2, 0], [-1, 1, zc]);        // left, facing +x
  wall('right', 0.85, L, 2, [0, -Math.PI / 2, 0], [1, 1, zc]);       // right, facing -x
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2, 2, L)), new THREE.LineBasicMaterial({ color: color('--color-ink'), transparent: true, opacity: 0.3 }));
  edges.position.set(0, 1, zc);
  v.scene.add(edges);
  for (const b of BALLS) {
    const mat = b.mat === 'mirror'
      ? new THREE.MeshPhongMaterial({ color: new THREE.Color().setRGB(0.55, 0.58, 0.62), specular: new THREE.Color().setRGB(1, 1, 1), shininess: 90 })
      : new THREE.MeshLambertMaterial({ color: flat(alb.ball, 1) });
    const m = new THREE.Mesh(new THREE.SphereGeometry(b.r, 40, 24), mat);
    m.position.set(...b.c);
    v.scene.add(m);
  }
  const light = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1, 0.97, 0.85), side: THREE.DoubleSide }));
  light.rotation.x = Math.PI / 2; light.position.set(0, 1.995, 0);
  v.scene.add(light);

  // the camera: an eye, and a frustum out to the box's open front
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: color('--color-ink') }));
  eye.position.set(...CAM.o);
  v.scene.add(eye);
  {
    const o = CAM.o, pts = [], plane = 0.6;
    const at = (u, w, dist) => { const d = camRay(u, w); const t = dist / -d[2]; return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]; };
    const cs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    cs.forEach(([u, w], i) => {
      const [u2, w2] = cs[(i + 1) % 4];
      pts.push(...o, ...at(u, w, plane));
      pts.push(...at(u, w, plane), ...at(u2, w2, plane));
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    v.scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: color('--color-ink'), transparent: true, opacity: 0.4 })));
  }

  const CAP = 1200, sets = {};
  for (const [k, s] of Object.entries(KINDS)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CAP * 6), 3));
    g.setDrawRange(0, 0);
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: color(s.token), transparent: true, opacity: s.opacity, depthTest: false }));
    l.frustumCulled = false; l.renderOrder = 2;
    v.scene.add(l);
    sets[k] = g;
  }
  const dotGeo = new THREE.BufferGeometry();
  dotGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CAP * 3), 3));
  const dots = new THREE.Points(dotGeo, new THREE.PointsMaterial({ color: color('--color-accent'), size: 0.09, sizeAttenuation: true, depthTest: false }));
  dots.frustumCulled = false; dots.renderOrder = 3;
  v.scene.add(dots);

  return {
    v,
    setLight(half) { light.scale.set(2 * half, 2 * half, 1); v.invalidate(); },
    /** segs: [{ kind, a, b }]; the end of every eye, mirror and bounce segment gets a dot (a hit). */
    setSegments(segs) {
      const n = {};
      for (const k in sets) n[k] = 0;
      let nd = 0;
      for (const s of segs) {
        const g = sets[s.kind];
        if (!g || n[s.kind] >= CAP) continue;
        g.attributes.position.array.set(s.a, n[s.kind] * 6); g.attributes.position.array.set(s.b, n[s.kind] * 6 + 3);
        n[s.kind]++;
        if ((s.kind === 'eye' || s.kind === 'mirror' || s.kind === 'bounce') && nd < CAP && s.hit !== false) dotGeo.attributes.position.array.set(s.b, 3 * nd++);
      }
      for (const k in sets) { sets[k].setDrawRange(0, n[k] * 2); sets[k].attributes.position.needsUpdate = true; }
      dotGeo.setDrawRange(0, nd); dotGeo.attributes.position.needsUpdate = true;
      v.invalidate();
    },
  };
}

// ---------------------------------------------------------------- 3d-ray-cast
demo('3d-ray-cast', ({ root, views, controls, readouts }) => {
  const alb = albedo(), sc = makeScene(alb), N = RES * RES;
  const hits = [], cols = [];
  for (let i = 0; i < N; i++) { const r = firstHit(sc, CAM.o, pixelRay(i % RES, Math.floor(i / RES))); hits.push(r.h); cols.push(r.c); }
  let done = N, pick = Math.floor(RES * 0.72) * RES + Math.floor(RES * 0.3), timer = 0;

  const box = boxView(views[0], alb, 'The box, the camera and the rays; drag to orbit');
  box.setLight(sc.half);
  const img = view2D(views[1], (ctx, w, h) => {
    const f = frame(w, h);
    paintImage(ctx, f, (i) => (i < done ? cols[i] || null : null));
    markPixel(ctx, f, pick % RES, Math.floor(pick / RES));
  }, { label: 'The image, one ray per pixel; click a pixel' });
  pickable(img, () => 0, (x, y) => { stop(); pick = y * RES + x; update(); });

  const sRays = stat(readouts, { label: 'Rays cast' });
  const sTests = stat(readouts, { label: 'Ray-object tests', hot: true });
  const sHit = stat(readouts, { label: 'Picked ray hits' });
  const sT = stat(readouts, { label: 'Distance to hit' });

  function update() {
    const segs = [];
    // this row's rays so far, faint: the sweep the loop makes
    const row = Math.floor(Math.max(0, done - 1) / RES);
    for (let x = 0; x < RES && done < N && done > 0; x += 8) {
      const i = row * RES + x;
      if (i >= done || !hits[i]) continue;
      segs.push({ kind: 'fan', a: CAM.o, b: hits[i].p });
    }
    const h = hits[pick];
    if (h) segs.push({ kind: 'eye', a: CAM.o, b: h.p });
    box.setSegments(segs);
    sRays.set(fmtInt(done));
    sTests.set(fmtInt(done * OBJECTS));
    sHit.set(h ? LABEL[h.obj] : 'Nothing');
    sT.set(h ? fmt(h.t, 2) : '–');
    img.redraw();
  }
  const stop = () => { clearInterval(timer); timer = 0; play.textContent = 'Play all'; };
  const rays = slider(controls, { label: 'Rays cast', min: 0, max: N, step: 2 * RES, value: done, format: (x) => fmtInt(x), onInput: (x) => { stop(); done = x; if (done) pick = done - 1; update(); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    done = 0;
    timer = setInterval(() => {
      if (!root.offsetParent || done >= N) { stop(); return; }
      done = Math.min(N, done + 2 * RES);
      pick = done - RES / 2;
      rays.value = done;
      update();
    }, 70);
  } });
  update();
});

// ---------------------------------------------------------------- 3d-ray-trace
demo('3d-ray-trace', ({ views, controls, readouts }) => {
  const alb = albedo(), sc = makeScene(alb);
  let depth = 2, shadows = true, px = 40, py = 88, ms = 0, out = null;
  const box = boxView(views[0], alb, 'Rays from the picked pixel; drag to orbit');
  box.setLight(sc.half);
  const img = view2D(views[1], (ctx, w, h) => {
    const f = frame(w, h);
    paintImage(ctx, f, (i) => (out.img[4 * i + 3] ? null : [out.img[4 * i], out.img[4 * i + 1], out.img[4 * i + 2]]));
    markPixel(ctx, f, px, py);
  }, { label: 'Ray traced; click a pixel' });
  pickable(img, () => 0, (x, y) => { px = x; py = y; update(false); });

  const sPix = stat(readouts, { label: 'Rays for this pixel', hot: true });
  const sAll = stat(readouts, { label: 'Rays for the image' });
  const sTime = stat(readouts, { label: 'Render time' });
  const sHit = stat(readouts, { label: 'Picked ray hits' });

  function update(image = true) {
    const opts = { depth, shadows };
    if (image) { const t0 = performance.now(); out = renderWhitted(sc, opts); ms = performance.now() - t0; }
    const rec = [], count = { rays: 0 };
    whitted(sc, CAM.o, pixelRay(px, py), opts, rec, count);
    box.setSegments(rec);
    const h = intersect(sc, CAM.o, pixelRay(px, py));
    sPix.set(fmtInt(count.rays));
    sAll.set(fmtInt(out.rays));
    sTime.set(fmt(ms, 1), ' ms');
    sHit.set(h ? LABEL[h.obj] : 'Nothing');
    img.redraw();
  }
  checkbox(controls, { label: 'Shadow rays', checked: shadows, onChange: (on) => { shadows = on; update(); } });
  slider(controls, { label: 'Mirror bounces', min: 0, max: 4, step: 1, value: depth, format: (x) => fmt(x, 0), onInput: (x) => { depth = x; update(); } });
  update();
});

// ---------------------------------------------------------------- noise plot under a progressive image
function noisePlot(ctx, w, h, top, acc) {
  const hist = acc.history.filter(([, e]) => Number.isFinite(e));
  const n = Math.max(16, acc.spp), anchor = hist.find(([k]) => k >= 8) || hist[hist.length - 1];   // early spreads are themselves noisy
  const e0 = Math.max(hist.length ? hist[0][1] : 0.5, anchor ? anchor[1] * Math.sqrt(anchor[0] / 2) : 0), y1 = Math.max(0.05, e0 * 1.1) * 100;
  ctx.save();
  ctx.translate(0, top);
  const p = plot(ctx, w, h - top, { x: [0, n], y: [0, y1], xLabel: 'samples per pixel', xTicks: 4, yTicks: 2, xFormat: (v) => fmt(v, 0), yFormat: (v) => `${fmt(v, 0)}%`, pad: { l: 44, r: 16, t: 18, b: 34 } });
  if (hist.length) {
    const [n0, a0] = anchor, ref = [];
    for (let k = 0; k <= 60; k++) { const s = 2 + ((n - 2) * k) / 60; ref.push([s, a0 * 100 * Math.sqrt(n0 / s)]); }
    p.line(ref, { color: css('--color-muted'), width: 1.5, dash: [4, 4] });
    p.line(hist.map(([s, e]) => [s, e * 100]), { color: css('--color-accent'), width: 2 });
    p.text('noise', 0, y1, { color: css('--color-accent'), baseline: 'bottom', dx: 4, dy: -2 });
    p.text('1/√N', n, y1, { color: css('--color-muted'), align: 'right', baseline: 'bottom', dy: -2 });
  }
  ctx.restore();
}
const MAX_SPP = 1024;
const meanOf = (acc) => (i) => acc.mean(i);

// ---------------------------------------------------------------- 3d-path
demo('3d-path', ({ root, views, controls, readouts }) => {
  const alb = albedo(), sc = makeScene(alb), rng = mulberry32(5);
  let bounces = 3, px = 88, py = 100, acc = null, running = false, paths = [];
  const box = boxView(views[0], alb, 'Random paths from the picked pixel; drag to orbit');
  box.setLight(sc.half);
  const below = (h) => Math.max(110, Math.min(170, h * 0.3));
  const img = view2D(views[1], (ctx, w, h) => {
    const f = frame(w, h, below(h));
    paintImage(ctx, f, meanOf(acc));
    markPixel(ctx, f, px, py);
    noisePlot(ctx, w, h, f.py, acc);
  }, { label: 'Path traced, averaged so far; click a pixel' });
  pickable(img, below, (x, y) => { px = x; py = y; paths = []; tracePaths(6); show(); });

  const sSpp = stat(readouts, { label: 'Samples per pixel' });
  const sRays = stat(readouts, { label: 'Rays per path' });
  const sNoise = stat(readouts, { label: 'Noise', hot: true });

  const KEEP = 6;
  function tracePaths(k) {
    for (let j = 0; j < k; j++) {
      const rec = [];
      pathSample(sc, CAM.o, camRay((px + rng()) / RES, (py + rng()) / RES), bounces, rng, rec);
      paths.push(rec);
    }
    paths = paths.slice(-KEEP);
    box.setSegments(paths.flat());
  }
  function show() {
    sSpp.set(fmtInt(acc.spp));
    sRays.set(fmt(acc.rays / acc.samples, 1));
    const e = acc.noise();
    sNoise.set(Number.isFinite(e) ? fmt(e * 100, 1) : '–', ' %');
    img.redraw();
  }
  function reset() {
    acc = accumulator(sc, bounces);
    for (let k = 0; k < 4; k++) acc.pass(rng);   // a few passes, so the noise curve has a start
    paths = []; tracePaths(KEEP);
    show();
  }
  const stop = () => { running = false; go.textContent = 'Render'; box.v.animate(false); };
  let tick = 0;
  box.v.onFrame(() => {
    if (!running) return;
    if (!root.offsetParent || acc.spp >= MAX_SPP) { stop(); return; }
    acc.add(rng, 14);
    if (++tick % 8 === 0) tracePaths(1);
    show();
  });
  const go = button(controls, { label: 'Render', primary: true, onClick: () => {
    if (running) { stop(); return; }
    if (acc.spp >= MAX_SPP) reset();
    running = true; go.textContent = 'Pause';
    box.v.animate(true, { force: true });   // the button asks for motion, so it plays even with reduced motion set
  } });
  slider(controls, { label: 'Bounces', min: 0, max: 5, step: 1, value: bounces, format: (x) => (x ? fmt(x, 0) : '0 (direct only)'), onInput: (x) => { bounces = x; reset(); } });
  reset();
});

// ---------------------------------------------------------------- 3d-compare
demo('3d-compare', ({ root, views, controls, readouts }) => {
  const alb = albedo(), rng = mulberry32(9), BOUNCES = 4, OPTS = { depth: 3, shadows: true };
  let sc = makeScene(alb, 0.22), ray = null, acc = null, running = false, raf = 0, ms = 0;
  const left = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h, 0, ICON_H);
    drawIcon(ctx, f.x, 34, f.side, ICON_H - 8, 'ray');
    paintImage(ctx, f, (i) => (ray.img[4 * i + 3] ? null : [ray.img[4 * i], ray.img[4 * i + 1], ray.img[4 * i + 2]]));
  }, { label: 'Ray traced: one shadow ray, flat ambient' });
  const right = view2D(views[1], (ctx, w, h) => {
    const f = frame(w, h, 0, ICON_H);
    drawIcon(ctx, f.x, 34, f.side, ICON_H - 8, 'path');
    paintImage(ctx, f, meanOf(acc));
  }, { label: 'Path traced: random bounces, averaged' });

  const sRay = stat(readouts, { label: 'Ray trace: rays per pixel' });
  const sTime = stat(readouts, { label: 'Ray trace: time' });
  const sSpp = stat(readouts, { label: 'Path trace: samples per pixel' });
  const sPath = stat(readouts, { label: 'Path trace: rays per pixel', hot: true });

  function show() {
    sRay.set(fmt(ray.rays / (RES * RES), 1));
    sTime.set(fmt(ms, 1), ' ms');
    sSpp.set(fmtInt(acc.spp));
    sPath.set(fmtInt(acc.rays / (RES * RES)));
    left.redraw(); right.redraw();
  }
  // the slide's claim (soft shadows, colour bleed) must already show before Render: a short warm-up runs on its own
  const WARM = 32;
  let warm = 0;
  function reset(half, passes = 4) {
    sc = makeScene(alb, half);
    const t0 = performance.now(); ray = renderWhitted(sc, OPTS); ms = performance.now() - t0;
    acc = accumulator(sc, BOUNCES);
    for (let k = 0; k < passes; k++) acc.pass(rng);
    show();
    if (!running && acc.spp < WARM) { cancelAnimationFrame(warm); warm = requestAnimationFrame(warmUp); }
  }
  const warmUp = () => {
    if (running || acc.spp >= WARM || !root.offsetParent) return;
    acc.add(rng, 14);
    show();
    warm = requestAnimationFrame(warmUp);
  };
  const stop = () => { running = false; cancelAnimationFrame(raf); go.textContent = 'Render'; };
  const loop = () => {
    if (!running) return;
    if (!root.offsetParent || acc.spp >= MAX_SPP) { stop(); return; }
    acc.add(rng, 14);
    show();
    raf = requestAnimationFrame(loop);
  };
  const go = button(controls, { label: 'Render', primary: true, onClick: () => {
    if (running) { stop(); return; }
    if (acc.spp >= MAX_SPP) reset(sc.half);
    running = true; go.textContent = 'Pause';
    raf = requestAnimationFrame(loop);
  } });
  slider(controls, { label: 'Light size', min: 0.04, max: 0.6, step: 0.02, value: 0.22, format: (x) => fmt(SIDE(x), 2), onInput: (x) => { reset(x, 1); } });   // 1 pass while dragging (4 took ~100 ms a step); the warm-up adds the rest
  reset(0.22, 4);   // at mount: a usable picture at once, the warm-up adds the rest
});
