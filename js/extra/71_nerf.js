// Scene "3d-nerf": a toy radiance field. A few soft blobs (an analytic density + colour at every point) stand in
// for the trained network. Left: the volume, the camera with its frustum, a few rays and the samples on one ray.
// Right: the image made by real volume rendering (ray marching with transmittance) from that camera, and below
// it the density and the transmittance along the highlighted ray. Click a pixel to pick the ray.
import { demo, view3D, view2D, plot, slider, button, stat, css, rgb, color, heatRgb, heatCss, fmt, fmtInt, mulberry32, pointsObject, THREE } from '../core.js';

// --- pure: field, camera and ray marcher (no DOM, no three.js) ---
const RES = 56;                      // the image is RES x RES rays
const DIST = 2.6, HEIGHT = 0.9;      // camera orbit radius and height
const NEAR = 1.5, FAR = 3.9;         // sampled stretch of every ray
const TAN = Math.tan((38 * Math.PI) / 360);   // half of a 38 degree field of view
// blobs: centre, radius, peak density, tone on the heat ramp (resolved to rgb when the scene mounts)
const BLOBS = [
  { c: [-0.42, -0.12, 0.1], r: 0.36, a: 7, tone: 0.2, rgb: [0, 0, 0] },
  { c: [0.4, 0.1, -0.2], r: 0.3, a: 7, tone: 0.95, rgb: [0, 0, 0] },
  { c: [0.02, 0.42, 0.32], r: 0.22, a: 6, tone: 0.6, rgb: [0, 0, 0] },
];
const PEAK = Math.max(...BLOBS.map((b) => b.a));
const CUT = 0.3;
/** Density and colour at a point: out = [sigma, r, g, b]. */
function field(x, y, z, out) {
  let s = 0, r = 0, g = 0, b = 0;
  for (const blob of BLOBS) {
    const dx = x - blob.c[0], dy = y - blob.c[1], dz = z - blob.c[2];
    // a Gaussian bump with its tail cut off, so each blob has an edge and empty space stays empty
    const w = blob.a * Math.max(0, Math.exp(-(dx * dx + dy * dy + dz * dz) / (2 * blob.r * blob.r)) - CUT) / (1 - CUT);
    s += w; r += w * blob.rgb[0]; g += w * blob.rgb[1]; b += w * blob.rgb[2];
  }
  out[0] = s;
  if (s > 1e-9) { out[1] = r / s; out[2] = g / s; out[3] = b / s; } else { out[1] = out[2] = out[3] = 0; }
  return out;
}
/** Camera on a circle around the origin, looking at it: origin o, forward f, right r, up u. */
function cameraAt(angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  const o = [DIST * Math.sin(a), HEIGHT, DIST * Math.cos(a)];
  const n = Math.hypot(...o), f = o.map((x) => -x / n);
  let r = [-f[2], 0, f[0]];                                   // f x world up
  const rn = Math.hypot(...r); r = r.map((x) => x / rn);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];   // r x f
  return { o, f, r, u };
}
/** Unit direction of the ray through image point (u, v), both 0..1, v down. Every drawing uses this one. */
function rayDir(cam, u, v, d = [0, 0, 0]) {
  const a = (2 * u - 1) * TAN, b = (1 - 2 * v) * TAN;
  for (let k = 0; k < 3; k++) d[k] = cam.f[k] + a * cam.r[k] + b * cam.u[k];
  const n = Math.hypot(d[0], d[1], d[2]);
  d[0] /= n; d[1] /= n; d[2] /= n;
  return d;
}
/** Fixed pseudo-random offset per pixel, so few samples look noisy but the picture does not flicker. */
const jitter = (px, py) => { const s = Math.sin(px * 12.9898 + py * 78.233) * 43758.5453; return s - Math.floor(s); };
const F = [0, 0, 0, 0];
/**
 * Volume rendering of one ray with n samples: out = [r, g, b, T] where rgb is the light collected and T the
 * transmittance left for the background. trace, if given, collects [t, sigma, T before the sample] per sample.
 */
function march(cam, d, n, j, out, trace) {
  const step = (FAR - NEAR) / n;
  let T = 1, r = 0, g = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const t = NEAR + (i + j) * step;
    field(cam.o[0] + d[0] * t, cam.o[1] + d[1] * t, cam.o[2] + d[2] * t, F);
    if (trace) trace.push([t, F[0], T]);
    const alpha = 1 - Math.exp(-F[0] * step), w = T * alpha;
    r += w * F[1]; g += w * F[2]; b += w * F[3];
    T *= 1 - alpha;
  }
  out[0] = r; out[1] = g; out[2] = b; out[3] = T;
  return out;
}
/** Render the whole image into img (RES*RES*4 floats: r, g, b, T). */
function render(cam, n, img) {
  const d = [0, 0, 0], px = [0, 0, 0, 0];
  for (let y = 0; y < RES; y++) for (let x = 0; x < RES; x++) {
    rayDir(cam, (x + 0.5) / RES, (y + 0.5) / RES, d);
    march(cam, d, n, jitter(x, y), px);
    img.set(px, (y * RES + x) * 4);
  }
  return img;
}
// --- end pure ---

