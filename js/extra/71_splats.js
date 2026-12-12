// Scene "3d-splats": a shape drawn as anisotropic 3D Gaussian splats (left) and a mock training run (right).
// Nothing is trained: the "fitted" splats come from splatsFromMesh, and "training" blends every splat from a
// random start to its fitted value. The whole state is a function of the Iteration slider, so any position is
// complete; Train plays the slider. The mock loss is the real mean squared distance (position + colour) to the fit.
import { demo, view3D, view2D, plot, slider, segmented, button, stat, css, heatCss, heatRgb, color, fmt, fmtInt, fmtBytes, mulberry32, gaussian, demoMesh, splatsFromMesh, splatsObject, pointsObject, THREE } from '../core.js';

demo('3d-splats', ({ views, controls, readouts }) => {
  const MAX = 6000, ITERS = 200, SECONDS = 6;   // splats built once; training length in slider steps and in play time
  const SPREAD = 0.6;                           // how staggered the splats are: each starts moving at its own time
  const OUTLINED = 500, SEG = 20;               // ellipse outlines are drawn for the first OUTLINED splats

  // fitted splats (the target) and a random start for each of them
  const fit = splatsFromMesh(demoMesh('knot', 4), MAX, 11);
  const rnd = mulberry32(5);
  const start = { positions: new Float32Array(MAX * 3), scales: new Float32Array(MAX * 3), quats: new Float32Array(MAX * 4), colors: new Float32Array(MAX * 3), opacities: new Float32Array(MAX) };
  const delay = new Float32Array(MAX), dist2 = new Float32Array(MAX);   // dist2: squared distance start -> fit, position + colour
  for (let i = 0; i < MAX; i++) {
    let q = [gaussian(rnd), gaussian(rnd), gaussian(rnd), gaussian(rnd)];
    const len = Math.hypot(...q) || 1;
    q = q.map((x) => x / len);
    // same hemisphere as the fitted rotation, so the straight blend takes the short way round
    const dot = q[0] * fit.quats[i * 4] + q[1] * fit.quats[i * 4 + 1] + q[2] * fit.quats[i * 4 + 2] + q[3] * fit.quats[i * 4 + 3];
    start.quats.set(dot < 0 ? q.map((x) => -x) : q, i * 4);
    const tone = heatRgb(rnd());
    let d2 = 0;
    for (let k = 0; k < 3; k++) {
      start.positions[i * 3 + k] = gaussian(rnd) * 0.7;
      start.scales[i * 3 + k] = 0.03 + 0.08 * rnd();
      start.colors[i * 3 + k] = tone[k];
      d2 += (start.positions[i * 3 + k] - fit.positions[i * 3 + k]) ** 2 + (start.colors[i * 3 + k] - fit.colors[i * 3 + k]) ** 2;
    }
    start.opacities[i] = 0.25 + 0.3 * rnd();
    delay[i] = rnd();
    dist2[i] = d2;
  }
  const FLOATS = (fit.positions.length + fit.scales.length + fit.quats.length + fit.colors.length + fit.opacities.length) / MAX;

  // the drawn state: blended in place from start to fit
  const data = { count: MAX, positions: new Float32Array(MAX * 3), scales: new Float32Array(MAX * 3), quats: new Float32Array(MAX * 4), colors: new Float32Array(MAX * 3), opacities: new Float32Array(MAX) };
  const smooth = (x) => x * x * (3 - 2 * x);
  const progress = (i, it) => smooth(Math.min(1, Math.max(0, (it / ITERS) * (1 + SPREAD) - delay[i] * SPREAD)));
  // linear blending makes the squared distance to the fit exactly (1 - t)^2 times the starting one
  function lossAt(it, n) {
    let sum = 0;
    for (let i = 0; i < n; i++) { const t = progress(i, it); sum += (1 - t) * (1 - t) * dist2[i]; }
    return sum / n;
  }

  let count = 3000, sizeScale = 1, mode = 'Splats', iter = ITERS, playing = false, curve = [];

  const v = view3D(views[0], { camera: [1.9, 1.2, 2.6], light: false, label: 'Gaussian splats on a knot; drag to orbit' });
  const splats = splatsObject(data);
  const centers = pointsObject(data.positions, null, { size: 0.016 });
  const ringPos = new Float32Array(OUTLINED * SEG * 2 * 3);
  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.BufferAttribute(ringPos, 3));
  const rings = new THREE.LineSegments(ringGeo, new THREE.LineBasicMaterial({ color: color('--color-ink'), transparent: true, opacity: 0.75 }));
  rings.frustumCulled = false; centers.frustumCulled = false;
  v.scene.add(splats.mesh, centers, rings);
  const COS = Array.from({ length: SEG + 1 }, (_, k) => Math.cos((k / SEG) * 2 * Math.PI)), SIN = COS.map((_, k) => Math.sin((k / SEG) * 2 * Math.PI));

  // write the state for the current iteration into `data`, and the outline ellipses if they are shown
  function apply() {
    const P = data.positions, S = data.scales, Q = data.quats, C = data.colors, O = data.opacities;
    const fade = mode === 'Outlines' ? 0.3 : 1;   // outlines sit over faint splats
    for (let i = 0; i < count; i++) {
      const t = progress(i, iter), s = 1 - t;
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k;
        P[j] = start.positions[j] * s + fit.positions[j] * t;
        S[j] = start.scales[j] * s + fit.scales[j] * t;
        C[j] = start.colors[j] * s + fit.colors[j] * t;
      }
      for (let k = 0; k < 4; k++) Q[i * 4 + k] = start.quats[i * 4 + k] * s + fit.quats[i * 4 + k] * t;
      O[i] = (start.opacities[i] * s + fit.opacities[i] * t) * fade;
    }
    splats.update();
    centers.geometry.attributes.position.needsUpdate = true;
    if (mode === 'Outlines') {
      const n = Math.min(count, OUTLINED), R = 2 * sizeScale;   // ellipse at two standard deviations
      let o = 0;
      for (let i = 0; i < n; i++) {
        let x = Q[i * 4], y = Q[i * 4 + 1], z = Q[i * 4 + 2], w = Q[i * 4 + 3];
        const len = Math.hypot(x, y, z, w) || 1;
        x /= len; y /= len; z /= len; w /= len;
        const sx = S[i * 3] * R, sy = S[i * 3 + 1] * R;
        // the splat's own x and y axes in world space, scaled
        const ax = (1 - 2 * (y * y + z * z)) * sx, ay = 2 * (x * y + w * z) * sx, az = 2 * (x * z - w * y) * sx;
        const bx = 2 * (x * y - w * z) * sy, by = (1 - 2 * (x * x + z * z)) * sy, bz = 2 * (y * z + w * x) * sy;
        const cx = P[i * 3], cy = P[i * 3 + 1], cz = P[i * 3 + 2];
        for (let k = 0; k < SEG; k++) {
          for (let e = 0; e < 2; e++) {
            const c = COS[k + e], s = SIN[k + e];
            ringPos[o++] = cx + ax * c + bx * s; ringPos[o++] = cy + ay * c + by * s; ringPos[o++] = cz + az * c + bz * s;
          }
        }
      }
      ringGeo.setDrawRange(0, n * SEG * 2);
      ringGeo.attributes.position.needsUpdate = true;
    }
  }

  const sCount = stat(readouts, { label: 'Splats' });
  const sLoss = stat(readouts, { label: 'Mock loss', hot: true });
  const sFloats = stat(readouts, { label: 'Floats per splat' });
  const sMem = stat(readouts, { label: 'Memory' });

  const chart = view2D(views[1], (ctx, w, h) => {
    if (!curve.length) return;
    const top = curve[0][1] * 1.08 || 1;
    const p = plot(ctx, w, h, { x: [0, ITERS], y: [0, top], xLabel: 'iteration', xTicks: 4, yTicks: 4, xFormat: (t) => fmt(t, 0), yFormat: (t) => fmt(t, 2), pad: { l: 44, r: 16, t: 40, b: 36 } });
    const done = curve.filter(([x]) => x <= iter);
    const now = [iter, lossAt(iter, count)];
    p.line(curve, { color: css('--color-muted'), width: 1.5, dash: [4, 4] });
    p.area([...done, now], { color: heatCss(0.7, 0.18) });
    p.line([...done, now], { color: heatCss(0.7), width: 2.5 });
    p.dots([now], { color: heatCss(0.7), r: 5 });
  }, { label: 'Mock loss: mean squared distance to the fit' });

  function refresh() {
    apply();
    sCount.set(fmtInt(count));
    sLoss.set(fmt(lossAt(iter, count), 3));
    sFloats.set(fmtInt(FLOATS));
    sMem.set(fmtBytes(count * FLOATS * Float32Array.BYTES_PER_ELEMENT));
    chart.redraw();
    v.invalidate();
  }
  function setCount() {
    splats.setCount(count);
    centers.geometry.setDrawRange(0, count);
    curve = Array.from({ length: ITERS + 1 }, (_, it) => [it, lossAt(it, count)]);
  }
  function setMode() {
    splats.mesh.visible = mode !== 'Centers';
    centers.visible = mode === 'Centers';
    rings.visible = mode === 'Outlines';
  }

  const stop = () => { playing = false; play.textContent = 'Train'; v.animate(false); };
  v.onFrame((dt) => {
    if (playing) {
      iter = Math.min(ITERS, iter + (dt * ITERS) / SECONDS);
      pick.value = Math.round(iter);
      if (iter >= ITERS) stop();
      refresh();
    }
    v.camera.updateMatrixWorld();   // sort against this frame's camera, not the last rendered one
    splats.sort(v.camera);          // also uploads the edited arrays
  });

  segmented(controls, { label: 'Show', options: ['Splats', 'Centers', 'Outlines'], value: mode, onChange: (m) => { mode = m; setMode(); refresh(); } });
  slider(controls, { label: 'Splats', min: 500, max: MAX, step: 500, value: count, format: fmtInt, onInput: (x) => { count = x; setCount(); refresh(); } });
  slider(controls, { label: 'Splat scale', min: 0.3, max: 2.5, step: 0.1, value: sizeScale, format: (x) => `${fmt(x, 1)}x`, onInput: (x) => { sizeScale = x; splats.setSizeScale(x); refresh(); } });
  const pick = slider(controls, { label: 'Iteration', min: 0, max: ITERS, step: 1, value: iter, format: (x) => `${fmt(x, 0)} of ${ITERS}`, onInput: (x) => { if (playing) stop(); iter = x; refresh(); } });
  const play = button(controls, { label: 'Train', primary: true, onClick: () => {
    if (playing) { stop(); return; }
    if (iter >= ITERS) { iter = 0; pick.value = 0; }
    playing = true;
    play.textContent = 'Stop';
    v.animate(true, { force: true });   // the button asks for motion, so it plays even with reduced motion set
  } });

  setCount();
  setMode();
  refresh();
});
