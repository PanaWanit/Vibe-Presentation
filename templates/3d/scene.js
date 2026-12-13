// Template "3d" (templates/3d/slide.py): one 3D view the audience can drag, with a shape choice, a detail slider
// and a wireframe switch. The readouts are counted from the geometry, so they follow every change.
import { demo, view3D, segmented, slider, checkbox, stat, fmtInt, demoMesh, wireframe, surfaceMaterial, THREE } from '../../js/core.js';

demo('tpl-3d', ({ views, controls, readouts }) => {
  const v = view3D(views[0], { camera: [2.2, 1.4, 3], label: 'A live mesh; scroll to zoom' });
  const sTris = stat(readouts, { label: 'Triangles', hot: true });
  const sVerts = stat(readouts, { label: 'Vertices' });
  const material = surfaceMaterial({ token: '--heat-4', flat: true });   // made once, shared by every rebuild
  let kind = 'knot', detail = 3, wired = false, mesh = null, wire = null;

  // replace the mesh: swap demoMesh(kind, detail) for your own BufferGeometry (indexed or not)
  function rebuild() {
    if (mesh) { v.scene.remove(mesh); mesh.geometry.dispose(); wire.geometry.dispose(); wire.material.dispose(); }
    const g = demoMesh(kind, detail);
    mesh = new THREE.Mesh(g, material);
    wire = wireframe(g, '--color-ink', 0.6);   // edges drawn as lines in a theme colour
    wire.visible = wired;
    mesh.add(wire);
    v.scene.add(mesh);
    sTris.set(fmtInt((g.index ?? g.attributes.position).count / 3));
    sVerts.set(fmtInt(g.attributes.position.count));
    v.invalidate();   // 3D views render on demand: ask for a new frame after a change
  }

  segmented(controls, { label: 'Shape', options: ['knot', 'torus', 'blob', 'figure'], value: kind, onChange: (k) => { kind = k; rebuild(); } });
  slider(controls, { label: 'Detail', min: 1, max: 5, step: 1, value: detail, format: fmtInt, onInput: (x) => { detail = x; rebuild(); } });
  checkbox(controls, { label: 'Wireframe', checked: wired, onChange: (on) => { wired = on; wire.visible = on; v.invalidate(); } });
  rebuild();
});
