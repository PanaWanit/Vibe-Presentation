"""Player: an algorithm that unfolds frame by frame.
Layout: PANEL_1. Shows player() from core.js (Play / Step / Reset and a Frame scrub slider), a button that reseeds,
and readouts read from the recorded frame. The scene runs the whole algorithm once and keeps a complete snapshot
per frame, so scrubbing to any frame gives a complete state. Swap bubble sort for your own recorder."""
from api import *

scene('tpl-player', '', 'Big values bubble to the end',
      step('', ul('Compare neighbours, <b>swap if out of order</b>', 'Each pass parks the largest at the end', 'Play, step, or drag the Frame slider'),
           set={'Frame': 30}),
      panel=PANEL_1)
