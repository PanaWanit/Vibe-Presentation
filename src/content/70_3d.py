from api import *

divider('p5', '5', '3D', 'Turn it, look inside',
        'A mesh you can grab',
        'Gaussian splats, one blob at a time',
        'A radiance field, ray by ray',
        where='Part 5: 3D', nav='3D')

subsection('Mesh')

# interactive 3D: the scene code is js/extra/70_orbit.js
scene('orbit', '5.1', 'Grab it and turn it',
      step('Drag', 'A real mesh, not a picture. <b>Drag to orbit</b>.',
           controls=[], readouts=[]),
      step('Change it live', 'Pick a shape, add detail, <b>count the triangles</b>.',
           controls=['Shape', 'Detail'], set={'Shape': 'torus', 'Detail': 2, 'Wireframe': False}),
      step('Look inside', 'Switch on the wireframe.',
           controls=['Wireframe'], set={'Wireframe': True}),
      panel=PANEL_1)

subsection('Splats')

# Gaussian splatting, mock: fitted splats come from the mesh, "training" blends random splats onto them
# (js/extra/71_splats.js). The Iteration slider is the whole state; Train plays it.
scene('3d-splats', '5.2', 'A shape made of soft blobs',
      step('Thousands of flat discs', 'Each splat is a <b>3D Gaussian</b>: place, size, tilt, colour.',
           controls=['Show'], set={'Iteration': 200, 'Show': 'Splats'}),
      step('Count against size', 'Fewer splats need bigger discs.',
           controls=['Splats', 'Splat scale'], set={'Iteration': 200, 'Show': 'Splats'}),
      step('Mock training', 'A toy optimiser: random blobs <b>slide onto the shape</b>.',
           controls=['Iteration', 'Train'], set={'Iteration': 0, 'Show': 'Splats'}, press=['Train']),
      panel=PANEL_2)

subsection('NeRF')

# a toy radiance field: analytic blobs stand in for the trained network; the image on the right is real
# volume rendering of that field (js/extra/71_nerf.js)
scene('3d-nerf', '5.3', 'A pixel is a sum along a ray',
      step('A field, not a surface', 'A toy field stands in for the network: <b>density and colour</b> everywhere.',
           controls=['Camera angle', 'Orbit'], set={'Samples per ray': 24}),
      step('March the ray', 'Click a pixel: its samples <b>add up</b> front to back.',
           controls=['Camera angle', 'Orbit', 'Samples per ray'], set={'Samples per ray': 24}),
      step('Too few samples', 'Noisy picture, but far fewer evaluations.',
           controls=['Camera angle', 'Orbit', 'Samples per ray'], set={'Samples per ray': 4}),
      panel=PANEL_2)
