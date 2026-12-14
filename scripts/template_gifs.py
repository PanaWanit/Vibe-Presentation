# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Record the animated previews of the templates (docs/templates.md), docs/templates/<name>.gif.

    uv run scripts/template_gifs.py slider twin        # just these
    uv run scripts/template_gifs.py                    # every template in ANIMATED below

Each template's single-file build is opened in headless Chrome over the DevTools protocol; plan() says what to do on
each frame (sweep a slider, scrub a player, drag on a view, press Play), and every frame is a screenshot of the slide.
ffmpeg turns the frames into a looping GIF. Needs Google Chrome and ffmpeg. Static slides (title, text, figure,
divider, pseudocode) keep a still PNG. A new animated template needs an entry in plan() and in ANIMATED.
Not run by the build: a one-off asset tool, like scripts/align_audio.py."""
import base64, json, math, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
OUT = REPO / 'docs' / 'templates'
sys.path.insert(0, str(REPO / 'src'))
import deck  # noqa: E402  the single-file builds are named after deck.SLUG
ANIMATED = ['3d', 'slider', 'signal', 'pointer', 'zoom', 'player', 'code-step', 'audio', 'synced-text', 'image',
            'data', '3d-twin', 'twin', 'stack', 'main-strip', 'main-pair']
NAMES = sys.argv[1:] or ANIMATED
CH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'


class Chrome:
    def __init__(self, url, profile):
        to_r, self.to_c = os.pipe()
        self.from_c, from_w = os.pipe()

        def fds():
            a, b = os.dup(to_r), os.dup(from_w)
            os.dup2(a, 3); os.dup2(b, 4)
        self.proc = subprocess.Popen([CH, '--headless=new', '--remote-debugging-pipe', f'--user-data-dir={profile}', '--no-first-run',
                                      '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
                                      '--mute-audio', '--hide-scrollbars', '--window-size=1600,948', url],
                                     preexec_fn=fds, close_fds=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(to_r); os.close(from_w)
        self.buf, self.n = b'', 0

    def call(self, method, session=None, **params):
        self.n += 1
        msg = {'id': self.n, 'method': method, 'params': params}
        if session:
            msg['sessionId'] = session
        os.write(self.to_c, json.dumps(msg).encode() + b'\0')
        while True:
            while b'\0' not in self.buf:
                self.buf += os.read(self.from_c, 1 << 22)
            raw, self.buf = self.buf.split(b'\0', 1)
            r = json.loads(raw)
            if r.get('id') == self.n:
                if 'error' in r:
                    raise RuntimeError(f'{method}: {r["error"]}')
                return r['result']

    def close(self):
        try:
            self.call('Browser.close')
        except Exception:
            pass
        self.proc.wait(timeout=10)


HELP = r"""
window.__g = {
  root: () => document.querySelector('.slide[id^="tpl-"]'),
  field(label) { return [...this.root().querySelectorAll('.field')].find((f) => f.querySelector('.field__label')?.textContent.trim().startsWith(label)); },
  slider(label, frac) {
    const i = this.field(label).querySelector('input[type=range]');
    const mn = +i.min, mx = +i.max, st = +i.step || 0;
    let v = mn + (mx - mn) * frac; if (st) v = mn + Math.round((v - mn) / st) * st;
    i.value = v; i.dispatchEvent(new Event('input', { bubbles: true }));
  },
  click(text) { [...this.root().querySelectorAll('button')].find((b) => b.dataset.deckLabel === text || b.textContent.trim() === text).click(); },
  rect(i) { const v = this.root().querySelectorAll('.view')[i]; const c = v.querySelector('canvas') || v; const r = c.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; },
};
"""

ping = lambda u, a, b: a + (b - a) * (0.5 - 0.5 * math.cos(2 * math.pi * u))   # a -> b -> a, smooth


class Run:
    def __init__(self, chrome, session):
        self.c, self.s = chrome, session

    def js(self, expr):
        r = self.c.call('Runtime.evaluate', self.s, expression=expr, returnByValue=True, awaitPromise=True)
        if 'exceptionDetails' in r:  # a failed step must not be recorded into the GIF
            raise SystemExit(f'page script failed: {expr[:80]}: {r["exceptionDetails"].get("exception", {}).get("description", r["exceptionDetails"])}')
        return r['result'].get('value')

    def mouse(self, kind, x, y):
        self.c.call('Input.dispatchMouseEvent', self.s, type=kind, x=x, y=y, button='left', buttons=1 if kind != 'mouseReleased' else 0, clickCount=1)

    def shot(self, path):
        d = self.c.call('Page.captureScreenshot', self.s, format='png', clip={'x': 0, 'y': 0, 'width': 1600, 'height': 900, 'scale': 0.5})
        path.write_bytes(base64.b64decode(d['data']))


def accent_points(png, rect):
    """Centres of the accent-coloured dots inside rect (CSS px), found in a half-scale screenshot."""
    from PIL import Image
    im = Image.open(png).convert('RGB')
    x0, y0, w, h = [v / 2 for v in rect]
    hits = [(x, y) for y in range(int(y0), int(y0 + h)) for x in range(int(x0), int(x0 + w))
            if (lambda p: p[0] > 200 and 60 < p[1] < 120 and p[2] < 40)(im.getpixel((x, y)))]
    clusters = []
    for x, y in hits:
        for c in clusters:
            if abs(c[0] / c[2] - x) < 6 and abs(c[1] / c[2] - y) < 6:
                c[0] += x; c[1] += y; c[2] += 1; break
        else:
            clusters.append([x, y, 1])
    return [(c[0] / c[2] * 2, c[1] / c[2] * 2) for c in clusters if c[2] >= 6]


def record(name, frames_dir):
    page = REPO / 'dist' / f'{deck.SLUG}-templates-{name}.html'
    with tempfile.TemporaryDirectory() as prof:
        c = Chrome(page.as_uri(), prof)
        try:
            t0 = time.time()
            while True:
                tg = next((t for t in c.call('Target.getTargets')['targetInfos'] if t['type'] == 'page'), None)
                if tg or time.time() - t0 > 20:
                    break
                time.sleep(0.2)
            s = c.call('Target.attachToTarget', targetId=tg['targetId'], flatten=True)['sessionId']
            c.call('Emulation.setDeviceMetricsOverride', s, width=1600, height=948, deviceScaleFactor=1, mobile=False)
            r = Run(c, s)
            time.sleep(3.0)                      # fonts, scene mount, audio decode
            r.js(HELP)
            n, dt, act = plan(name, r, frames_dir)
            for k in range(n):
                act(k / max(1, n - 1), k)
                time.sleep(dt)
                r.shot(frames_dir / f'f{k:03d}.png')
            return n, dt
        finally:
            c.close()


def plan(name, r, fd):
    """(frame count, seconds between frames, action(u in 0..1, k))."""
    sl = lambda label, a, b: (lambda u, k: r.js(f'__g.slider({json.dumps(label)}, {ping(u, a, b)})'))
    if name == 'slider':
        return 30, 0.06, lambda u, k: r.js(f'__g.slider("Width", {ping(u, 0.15, 0.85)}); __g.slider("Height", {ping(u, 0.85, 0.45)})')
    if name == 'signal':
        return 30, 0.06, sl('Cutoff', 0.6, 0.03)
    if name == 'data':
        return 30, 0.06, sl('Start n', 0.08, 0.92)
    if name == 'twin':
        return 30, 0.06, sl('Window B', 0.0, 1.0)
    if name == 'stack':
        return 30, 0.06, sl('x', 0.05, 0.95)
    if name == 'main-pair':
        return 36, 0.05, lambda u, k: r.js(f'__g.slider("Time t", {u})')
    if name == 'image':
        kernels = ['Blur', 'Sharpen', 'Edges']
        return 24, 0.05, lambda u, k: r.js(f'__g.click({json.dumps(kernels[k // 8])})') if k % 8 == 0 else None
    if name in ('player', 'code-step', 'main-strip'):     # scrub the player's slider: one complete state per frame
        label = {'player': 'Frame', 'code-step': 'Step', 'main-strip': 'Step'}[name]
        n = {'player': 40, 'code-step': 14, 'main-strip': 36}[name]
        return n, 0.03, lambda u, k: r.js(f'__g.slider({json.dumps(label)}, {u})')
    if name in ('audio', 'synced-text'):                   # half speed, so the slow captures still get ~40 frames
        def act(u, k):
            if k == 0:
                r.js('document.querySelector("audio").playbackRate = 0.5; __g.click("Play")')
        return 40, 0.02, act
    if name in ('3d', '3d-twin', 'zoom', 'pointer'):
        view = {'3d': 0, '3d-twin': 1, 'zoom': 0, 'pointer': 0}[name]
        x, y, w, h = r.js(f'__g.rect({view})')
        if name == 'pointer':
            probe = fd / 'probe.png'; r.shot(probe)
            pts = accent_points(probe, (x, y, w, h))
            px, py = min(pts, key=lambda p: p[1])          # the highest point
            path = lambda u: (px, ping(u, py, py + h * 0.45))
        elif name == '3d':
            path = lambda u: (x + w * ping(u, 0.1, 0.9), y + h * 0.5)
        else:                                          # 3d-twin map, zoom box: a circle
            path = lambda u: (x + w * (0.5 + 0.28 * math.cos(2 * math.pi * u)), y + h * (0.5 + 0.28 * math.sin(2 * math.pi * u)))
        n = 32

        def act(u, k):
            px_, py_ = path(u)
            if k == 0:
                r.mouse('mouseMoved', px_, py_); r.mouse('mousePressed', px_, py_)
            r.mouse('mouseMoved', px_, py_)
            if k == n - 1:
                r.mouse('mouseReleased', px_, py_)
        return n, 0.06, act
    raise SystemExit(f'no plan for {name}')


for name in NAMES:
    subprocess.run(['uv', 'run', 'src/build.py', 'templates', name, '--single'], cwd=REPO, check=True, capture_output=True)
    fd = Path(tempfile.mkdtemp(prefix=f'frames-{name}-'))
    n, dt = record(name, fd)
    fps = {'image': 6, 'code-step': 2}.get(name, 8)
    gif = OUT / f'{name}.gif'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(fps), '-i', str(fd / 'f%03d.png'),
                    '-vf', 'scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
                    '-loop', '0', str(gif)], check=True)
    (REPO / 'dist' / f'{deck.SLUG}-templates-{name}.html').unlink(missing_ok=True)
    shutil.rmtree(fd, ignore_errors=True)
    print(name, n, 'frames', f'{gif.stat().st_size / 1e3:.0f} kB', flush=True)
