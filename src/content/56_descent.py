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

# map on top, a short strip of per-step bars below
PANEL_MAP_BARS = '<div class="view"></div><div class="view view--short"></div><div class="controls"></div><div class="readouts"></div>'

# heavy ball on a long sloped valley: push, carried velocity and their sum drawn tip to tail at the current step;
# bars of the across and along parts per step; velocity / push along is measured against 1 / (1 - beta)
scene('opt-momentum', '4.6', 'Momentum keeps a running velocity',
      step('', ul('Each move: <b>old velocity</b> plus this push',
                  'Across, pushes flip and partly cancel',
                  'Along, they add up to 1/(1−β) times')),
      panel=PANEL_MAP_BARS, nav='Velocity')

# Adam on a bowl with curvatures 1 and 100: m (mean gradient), sqrt(v) (RMS gradient) and the step m / sqrt(v) per axis
scene('opt-adam', '4.7', 'Adam gives each axis its own step size',
      step('', ul('Keeps a mean of gradients: direction',
                  'And a mean of squares: scale per axis',
                  'Steep and flat axes take <b>equal steps</b>')),
      panel=PANEL_MAP_BARS, nav='Adam')

# Newton's method: the Hessian's quadratic model at the current point, and a jump to its minimum
scene('opt-newton', '4.8', 'Newton jumps to the bottom of the local bowl',
      step('', ul('The Hessian gives a local bowl',
                  'Jump straight to <b>its bottom</b>',
                  'A true bowl takes one jump')),
      panel=PANEL_1, nav='Newton')

# backtracking (Armijo) line search: phi(t) along the downhill line, t = 1, 1/2, 1/4, ... until the drop is enough
scene('opt-linesearch', '4.9', 'Halve the step until the drop is real',
      step('', ul('Try t = 1, then ½, ¼, …',
                  'First point under the <b>Armijo line</b> wins',
                  'No step size to tune by hand')),
      panel=PANEL_2, nav='Line search')
