"""3D + 2D: the same thing as a surface and as a map.
Layout: PANEL_TWIN. Shows view3D (a displaced plane, drag to orbit) beside view2D (heat map and contour lines of the
same f), onPointer dragging that moves a point on both, a segmented choice, a wireframe checkbox and readouts.
Swap the three test functions for your own f(x, y); keep the shared sampling, the map and the linked point."""
from api import *

scene('tpl-3d-twin', '', 'A contour map is the surface seen from above',
      step('', ul('Same f(x, y): <b>height</b> left, colour right', 'Drag on the map; the ball follows', 'Bowl, saddle, two bumps'),
           set={'Function': 'Bowl', 'Wireframe': False}),
      panel=PANEL_TWIN)
