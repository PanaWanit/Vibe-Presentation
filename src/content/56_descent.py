from api import *

# Part 4, descent: how far to step and which way. Scenes in js/extra/56_descent.js; every number on screen is
# computed there by running the method (steps to converge, eta * lambda_max, the Armijo check).
subsection('Descent')

# gradient descent on a bowl with curvatures 1 and 5: the step size against 2 / lambda_max
scene('opt-step', '4.4', 'The step size has a hard ceiling',
      step('', ul('Small η: safe but slow',
                  'Larger η: zig-zag across the valley',
                  'Past <b>η·λmax = 2</b> every step grows')),
      panel=PANEL_1, nav='Step size')

# plain GD, momentum and Adam from one start on Rosenbrock; counts to f < 0.001 are measured
scene('opt-race', '4.5', 'Momentum carries you down the valley',
      step('', ul('Plain GD crawls along the curved floor',
                  '<b>Momentum</b> keeps the speed it built',
                  'Adam adapts the step per direction')),
      panel=PANEL_1, nav='Momentum')

# Newton's method: the Hessian's quadratic model at the current point, and a jump to its minimum
scene('opt-newton', '4.6', 'Newton jumps to the bottom of the local bowl',
      step('', ul('The Hessian gives a local bowl',
                  'Jump straight to <b>its bottom</b>',
                  'A true bowl takes one jump')),
      panel=PANEL_1, nav='Newton')

# backtracking (Armijo) line search: phi(t) along the downhill line, t = 1, 1/2, 1/4, ... until the drop is enough
scene('opt-linesearch', '4.7', 'Halve the step until the drop is real',
      step('', ul('Try t = 1, then ½, ¼, …',
                  'First point under the <b>Armijo line</b> wins',
                  'No step size to tune by hand')),
      panel=PANEL_2, nav='Line search')
