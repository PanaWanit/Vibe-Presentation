"""Slide-authoring helpers. Content files do `from api import *` and call these in order.

title(id, heading, lead, by='')                    title slide; by=byline() for speaker + logos
divider(id, big, heading, meta, *bullets, where=None, nav=None)
                                                   section opener; big is a short mark ('1', 'A');
                                                   where is the bottom-bar label for this section
                                                   (default "Part <big>: <heading>")
                                                   nav: short name in the top navigation (default: heading)
subsection(label)                                  start a subsection: a tab on the right of the top navigation
                                                   (without any, each slide is its own tab, named by nav= or its title)
section(label)                                     start a section without a divider slide: bottom-bar label and
                                                   a top-navigation entry for the slides that follow
text(id, heading, body_html, num='', fig=None, fig_wide=False, nav=None)
                                                   words only; fig is optional HTML/SVG shown beside
                                                   the words; fig_wide gives the figure more room
scene(id, num, heading, step_or_bullets, panel=None, use=None, extra=None, nav=None)
                                                   a live scene; id must match demo('<id>', ...) in js/extra
step(head, body_html, show=None, controls=None, readouts=None, set=None, press=None, wide=False)
hold(name) / hold()                                slides after hold('x') are kept aside as group x; hold() ends it
place(name)                                        puts group x here, in the running order

Small HTML helpers: ul(*items), recipe(*(head, text)), byline(), by_theme(dark, light),
code(src, hot=[line numbers], lang='js' or 'c') for a listing with highlighted lines,
pseudo(n, name, src) for a pseudocode box with $..$ LaTeX maths (typeset as MathML, selectable; subset in js/tex.js),
keys(*(keys, what, main)) for clickable keycaps, stack(*figs) for figures one above the other in a text slide.
Panel extras: audio(src), image(src), data(value) (read back with sceneData(root) in js/core.js), note(text); see panel().
Their styles are in css/blocks.css and their scripts in js/blocks.js, both loaded on every page.

A scene slide is one page: words on the left, its panel on the right, ONE step, no key-press sub-steps
(the page number must match what the audience sees; build fails on a second step). Anything that
unfolds plays inside the panel (Play / Step / a scrub slider). The single step may still set up the panel:
  show      list of view indexes to keep (order of `.view` elements in the panel); None keeps all
  controls  list of label substrings to keep; [] hides all controls; None keeps all
  readouts  the same for the readout tiles
  set       {control label: value} applied when the slide is entered. Slider: number. Segmented: the
            button text. Checkbox: True/False.
  press     list of button labels to click when the slide is entered
  wide      True hides the panel so the words take the whole slide

panel is the inner markup of the scene panel: views (in order: views[0], views[1], ... in the scene code), then
controls, then readout tiles. The named layouts below cover most scenes (each has a template in templates/):
  PANEL_1           one view                                    [ A ]
  PANEL_TWIN        two views side by side, to compare          [ A | B ]       (PANEL_2 is the same)
  PANEL_STACK       two views, one above the other              [ A / B ]
  PANEL_MAIN_STRIP  a large view over a short strip             [ A / b ]       (a map over a plot of its numbers)
  PANEL_MAIN_PAIR   a large view over two short ones side by side [ A / b | c ]
panel(...) builds any other arrangement, and adds what goes around the views: before= (a transcript, chips, hidden
data(...)), media= (hidden audio(...) / image(...) for the scene), after= (a note(...) credit line). The scene code itself lives in js/extra/<name>.js (every file there is
imported automatically, and every css/extra/*.css is linked).
"""
import html as _html
import json
import re as _re

import deck

S = []
HELD = {}       # group name -> slides kept aside until a later content file places them
_into = [S]



def panel(*rows, controls=True, readouts=True, before='', media='', after=''):
    """Scene panel markup. Each row is a view kind, or a tuple/list of kinds placed side by side.
    Kinds: 'view' (takes the free height), 'short' (a low strip, 16:6), 'tall' (4:3), 'square'.
    panel('view') is PANEL_1; panel(('view', 'view')) is PANEL_TWIN; panel('view', 'short') is PANEL_MAIN_STRIP.
    Views are numbered in reading order (left to right, top to bottom): views[0], views[1], ... in the scene code.
    before: HTML above the views (a transcript, a row of chips, or hidden data such as data(...) / image(...)).
    media:  hidden media for the scene after the views, such as audio(...) or image(...).
    after:  HTML below the readouts, such as note(...) for a credit line."""
    def one(kind):
        if kind not in ('view', 'short', 'tall', 'square'):
            raise ValueError(f'unknown view kind {kind!r}: use view, short, tall or square')
        return '<div class="view"></div>' if kind == 'view' else f'<div class="view view--{kind}"></div>'
    out = []
    for row in rows:
        if isinstance(row, (tuple, list)):
            inner = ''.join(one(k) for k in row)
            # side-by-side full views share the free height; a row of short strips stays short
            out.append(f'<div class="pair">{inner}</div>' if all(k == 'short' for k in row) else f'<div class="views">{inner}</div>')
        else:
            out.append(one(row))
    return (before + ''.join(out) + media + ('<div class="controls"></div>' if controls else '')
            + ('<div class="readouts"></div>' if readouts else '') + after)


