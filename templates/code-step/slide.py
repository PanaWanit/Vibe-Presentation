"""Code step: the lit line drives the scene.
Layout: PANEL_1, with a wider text column (the slide's stylesheet). Shows code(src, hot=[]) in the step, a caption the scene writes,
and player() from core.js scrubbing a recorded run; the scene lights .code__line rows and draws the variables.
Swap LOOP for your own listing; the scene finds lines by their text and reads the array from the listing, so edit both."""
from api import *

# the listing is the single source: the scene parses the array from line 1 and finds each line by a fragment of its code
LOOP = '''const xs = [4, 8, 15, 16, 23];
let sum = 0;
for (let i = 0; i < xs.length; i++) {
  sum = sum + xs[i];
}
console.log(sum);'''

scene('tpl-code-step', '', 'One line at a time, the total grows',
      step('', code(LOOP, hot=[1]) + '<p class="walk__cap" aria-live="polite"></p>', set={'Step': 6}),
      panel=PANEL_1)
