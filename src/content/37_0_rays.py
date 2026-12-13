from api import *

# Part 2 continues: ray tracing and path tracing, between the pipeline (36_render.py) and the fields (37_fields.py).
# One box scene for all four slides; the tracers are in js/extra/37_rays_core.js, the scenes in js/extra/37_rays.js.

subsection('Rays')

scene('3d-ray-cast', '2.8', 'Flip the loop: each pixel asks what it sees',
      step('', ul('Pipeline: each triangle finds its pixels',
                  'Ray casting: each pixel finds its <b>nearest hit</b>',
                  'Play all, then click a pixel')),
      panel=PANEL_2)

scene('3d-ray-trace', '2.9', 'At each hit, ask the light and the mirror',
      step('', ul('<b>Shadow ray</b>: can this point see the light?',
                  'Mirror: trace a new ray from the hit',
                  'Untick shadows, change the bounces')),
      panel=PANEL_2)

subsection('Paths')

scene('3d-path', '2.10', 'Path tracing averages many random bounces',
      step('', ul('Each hit bounces in a <b>random</b> direction',
                  'One path is noise; the average is the picture',
                  'Four times the samples, half the noise')),
      panel=PANEL_2)

scene('3d-compare', '2.11', 'Random bounces buy soft shadows and colour bleed',
      step('', ul('Ray trace: one shadow ray, <b>hard</b> edges',
                  'Path trace: soft shadows, walls tint their neighbours',
                  'Grow the light; compare the rays per pixel')),
      panel=PANEL_2)
