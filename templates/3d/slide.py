"""3D: a mesh the audience can turn.
Layout: PANEL_1. Shows view3D (drag to orbit, scroll to zoom) with demoMesh, a segmented choice, a slider, a checkbox
and readout tiles computed from the geometry. Swap demoMesh for your own THREE geometry; keep the controls and counts."""
from api import *

scene('tpl-3d', '', 'More detail means many more triangles',
      step('', ul('A real mesh, not a picture: <b>drag to orbit</b>', 'Pick a shape, raise the detail', 'Wireframe shows every triangle'), set={'Shape': 'knot', 'Detail': 3, 'Wireframe': False}),
      panel=PANEL_1)
