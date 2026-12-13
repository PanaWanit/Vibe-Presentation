from api import *

# Part 2 continues (the divider is in 35_3d.py; 36_render.py and 37_0_rays.py sit between).
subsection('Splats')

# Gaussian splatting, mock: fitted splats come from the mesh, "training" blends random splats onto them
# (js/extra/71_splats.js). The Iteration slider is the whole state; Train plays it.
scene('3d-splats', '2.12', 'A shape made of soft blobs',
      step('', ul('Each splat is a <b>3D Gaussian</b>: place, size, tilt, colour', 'Fewer splats need bigger discs', 'Train: random blobs slide onto the shape (mock)'), set={'Iteration': 200, 'Show': 'Splats'}),
      panel=PANEL_2)

subsection('NeRF')

# a toy radiance field: analytic blobs stand in for the trained network; the image on the right is real
# volume rendering of that field (js/extra/71_nerf.js)
scene('3d-nerf', '2.13', 'A pixel is a sum along a ray',
      step('', ul('A toy field stands in for the network', 'Click a pixel: samples <b>add up</b> along its ray', 'Fewer samples: noisier picture, fewer evaluations'), set={'Samples per ray': 24}),
      panel=PANEL_2)
