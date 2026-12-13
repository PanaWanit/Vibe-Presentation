from api import *

# Two scenes in js/extra/63_diffusion.js. The hidden <img> is how the scene gets the photo's pixels
# (and how the single-file build inlines it). Everything shown is computed in the page: the "model" is the
# exact (oracle) denoiser of a known toy target, not a trained network, and the slides say so.
PHOTO_63 = '<img class="cv-src" src="img/astronaut.jpg" alt="" hidden>'

subsection('Diffusion')

scene('cv-diff-one', '6.5', 'Generation is a walk from noise to data',
      step('', ul('Start: one draw from a <b>Normal</b>, pure noise',
                  'Each step moves it a little toward the data',
                  'Toy: the exact answer stands in for the network')),
      panel=PHOTO_63 + PANEL_2)

scene('cv-diff-many', '6.6', 'Move every sample, and noise becomes the data',
      step('', ul('Same noise points, real sampler steps in both',
                  'Arrows: mean step of an ideal model, not trained',
                  'Few steps miss, unless <b>OT pairs</b> straighten paths')),
      panel=PANEL_2)
