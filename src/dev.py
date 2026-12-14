#!/usr/bin/env -S uv run
"""Development server with live reload.

    uv run src/dev.py                 # build, serve http://localhost:8000, open the browser
    uv run src/dev.py 20              # work on content/20_*.py alone (serves preview-20.html)
    uv run src/dev.py templates       # the template gallery (templates/); "templates zoom" for one template
    uv run src/dev.py --port 8080 --no-open

Watches src/, css/, js/, img/, audio/ and templates/. Any change rebuilds the deck and reloads every open tab on the
same slide and step (the URL hash keeps the place). A build error shows as a banner in the page
instead of reloading. Files are served with caching off, so VERSION never needs bumping here.
Python standard library only.
"""
import argparse
import json
import subprocess
import sys
import threading
import time
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
WATCH = ['src', 'css', 'js', 'img', 'audio', 'templates']
GENERATED = ('index.html', 'preview-', 'js/scenes')  # written by the build: never trigger a rebuild

CLIENT = '''<script>
(() => {
  // live reload, injected by src/dev.py only; not part of the built deck
  let gen = null;
  const es = new EventSource('/__reload');
  es.onmessage = (e) => {
    const m = JSON.parse(e.data);
    let bar = document.getElementById('dev-error');
    if (m.error) {
      if (!bar) { bar = document.createElement('pre'); bar.id = 'dev-error'; document.body.append(bar); }
      bar.style.cssText = 'position:fixed;inset:auto 0 48px 0;z-index:9999;margin:0;max-height:45vh;overflow:auto;padding:12px 16px;background:#3a0d0d;color:#ffd7d7;font:13px/1.4 ui-monospace,monospace;white-space:pre-wrap';
      bar.textContent = 'Build failed (the page shows the last good build)\\n\\n' + m.error;
      gen = m.gen;
      return;
    }
    if (gen !== null && m.gen !== gen) location.reload();
    gen = m.gen;
    if (bar) bar.remove();
  };
})();
</script>'''


class State:
    def __init__(self):
        self.gen = 0
        self.error = None
        self.cond = threading.Condition()

    def publish(self, error):
        with self.cond:
            self.gen += 1
            self.error = error
            self.cond.notify_all()


def build(only):
    t = time.time()
    r = subprocess.run([sys.executable, str(HERE / 'build.py')] + only, cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        print(f'build failed:\n{r.stderr or r.stdout}', flush=True)
        return (r.stderr or r.stdout).strip()
    print(f'{time.strftime("%H:%M:%S")} rebuilt in {time.time() - t:.2f}s: {r.stdout.strip()}', flush=True)
    return None


def snapshot():
    files = {}
    for d in WATCH:
        for p in (ROOT / d).rglob('*'):
            rel = p.relative_to(ROOT).as_posix()
            if p.is_file() and '__pycache__' not in rel and not rel.startswith(GENERATED):
                try:
                    files[rel] = p.stat().st_mtime_ns
                except FileNotFoundError:
                    pass
    return files


def watch(state, only):
    last = snapshot()
    while True:
        time.sleep(0.25)
        now = snapshot()
        if now != last:
            changed = sorted(k for k in now.keys() | last.keys() if now.get(k) != last.get(k))
            print(f'changed: {", ".join(changed[:5])}{" ..." if len(changed) > 5 else ""}', flush=True)
            time.sleep(0.1)  # let editors finish writing
            last = snapshot()
            state.publish(build(only))


class Handler(SimpleHTTPRequestHandler):
    state = None
    page = 'index.html'

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):  # quiet: only errors
        if args and str(args[1]).startswith(('4', '5')):
            super().log_message(fmt, *args)

    def do_GET(self):
        path = self.path.split('?')[0]
        if path == '/__reload':
            return self.events()
        if path in ('/', '/index.html', f'/{self.page}'):
            return self.html(ROOT / self.page)
        return super().do_GET()

    def html(self, file):
        # the first build may have failed before writing the page: serve a stub so the error banner and reload still work
        page = file.read_text() if file.exists() else '<!doctype html><title>No build yet</title><body></body>'
        body = page.replace('</body>', CLIENT + '\n</body>').encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def events(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        st = self.state
        seen = None
        try:
            while True:
                with st.cond:
                    if seen == st.gen:
                        st.cond.wait(timeout=15)
                    gen, error = st.gen, st.error
                if gen != seen:
                    self.wfile.write(f'data: {json.dumps({"gen": gen, "error": error})}\n\n'.encode())
                    seen = gen
                else:
                    self.wfile.write(b': ping\n\n')  # keep the connection open
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('only', nargs='*', default=[], help='content file prefix to preview alone (e.g. 20), or templates [name ...]')
    ap.add_argument('--port', type=int, default=8000)
    ap.add_argument('--no-open', action='store_true', help='do not open the browser')
    args = ap.parse_args()

    state = State()
    state.error = build(args.only)
    Handler.state = state
    Handler.page = f'preview-{"-".join(args.only)}.html' if args.only else 'index.html'
    threading.Thread(target=watch, args=(state, args.only), daemon=True).start()

    # the page opens ~40 files at once on one connection each (HTTP/1.0); the default listen backlog of 5
    # resets some of them and a missing module stops every scene
    ThreadingHTTPServer.request_queue_size = 128
    server = ThreadingHTTPServer(('127.0.0.1', args.port), partial(Handler, directory=str(ROOT)))
    server.daemon_threads = True
    url = f'http://localhost:{args.port}/'
    print(f'serving {url}  (live reload on; Ctrl+C to stop)', flush=True)
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print()


if __name__ == '__main__':
    main()
