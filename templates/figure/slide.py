"""Figure: words left, a diagram right.
Layout: text() with fig= an inline SVG built by flow_fig() below; pass fig_wide=True when the figure needs more room.
Shows a box-and-arrow flow drawn from a list of labels, coloured only with CSS tokens so it works in both themes.
Swap STAGES for your own steps (any count, a word or two each: boxes have a fixed width), or write your own SVG function."""
from api import *

STAGES = ['Input', 'Process', 'Output']   # one box per entry, left to right


def flow_fig(labels, hot=1):
    """Boxes joined by arrows, one per label; labels[hot] is filled with the accent colour. Sizes are SVG units.
    Colours go in style="..." so the CSS tokens (var(--...)) resolve; arrowheads are plain paths, so no ids can clash."""
    bw, bh, gap, top = 200, 96, 80, 20             # box width, box height, room for an arrow, top margin
    w, h, cy = len(labels) * bw + (len(labels) - 1) * gap, bh + 2 * top, top + bh / 2
    out = [f'<svg viewBox="0 0 {w} {h}" role="img" aria-label="Flow: {", then ".join(labels)}">']
    for i, label in enumerate(labels):
        x = i * (bw + gap)
        fill, ink = ('--color-accent', '--color-accent-ink') if i == hot else ('--color-paper-3', '--color-ink')
        out.append(f'<rect x="{x + 1}" y="{top}" width="{bw - 2}" height="{bh}" rx="14" '
                   f'style="fill:var({fill});stroke:var(--color-ink);stroke-width:2"/>')
        out.append(f'<text x="{x + bw / 2}" y="{cy}" text-anchor="middle" dominant-baseline="central" '
                   f'style="fill:var({ink});font:500 26px var(--font-body)">{label}</text>')
        if i < len(labels) - 1:   # arrow to the next box: a shaft and a triangular head
            x0, x1 = x + bw + 8, x + bw + gap - 8
            out.append(f'<path d="M{x0} {cy} H{x1 - 12}" style="stroke:var(--color-muted);stroke-width:3"/>'
                       f'<path d="M{x1 - 14} {cy - 9} L{x1} {cy} L{x1 - 14} {cy + 9} Z" style="fill:var(--color-muted)"/>')
    return ''.join(out) + '</svg>'


text('tpl-figure', 'Data flows through one step',
     ul('Each box is one stage', 'The <b>highlighted stage</b> is the topic', 'Arrows show what feeds what'),
     fig=flow_fig(STAGES))
