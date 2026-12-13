from api import *

# The first slide hides the corner mark (css/slides.css: .slide:first-child).
title('start', 'vibe-presentation',
      'A presentation website for what normal slides can&rsquo;t do.',
      by=byline())


# Keycaps and what they do; each is a button that sends its key (keys() in src/api.py).
# Keep in step with the keydown handler in js/deck.js and the keys table in docs/controls.md.
KEYS = keys(
    (['→', 'Space'], '<b>Next</b> step, then next slide', True),
    (['←'], 'Back', False),
    (['Home', 'End'], 'First / last slide', False),
    (['M'], '<b>Outline</b>: list of all slides', False),
    (['T'], '<b>Theme</b>: light / dark', False),
    (['F'], 'Full screen', False),
    (['A'], 'Lock the 16:9 shape', False),
    (['H'], 'Hide or pin the bottom bar', False),
    (['P'], 'Export to PDF', False),
)


text('howto', 'Drive it from the keyboard', ul(
    'Tabs on top: <b>click to jump</b> to a section',
    'Outline (M): <b>click any slide</b> to jump there',
    'Keys on the right: click to try',
), fig=KEYS, nav='How to use')
