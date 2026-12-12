// Scene "code-walk": the code on the left runs in the 3D view on the right.
// The "Step" slider picks a step; Play runs through all of them. Each step lights its lines of the listing and
// shows its caption (the .walk__cap blocks written in src/content/30_part3.py: data-lines says which lines).
// Everything is derived from the step number alone, so any slider position is a complete state.
import { demo, view3D, slider, button, fmt, demoMesh, wireframe, surfaceMaterial, THREE } from '../core.js';

demo('code-walk', ({ root, views, controls }) => {
  const view = view3D(views[0], { camera: [2.2, 1.4, 3], label: 'What the highlighted lines do' });
  const plain = surfaceMaterial({ token: '--color-muted' }), hot = surfaceMaterial({ token: '--heat-4' });
  const knot = new THREE.Mesh(demoMesh('knot'), plain);
  const wire = wireframe(knot.geometry, '--color-ink', 0.6);
  knot.add(wire);
  view.scene.add(knot);
  let spin = false;
  view.onFrame((dt) => { if (spin) knot.rotation.y += dt; });

  const caps = [...root.querySelectorAll('.walk__cap')], lines = [...root.querySelectorAll('.code__line')];
  const LAST = caps.length, PACE = 1600;   // ms per step while playing

  function run(step) {
    caps.forEach((c, i) => { c.hidden = i !== step - 1; });
    const lit = caps[step - 1].dataset.lines.split(',').map(Number);
    lines.forEach((l, i) => l.classList.toggle('is-hot', lit.includes(i + 1)));
    knot.material = step >= 2 ? hot : plain;   // line 3 of the listing
    wire.visible = step >= 3;                  // line 4
    spin = step >= 4;                          // line 5
    if (!spin) knot.rotation.y = 0;
    view.animate(spin);
  }

  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (step) => { pick.value = step; run(step); };
  const pick = slider(controls, { label: 'Step', min: 1, max: LAST, step: 1, value: 1, format: (x) => `${fmt(x, 0)} of ${LAST}`, onInput: (x) => { stop(); run(x); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(1);
    const tick = () => { if (pick.value >= LAST) { stop(); return; } go(pick.value + 1); timer = setTimeout(tick, PACE); };
    timer = setTimeout(tick, PACE);
  } });
  run(1);
});
