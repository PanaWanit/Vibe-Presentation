from api import *

# The first slide hides the corner mark (css/slides.css: .slide:first-child).
title('start', 'vibe-presentation',
      'A presentation website for what normal slides can&rsquo;t do.',
      by=byline())


def keys_fig():
    """Keycaps and what they do; each is a button that sends its key (js/extra/00_keys.js).
    Keep in step with the keydown handler in js/deck.js and the README table."""
    send = {'→': 'ArrowRight', '←': 'ArrowLeft', 'Space': ' '}  # label -> KeyboardEvent.key, where they differ
    rows = [
        (['→', 'Space'], '<b>Next</b> step, then next slide', True),
        (['←'], 'Back', False),
        (['Home', 'End'], 'First / last slide', False),
        (['M'], '<b>Outline</b>: list of all slides', False),
        (['T'], '<b>Theme</b>: light / dark', False),
        (['F'], 'Full screen', False),
        (['A'], 'Lock the 16:9 shape', False),
        (['H'], 'Hide or pin the bottom bar', False),
        (['P'], 'Export to PDF', False),
    ]
    strip = lambda t: t.replace('<b>', '').replace('</b>', '')  # noqa: E731
    body = ''.join(f'<dt{" class=is-main" if main else ""}>{"".join(f'<button type="button" data-key="{send.get(k, k)}" aria-label="{strip(what)}"><kbd>{k}</kbd></button>' for k in ks)}</dt><dd>{what}</dd>' for ks, what, main in rows)
    return f'<dl class="keys" aria-label="Keyboard shortcuts">{body}</dl>'


text('howto', 'Drive it from the keyboard', ul(
    'Tabs on top: <b>click to jump</b> to a section',
    'Outline (M): <b>click any slide</b> to jump there',
    'Keys on the right: click to try',
), fig=keys_fig(), nav='How to use')
