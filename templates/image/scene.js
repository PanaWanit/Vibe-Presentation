// Template "image" (templates/image/slide.py): the panel's photo on the left, the same pixels after a 3x3 convolution on the right.
// The photo comes from the hidden <img class="scene-img"> in the panel (the single-file build inlines it), is read once at
// N x N (centre-cropped to a square) through an offscreen canvas, and filtered here per colour channel. Both views draw
// pixels with drawImage, so the PDF export takes each whole view, kernel grid included, as a raster image.
import { demo, view2D, segmented, stat, css, fmt } from '../../js/core.js';

const N = 128;   // pixels per side we read and filter: small enough to see the pixels when scaled up
// integer weights row by row and a divisor, so the grid can show whole numbers
const KERNELS = {
  Blur: { w: [1, 1, 1, 1, 1, 1, 1, 1, 1], div: 9 },
  Sharpen: { w: [0, -1, 0, -1, 5, -1, 0, -1, 0], div: 1 },
  Edges: { w: [-1, -1, -1, -1, 8, -1, -1, -1, -1], div: 1, abs: true },   // sums to 0, half its response is negative: show |sum|
};

// apply a 3x3 kernel to RGBA pixels (borders repeat the edge pixel); values clamp to 0..255, or with abs show |sum|
function convolve(src, { w, div, abs }) {
  const out = new Uint8ClampedArray(src.length), at = (v) => Math.max(0, Math.min(N - 1, v));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += w[(j + 1) * 3 + i + 1] * src[(at(y + j) * N + at(x + i)) * 4 + c];
      out[(y * N + x) * 4 + c] = abs ? Math.abs(s / div) : s / div;
    }
    out[(y * N + x) * 4 + 3] = 255;
  }
  return out;
}
// mean luminance of RGBA pixels, 0..1
const brightness = (px) => { let s = 0; for (let i = 0; i < px.length; i += 4) s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; return s / (255 * N * N); };
const toCanvas = (px) => { const c = document.createElement('canvas'); c.width = c.height = N; c.getContext('2d').putImageData(new ImageData(px, N, N), 0, 0); return c; };

demo('tpl-image', ({ root, views, controls, readouts }) => {
  let name = 'Blur', src = null, inCanvas = null, outCanvas = null, meanIn = 0;
  const GRID = 96;   // room under each picture for the kernel grid
  const frame = (w, h) => { const top = 40, side = Math.max(10, Math.min(w - 32, h - top - GRID - 8)); return { x: (w - side) / 2, y: top, side }; };
  const picture = (ctx, w, h, canvas) => {
    const f = frame(w, h);
    ctx.fillStyle = css('--color-muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (!canvas) { ctx.fillText('Loading the photo…', w / 2, f.y + f.side / 2); return f; }
    ctx.imageSmoothingEnabled = false;   // keep the pixels square
    ctx.drawImage(canvas, f.x, f.y, f.side, f.side);
    return f;
  };

  const sSum = stat(readouts, { label: 'Kernel sum' });
  const sIn = stat(readouts, { label: 'Mean brightness in' });
  const sOut = stat(readouts, { label: 'Mean brightness out', hot: true });

  const left = view2D(views[0], (ctx, w, h) => {
    const f = picture(ctx, w, h, inCanvas);
    ctx.fillStyle = css('--color-muted');
    ctx.fillText(`${N} × ${N} pixels, 3 colour channels`, w / 2, f.y + f.side + 20);
  }, { label: 'Photo in' });

  const right = view2D(views[1], (ctx, w, h) => {
    const f = picture(ctx, w, h, outCanvas), k = KERNELS[name], c = 26, gx = w / 2 - 1.5 * c, gy = f.y + f.side + 10;
    k.w.forEach((v, i) => {   // one cell per weight: positive in heat, negative muted
      const x = gx + (i % 3) * c, y = gy + Math.floor(i / 3) * c;
      ctx.fillStyle = v > 0 ? css('--heat-4', 0.35) : v < 0 ? css('--color-muted', 0.25) : css('--color-paper-3');
      ctx.fillRect(x, y, c - 2, c - 2);
      ctx.fillStyle = css('--color-ink'); ctx.fillText(String(v), x + c / 2 - 1, y + c / 2);
    });
    ctx.textAlign = 'left'; ctx.fillStyle = css('--color-muted');
    ctx.fillText(k.abs ? 'shown as |sum|' : k.div !== 1 ? `÷ ${k.div}` : '', gx + 3 * c + 8, gy + 1.5 * c);
    ctx.textAlign = 'right'; ctx.fillText('kernel', gx - 10, gy + 1.5 * c);
  }, { label: 'Pixels out' });

  function update() {
    const k = KERNELS[name];
    sSum.set(fmt(k.w.reduce((a, b) => a + b, 0) / k.div, 0));
    if (src) {
      const out = convolve(src, k);
      outCanvas = toCanvas(out);
      sIn.set(fmt(100 * meanIn, 0), '%');
      sOut.set(fmt(100 * brightness(out), 0), '%');
    }
    left.redraw(); right.redraw();
  }
  segmented(controls, { label: 'Kernel', options: Object.keys(KERNELS), value: name, onChange: (v) => { name = v; update(); } });

  // read the photo once it has loaded (it may already have)
  const img = root.querySelector('img.scene-img');
  const read = () => {
    inCanvas = document.createElement('canvas'); inCanvas.width = inCanvas.height = N;
    const c = inCanvas.getContext('2d', { willReadFrequently: true });
    const s = Math.min(img.naturalWidth, img.naturalHeight);   // centre crop, so a photo that is not square is not squashed
    c.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, N, N);
    src = c.getImageData(0, 0, N, N).data;
    meanIn = brightness(src);
    update();
  };
  if (img.complete && img.naturalWidth) read(); else img.addEventListener('load', read, { once: true });
  update();
});
