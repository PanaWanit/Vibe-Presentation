#!/usr/bin/env -S uv run
"""Generate index.html (the slide deck) and js/scenes.js.

Deck settings live in deck.py; slide text in content/*.py, read in file-name order; api.py
documents the helpers. Scene code lives in js/extra/*.js, extra styles in css/extra/*.css.
Run from the project root:  uv run src/build.py
With a prefix argument (uv run src/build.py 20) it builds preview-20.html from content/20_*.py only
(plus js/extra/20*.js and css/extra/20*.css).
With --single it also packs the deck into one self-contained file, dist/<deck.SLUG>.html (src/bundle.py).
For live reload while editing, run uv run src/dev.py instead.
"""
import base64
import html
import re
import runpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import api  # noqa: E402
import deck  # noqa: E402

VERSION = 48  # bump to defeat browser caches after a change

# ---------------------------------------------------------------- content
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
SINGLE = '--single' in sys.argv
ONLY = ARGS[0] if ARGS else ''
for f in sorted((HERE / 'content').glob(f'{ONLY}*.py')):
    runpy.run_path(str(f))
S = api.S
if api.HELD and not ONLY:
    raise SystemExit(f'held slide groups never placed: {sorted(api.HELD)}')
slides = [s for s in S if s['kind'] not in ('section', 'subsection')]
ids = [s['id'] for s in slides]
dupes = {i for i in ids if ids.count(i) > 1}
if dupes:
    raise SystemExit(f'duplicate slide ids: {sorted(dupes)}')
PANELS = {s['id']: s['panel'] for s in slides if s['kind'] == 'scene' and s['panel'] is not None}


def panel(s):
    inner = s['panel'] if s['panel'] is not None else PANELS.get(s.get('use') or s['id'])
    if inner is None:
        raise SystemExit(f'no panel markup for scene {s["id"]}: pass panel=api.PANEL_1 (or PANEL_2, or your own)')
    if s.get('extra'):  # one more view for this slide only, placed before the controls
        assert '<div class="controls">' in inner
        inner = inner.replace('<div class="controls">', s['extra'] + '<div class="controls">', 1)
    # two short plots in a row sit side by side on a slide
    short = r'<div class="view view--short"></div>'
    inner = re.sub(rf'({short})(\s*)({short})', r'<div class="pair">\1\2\3</div>', inner)
    return f'<div class="demo__panel well">{inner}</div>'


# ---------------------------------------------------------------- render
out, menu, where = [], [], deck.FIRST_SECTION
# top navigation. Sections: each divider or section(). Subsections: each subsection('Name'); a section without
# any gets one subsection per slide (named by nav= or the slide title). Title slides belong to neither.
strip = lambda t: re.sub(r'<[^>]+>', '', t)  # noqa: E731
sections = [dict(label=deck.FIRST_SECTION, slides=[], subs=[], explicit=False)]
place = {}  # slide id -> (section index, subsection index or None)
for s in S:
    if s['kind'] == 'section':
        sections.append(dict(label=s['label'], slides=[], subs=[], explicit=False))
    elif s['kind'] == 'subsection':
        sec = sections[-1]
        sec['explicit'] = True
        sec['subs'].append(dict(label=s['label'], ids=[]))
    else:
        if s['kind'] == 'divider':
            sections.append(dict(label=s.get('nav') or strip(s['title']), slides=[], subs=[], explicit=False))
        sec = sections[-1]
        if s['kind'] != 'title':
            sec['slides'].append(s)
        sub = sec['subs'][-1] if sec['explicit'] and sec['subs'] and s['kind'] not in ('title', 'divider') else None
        if sub is not None:
            sub['ids'].append(s['id'])
        place[s['id']] = (len(sections) - 1, len(sec['subs']) - 1 if sub is not None else None)
for k, sec in enumerate(sections):
    if not sec['explicit']:
        for sl in sec['slides']:
            if sl['kind'] != 'divider':
                sec['subs'].append(dict(label=sl.get('nav') or strip(sl['title']), ids=[sl['id']]))
                place[sl['id']] = (k, len(sec['subs']) - 1)
    sec['subs'] = [x for x in sec['subs'] if x['ids']]  # a subsection() with no slides after it shows nothing