demo('3d-nerf', ({ views, controls, readouts }) => {
  for (const b of BLOBS) b.rgb = heatRgb(b.tone);
  let angle = 30, samples = 24, pickX = RES >> 1, pickY = RES >> 1, orbiting = false;
  let cam = cameraAt(angle), trace = [], truth = [], left = 1, ms = 0;
  const img = new Float32Array(RES * RES * 4);

  // left: the volume as a point cloud drawn from the density, plus camera, frustum, rays and samples
  const v = view3D(views[0], { camera: [4.6, 3.4, 5.6], fov: 36, light: false, label: 'Toy field, camera and rays; drag to orbit' });
  {
    const rnd = mulberry32(3), N = 3500, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), f = [0, 0, 0, 0];
    for (let i = 0; i < N;) {
      const x = rnd() * 2.4 - 1.2, y = rnd() * 2.4 - 1.2, z = rnd() * 2.4 - 1.2;
      field(x, y, z, f);
      if (rnd() * PEAK > f[0]) continue;   // keep a point with probability proportional to the density
      pos.set([x, y, z], i * 3); col.set([f[1], f[2], f[3]], i * 3); i++;
    }
    v.scene.add(pointsObject(pos, col, { size: 0.035, opacity: 0.75 }));
  }
  const lines = (count, token, opacity) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: color(token), transparent: opacity < 1, opacity }));
    l.frustumCulled = false;
    v.scene.add(l);
    return g.attributes.position;
  };
  const GRID = [1 / 6, 1 / 2, 5 / 6], PLANE = 0.75;   // a 3 x 3 fan of rays; the image plane is drawn this far out
  const frustum = lines(12, '--color-ink', 0.55), fan = lines(GRID.length ** 2, '--color-muted', 0.6), hot = lines(1, '--color-accent', 1);
  const MAXS = 64;
  const dotsGeo = new THREE.BufferGeometry();
  dotsGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXS * 3), 3));
  const dots = new THREE.Points(dotsGeo, new THREE.PointsMaterial({ color: color('--color-accent'), size: 0.07, sizeAttenuation: true }));
  dots.frustumCulled = false;
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: color('--color-ink') }));
  v.scene.add(dots, eye);

  function drawRig() {
    const d = [0, 0, 0], o = cam.o;
    const at = (u, w, t) => { rayDir(cam, u, w, d); return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]; };
    const seg = (attr, i, a, b) => { attr.array.set(a, i * 6); attr.array.set(b, i * 6 + 3); };
    const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
    corners.forEach(([u, w], i) => {
      const [u2, w2] = corners[(i + 1) % 4];
      seg(frustum, i, o, at(u, w, FAR));
      seg(frustum, 4 + i, at(u, w, PLANE), at(u2, w2, PLANE));
      seg(frustum, 8 + i, at(u, w, FAR), at(u2, w2, FAR));
    });
    GRID.forEach((w, j) => GRID.forEach((u, i) => seg(fan, j * GRID.length + i, o, at(u, w, FAR))));
    const pu = (pickX + 0.5) / RES, pv = (pickY + 0.5) / RES;
    seg(hot, 0, o, at(pu, pv, FAR));
    trace.forEach(([t], i) => dotsGeo.attributes.position.array.set(at(pu, pv, t), i * 3));
    dotsGeo.setDrawRange(0, trace.length);
    for (const a of [frustum, fan, hot, dotsGeo.attributes.position]) a.needsUpdate = true;
    eye.position.set(...o);
  }

  // right: the rendered image on top, density and transmittance along the picked ray below
  const frame = (w, h) => {
    const top = 36, ph = Math.max(96, Math.min(170, h * 0.3));
    const side = Math.max(40, Math.min(w - 32, h - top - ph - 8));
    return { x: (w - side) / 2, y: top, side, py: top + side + 8 };
  };
  const chart = view2D(views[1], (ctx, w, h) => {
    const f = frame(w, h), c = f.side / RES, bg = rgb('--color-paper');
    for (let y = 0; y < RES; y++) for (let x = 0; x < RES; x++) {
      const i = (y * RES + x) * 4, T = img[i + 3];   // what the ray collected, over the page colour
      const ch = (k) => Math.round(255 * Math.min(1, img[i + k] + T * bg[k]));
      ctx.fillStyle = `rgb(${ch(0)},${ch(1)},${ch(2)})`;
      ctx.fillRect(f.x + x * c, f.y + y * c, c + 0.5, c + 0.5);   // slight overlap hides seams
    }
    ctx.lineWidth = 1; ctx.strokeStyle = css('--color-ink', 0.3); ctx.strokeRect(f.x, f.y, f.side, f.side);
    const bx = f.x + pickX * c, by = f.y + pickY * c, m = Math.max(c, 6);
    ctx.lineWidth = 4; ctx.strokeStyle = css('--color-paper'); ctx.strokeRect(bx - (m - c) / 2, by - (m - c) / 2, m, m);
    ctx.lineWidth = 2; ctx.strokeStyle = css('--color-accent'); ctx.strokeRect(bx - (m - c) / 2, by - (m - c) / 2, m, m);

    ctx.save();
    ctx.translate(0, f.py);
    const p = plot(ctx, w, h - f.py, { x: [NEAR, FAR], y: [0, 1.2], xLabel: 'distance along the ray', xTicks: 4, yTicks: 2, pad: { l: 36, r: 16, t: 18, b: 34 } });
    p.area(truth, { color: css('--color-muted', 0.25) });
    p.line(truth, { color: css('--color-muted'), width: 1.5 });
    const stepped = [];   // transmittance holds between samples
    trace.forEach(([t, , T], i) => { if (i) stepped.push([t, trace[i - 1][2]]); stepped.push([t, T]); });
    stepped.push([FAR, trace[trace.length - 1][2]], [FAR, left]);
    p.line(stepped, { color: css('--color-ink'), width: 2 });
    p.dots(trace.map(([t, s]) => [t, s / PEAK]), { color: css('--color-accent'), r: samples > 32 ? 2 : 3, ring: false });
    p.text('density', NEAR, 1.2, { color: css('--color-muted'), baseline: 'bottom', dx: 4, dy: -2 });
    p.text('light still passing', FAR, 1.2, { color: css('--color-ink'), align: 'right', baseline: 'bottom', dy: -2 });
    ctx.restore();
  }, { label: 'Rendered by marching every ray; click a pixel' });
  chart.onPointer(({ x, y, type, down }) => {
    if (type !== 'down' && !(type === 'move' && down)) return;
    const { width, height } = chart.size(), f = frame(width, height);
    const ix = Math.floor(((x - f.x) / f.side) * RES), iy = Math.floor(((y - f.y) / f.side) * RES);
    if (ix < 0 || iy < 0 || ix >= RES || iy >= RES || (ix === pickX && iy === pickY)) return;
    if (orbiting) stop();   // hold the camera still while a ray is being picked
    pickX = ix; pickY = iy;
    update(false);
  });

  const sRays = stat(readouts, { label: 'Rays' });
  const sSamples = stat(readouts, { label: 'Samples per ray' });
  const sEvals = stat(readouts, { label: 'Field evaluations', hot: true });
  const sTime = stat(readouts, { label: 'Render time' });
  const sLeft = stat(readouts, { label: 'Light passing this ray' });

  function update(image = true) {
    cam = cameraAt(angle);
    if (image) { const t0 = performance.now(); render(cam, samples, img); ms = performance.now() - t0; }
    const d = rayDir(cam, (pickX + 0.5) / RES, (pickY + 0.5) / RES), out = [0, 0, 0, 0], f = [0, 0, 0, 0];
    trace = [];
    left = march(cam, d, samples, jitter(pickX, pickY), out, trace)[3];
    truth = Array.from({ length: 121 }, (_, i) => {   // the field itself along the ray, finely sampled
      const t = NEAR + ((FAR - NEAR) * i) / 120;
      return [t, field(cam.o[0] + d[0] * t, cam.o[1] + d[1] * t, cam.o[2] + d[2] * t, f)[0] / PEAK];
    });
    drawRig();
    sRays.set(fmtInt(RES * RES));
    sSamples.set(fmtInt(samples));
    sEvals.set(fmtInt(RES * RES * samples));
    sTime.set(fmt(ms, 1), ' ms');
    sLeft.set(fmt(left * 100, 0), ' %');
    chart.redraw();
    v.invalidate();
  }

  const stop = () => { orbiting = false; play.textContent = 'Orbit'; v.animate(false); };
  v.onFrame((dt) => {
    if (!orbiting) return;
    angle = (angle + dt * 36) % 360;
    turn.value = Math.round(angle);
    update();
  });
  const turn = slider(controls, { label: 'Camera angle', min: 0, max: 360, step: 2, value: angle, format: (x) => `${fmt(x, 0)}°`, onInput: (x) => { if (orbiting) stop(); angle = x; update(); } });
  slider(controls, { label: 'Samples per ray', min: 2, max: MAXS, step: 1, value: samples, format: (x) => fmt(x, 0), onInput: (x) => { samples = x; update(); } });
  const play = button(controls, { label: 'Orbit', primary: true, onClick: () => {
    if (orbiting) { stop(); return; }
    orbiting = true;
    play.textContent = 'Stop';
    v.animate(true, { force: true });   // the button asks for motion, so it plays even with reduced motion set
  } });
  update();
});
