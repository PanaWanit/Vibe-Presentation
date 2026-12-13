from api import *

# Part 4, landscape: contours and the gradient, convexity, conditioning. Scenes in js/extra/55_landscape.js.
subsection('Landscape')

# drag a point on a contour map: the gradient, minus the gradient and the traced contour tangent
scene('opt-contour', '4.1', 'Downhill cuts straight across the contours',
      step('', ul('Drag the point: the <b>gradient</b> points uphill',
                  'Minus the gradient: the steepest way down',
                  'It meets the contour at a right angle'),
           set={'Function': 'Bowl'}),
      panel=PANEL_1)

# a 1D curve with a chord between two draggable points; convex or a double well
scene('opt-convex', '4.2', 'Convex: every local minimum is the global one',
      step('', ul('Drag the two ends of the chord',
                  'Convex: every chord stays <b>above the curve</b>',
                  'Non-convex: chords dip, a valley can trap you'),
           set={'Function': 'Convex'}),
      panel=PANEL_1)

# the rotated quadratic bowl with a condition-number slider; Hessian eigen-axes and a gradient-descent run
scene('opt-cond', '4.3', 'Long thin valleys are slow to descend',
      step('', ul('Axes: the Hessian’s eigen-directions',
                  '<b>Condition number</b>: largest over smallest curvature',
                  'Raise it: gradient descent zig-zags for longer')),
      panel=PANEL_1)
