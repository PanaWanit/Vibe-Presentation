from api import *

divider('p2', '2', 'Second part', 'About 10 minutes',
        'Each divider starts a section in the top navigation',
        where='Part 2: second part', nav='Second part')


def bars_fig():
    """A small SVG bar chart: numbers computed here, colours from CSS tokens."""
    data = [('Raw', 100), ('Transform', 100), ('Quantize', 38), ('Code', 21)]
    w, gap, top = 120, 48, 220
    parts = []
    for i, (label, v) in enumerate(data):
        x, h = i * (w + gap), v / 100 * top
        fill = 'var(--heat-4)' if label == 'Code' else 'var(--color-paper-3)'
        parts.append(f'<rect x="{x}" y="{top - h + 20}" width="{w}" height="{h}" rx="8" style="fill:{fill}"/>'
                     f'<text x="{x + w / 2}" y="{top - h + 8}" text-anchor="middle" style="fill:var(--color-ink);font:500 20px var(--font-body)">{v}%</text>'
                     f'<text x="{x + w / 2}" y="{top + 50}" text-anchor="middle" style="fill:var(--color-muted);font:18px var(--font-body)">{label}</text>')
    total = len(data) * w + (len(data) - 1) * gap
    return (f'<svg viewBox="0 -10 {total} {top + 70}" role="img" aria-label="Size after each step: '
            + ', '.join(f'{l} {v} percent' for l, v in data) + '">' + ''.join(parts) + '</svg>')


text('sizes', 'Where the bytes go', '<p class="slide__note">Size after each step, as a share of the raw file.</p>',
     num='2.1', fig=bars_fig(), fig_wide=True,
     nav='Sizes')  # no subsection() in this part: each slide is its own tab, named by nav= (default: its title)
