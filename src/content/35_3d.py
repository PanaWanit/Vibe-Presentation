from api import *

divider('p2', '2', '3D', 'Turn it, look inside',
        'A mesh you can grab',
        'The pipeline: triangles to pixels',
        'Rays and paths: follow the light back',
        'Splats and radiance fields',
        where='Part 2: 3D', nav='3D')

subsection('Mesh')

# interactive 3D: the scene code is js/extra/70_orbit.js
scene('orbit', '2.1', 'Grab it and turn it',
      step('', ul('A real mesh, not a picture: <b>drag to orbit</b>', 'Pick a shape, add detail, count triangles', 'Wireframe shows the inside'), set={'Shape': 'torus', 'Detail': 2}),
      panel=PANEL_1)
