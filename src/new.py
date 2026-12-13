#!/usr/bin/env -S uv run
"""Start a new slide from a template in templates/.

    uv run src/new.py                          # list the templates
    uv run src/new.py 3d my-mesh               # src/content/79_my_mesh.py + js/extra/79_my_mesh.js (+ css/extra/...)
    uv run src/new.py twin compare-sorts 42    # choose the file-name prefix (its place in the running order)

The template's slide id (tpl-<template>) becomes your id in every copied file, so the scene code, its demo('<id>')
and any #<id> style rules stay matched. Without a prefix the slide goes after the last content file below 90
(90_close.py stays last). Nothing is overwritten. Then edit the copies, and see them with uv run src/dev.py <prefix>.
Python standard library only.
"""
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
TEMPLATES = ROOT / 'templates'
CONTENT = HERE / 'content'


def templates():
    """name -> first line of the template's docstring, in gallery order."""
    groups = {}
    exec((TEMPLATES / 'gallery.py').read_text(), groups)
    out = {}
    for _, names in groups['GROUPS']:
        for n in names:
            if not (TEMPLATES / n / 'slide.py').exists():
                continue
            src = (TEMPLATES / n / 'slide.py').read_text()
            m = re.match(r'\s*"""(.*?)(?:\n|""")', src)
            out[n] = m.group(1).strip() if m else ''
    return out


def next_prefix():
    nums = [int(m.group(1)) for f in CONTENT.glob('*.py') if (m := re.match(r'(\d+)_', f.name)) and int(m.group(1)) < 90]
    n = (max(nums) + 1) if nums else 10
    if n >= 90:
        raise SystemExit('no free prefix below 90: pass one, e.g. uv run src/new.py <template> <id> 85')
    return f'{n:02d}'


def main():
    args = sys.argv[1:]
    known = templates()
    if not args or args[0] in ('-h', '--help'):
        print(__doc__.strip().split('\n\n')[0] + '\n')
        width = max(len(n) for n in known)
        for n, line in known.items():
            print(f'  {n:<{width}}  {line}')
        print('\nPreview them all: uv run src/dev.py templates')
        return
    if len(args) < 2:
        raise SystemExit('usage: uv run src/new.py <template> <slide-id> [prefix]')
    name, sid = args[0], args[1]
    prefix = args[2] if len(args) > 2 else next_prefix()
    if name not in known:
        raise SystemExit(f'no template {name!r}; there are: {", ".join(known)}')
    if not re.fullmatch(r'[a-z][a-z0-9-]*', sid):
        raise SystemExit(f'slide id {sid!r}: use lower case letters, digits and dashes, starting with a letter')
    if not re.fullmatch(r'\d+', prefix):
        raise SystemExit(f'prefix {prefix!r}: use digits, such as 42')
    taken = re.compile(rf"""\b(?:scene|text|divider|title)\(\s*['"]{re.escape(sid)}['"]""")
    for f in CONTENT.glob('*.py'):
        if taken.search(f.read_text()):
            raise SystemExit(f'slide id {sid!r} is already used in {f.relative_to(ROOT)}')

    stem = f'{prefix}_{sid.replace("-", "_")}'
    src_dir = TEMPLATES / name
    plan = [(src_dir / 'slide.py', CONTENT / f'{stem}.py'),
            (src_dir / 'scene.js', ROOT / 'js' / 'extra' / f'{stem}.js'),
            (src_dir / 'style.css', ROOT / 'css' / 'extra' / f'{stem}.css')]
    plan = [(a, b) for a, b in plan if a.exists()]
    for _, dst in plan:
        if dst.exists():
            raise SystemExit(f'{dst.relative_to(ROOT)} exists already; pick another id or prefix')
    for src, dst in plan:
        text = src.read_text().replace(f'tpl-{name}', sid)
        if src.suffix == '.js':
            text = text.replace("'../../js/", "'../").replace('"../../js/', '"../')   # templates/<name>/ is two levels down, js/extra/ one
        # header comments name the template's own files; point them at the copies
        text = (text.replace(f'templates/{name}/slide.py', f'src/content/{stem}.py').replace(f'templates/{name}/scene.js', f'js/extra/{stem}.js')
                .replace(f'templates/{name}/style.css', f'css/extra/{stem}.css'))
        dst.write_text(text)
        print(f'wrote {dst.relative_to(ROOT)}')
    print(f'\nPreview: uv run src/dev.py {prefix}    Whole deck: uv run src/dev.py')


if __name__ == '__main__':
    main()