for s in S:
    if s['kind'] in ('section', 'subsection'):
        if s['kind'] == 'section':
            where = s['label']
        continue
    plain = strip(s['title'])
    if s['kind'] == 'divider':
        where = s.get('where') or f"Part {s['big']}: {plain}"
    sec_k, sub_k = place[s['id']]
    num = s.get('num') or s.get('big') or ''
    loc = where + (', ' + num if s['kind'] in ('scene', 'text') and num else '')
    attrs = f'id="{s["id"]}" data-title="{html.escape(plain, quote=True)}" data-where="{html.escape(loc, quote=True)}" data-sec="{sec_k}" data-sub="{'' if sub_k is None else sub_k}"'
    if s['kind'] == 'title':
        out.append(f'''<section class="slide slide--title" {attrs}>
  <h1>{s['title']}</h1>
  <p class="lead">{s['lead']}</p>
  {s.get('by', '')}
</section>''')
    elif s['kind'] == 'divider':
        out.append(f'''<section class="slide slide--divider" {attrs}>
  <div class="slide__big" aria-hidden="true">{s['big']}</div>
  <div>
    <h2>{s['title']}</h2>
    <p class="slide__meta">{s['meta']}</p>
    {s['body']}
  </div>
</section>''')
    elif s['kind'] == 'text':
        n = f'<span class="slide__num">{s["num"]}</span>\n  ' if s['num'] else ''
        if s.get('fig'):
            wide = ' slide--fig-wide' if s.get('fig_wide') else ''
            out.append(f'''<section class="slide slide--text slide--fig{wide}" {attrs}>
  <div class="slide__words">{n}<h2>{s['title']}</h2>
  {s['body']}</div>
  <div class="slide__fig">{s['fig']}</div>
</section>''')
        else:
            out.append(f'''<section class="slide slide--text" {attrs}>
  {n}<h2>{s['title']}</h2>
  {s['body']}
</section>''')
    else:
        steps = []
        for st in s['steps']:
            head = f'<h3>{st["head"]}</h3>' if st['head'] else ''
            steps.append(f'<div class="step"{api.step_attrs(st)}>{head}{st["body"]}</div>')
        out.append(f'''<section class="slide slide--scene" {attrs}>
  <div class="slide__text">
    <span class="slide__num">{s['num']}</span>
    <h2>{s['title']}</h2>
    <div class="steps">
      {(chr(10) + '      ').join(steps)}
    </div>
  </div>
  {panel(s)}
</section>''')
    cls = ' class="menu__head"' if s['kind'] == 'divider' else ''
    menu.append(f'<li{cls}><a href="#{s["id"]}"><span>{num}</span><span>{html.escape(plain)}</span></a></li>')

# page number, bottom right of each slide (hidden on the first one by css)
out = [o[:o.rindex('</section>')] + f'  <span class="slide__page" aria-hidden="true">{i + 1}</span>\n</section>' for i, o in enumerate(out)]
ASPECT_W, ASPECT_H = getattr(deck, 'ASPECT', (16, 9))
LOCK = 'true' if getattr(deck, 'LOCK_ASPECT', False) else 'false'
BAR_AUTO = 'true' if getattr(deck, 'BAR_AUTOHIDE', False) else 'false'

def tab(cls, label, href, **data):
    attrs = ''.join(f' data-{k}="{v}"' for k, v in data.items())
    return f'<li class="{cls}"{attrs}><a href="#{href}">{html.escape(strip(label))}</a></li>'


sec_tabs, sub_groups = [], []
for k, sec in enumerate(sections):
    if not sec['slides']:
        continue
    sec_tabs.append(tab('topnav__tab', sec['label'], sec['slides'][0]['id'], sec=k))
    subs = ''.join(tab('topnav__tab', sub['label'], sub['ids'][0], sub=j) for j, sub in enumerate(sec['subs']))
    sub_groups.append(f'<ol class="topnav__subs" data-sec="{k}">{subs}</ol>')
topnav = (f'<nav class="topnav" aria-label="Sections"><ol class="topnav__secs">{"".join(sec_tabs)}</ol>'
          f'<span class="topnav__sep" aria-hidden="true"></span><div class="topnav__right">{"".join(sub_groups)}</div></nav>'
          if getattr(deck, 'TOP_NAV', True) and sec_tabs else '')

mark = ''
if deck.MARK:
    light, dark = deck.MARK
    mark = f'<div class="deck__mark" aria-hidden="true"><img class="on-light" src="{light}" alt=""><img class="on-dark" src="{dark}" alt=""></div>'