def audio(src, cls='', **data):
    """A hidden <audio> clip for a scene (put it in panel(media=...)). The scene finds it with
    root.querySelector('audio'); the single-file build inlines src. data: extra data-* attributes, values
    JSON-encoded unless they are strings (audio(src, words=[...]) gives data-words="[...]")."""
    attrs = f' class="{cls}"' if cls else ''
    attrs += ''.join(f' data-{k}="{_html.escape(v if isinstance(v, str) else json.dumps(v), quote=True)}"' for k, v in data.items())
    return f'<audio src="{src}" preload="auto" hidden{attrs}></audio>'


def image(src, cls='scene-img', alt=''):
    """A hidden <img> whose pixels a scene reads (root.querySelector('.scene-img')); the single-file build inlines src.
    A scene that draws it falls back to a raster image in the vector PDF."""
    return f'<img class="{cls}" src="{src}" alt="{alt}" hidden>'


def data(value, cls='scene-data'):
    """Numbers computed here at build time, handed to the scene as JSON: sceneData(root) in js/core.js reads them back.
    Use it for anything worth computing once in Python (a fitted model, a table, timings from a file)."""
    body = json.dumps(value, separators=(",", ":")).replace('</', '<\\/')  # a "</script>" in a string would end the block
    return f'<script type="application/json" class="{cls}">{body}</script>'


def note(text_html, cls='panel__note'):
    """A small line under the readouts, for a credit or a caveat (panel(after=note(...)))."""
    return f'<p class="{cls}">{text_html}</p>'


PANEL_1 = panel('view')
PANEL_TWIN = PANEL_2 = panel(('view', 'view'))
PANEL_STACK = panel('view', 'view')
PANEL_MAIN_STRIP = panel('view', 'short')
PANEL_MAIN_PAIR = panel('view', ('short', 'short'))


def hold(name=None):
    """Background slides can live in their own file but appear inside the part that first needs them."""
    _into[0] = S if name is None else HELD.setdefault(name, [])


def place(name):
    S.extend(HELD.pop(name))


_KW = {'js': 'const|let|var|new|function|return|for|if|else|import|from|export|true|false|null',
       'c': 'int|float|void|return|for|if|else|const'}


def code(src, hot=(), lang='js'):
    """A numbered listing with some lines lit: hot is the 1-based line numbers to highlight, the rest are dimmed.
    For code that drives a scene, see src/content/30_code.py: one step, and the scene relights the lines from a Step slider.
    lang: 'js' or 'c' (keyword set only)."""
    kw = _KW[lang]
    pat = _re.compile(rf"""(?P<com>//.*)|(?P<str>'[^']*'|"[^"]*")|(?P<kw>\b(?:{kw})\b)|(?P<fn>\b[A-Za-z_]\w*(?=\())|(?P<num>\b\d+\b)|(?P<other>[\s\S])""")
    rows = []
    for n, line in enumerate(src.split('\n'), 1):
        toks = ''.join(_html.escape(m.group(0)) if m.lastgroup == 'other' else f'<span class="c-{m.lastgroup}">{_html.escape(m.group(0))}</span>' for m in pat.finditer(line))
        rows.append(f'<span class="code__line{" is-hot" if n in hot else ""}"><span class="code__no">{n}</span>{toks or " "}</span>')
    return '<pre class="step__code step__code--c step__code--lines">' + ''.join(rows) + '</pre>'


_PSEUDO_KW = 'for each|for|while|do|if|then|else|repeat|until|return|to|and|or|not'


def pseudo(n, name, src):
    """A pseudocode box, "Algorithm n: name". src: one step per line, two spaces of indent per level; lines that start
    with "Input:" or "Output:" are the unnumbered header. $..$ is LaTeX maths and $$..$$ the same in display style;
    js/blocks.js typesets it as MathML (the subset is listed in js/tex.js), so it stays selectable text.
    Keywords in the numbered steps are set bold."""
    def words(t):
        return _re.sub(rf'\b({_PSEUDO_KW})\b', r'<b>\1</b>', _html.escape(t))

    def line(t, bold=True):
        out = []
        for i, part in enumerate(_re.split(r'(\$\$.+?\$\$|\$.+?\$)', t)):
            if i % 2 == 0:
                out.append(words(part) if bold else _html.escape(part))
            elif part.startswith('$$'):
                out.append(f'<span class="tex tex--display">{_html.escape(part[2:-2])}</span>')
            else:
                out.append(f'<span class="tex">{_html.escape(part[1:-1])}</span>')
        return ''.join(out)

    rows, no = [], 0
    for raw in src.strip('\n').split('\n'):
        t = raw.lstrip(' ')
        head = _re.match(r'(Input|Output):\s*(.*)', t)
        if head:
            rows.append(f'<div class="pseudo__line pseudo__line--io"><b>{head.group(1)}:</b> {line(head.group(2), bold=False)}</div>')
            continue
        no += 1
        depth = (len(raw) - len(t)) // 2
        rows.append(f'<div class="pseudo__line" data-indent="{depth}" style="--indent: {depth}"><span class="pseudo__no">{no}</span>{line(t)}</div>')
    return f'<figure class="pseudo"><figcaption><b>Algorithm {n}</b> {_html.escape(name)}</figcaption>{"".join(rows)}</figure>'


