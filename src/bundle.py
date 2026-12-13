#!/usr/bin/env -S uv run
"""Pack the built deck (index.html and everything it loads) into one self-contained HTML file.

    uv run src/build.py && uv run src/bundle.py          # -> dist/<deck.SLUG>.html
    uv run src/bundle.py -o talk.html                      # choose the output path

The result opens by double-click (file://), no server needed:
  - stylesheets (with their @imports) become <style> blocks
  - images and audio referenced from HTML (<img>, <audio>, <source> src) become data: URIs
  - every JS module (deck, scenes, core, three.js) becomes a data: URL in the import map, and
    relative imports are rewritten to import-map names, so modules resolve without a server
Web fonts still load from the internet when available; offline, the system fallbacks in
tokens.css are used.
"""
import base64
import json
import mimetypes
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import deck  # noqa: E402

PREFIX = '@deck/'  # import-map name for a project file: @deck/js/core.js


def data_uri(path):
    mime = mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
    return f'data:{mime};base64,{base64.b64encode(path.read_bytes()).decode()}'


def local(ref, base):
    """Project file for a relative reference (query and hash dropped), or None for external/data refs."""
    if re.match(r'^(?:[a-z]+:|//|#)', ref):
        return None
    p = (base / ref.split('?')[0].split('#')[0]).resolve()
    return p if p.is_file() else None


# ---------------------------------------------------------------- CSS
def css_text(path, seen=None):
    seen = seen if seen is not None else set()
    if path in seen:
        return ''
    seen.add(path)
    text = path.read_text()

    def imp(m):
        p = local(m.group(1), path.parent)
        return css_text(p, seen) if p else m.group(0)
    text = re.sub(r'@import\s+url\(\s*["\']?([^"\')]+)["\']?\s*\)\s*;', imp, text)

    def url(m):
        p = local(m.group(2), path.parent)
        return f'url("{data_uri(p)}")' if p else m.group(0)
    return re.sub(r'url\(\s*(["\']?)([^"\')]+)\1\s*\)', url, text)


# ---------------------------------------------------------------- JS modules
def main(page_name='index.html', out=None):
    """Pack page_name (index.html, or a preview-*.html page) into out (default dist/<deck.SLUG>.html)."""
    out = out or ROOT / 'dist' / f'{deck.SLUG}.html'
    if '-o' in sys.argv:
        out = Path(sys.argv[sys.argv.index('-o') + 1]).resolve()
    page_path = ROOT / page_name
    if not page_path.exists():
        raise SystemExit(f'{page_name} not found: run uv run src/build.py first')
    page = page_path.read_text()

    # the page's import map: bare names (three, three/addons/) -> project files
    m = re.search(r'<script type="importmap">(.*?)</script>', page, re.S)
    base_map = json.loads(m.group(1))['imports'] if m else {}

    def resolve(spec, base):
        """Project file a specifier points to, through the page's import map for bare names."""
        if spec.startswith(('./', '../', '/')):
            return local(spec, base)
        for key, target in base_map.items():
            if spec == key or (key.endswith('/') and spec.startswith(key)):
                return local(target + spec[len(key):], ROOT)
        return None

    modules = {}  # name -> data URL

    def add_module(path):
        name = PREFIX + path.relative_to(ROOT).as_posix()
        if name in modules:
            return name
        modules[name] = ''  # placeholder: stops import cycles
        src = path.read_text()

        def rewrite(mm):
            p = resolve(mm.group(3), path.parent)
            return f'{mm.group(1)}{mm.group(2)}{add_module(p)}{mm.group(2)}' if p else mm.group(0)
        # static `import ... from '...'`, `export ... from '...'`, side-effect `import '...'`, dynamic `import('...')`
        src = re.sub(r'''(\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"\n]+)\2''', rewrite, src)
        modules[name] = 'data:text/javascript;base64,' + base64.b64encode(src.encode()).decode()
        return name

    # ---------------------------------------------------------------- page
    def link(mm):
        p = local(mm.group(1), ROOT)
        return f'<style>\n{css_text(p)}\n</style>' if p else mm.group(0)
    page = re.sub(r'<link rel="stylesheet" href="([^"]+)">', link, page)

    def img(mm):
        p = local(mm.group(2), ROOT)
        return f'{mm.group(1)}"{data_uri(p)}"' if p else mm.group(0)
    page = re.sub(r'(<(?:img|audio|source)\b[^>]*?\bsrc=)"([^"]+)"', img, page)  # images and audio clips

    def script(mm):
        p = local(mm.group(1), ROOT)
        return f'<script type="module">import "{add_module(p)}";</script>' if p else mm.group(0)
    page = re.sub(r'<script type="module" src="([^"]+)"></script>', script, page)

    importmap = json.dumps({'imports': modules}, separators=(',', ':'))
    page = re.sub(r'<script type="importmap">.*?</script>', lambda _: f'<script type="importmap">{importmap}</script>', page, flags=re.S)
    page = page.replace('<!-- generated by src/build.py: edit src/deck.py and src/content, then run it again -->',
                        '<!-- single-file build made by src/bundle.py; edit the project and rebuild, not this file -->')

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page)
    print(f'{out.relative_to(ROOT) if out.is_relative_to(ROOT) else out}: {out.stat().st_size / 1e6:.1f} MB, {len(modules)} modules inlined')


if __name__ == '__main__':
    main()
