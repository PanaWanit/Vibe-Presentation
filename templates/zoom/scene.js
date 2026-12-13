// Template "zoom" (templates/zoom/slide.py): a random colour pattern on the left with a small red box; the right view shows that box zoomed in.
// Click or drag on the left to move the box; it stays where you leave it. Cell colours are random data, not theme colours;
// the box, halo and grid lines use tokens.
import { demo, view2D, slider, button, stat, css, fmt, mulberry32 } from '../../js/core.js';

demo('tpl-zoom', ({ views, controls, readouts }) => {
  const N = 40;                       // the pattern is N x N cells
  let seed = 1, cells = [], box = 5, bx = 22, by = 9;   // box: side in cells; bx, by: its top-left cell
  function generate() {
    const rnd = mulberry32(seed);
    cells = Array.from({ length: N * N }, () => `hsl(${Math.floor(rnd() * 360)} ${55 + Math.floor(rnd() * 30)}% ${40 + Math.floor(rnd() * 30)}%)`);
  }
  // the square drawing area inside a view, below its label
  const frame = (w, h) => { const top = 40, side = Math.min(w - 32, h - top - 16); return { x: (w - side) / 2, y: top + (h - top - 16 - side) / 2, side }; };
  const clamp = () => { bx = Math.max(0, Math.min(N - box, bx)); by = Math.max(0, Math.min(N - box, by)); };

  const sZoom = stat(readouts, { label: 'Zoom', hot: true });
  const sCells = stat(readouts, { label: 'Cells in the box' });

  const left = view2D(views[0], (ctx, w, h) => {
    const f = frame(w, h), c = f.side / N;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      ctx.fillStyle = cells[j * N + i];
      ctx.fillRect(f.x + i * c, f.y + j * c, c + 0.5, c + 0.5);   // slight overlap hides seams
    }
    const x = f.x + bx * c, y = f.y + by * c, s = box * c;
    ctx.lineWidth = 5; ctx.strokeStyle = css('--color-paper'); ctx.strokeRect(x, y, s, s);   // halo so the box reads on any colour
    ctx.lineWidth = 2.5; ctx.strokeStyle = css('--color-error'); ctx.strokeRect(x, y, s, s);
  }, { label: 'Random pattern; click or drag to move the red box' });

  const right = view2D(views[1], (ctx, w, h) => {
    const f = frame(w, h), c = f.side / box;
    for (let j = 0; j < box; j++) for (let i = 0; i < box; i++) {
      ctx.fillStyle = cells[(by + j) * N + bx + i];
      ctx.fillRect(f.x + i * c, f.y + j * c, c, c);
    }
    ctx.lineWidth = 1; ctx.strokeStyle = css('--color-paper');
    for (let i = 1; i < box; i++) {
      ctx.beginPath(); ctx.moveTo(f.x + i * c, f.y); ctx.lineTo(f.x + i * c, f.y + f.side); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(f.x, f.y + i * c); ctx.lineTo(f.x + f.side, f.y + i * c); ctx.stroke();
    }
    ctx.lineWidth = 3; ctx.strokeStyle = css('--color-error'); ctx.strokeRect(f.x, f.y, f.side, f.side);
  }, { label: 'Inside the red box, zoomed' });

  function update() {
    clamp();
    sZoom.set(fmt(N / box, 1), '×');
    sCells.set(`${box} × ${box}`);
    left.redraw(); right.redraw();
  }
  left.onPointer(({ x, y, type, down }) => {
    if (type === 'leave' || type === 'up' || !down) return;   // only a click or a drag moves the box; hover does nothing
    const { width, height } = left.size(), f = frame(width, height), c = f.side / N;
    bx = Math.round((x - f.x) / c - box / 2); by = Math.round((y - f.y) / c - box / 2);
    update();
  });
  left.canvas.style.touchAction = 'none';
  left.canvas.style.cursor = 'crosshair';

  slider(controls, { label: 'Box size', min: 2, max: 12, step: 1, value: box, format: (v) => `${fmt(v, 0)} cells`, onInput: (v) => { box = v; update(); } });
  button(controls, { label: 'New pattern', onClick: () => { seed += 1; generate(); update(); } });
  generate();
  update();
});
