// Scene "orbit": one 3D view the audience can drag, with a shape choice, a detail slider and a wireframe switch.
import { demo, view3D, segmented, slider, checkbox, stat, fmt, fmtInt, demoMesh, wireframe, surfaceMaterial, THREE } from '../core.js';

demo('orbit', ({ views, controls, readouts }) => {
  const v = view3D(views[0], { camera: [2.2, 1.4, 3], label: 'A live mesh; drag to orbit, scroll to zoom' });
  const sTris = stat(readouts, { label: 'Triangles', hot: true });
  const sVerts = stat(readouts, { label: 'Vertices' });
  let kind = 'knot', detail = 3, wired = false, mesh = null, wire = null;

  function rebuild() {
    if (mesh) { v.scene.remove(mesh); mesh.geometry.dispose(); wire.geometry.dispose(); mesh.material.dispose(); wire.material.dispose(); }
    const g = demoMesh(kind, detail);
    mesh = new THREE.Mesh(g, surfaceMaterial({ token: '--heat-4', flat: true }));
    wire = wireframe(g, '--color-ink', 0.6);
    wire.visible = wired;
    mesh.add(wire);
    v.scene.add(mesh);
    sTris.set(fmtInt(g.index.count / 3));
    sVerts.set(fmtInt(g.attributes.position.count));
    v.invalidate();
  }

  segmented(controls, { label: 'Shape', options: ['knot', 'torus', 'blob', 'figure'], value: kind, onChange: (k) => { kind = k; rebuild(); } });
  slider(controls, { label: 'Detail', min: 1, max: 5, step: 1, value: detail, format: (x) => fmt(x, 0), onInput: (x) => { detail = x; rebuild(); } });
  checkbox(controls, { label: 'Wireframe', checked: wired, onChange: (on) => { wired = on; wire.visible = on; v.invalidate(); } });
  rebuild();
});
