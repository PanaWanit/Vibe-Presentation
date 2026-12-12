from api import *

subsection('Zoom')

# zoom-in pattern: random colours on the left with a red box, the box enlarged on the right (js/extra/50_zoom.js)
scene('zoom', '5.1', 'Zoom into the detail',
      step('', ul('Random pattern, <b>red box</b> enlarged on the right', 'Click or drag on the left to move it', 'Smaller box, bigger zoom'), set={'Box size': 5}),
      panel=PANEL_2)
