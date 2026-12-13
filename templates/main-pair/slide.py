"""Main + pair: a picture over two small plots.
Layout: PANEL_MAIN_PAIR, views[0] the large main view (a Lissajous curve), views[1] and views[2] the two short strips below (x(t) left, y(t) right).
Shows two frequency sliders, a time slider that moves t through one period, and readouts computed from the state.
Swap the curve for any picture built from two signals; keep one signal per strip and the shared time marker."""
from api import *

scene('tpl-main-pair', '', 'Two plain waves trace one closed curve',
      step('', ul('Top: the point <b>(x(t), y(t))</b>', 'Below: each coordinate on its own', 'Whole-number ratio: the curve closes')),
      panel=PANEL_MAIN_PAIR)
