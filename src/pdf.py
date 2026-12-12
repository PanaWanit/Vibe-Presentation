#!/usr/bin/env -S uv run
"""Export the deck to a vector PDF without opening a browser window.

    uv run src/pdf.py                 # -> dist/<deck.SLUG>.pdf
    uv run src/pdf.py -o talk.pdf

Builds the single-file deck, opens it in headless Chrome with ?pdf (js/deck.js then lays out one page per
slide step, the same as the PDF button), waits until it is ready and prints it over the DevTools protocol.
Text and SVG stay vector; 2D canvas views are redrawn as SVG; 3D views are images. Needs Google Chrome or Chromium; set CHROME=/path/to/chrome if it
is not found.
"""
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import deck  # noqa: E402

CANDIDATES = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome',
]


def find_chrome():
    for c in [os.environ.get('CHROME')] + CANDIDATES:
        if c and (Path(c).is_file() or shutil.which(c)):
            return shutil.which(c) or c
    raise SystemExit('Chrome not found: install Google Chrome or set CHROME=/path/to/chrome')


class Chrome:
    """Minimal DevTools Protocol client over --remote-debugging-pipe (fd 3 in, fd 4 out, NUL-separated JSON)."""

    def __init__(self, exe, url, profile):
        to_chrome_r, self.to_chrome = os.pipe()
        self.from_chrome, from_chrome_w = os.pipe()

        def fds():  # in the child: fd 3 reads commands, fd 4 writes replies (dup first so the numbers cannot clash)
            a, b = os.dup(to_chrome_r), os.dup(from_chrome_w)
            os.dup2(a, 3)
            os.dup2(b, 4)
        self.proc = subprocess.Popen([
            exe, '--headless=new', '--remote-debugging-pipe', f'--user-data-dir={profile}', '--no-first-run',
            '--use-angle=swiftshader', '--enable-unsafe-swiftshader',  # WebGL without a GPU
            '--hide-scrollbars', '--window-size=1600,900', url,
        ], preexec_fn=fds, close_fds=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)  # python's own fds are close-on-exec
        os.close(to_chrome_r); os.close(from_chrome_w)
        self.buf, self.next_id = b'', 0

    def call(self, method, session=None, **params):
        self.next_id += 1
        msg = {'id': self.next_id, 'method': method, 'params': params}
        if session:
            msg['sessionId'] = session
        os.write(self.to_chrome, json.dumps(msg).encode() + b'\0')
        while True:
            while b'\0' not in self.buf:
                chunk = os.read(self.from_chrome, 1 << 20)
                if not chunk:
                    raise SystemExit('Chrome closed the connection')
                self.buf += chunk
            raw, self.buf = self.buf.split(b'\0', 1)
            reply = json.loads(raw)
            if reply.get('id') == self.next_id:
                if 'error' in reply:
                    raise SystemExit(f'{method}: {reply["error"]}')
                return reply['result']

    def close(self):
        try:
            self.call('Browser.close')
        except (SystemExit, OSError):
            pass
        try:
            self.proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.proc.kill()


def main():
    out = ROOT / 'dist' / f'{deck.SLUG}.pdf'
    if '-o' in sys.argv:
        out = Path(sys.argv[sys.argv.index('-o') + 1]).resolve()
    subprocess.run([sys.executable, str(HERE / 'build.py'), '--single'], cwd=ROOT, check=True)
    page = ROOT / 'dist' / f'{deck.SLUG}.html'
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as profile:
        chrome = Chrome(find_chrome(), page.as_uri() + '?pdf', profile)
        try:
            target = None
            t0 = time.time()
            while not target:
                if time.time() - t0 > 20:
                    raise SystemExit('the page did not open in Chrome')
                target = next((t for t in chrome.call('Target.getTargets')['targetInfos'] if t['type'] == 'page'), None)
                time.sleep(0.2)
            session = chrome.call('Target.attachToTarget', targetId=target['targetId'], flatten=True)['sessionId']
            # js/deck.js sets the title to "pdf-ready" once every step is laid out for print
            t0 = time.time()
            while chrome.call('Runtime.evaluate', session, expression='document.title')['result'].get('value') != 'pdf-ready':
                if time.time() - t0 > 180:
                    raise SystemExit('timed out waiting for the deck to lay out its pages')
                time.sleep(0.3)
            pdf = chrome.call('Page.printToPDF', session, preferCSSPageSize=True, printBackground=True,
                              displayHeaderFooter=False, transferMode='ReturnAsBase64')
            out.write_bytes(base64.b64decode(pdf['data']))
        finally:
            chrome.close()
    print(f'{out.relative_to(ROOT) if out.is_relative_to(ROOT) else out}: {out.stat().st_size / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