_KEY_NAMES = {'→': 'ArrowRight', '←': 'ArrowLeft', '↑': 'ArrowUp', '↓': 'ArrowDown', 'Space': ' ', 'Esc': 'Escape'}


def keys(*rows):
    """Keycaps and what they do, as a figure. rows: (labels, what, main), e.g. (['→', 'Space'], '<b>Next</b>', True);
    main=True paints the keys in the accent colour. Each keycap is a button that sends its key to the deck
    (js/blocks.js), so a click does exactly what the key does."""
    plain = lambda t: _re.sub(r'<[^>]+>', '', t)  # noqa: E731
    body = ''.join(
        f'<dt{" class=is-main" if main else ""}>'
        + ''.join(f'<button type="button" data-key="{_KEY_NAMES.get(k, k)}" aria-label="{plain(what)}"><kbd>{k}</kbd></button>' for k in ks)
        + f'</dt><dd>{what}</dd>' for ks, what, main in rows)
    return f'<dl class="keys" aria-label="Keyboard shortcuts">{body}</dl>'


def stack(*figs):
    """Several figures (SVG, pseudo() boxes, images) one above the other in a text slide's figure column."""
    return '<div class="fig-stack">' + ''.join(figs) + '</div>'


def by_theme(dark, light):
    """A word that depends on the theme, such as "brighter" on the dark page and "darker" on the light one."""
    return f'<span class="on-dark">{dark}</span><span class="on-light">{light}</span>'


def ul(*items):
    return '<ul>' + ''.join(f'<li>{i}</li>' for i in items) + '</ul>'


def recipe(*cells):
    return '<div class="recipe">' + ''.join(f'<div><h3>{h}</h3><p>{p}</p></div>' for h, p in cells) + '</div>'


def logos():
    if not deck.LOGOS:
        return ''
    imgs = []
    for src, alt, theme in deck.LOGOS:
        cls = f' class="on-{theme}"' if theme else ''
        imgs.append(f'<img{cls} src="{src}" alt="{alt}">')
    return '<p class="slide__logos">' + ''.join(imgs) + '</p>'


def byline(speaker=None, lines=None, with_logos=True):
    """Speaker, affiliation lines and logos, from deck.py unless given."""
    speaker = deck.SPEAKER if speaker is None else speaker
    lines = deck.AFFILIATIONS if lines is None else lines
    body = ''.join(f'<p>{x}</p>' for x in lines)
    return f'<div class="slide__by"><p class="slide__speaker">{speaker}</p>{body}{logos() if with_logos else ""}</div>'


def step(head, body, show=None, controls=None, readouts=None, set=None, press=None, wide=False):
    return dict(head=head, body=body if body.lstrip().startswith('<') else f'<p>{body}</p>', show=show, controls=controls, readouts=readouts, set=set, press=press, wide=wide)


def title(sid, h, lead, by=''):
    _into[0].append(dict(kind='title', id=sid, title=h, lead=lead, by=by))


def divider(sid, big, h, meta, *items, where=None, nav=None):
    _into[0].append(dict(kind='divider', id=sid, big=big, title=h, meta=meta, body=ul(*items) if items else '', where=where, nav=nav))


def subsection(label):
    """Start a subsection of the current section: a tab on the right of the top navigation for the slides that follow."""
    _into[0].append(dict(kind='subsection', label=label))


def section(label):
    """Bottom-bar label for the slides that follow (e.g. 'Wrap-up'), without a divider slide."""
    _into[0].append(dict(kind='section', label=label))


def text(sid, h, body, num='', fig=None, fig_wide=False, nav=None):
    _into[0].append(dict(kind='text', id=sid, title=h, body=body, num=num, fig=fig, fig_wide=fig_wide, nav=nav))


def scene(sid, num, h, *steps, panel=None, use=None, extra=None, nav=None):
    """use: id of another scene slide whose panel markup (and scene code) this slide shares.
    extra: one more view for this slide only, placed before the controls."""
    if steps and isinstance(steps[0], str):  # short form: bullets, one step
        steps = [step('', ul(*steps))]
    if len(steps) != 1:
        raise ValueError(f"scene '{sid}' has {len(steps)} steps; a slide is one page with exactly one step "
                         "(play sequences inside the panel, or make a new slide)")
    _into[0].append(dict(kind='scene', id=sid, num=num, title=h, steps=list(steps), panel=panel, use=use, extra=extra, nav=nav))


def step_attrs(st):
    a = ''
    if st['show'] is not None:
        a += f' data-show="{",".join(str(i) for i in st["show"])}"'
    if st.get('wide'):
        a += ' data-wide="1"'
    for key in ('controls', 'readouts', 'set', 'press'):
        if st[key] is not None:
            a += f" data-{key}='{json.dumps(st[key]).replace(chr(39), '&#39;')}'"
    return a
