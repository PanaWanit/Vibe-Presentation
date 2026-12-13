"""Stack: two views that share an x axis.
Layout: PANEL_STACK, views[0] on top (a function f), views[1] below (its derivative f'), same x range and margins.
Shows a slider that moves one x cursor drawn on both views, a checkbox for the tangent line, and readouts f(x), f'(x).
Swap f for your own curve (the derivative and both y ranges are computed from it), or put any two linked series on one x axis."""
from api import *

scene('tpl-stack', '', 'The slope on top is the height below',
      step('', ul('Top: a curve with its <b>tangent line</b>', "Bottom: the tangent's slope, at every x", 'Drag x: flat on top means zero below')),
      panel=PANEL_STACK)
