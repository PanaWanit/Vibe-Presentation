#!/usr/bin/env -S uv run
"""Generate index.html (the slide deck) and js/scenes.js.

Deck settings live in deck.py; slide text in content/*.py, read in file-name order; api.py
documents the helpers. Scene code lives in js/extra/*.js, extra styles in css/extra/*.css.
Run from the project root:  uv run src/build.py
With a prefix argument (uv run src/build.py 20) it builds preview-20.html from content/20_*.py only
(plus js/extra/20*.js and css/extra/20*.css).
With "templates" (uv run src/build.py templates) it builds preview-templates.html, a gallery of every template in
templates/ (order and groups from templates/gallery.py); "templates zoom 3d" builds only those.
With --single it also packs the page into one self-contained file, dist/<deck.SLUG>.html (src/bundle.py);
with a prefix or "templates" too, as dist/<deck.SLUG>-<prefix>.html.
For live reload while editing, run uv run src/dev.py instead.
"""
import base64
import html
import os
import re
import runpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import api  # noqa: E402
import deck  # noqa: E402

VERSION = 58  # bump to defeat browser caches after a change

# ---------------------------------------------------------------- content
CONTENT = HERE / 'content'     # the deck's slides, read in file-name order
TEMPLATES = ROOT / 'templates'  # one folder per template: slide.py, scene.js, style.css (both optional)
ARGS = [a for i, a in enumerate(sys.argv[1:], 1) if not a.startswith('-') and sys.argv[i - 1] != '-o']  # -o <file> is bundle.py's
SINGLE = '--single' in sys.argv
ONLY = '-'.join(ARGS)           # '' for the whole deck; names the preview page otherwise
if ARGS[:1] == ['templates']:
    # template gallery: every folder in templates/ must be listed in gallery.py, so none is left unbuilt
    groups = runpy.run_path(str(TEMPLATES / 'gallery.py'))['GROUPS']
    listed = [n for _, names in groups for n in names]
    found = sorted(d.name for d in TEMPLATES.iterdir() if (d / 'slide.py').exists())
    pick = ARGS[1:]
    if not pick and sorted(listed) != found:
        raise SystemExit(f'templates/gallery.py and templates/ disagree: listed only {sorted(set(listed) - set(found))}, '
                         f'unlisted {sorted(set(found) - set(listed))}')
    unknown = sorted(set(pick) - set(found))
    if unknown:
        raise SystemExit(f'no such template: {unknown}; there are {found}')
    if not pick:
        api.title('templates', 'Templates',
                  'Every slide kind and layout. Copy one into the deck with <code>uv run src/new.py &lt;template&gt; &lt;slide-id&gt;</code>.',
                  by=api.byline())
    names = []
    for label, group in groups:
        group = [n for n in group if not pick or n in pick]
        if group and not pick:
            api.section(label)
        for n in group:
            api.subsection(n)
            runpy.run_path(str(TEMPLATES / n / 'slide.py'))
            names.append(n)
    JS = [TEMPLATES / n / 'scene.js' for n in names if (TEMPLATES / n / 'scene.js').exists()]
    CSS = [TEMPLATES / n / 'style.css' for n in names if (TEMPLATES / n / 'style.css').exists()]
else:
    for f in sorted(CONTENT.glob(f'{ONLY}*.py')):
        runpy.run_path(str(f))
    JS = sorted((ROOT / 'js' / 'extra').glob('*.js'))
    CSS = sorted((ROOT / 'css' / 'extra').glob('*.css'))
    if ONLY:
        # a preview loads the scene files whose demo('<id>') is on the page, whatever their file names; helper
        # modules come along through their imports. Every css/extra file is linked (each is scoped to its slide ids).
        page_ids = {s['id'] for s in api.S if 'id' in s}
        JS = [f for f in JS if page_ids & set(re.findall(r'''\bdemo\(\s*['"]([^'"]+)['"]''', f.read_text()))]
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
    return f'<div class="demo__panel well">{inner}</div>'


# ---------------------------------------------------------------- render
out, menu, where = [], [], deck.FIRST_SECTION
# top navigation. Sections: each divider or section(). Subsections: each subsection('Name'); a section without
# any gets one subsection per slide (named by nav= or the slide title). Title slides belong to neither.
strip = lambda t: html.unescape(re.sub(r'<[^>]+>', '', t))  # noqa: E731  plain text: every use escapes it again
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

# favicon inlined as a data URI so the single-file build carries it too; web fonts from deck.FONT_LINKS
_icon = getattr(deck, 'FAVICON', 'img/favicon.svg')
ICON_LINK = (f'<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,{base64.b64encode((ROOT / _icon).read_bytes()).decode()}">'
             if _icon else '<link rel="icon" href="data:,">')
FONTS = ''.join(f'\n  <link href="{html.escape(u, quote=True)}" rel="stylesheet">' for u in getattr(deck, 'FONT_LINKS', []))
# css/blocks.css and js/blocks.js: styles and scripts of the api.py building blocks (pseudo, keys, stack), on every page
# link previews (Open Graph / Twitter card) from deck.SITE_URL and deck.PREVIEW_IMAGE
_site, _img = getattr(deck, 'SITE_URL', ''), getattr(deck, 'PREVIEW_IMAGE', '')
_og = [('og:type', 'website'), ('og:title', deck.TITLE), ('og:description', deck.DESCRIPTION)]
if _site:
    _og.append(('og:url', _site))
if _site and _img:
    _og += [('og:image', _site.rstrip('/') + '/' + _img), ('og:image:width', '1280'), ('og:image:height', '640')]
OG = ''.join(f'<meta property="{k}" content="{html.escape(v, quote=True)}">\n  ' for k, v in _og)
OG += f'<meta name="twitter:card" content="{"summary_large_image" if _site and _img else "summary"}">\n  '
extra_css = ''.join(f'\n  <link rel="stylesheet" href="{f.relative_to(ROOT).as_posix()}?v={VERSION}">' for f in [ROOT / 'css' / 'blocks.css', *CSS])
PAGE = f'''<!doctype html>
<html lang="{deck.LANG}" style="--aspect-w: {ASPECT_W}; --aspect-h: {ASPECT_H}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(deck.TITLE)}</title>
  <meta name="description" content="{html.escape(deck.DESCRIPTION, quote=True)}">
  {OG}{ICON_LINK}{FONTS}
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
    <button class="tools__item" id="deck-landscape" type="button" role="menuitemcheckbox" hidden></button>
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
def module_path(f):  # import specifier of f from js/scenes.js: ./extra/x.js, or ../templates/x/scene.js
    rel = Path(os.path.relpath(f, ROOT / 'js')).as_posix()
    return rel if rel.startswith('../') else './' + rel


extras = ''.join(f"import '{module_path(f)}?v={VERSION}';\n" for f in [ROOT / 'js' / 'blocks.js', *JS])
(ROOT / 'js' / f'scenes{SUFFIX}.js').write_text(f'''// Generated by src/build.py. Every live scene in the deck; core mounts one when its slide is first shown.
{extras}''')
n_steps = sum(len(s.get('steps', [1])) for s in slides)
print(f'{len(slides)} slides, {n_steps} key presses end to end, {sum(1 for s in slides if s["kind"] == "scene")} live scenes')
if SINGLE:  # dist/<SLUG>.html, or dist/<SLUG>-<prefix>.html for a preview (dist/<SLUG>-templates.html for the gallery)
    import bundle  # noqa: E402
    bundle.main(f'preview{SUFFIX}.html' if ONLY else 'index.html', ROOT / 'dist' / f'{deck.SLUG}{SUFFIX}.html')
