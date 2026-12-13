"""Twin: compare two settings side by side.
Layout: PANEL_TWIN, views[0] on the left (setting A), views[1] on the right (setting B), same axes on both.
Shows one shared input slider plus one slider per side, and readouts that compare the two sides.
Swap the noisy signal and the moving average for your own computation and the two settings you want to contrast."""
from api import *

scene('tpl-twin', '', 'A wider window trades noise for blur',
      step('', ul('Same noisy signal, <b>two window sizes</b>', 'Dashed: the clean signal', 'Error measured against it, per side')),
      panel=PANEL_TWIN)
