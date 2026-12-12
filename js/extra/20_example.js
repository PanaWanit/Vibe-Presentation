// Example scene "x-example": a 3D view and a 2D plot, one slider, one segmented choice, two readouts.
// Copy this file to start a new scene. The demo id must match the scene(...) id in src/content.
import { demo, view3D, view2D, plot, slider, segmented, stat, css, heatCss, fmt, demoMesh, wireframe, surfaceMaterial, THREE } from '../core.js';

demo('x-example', ({ views, controls, readouts }) => {
  // view 0: a mesh you can orbit
  const v = view3D(views[0], { camera: [2.2, 1.4, 3], label: 'A sample mesh; drag to orbit' });
  let mesh = null, wire = null;
  function setShape(kind) {
    if (mesh) v.scene.remove(mesh, wire);
    const g = demoMesh(kind, 3);
    mesh = new THREE.Mesh(g, surfaceMaterial({ token: '--heat-3' }));
    wire = wireframe(g);
    v.scene.add(mesh, wire);
    v.invalidate();
  }

  // view 1: a signal and its quantized copy
  let levels = 8;
  const N = 200, signal = Array.from({ length: N }, (_, i) => Math.sin(i / 14) * 0.8 + Math.sin(i / 5) * 0.15);
  const quant = () => signal.map((y) => Math.round(((y + 1) / 2) * (levels - 1)) / (levels - 1) * 2 - 1);
  const sErr = stat(readouts, { label: 'Mean squared error', hot: true });
  const sBits = stat(readouts, { label: 'Bits per sample' });
  const chart = view2D(views[1], (ctx, w, h) => {
    const p = plot(ctx, w, h, { x: [0, N - 1], y: [-1.1, 1.1], xLabel: 'sample', xFormat: (t) => fmt(t, 0) });
    p.line(signal.map((y, i) => [i, y]), { color: css('--color-muted'), width: 1.5 });
    p.line(quant().map((y, i) => [i, y]), { color: heatCss(0.75), width: 2 });
  }, { label: 'Original signal (grey) and its quantized copy (bright)' });

  function update() {
    const q = quant();
    sErr.set(fmt(q.reduce((a, y, i) => a + (y - signal[i]) ** 2, 0) / N, 4));
    sBits.set(fmt(Math.log2(levels), 1));
    chart.redraw();
  }
  segmented(controls, { label: 'Shape', options: ['blob', 'torus', 'knot'], value: 'blob', onChange: setShape });
  slider(controls, { label: 'Levels', min: 2, max: 32, step: 1, value: levels, format: (x) => fmt(x, 0), onInput: (x) => { levels = x; update(); } });
  setShape('blob');
  update();
});
