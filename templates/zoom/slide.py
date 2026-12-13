"""Zoom: a 2D canvas you click or drag on, and a second view that enlarges the picked region.
Layout: PANEL_TWIN. Shows view2D, onPointer (click and drag), a slider, a button and readout tiles.
Swap the random pattern for your own picture or data grid; keep the box, the zoom and the readouts."""
from api import *

scene('tpl-zoom', '', 'Zoom into the detail',
      step('', ul('Random pattern, <b>red box</b> enlarged on the right', 'Click or drag on the left to move it', 'Smaller box, bigger zoom'), set={'Box size': 5}),
      panel=PANEL_TWIN)
