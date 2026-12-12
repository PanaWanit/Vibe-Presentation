from api import *

divider('p6', '6', '3D', 'Turn it, look inside',
        'A mesh you can grab',
        'Gaussian splats, one blob at a time',
        'A radiance field, ray by ray',
        where='Part 6: 3D', nav='3D')

subsection('Mesh')

# interactive 3D: the scene code is js/extra/70_orbit.js
scene('orbit', '6.1', 'Grab it and turn it',
      step('', ul('A real mesh, not a picture: <b>drag to orbit</b>', 'Pick a shape, add detail, count triangles', 'Wireframe shows the inside'), set={'Shape': 'torus', 'Detail': 2}),
      panel=PANEL_1)

subsection('Splats')

# Gaussian splatting, mock: fitted splats come from the mesh, "training" blends random splats onto them
# (js/extra/71_splats.js). The Iteration slider is the whole state; Train plays it.
scene('3d-splats', '6.2', 'A shape made of soft blobs',
      step('', ul('Each splat is a <b>3D Gaussian</b>: place, size, tilt, colour', 'Fewer splats need bigger discs', 'Train: random blobs slide onto the shape (mock)'), set={'Iteration': 200, 'Show': 'Splats'}),
      panel=PANEL_2)

subsection('NeRF')

# a toy radiance field: analytic blobs stand in for the trained network; the image on the right is real
# volume rendering of that field (js/extra/71_nerf.js)
scene('3d-nerf', '6.3', 'A pixel is a sum along a ray',
      step('', ul('A toy field stands in for the network', 'Click a pixel: samples <b>add up</b> along its ray', 'Fewer samples: noisier picture, fewer evaluations'), set={'Samples per ray': 24}),
      panel=PANEL_2)
