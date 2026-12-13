"""Main + strip: a picture over a plot of its numbers.
Layout: PANEL_MAIN_STRIP, views[0] the large main view (a 2D random walk), views[1] the short strip below (distance vs step).
Shows player() from core.js (Play / Reset + scrub slider) driving both views, a button for a new seed, and readouts.
Swap the walk for your own process; keep "precompute every frame, draw frame k" so scrubbing is instant."""
from api import *

scene('tpl-main-strip', '', 'Four times the steps, twice the distance',
      step('', ul('A seeded <b>random walk</b> of unit steps', 'Below: its distance from the start', 'Dashed: typical distance, √steps')),
      panel=PANEL_MAIN_STRIP)
