"""Pointer: drag points and the model follows.
Layout: PANEL_1. Shows view2D with onPointer (pick the nearest point, drag it, release), plot(), a button and readout tiles.
Swap the points for your own data and the least-squares line for your own model; keep the drag handling as it is."""
from api import *

scene('tpl-pointer', '', 'Drag a point, the line follows',
      step('', ul('Points and their <b>least-squares line</b>', 'Drag any point; the fit updates live', 'Dashed: what each point misses by')),
      panel=PANEL_1)
