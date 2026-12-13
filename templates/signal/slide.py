"""Signal: time on top, frequency below.
Layout: PANEL_STACK. Shows two view2D plots built with plot(), a small DFT in the scene, a cutoff slider, a button
and readouts computed from the arrays (noise removed, tone kept).
Swap the seeded tones + noise for your own samples; keep the forward DFT once, filter in frequency, inverse DFT per input."""
from api import *

scene('tpl-signal', '', 'Cut the highs, the noise goes',
      step('', ul('Two tones buried in noise', 'Bars right of the cutoff are dropped', 'Lower it: <b>less noise</b>, then a tone'),
           set={'Cutoff': 30}),
      panel=PANEL_STACK)
