from api import *

divider('p1', '1', 'Algorithm', 'Code and its effect, side by side',
        'Light the line that runs',
        'Loop, recurse, backtrack, sort',
        'Play it, pause it, scrub it',
        where='Part 1: algorithm', nav='Algorithm')

CAP = '<p class="trace__cap" aria-live="polite"></p>'   # what the lit line just did, written by the scene

subsection('Pseudocode')

# Two textbook algorithms as pseudocode. $..$ is LaTeX, typeset by the browser (js/tex.js lists the subset): the text
# can be drag-selected, and copying gives the LaTeX source back.
BINARY = pseudo(1, 'Binary search', r'''
Input: sorted array $A[0 \dots n-1]$, target $x$
Output: index of $x$ in $A$, or $-1$
$l \leftarrow 0$, $r \leftarrow n - 1$
while $l \le r$ do
  $m \leftarrow \lfloor (l + r) / 2 \rfloor$
  if $A[m] = x$ then return $m$
  else if $A[m] < x$ then $l \leftarrow m + 1$
  else $r \leftarrow m - 1$
return $-1$
''')

DESCENT = pseudo(2, 'Gradient descent', r'''
Input: data $(x_i, y_i)$, $i = 1 \dots n$; step size $\eta$; tolerance $\varepsilon$
Output: weights $\theta$ with a small loss
$\theta \leftarrow 0$
repeat
  $$g \leftarrow \frac{1}{n} \sum_{i=1}^{n} \nabla_\theta\, \ell(f_\theta(x_i), y_i)$$
  $\theta \leftarrow \theta - \eta\, g$
until $\| g \| < \varepsilon$
return $\theta$
''')

text('code-pseudo', 'Pseudocode: the steps, before any language',
     ul('Plain words, <b>real maths</b>',
        'Drag to select; a copy gives the LaTeX'),
     num='1.1', fig=f'<div class="pseudo-pair">{BINARY}{DESCENT}</div>', fig_wide=True)

subsection('Loop')

# a plain loop on the left, its variables on the right. One slide, no key-press steps: js/extra/30_code.js runs the
# loop once with a recorder in it, the "Step" slider scrubs the recording and "Play all" runs through it. It finds
# each line by its code, so keep this listing and that file in step.
LOOP = '''const prices = [3, 7, 2, 9, 4];
let total = 0;
for (let i = 0; i < prices.length; i++) {
  total = total + prices[i];
}
console.log(total);'''

scene('code-walk', '1.2', 'One line at a time, round and round',
      step('', code(LOOP, hot=[1]) + CAP),
      panel=PANEL_1)

# The N-Queen, Region and Sort slides replay a recording: js/extra/31_trace.js runs the algorithm once with a recorder in it and
# the "Step" slider scrubs the events. It finds each line by its code, so keep the listings and that file in step
# (a fragment it cannot find stops the scene with a message in the view).

subsection('N-Queen')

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

scene('code-queens', '1.3', 'Dead end? Step back, try the next',
      step('', code(QUEENS, hot=[9]) + CAP),
      panel=PANEL_1)

subsection('Region')

REGION = '''function size(r, c) {
  if (r < 0 || r >= rows || c < 0 || c >= cols) return 0;  // off map
  if (grid[r][c] !== 1) return 0;  // water or seen
  grid[r][c] = 2;  // seen
  return 1 + size(r + 1, c) + size(r - 1, c)
           + size(r, c + 1) + size(r, c - 1);
}

let best = 0;
for (let r = 0; r < rows; r++)
  for (let c = 0; c < cols; c++)
    if (grid[r][c] === 1) best = Math.max(best, size(r, c));'''

scene('code-region', '1.4', 'Flood each island, keep the biggest',
      step('', code(REGION, hot=[9]) + CAP),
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

scene('code-sort', '1.5', 'Each value slides left into place',
      step('', code(SORT, hot=[1]) + CAP),
      panel=PANEL_1)