# favicon inlined as a data URI so the single-file build carries it too
FAVICON = 'data:image/svg+xml;base64,' + base64.b64encode((ROOT / 'img' / 'favicon.svg').read_bytes()).decode()
extra_css = ''.join(f'\n  <link rel="stylesheet" href="css/extra/{f.name}?v={VERSION}">' for f in sorted((ROOT / 'css' / 'extra').glob(f'{ONLY}*.css')))
PAGE = f'''<!doctype html>
<html lang="{deck.LANG}" style="--aspect-w: {ASPECT_W}; --aspect-h: {ASPECT_H}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(deck.TITLE)}</title>
  <meta name="description" content="{html.escape(deck.DESCRIPTION, quote=True)}">
  <link rel="icon" type="image/svg+xml" href="{FAVICON}">
  <link rel="preconnect" href="https://api.fontshare.com">
  <link href="https://api.fontshare.com/v2/css?f[]=boska@500&display=swap" rel="stylesheet">
  <link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500&family=Geist+Mono&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="css/site.css?v={VERSION}">
  <link rel="stylesheet" href="css/slides.css?v={VERSION}">{extra_css}
  <script>document.documentElement.classList.add('js'); (function () {{ var t = 'light'; try {{ t = localStorage.getItem('deck-theme') || 'light'; }} catch (e) {{}} document.documentElement.dataset.theme = t; var l = {LOCK}; try {{ var v = localStorage.getItem('deck-lock'); if (v !== null) l = v === '1'; }} catch (e) {{}} document.documentElement.classList.toggle('is-locked', l); var b = {BAR_AUTO}; try {{ var w = localStorage.getItem('deck-bar'); if (w !== null) b = w === 'auto'; }} catch (e) {{}} document.documentElement.classList.toggle('bar-auto', b); }})();</script>
  <script type="importmap">{{ "imports": {{ "three": "./vendor/three.module.min.js", "three/addons/": "./vendor/addons/" }} }}</script>
</head>
<body data-deck="{html.escape(deck.SHORT, quote=True)}">
  <!-- generated by src/build.py: edit src/deck.py and src/content, then run it again -->
  <main class="deck">
{chr(10).join(out)}
  {topnav}
  </main>

  {mark}

  <div class="bar">
    <button class="btn btn--icon" id="deck-tools-btn" type="button" popovertarget="deck-tools" aria-haspopup="menu" aria-label="Menu" title="Menu"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
    <span class="bar__where"></span>
    <button class="bar__clock" type="button" title="Time since the first slide change. Click to restart." aria-label="Elapsed time, click to restart">0:00</button>
    <span class="bar__count"></span>
    <span class="btn-row"><button class="btn" id="deck-prev" type="button" aria-label="Previous step or slide">Back</button><button class="btn btn--primary" id="deck-next" type="button" aria-label="Next step or slide">Next</button></span>
    <span class="bar__progress" aria-hidden="true"></span>
  </div>

  <div class="tools" id="deck-tools" popover role="menu" aria-label="Deck menu">
    <button class="tools__item" id="deck-menu" type="button" role="menuitem" aria-haspopup="dialog"></button>
    <button class="tools__item" id="deck-pdf" type="button" role="menuitem"></button>
    <hr>
    <button class="tools__item" id="deck-full" type="button" role="menuitemcheckbox"></button>
    <button class="tools__item" id="deck-lock" type="button" role="menuitemcheckbox"></button>
    <button class="tools__item" id="deck-bar" type="button" role="menuitemcheckbox"></button>
    <button class="tools__item" id="deck-theme" type="button" role="menuitemcheckbox"></button>
  </div>

  <dialog class="menu" aria-label="All slides">
    <h2>All slides</h2>
    <ol>
{chr(10).join(menu)}
    </ol>
  </dialog>

  <script type="module" src="js/deck.js?v={VERSION}"></script>
  <script type="module" src="js/scenes.js?v={VERSION}"></script>
</body>
</html>
'''
SUFFIX = f'-{ONLY}' if ONLY else ''
(ROOT / (f'preview{SUFFIX}.html' if ONLY else 'index.html')).write_text(PAGE.replace('js/scenes.js', f'js/scenes{SUFFIX}.js'))
extras = ''.join(f"import './extra/{f.name}?v={VERSION}';\n" for f in sorted((ROOT / 'js' / 'extra').glob(f'{ONLY}*.js')))
(ROOT / 'js' / f'scenes{SUFFIX}.js').write_text(f'''// Generated by src/build.py. Every live scene in the deck; core mounts one when its slide is first shown.
{extras}''')
n_steps = sum(len(s.get('steps', [1])) for s in slides)
print(f'{len(slides)} slides, {n_steps} key presses end to end, {sum(1 for s in slides if s["kind"] == "scene")} live scenes')
if SINGLE:
    if ONLY:
        raise SystemExit('--single packs the whole deck: run it without a prefix')
    import bundle  # noqa: E402
    bundle.main()
