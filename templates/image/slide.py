"""Image: a photo in, pixels out.
Layout: PANEL_TWIN with a hidden image(...) the scene reads its pixels from (so the single-file build inlines it) and a
note(...) credit line. Shows a 3x3 convolution, segmented, the kernel weights drawn as a grid, and computed readouts.
Both views draw pixels, so they export to the PDF as raster images. Swap the photo (any shape: the scene crops it square) and its credit, or the kernels."""
from api import *

scene('tpl-image', '', 'Nine weights decide what survives',
      step('', ul('Each pixel becomes a <b>weighted sum</b> of its 3×3 block', 'Weights summing to 1 keep brightness', 'Summing to 0: only edges stay'),
           set={'Kernel': 'Edges'}),
      panel=panel(('view', 'view'), before=image('img/astronaut.jpg'), after=note('Image: NASA, public domain')))
