from api import *

# The real-time rendering pipeline, stage by stage. Every picture is the output of a small software rasteriser
# (js/extra/36_pipeline.js) run on one mesh; the scenes are in js/extra/36_render.js.

subsection('Pipeline')

scene('3d-pipe', '2.2', 'Mesh in, pixels out, one stage at a time',
      step('', ul('Each stage turns <b>one kind of data</b> into the next',
                  'Vertices, triangles, fragments, pixels',
                  'Play all, then turn the mesh')),
      panel=PANEL_1)

scene('3d-pipe-vertex', '2.3', 'Three matrices and a divide put each vertex on screen',
      step('', ul('Model, view, projection: <b>one multiply each</b>',
                  'Divide by w: far things shrink',
                  'Outside the view volume: clipped')),
      panel=PANEL_2)

subsection('Pixels')

scene('3d-pipe-edge', '2.4', 'A cross product says which side of an edge',
      step('', ul('The edge function is a <b>2D cross product</b>',
                  'Its sign: right or left; in 3D, <b>into or out of</b> the screen',
                  'Right of all three: inside. Left of one: <b>outside</b>')),
      panel=PANEL_2)

scene('3d-pipe-raster', '2.5', 'Three edge tests decide each pixel',
      step('', ul('Test the <b>pixel centre</b> against three edges',
                  'The same three numbers blend colour and depth',
                  'Drag a corner, click a pixel')),
      panel=PANEL_2)

scene('3d-pipe-depth', '2.6', 'The depth buffer keeps the nearest fragment',
      step('', ul('Each pixel remembers <b>how near</b> its colour is',
                  'A farther fragment is thrown away',
                  'Any draw order, same picture')),
      panel=PANEL_2)

scene('3d-pipe-display', '2.7', 'The framebuffer holds numbers, the display makes light',
      step('', ul('<b>Three bytes</b> per pixel in memory',
                  'Scan-out sends them row by row',
                  'Each byte sets one light, through the sRGB curve')),
      panel=PANEL_2)
