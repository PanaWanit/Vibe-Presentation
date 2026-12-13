from api import *

subsection('Linear')

# js/extra/58_linear.js: Andrew's monotone chain on seeded points; Play / Step / Reset and a scrub slider walk the trace inside the panel
scene('opt-hull', '4.13', 'A right turn throws the last point out',
      step('', ul('Sweep left to right, keep a <b>stack</b>', 'Right turn: pop the last point', 'Drag a point, click to add one')),
      panel=PANEL_1)

# js/extra/58_linear.js: feasible polygon clipped from half-planes; the simplex walk climbs c·x vertex by vertex
scene('opt-lp', '4.14', 'A linear program peaks at a corner',
      step('', ul('Straight walls cut out a <b>convex</b> region', 'Simplex: step to the better neighbour', 'Optimum is always a corner, like a hull')),
      panel=PANEL_1)
