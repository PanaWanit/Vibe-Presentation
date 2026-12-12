from api import *

divider('p1', '1', 'First part', 'About 10 minutes',
        'One idea per bullet, a few words each',
        'Three bullets at most',
        where='Part 1: first part')


def pipeline_fig():
    """An inline SVG diagram. Colours come from CSS tokens so it follows the light and dark themes."""
    boxes = ['Input', 'Transform', 'Quantize', 'Code']
    w, h, gap = 150, 70, 40
    parts = []
    for i, label in enumerate(boxes):
        x = i * (w + gap)
        fill = 'var(--heat-4)' if label == 'Quantize' else 'var(--color-paper-3)'
        ink = 'var(--color-accent-ink)' if label == 'Quantize' else 'var(--color-ink)'
        parts.append(f'<rect x="{x}" y="20" width="{w}" height="{h}" rx="14" style="fill:{fill}"/>'
                     f'<text x="{x + w / 2}" y="{20 + h / 2}" text-anchor="middle" dominant-baseline="middle" '
                     f'style="fill:{ink};font:500 20px var(--font-body)">{label}</text>')
        if i:
            parts.append(f'<path d="M{x - gap + 6} {20 + h / 2} H{x - 8}" style="stroke:var(--color-muted);stroke-width:2" marker-end="url(#arrow)"/>')
    parts.append(f'<text x="{2 * (w + gap) + w / 2}" y="{20 + h + 34}" text-anchor="middle" '
                 f'style="fill:var(--color-muted);font:16px var(--font-body)">only lossy step</text>')
    total = len(boxes) * w + (len(boxes) - 1) * gap
    return (f'<svg viewBox="-4 0 {total + 8} 140" role="img" aria-label="Pipeline: {", ".join(boxes)}">'
            '<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">'
            '<path d="M0 0 L10 5 L0 10 z" style="fill:var(--color-muted)"/></marker></defs>'
            + ''.join(parts) + '</svg>')


# subsection('Name') adds a tab on the right of the top navigation for the slides that follow
subsection('Pipeline')

# a figure slide: few words on the left, the picture carries the idea
text('pipeline', 'Four steps', '<p class="slide__note">Only one of them loses information.</p>',
     num='1.1', fig=pipeline_fig(), fig_wide=True)

subsection('Quantization')

# a live scene: the panel stays, the words on the left change one step per key press
scene('x-example', '1.2', 'Fewer levels, more error',
      step('Look', 'A smooth signal, and the same signal rounded to a few levels.',
           show=[1], controls=[], readouts=[]),
      step('Turn the knob', 'Fewer levels: fewer bits, <b>bigger error</b>.',
           show=[1], controls=['Levels'], set={'Levels': 4}),
      step('Same idea in 3D', 'Every vertex coordinate gets rounded the same way.',
           show=[0], controls=['Shape'], readouts=[]),
      panel=PANEL_2)
