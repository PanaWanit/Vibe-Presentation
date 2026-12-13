"""Text: a heading and a few words.
Layout: text() with ul(...) of at most three short bullets and no figure. Use it rarely: for a claim, a definition or a
take-away. If the idea has structure (a flow, a comparison, a trend), use the figure template or a scene instead.
Swap the heading for the point you are making and keep each bullet under ten words; <b> marks the one key phrase."""
from api import *

text('tpl-text', 'Say the point in the heading',
     ul('Three bullets at most, each a <b>short phrase</b>',
        'The speaker adds the detail out loud',
        'Prefer a picture whenever there is structure'))
