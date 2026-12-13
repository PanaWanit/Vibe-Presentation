"""Slider: a parameter drives the picture.
Layout: PANEL_1. Shows view2D with plot() axes, two sliders, a segmented choice, a checkbox and readouts computed
from the drawn curve. Swap CURVES in the scene code for your own model and its parameters; keep the sample-then-measure pattern."""
from api import *

scene('tpl-slider', '', 'Change one value, the whole curve moves',
      step('', ul('Drag a slider, <b>watch the curve follow</b>', 'Peak and area are measured from it', 'Dashed: the unit curve, to compare'),
           set={'Function': 'Bell', 'Height': 1.5, 'Width': 1.6, 'Reference': True}),
      panel=PANEL_1)
