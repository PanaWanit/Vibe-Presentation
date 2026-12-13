"""Pseudocode: algorithms with real maths.
Layout: text() with fig=stack(pseudo(...), pseudo(...)) and fig_wide=True; style.css widens the figure column further.
Shows pseudo(): "Input:"/"Output:" header lines, two spaces of indent per level, $..$ inline and $$..$$ display maths
(typeset as selectable MathML; the supported LaTeX subset is listed in js/tex.js). Swap in your own algorithms."""
from api import *

# r'''...''' keeps the backslashes of the LaTeX. Keywords in the numbered steps are set bold on their own: while, repeat,
# until, return, and also the plain words for, if, to, and, or, not (so word those lines with care).
EUCLID = pseudo(1, "Euclid's algorithm", r'''
Input: integers $a \ge b \ge 0$, not both zero
Output: the greatest common divisor $\mathrm{gcd}(a, b)$
while $b \ne 0$ do
  $r \leftarrow a \,\mathrm{mod}\, b$
  $a \leftarrow b$, $b \leftarrow r$
return $a$
''')

POWER = pseudo(2, 'Power iteration', r'''
Input: square matrix $A$; tolerance $\varepsilon$
Output: dominant eigenvalue $\lambda$ and its eigenvector $v$
pick a random vector $v$ with $\| v \| = 1$
repeat
  $w \leftarrow A v$
  $$v \leftarrow \frac{w}{\| w \|}$$
  $\lambda \leftarrow v^\top A v$
until $\| A v - \lambda v \| < \varepsilon$
return $\lambda$, $v$
''')

text('tpl-pseudocode', 'Write the steps before the code',
     ul('Plain words, <b>real maths</b>',
        'Drag to select; a copy gives the LaTeX'),
     fig=stack(EUCLID, POWER), fig_wide=True)
