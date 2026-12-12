from api import *

divider('p1', '1', 'Code visualization', 'Code and its effect, side by side',
        'Light the line that runs',
        'Watch the algorithm work',
        'Play it, pause it, scrub it',
        where='Part 1: code visualization', nav='Code')

subsection('Walk')

# code on the left, its effect on the right. One slide, no key-press steps: the "Step" slider in the panel picks
# a step and "Play all" runs through them (js/extra/30_code.js lights the lines and shows the matching caption).
SRC = '''const knot = new Mesh(demoMesh('knot'), grey);
scene.add(knot);
knot.material = surfaceMaterial({ token: '--heat-4' });
knot.add(wireframe(knot.geometry));
view.onFrame((dt) => { knot.rotation.y += dt; });'''

WALK = [  # (lines to light, heading, words) per slider step
    ([1, 2], 'Make a shape', 'Two lines put a mesh on screen.'),
    ([3], 'Colour it', 'One line swaps the material.'),
    ([4], 'Show the triangles', 'A wireframe rides on the mesh.'),
    ([5], 'Spin it', 'A frame callback <b>animates</b> it.'),
]
caps = ''.join(f'<div class="walk__cap" data-lines="{",".join(map(str, ls))}"{"" if i == 0 else " hidden"}><h3>{h}</h3><p>{w}</p></div>'
               for i, (ls, h, w) in enumerate(WALK))

scene('code-walk', '1.1', 'Step through the code',
      step('', code(SRC, hot=WALK[0][0]) + caps),
      panel=PANEL_1)

# The next two slides replay a recording: js/extra/31_trace.js runs the algorithm once with a recorder in it and
# the "Step" slider scrubs the events. It finds each line by its code, so keep the listings and that file in step
# (a fragment it cannot find stops the scene with a message in the view).
CAP = '<p class="trace__cap" aria-live="polite"></p>'

subsection('Backtrack')

QUEENS = '''function safe(row, c) {
  for (let r = 0; r < row; r++) {
    const d = Math.abs(cols[r] - c);
    if (d === 0 || d === row - r) return false;  // attacked
  }
  return true;  // free
}

function place(row) {
  if (row === n) return true;
  for (let c = 0; c < n; c++) {
    if (safe(row, c)) {
      cols[row] = c;
      if (place(row + 1)) return true;
      cols[row] = -1;
    }
  }
  return false;  // no column works
}'''

scene('code-queens', '1.2', 'Dead end? Step back, try the next',
      step('', code(QUEENS, hot=[9]) + CAP),
      panel=PANEL_1)

subsection('Sort')

SORT = '''function insertionSort(a) {
  for (let i = 1; i < a.length; i++) {
    let j = i;
    while (j > 0 && a[j - 1] > a[j]) {
      [a[j - 1], a[j]] = [a[j], a[j - 1]];
      j--;
    }
  }
  return a;
}'''

scene('code-sort', '1.3', 'Each value slides left into place',
      step('', code(SORT, hot=[1]) + CAP),
      panel=PANEL_1)
