// Template "3d-twin" (templates/3d-twin/slide.py): one function f(x, y) shown twice. Left: the surface z = f(x, y), a
// plane displaced by f. Right: its heat map with contour lines. Dragging on the map moves a point drawn on the map and
// as a ball on the surface. Both views show the same f on one scale (0..1 over the sampled range): height and colour.
import { demo, view3D, view2D, segmented, checkbox, stat, css, rgb, color, heatRgb, heatCss, toLinear, fmt, wireframe, surfaceMaterial, THREE } from '../../js/core.js';

// the functions on the square [-2, 2] x [-2, 2]; swap in your own
const FUNCS = {
  Bowl: (x, y) => (x * x + y * y) / 2,
  Saddle: (x, y) => (x * x - y * y) / 2,
  'Two bumps': (x, y) => Math.exp(-((x - 0.8) ** 2 + (y - 0.6) ** 2)) + 0.8 * Math.exp(-1.5 * ((x + 0.9) ** 2 + (y + 0.7) ** 2)),
};
const R = 2, N = 60, LEVELS = 9, HEIGHT = 0.9;   // half-width of the square, grid cells per side, contour count, world height

// marching squares on an (N+1)^2 grid v: the level line as one path; X(i), Y(j) map (fractional) grid indexes to pixels
function contour(ctx, v, level, X, Y) {
  ctx.beginPath();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const at = (a, b) => v[(j + b) * (N + 1) + i + a] - level, a = at(0, 0), b = at(1, 0), c = at(1, 1), d = at(0, 1), cut = [];
    if ((a < 0) !== (b < 0)) cut.push([i + a / (a - b), j]);
    if ((b < 0) !== (c < 0)) cut.push([i + 1, j + b / (b - c)]);
    if ((d < 0) !== (c < 0)) cut.push([i + d / (d - c), j + 1]);
    if ((a < 0) !== (d < 0)) cut.push([i, j + a / (a - d)]);
    for (let k = 0; k + 1 < cut.length; k += 2) { ctx.moveTo(X(cut[k][0]), Y(cut[k][1])); ctx.lineTo(X(cut[k + 1][0]), Y(cut[k + 1][1])); }
  }
  ctx.stroke();
}

demo('tpl-3d-twin', ({ views, controls, readouts }) => {
  let f = FUNCS.Bowl, P = [0.9, 0.7], v, lo, hi, mesh = null, wire = null, wired = false;
  const t = (z) => (z - lo) / (hi - lo || 1);   // value -> 0..1 over the sampled range (a constant f stays finite)

  // sample f once per choice, for the range and the contour lines: grid node (i, j) is x = -R + 2R i / N, y = R - 2R j / N (row 0 at the top)
  function sample() {
    v = Float64Array.from({ length: (N + 1) ** 2 }, (_, k) => f(-R + (2 * R * (k % (N + 1))) / N, R - (2 * R * Math.floor(k / (N + 1))) / N));
    lo = Math.min(...v); hi = Math.max(...v);
  }

  /* ---- left: the surface; world X = x / R, world Z = -y / R, world Y = height ---- */
  const v3 = view3D(views[0], { camera: [2.7, 3.6, 2.9], target: [0, 0.25, 0], light: false, label: 'Surface z = f(x, y), coloured as the map' });
  const lum = (k) => rgb(k).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const LIGHT = color(lum('--color-paper') > lum('--color-ink') ? '--color-paper' : '--color-ink');   // the brighter one, either theme
  const sun = new THREE.DirectionalLight(LIGHT, 1.4); sun.position.set(2, 4, 3);
  v3.scene.add(new THREE.HemisphereLight(LIGHT, color('--color-muted'), 1.8), sun);
  const material = surfaceMaterial({ vertexColors: true });   // made once, shared by every rebuild; colour per vertex
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.06, 24, 16), new THREE.MeshBasicMaterial({ color: color('--color-error') }));
  v3.scene.add(ball);
  function rebuild() {
    if (mesh) { v3.scene.remove(mesh); mesh.geometry.dispose(); wire.geometry.dispose(); wire.material.dispose(); }
    const g = new THREE.PlaneGeometry(2, 2, N, N).rotateX(-Math.PI / 2), pos = g.attributes.position;
    const rgbs = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      const tk = t(f(R * pos.getX(k), -R * pos.getZ(k)));
      pos.setY(k, HEIGHT * tk); rgbs.set(heatRgb(tk), k * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(toLinear(rgbs), 3));   // three.js wants linear vertex colours
    g.computeVertexNormals();
    mesh = new THREE.Mesh(g, material);
    wire = wireframe(g, '--color-ink', 0.25); wire.visible = wired;
    mesh.add(wire); v3.scene.add(mesh);
  }

  /* ---- right: heat map + contour lines, in a square frame below the view label ---- */
  const frame = (w, h) => { const top = 40, side = Math.min(w - 32, h - top - 16); return { x: (w - side) / 2, y: top + (h - top - 16 - side) / 2, side }; };
  const map = view2D(views[1], (ctx, w, h) => {
    const fr = frame(w, h), c = fr.side / N;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {   // one rect per cell, coloured by its centre value
      ctx.fillStyle = heatCss(t(f(-R + (2 * R * (i + 0.5)) / N, R - (2 * R * (j + 0.5)) / N)));
      ctx.fillRect(fr.x + i * c, fr.y + j * c, c + 1, c + 1);   // overlap hides seams
    }
    ctx.strokeStyle = css('--color-ink', 0.45); ctx.lineWidth = 1;
    for (let l = 1; l <= LEVELS; l++) contour(ctx, v, lo + ((hi - lo) * l) / (LEVELS + 1), (i) => fr.x + i * c, (j) => fr.y + j * c);
    const px = fr.x + ((P[0] + R) / (2 * R)) * fr.side, py = fr.y + ((R - P[1]) / (2 * R)) * fr.side;
    ctx.beginPath(); ctx.arc(px, py, 7, 0, 2 * Math.PI);
    ctx.fillStyle = css('--color-error'); ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = css('--color-paper'); ctx.stroke();   // halo so the dot reads on any colour
  }, { label: 'Map of the same f; drag to move the point' });

  const sX = stat(readouts, { label: 'x' }), sY = stat(readouts, { label: 'y' }), sF = stat(readouts, { label: 'f(x, y)', hot: true });
  function update() {
    const z = f(P[0], P[1]);
    ball.position.set(P[0] / R, HEIGHT * t(z) + 0.03, -P[1] / R);   // lifted a little so it sits on the surface
    sX.set(fmt(P[0], 2)); sY.set(fmt(P[1], 2)); sF.set(fmt(z, 3));
    map.redraw(); v3.invalidate();   // 3D views render on demand: ask for a new frame after a change
  }
  map.onPointer(({ x, y, type, down }) => {
    if (type === 'leave' || type === 'up' || !down) return;   // only a click or a drag moves the point
    const { width, height } = map.size(), fr = frame(width, height), clamp = (q) => Math.max(-R, Math.min(R, q));
    P = [clamp(-R + ((x - fr.x) / fr.side) * 2 * R), clamp(R - ((y - fr.y) / fr.side) * 2 * R)];
    update();
  });
  map.canvas.style.touchAction = 'none';
  map.canvas.style.cursor = 'crosshair';

  segmented(controls, { label: 'Function', options: Object.keys(FUNCS), value: 'Bowl', onChange: (k) => { f = FUNCS[k]; sample(); rebuild(); update(); } });
  checkbox(controls, { label: 'Wireframe', checked: wired, onChange: (on) => { wired = on; wire.visible = on; v3.invalidate(); } });
  sample(); rebuild(); update();
});
