// The rendering pipeline, five slides on one mesh. All pictures are computed by the software rasteriser in
// 36_pipeline.js (same mesh, camera and 48 x 32 framebuffer on every slide):
//   3d-pipe          every stage in order, with the data that leaves it
//   3d-pipe-vertex   object > world > camera > clip > NDC > screen, the matrices applied to one tracked vertex
//   3d-pipe-raster   one triangle on a coarse grid: edge functions, barycentric weights, pixel by pixel
//   3d-pipe-depth    colour buffer beside depth buffer, triangle by triangle, with and without the depth test
//   3d-pipe-display  framebuffer bytes beside the display's RGB subpixels, scan-out row by row
// Drawing uses only paths, rects and text, so the PDF export keeps these views as vectors.
import { demo, view2D, slider, segmented, checkbox, button, stat, css, rgb, heatCss, fmt, fmtInt, fmtBytes } from '../core.js';
import { MESH, PARTS, CAMERA, run, replay, rasterTriangle, edge, toLinear, xf, invRigid } from './36_pipeline.js';

const W = 48, H = 32, TURN = -25;
const PART_TOKENS = ['--heat-3', '--color-muted', '--heat-5'];   // cube, plate, pyramid
const partCss = (k, a = 1) => css(PART_TOKENS[k], a);
let partLin = null;
const cache = new Map();
/** The pipeline result for one turn of the mesh (cached; colours are read from the theme once). */
function pipeline(turn) {
  partLin ??= PART_TOKENS.map((t) => rgb(t).map(toLinear));
  if (!cache.has(turn)) { if (cache.size > 40) cache.clear(); cache.set(turn, run({ turn, W, H, colors: partLin })); }
  return cache.get(turn);
}
const clear8 = () => rgb('--color-paper-3').map((v) => Math.round(v * 255));

let fontSans = '', fontMono = '';
const sans = () => (fontSans ||= getComputedStyle(document.body).fontFamily);
const mono = () => (fontMono ||= getComputedStyle(document.documentElement).getPropertyValue('--font-outlier').trim() || 'monospace');
const signed = (v, d = 2) => { const t = fmt(Math.abs(v), d); return (v < 0 && parseFloat(t) !== 0 ? '−' : '') + t; };   // a real minus sign, same width as a digit in mono
const rgbStr = (c, k = 0) => `rgb(${c[k]},${c[k + 1]},${c[k + 2]})`;
const lerp = (a, b, t) => a + (b - a) * t;

/** view2D with a short visible caption (label) and a longer description for screen readers (aria). */
function canvasView(mount, draw, { label: caption, aria }) {
  const v = view2D(mount, draw, caption ? { label: caption } : {});
  v.canvas.setAttribute('aria-label', aria || caption);
  return v;
}

/** Step slider + "Play all" that stops when the slide is left. show(v) renders step v. pace: ms, or a function of the step. */
function player(root, controls, { label, min, max, value, pace, format, show }) {
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (v) => { pick.value = v; show(v); };
  const last = () => parseFloat(pick.input.max);
  const wait = () => (typeof pace === 'function' ? pace(pick.value) : pace);
  const pick = slider(controls, { label, min, max, step: 1, value: value ?? max, format, onInput: (v) => { stop(); show(v); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(min);
    const tick = () => { if (!root.offsetParent || pick.value >= last()) { stop(); return; } go(pick.value + 1); timer = setTimeout(tick, wait()); };
    timer = setTimeout(tick, wait());
  } });
  return { go, stop, slider: pick, get value() { return pick.value; }, setMax(m) { pick.input.max = m; } };
}

/** Paint an nx x ny grid of cells with top-left (x, y) and cell size s; colorAt(i, j) returns a CSS colour. Equal neighbours in a row are merged. */
function paintCells(ctx, x, y, s, nx, ny, colorAt) {
  for (let j = 0; j < ny; j++) {
    let run0 = 0, cur = colorAt(0, j);
    for (let i = 1; i <= nx; i++) {
      const c = i < nx ? colorAt(i, j) : undefined;
      if (c !== cur) {
        // each run reaches one unit into the next cell and row, which is painted afterwards: no hairline seams between cells
        if (cur) { ctx.fillStyle = cur; ctx.fillRect(x + run0 * s, y + j * s, (i - run0) * s + (i < nx ? 1 : 0), s + (j < ny - 1 ? 1 : 0)); }
        run0 = i; cur = c;
      }
    }
  }
}
function gridLines(ctx, x, y, s, nx, ny, color, width = 0.5) {
  ctx.beginPath();
  for (let i = 0; i <= nx; i++) { ctx.moveTo(x + i * s, y); ctx.lineTo(x + i * s, y + ny * s); }
  for (let j = 0; j <= ny; j++) { ctx.moveTo(x, y + j * s); ctx.lineTo(x + nx * s, y + j * s); }
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}
function polyPath(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
}
/** Cut segment a-b to the rectangle (Liang-Barsky); null when it misses. Views are not clipped by the canvas in the PDF export. */
function clipSeg(a, b, x0, y0, x1, y1) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]];
}
function label(ctx, text, x, y, { color = css('--color-muted'), size = 12, align = 'left', weight = 400, font = sans(), base = 'alphabetic' } = {}) {
  ctx.font = `${weight} ${size}px ${font}`; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
/** A fixed outside observer: orthographic, turned by yaw and tilted by pitch (degrees). Returns p -> [x right, y up, depth]. */
function observer(yaw, pitch) {
  const a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  return (p) => { const x = ca * p[0] + sa * p[2], z = -sa * p[0] + ca * p[2]; return [x, cb * p[1] - sb * z, sb * p[1] + cb * z]; };
}
/** Pixels whose colour differs between two colour buffers (indices into the W x H grid). */
function differing(a, b) {
  const out = [];
  for (let k = 0; k < W * H; k++) if (a[3 * k] !== b[3 * k] || a[3 * k + 1] !== b[3 * k + 1] || a[3 * k + 2] !== b[3 * k + 2]) out.push(k);
  return out;
}
/** A cross in the error colour on each listed pixel of a grid at (x, y) with cell size s; a paper-coloured halo keeps it visible on any pixel. */
function crossCells(ctx, x, y, s, cells) {
  if (!cells.length) return;
  const r = s * 0.27;
  const path = () => { ctx.beginPath(); for (const k of cells) { const cx = x + ((k % W) + 0.5) * s, cy = y + (Math.floor(k / W) + 0.5) * s; ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r); ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r); } };
  path(); ctx.strokeStyle = css('--color-paper', 0.85); ctx.lineWidth = Math.max(2.4, s * 0.24); ctx.stroke();
  path(); ctx.strokeStyle = css('--color-error'); ctx.lineWidth = Math.max(1.1, s * 0.11); ctx.stroke();
}
const triTone = (k) => heatCss(0.12 + 0.86 * (((k * 7) % 20) / 19));   // a tone per triangle, neighbours far apart on the ramp
/** RGB stripes of one display pixel: three lit bars on black. The bar colour is the pixel's own channel value. */
function subpixels(ctx, x, y, s, r, g, b) {
  const bw = s / 3, gap = Math.min(1.5, bw * 0.16), vg = Math.min(1.5, s * 0.06);
  ctx.fillStyle = `rgb(${r},0,0)`; ctx.fillRect(x + gap / 2, y + vg / 2, bw - gap, s - vg);
  ctx.fillStyle = `rgb(0,${g},0)`; ctx.fillRect(x + bw + gap / 2, y + vg / 2, bw - gap, s - vg);
  ctx.fillStyle = `rgb(0,0,${b})`; ctx.fillRect(x + 2 * bw + gap / 2, y + vg / 2, bw - gap, s - vg);
}

/* ================================================================== */
/* 1. the whole pipeline                                                */
/* ================================================================== */
const TRACK = MESH.nVerts - 1;   // the pyramid's apex, the vertex the next slide follows
const STAGES = [
  { name: 'Application', out: 'vertex + index buffers' },
  { name: 'Vertex shader', out: 'clip-space positions' },
  { name: 'Assemble, clip, cull', out: 'screen triangles' },
  { name: 'Rasterise', out: 'fragments' },
  { name: 'Fragment shader', out: 'a colour per fragment' },
  { name: 'Depth test', out: 'framebuffer' },
  { name: 'Scan-out', out: 'light from the display' },
];
demo('3d-pipe', ({ root, views, controls, readouts }) => {
  let stage = 6, turn = TURN;
  const sVerts = stat(readouts, { label: 'Vertices' });
  const sTris = stat(readouts, { label: 'Triangles drawn' });
  const sFrags = stat(readouts, { label: 'Fragments', hot: true });
  const sPix = stat(readouts, { label: 'Pixels written' });

  const view = canvasView(views[0], (ctx, w, h) => {
    const res = pipeline(turn), ink = css('--color-ink'), muted = css('--color-muted');
    const withDepth = replay(res, Infinity, { clear: clear8() }), noDepth = replay(res, Infinity, { depthTest: false, clear: clear8() });
    const drawn = res.prims.filter((p) => p.drawn);

    // --- stage strip ---
    const n = STAGES.length, gap = 14, sw = (w - 16 - gap * (n - 1)) / n, sh = 46, sx0 = 8, sy0 = 6;
    STAGES.forEach((st, k) => {
      const x = sx0 + k * (sw + gap), on = k + 1 === stage, done = k + 1 < stage;
      ctx.fillStyle = on ? css('--color-accent') : css('--color-paper-3', done ? 1 : 0.55); ctx.fillRect(x, sy0, sw, sh);
      let size = 12.5;
      ctx.font = `600 ${size}px ${sans()}`;
      const need = ctx.measureText(`${k + 1} ${st.name}`).width;
      if (need > sw - 10) size *= (sw - 10) / need;
      label(ctx, `${k + 1} ${st.name}`, x + sw / 2, sy0 + 19, { color: on ? css('--color-accent-ink') : done ? ink : muted, size, weight: 600, align: 'center' });
      let size2 = 10.5;
      ctx.font = `400 ${size2}px ${sans()}`;
      const need2 = ctx.measureText(`→ ${st.out}`).width;
      if (need2 > sw - 8) size2 *= (sw - 8) / need2;
      label(ctx, `→ ${st.out}`, x + sw / 2, sy0 + 36, { color: on ? css('--color-accent-ink') : muted, size: size2, align: 'center' });
      if (k < n - 1) {
        const ax = x + sw + 3, ay = sy0 + sh / 2;
        ctx.beginPath(); ctx.moveTo(ax, ay - 4); ctx.lineTo(ax + gap - 6, ay); ctx.lineTo(ax, ay + 4); ctx.closePath();
        ctx.fillStyle = css('--color-muted', done || on ? 0.9 : 0.4); ctx.fill();
      }
    });

    // --- layout: picture left, data right ---
    const top = sy0 + sh + 14, dataW = Math.min(300, w * 0.34), picW = w - dataW - 28, picH = h - top - 46;
    const px0 = 8, capY = h - 26;
    const wide = stage <= 3, mx = wide ? 9 : 0, my = wide ? 5 : 0;        // screen cells shown around the viewport
    const s = Math.min(picW / (W + 2 * mx), picH / (H + 2 * my));
    const fx = px0 + (picW - s * (W + 2 * mx)) / 2, fy = top + (picH - s * (H + 2 * my)) / 2;   // frame of the picture
    const fw = s * (W + 2 * mx), fh = s * (H + 2 * my), vx = fx + mx * s, vy = fy + my * s;      // viewport origin
    const S = (p) => [vx + p[0] * s, vy + p[1] * s];
    let caption = '', caption2 = '', caption2Color = css('--color-ink-2');
    const wrongNoDepth = differing(noDepth.color, withDepth.color);

    if (stage === 1) {
      // no camera yet: show the numbers of the vertex buffer as points, from a fixed outside view
      const ob = observer(28, 24), sc = Math.min(picW / 5.6, picH / 3.4), cx = px0 + picW / 2, cy = top + picH * 0.66;
      const at = (p) => { const q = ob(p); return [cx + q[0] * sc, cy - q[1] * sc]; };
      const axis = (p, name) => { const o = at([0, 0, 0]), e = at(p); ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(e[0], e[1]); ctx.strokeStyle = css('--color-muted', 0.7); ctx.lineWidth = 1; ctx.stroke(); label(ctx, name, e[0] + 4, e[1] + 4, { size: 11 }); };
      axis([2.6, 0, 0], 'x'); axis([0, 1.6, 0], 'y'); axis([0, 0, 1.9], 'z');
      for (let t = 0; t < MESH.nTris; t++) {
        const q = [0, 1, 2].map((k) => at(MESH.pos[MESH.idx[3 * t + k]]));
        polyPath(ctx, q); ctx.strokeStyle = partCss(MESH.triPart[t], 0.3); ctx.lineWidth = 0.8; ctx.stroke();
      }
      const dots = MESH.pos.map(at), boxes = [];
      dots.forEach((q, i) => { ctx.beginPath(); ctx.arc(q[0], q[1], 3.5, 0, 2 * Math.PI); ctx.fillStyle = partCss(MESH.part[i]); ctx.fill(); });
      // vertex numbers: each tries a few places around its dot and takes the first that hits no dot and no earlier number
      const fsz = 12.5, hits = (b) => boxes.some((o) => b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3]) || dots.some((d) => d[0] > b[0] - 3 && d[0] < b[2] + 3 && d[1] > b[1] - 3 && d[1] < b[3] + 3);
      dots.forEach((q, i) => {
        const t = String(i), tw = t.length * fsz * 0.62;
        const spots = [[6, -5], [-6 - tw, -5], [6, 13], [-6 - tw, 13], [-tw / 2, -9], [-tw / 2, 19], [12, 4], [-12 - tw, 4]];
        const pick = spots.find(([ox, oy]) => !hits([q[0] + ox, q[1] + oy - fsz, q[0] + ox + tw, q[1] + oy])) || spots[0];
        boxes.push([q[0] + pick[0], q[1] + pick[1] - fsz, q[0] + pick[0] + tw, q[1] + pick[1]]);
        label(ctx, t, q[0] + pick[0], q[1] + pick[1], { color: ink, size: fsz, font: mono() });
      });
      caption = 'Object space: positions as stored, joined in threes by the index buffer';
      caption2 = 'Seen from outside: there is no camera yet';
    } else if (stage === 7) {
      // a few pixels close up beside the whole display; the display slide has the detail
      // the window shown close up: the one that holds the most different triangles (and so the most colours)
      const zw = 12, zh = 8;
      let zi = 0, zj = 0, most = -1;
      for (let j = 0; j + zh <= H; j += 2) for (let i = 0; i + zw <= W; i += 2) {
        const seen = new Set();
        for (let b = 0; b < zh; b++) for (let a = 0; a < zw; a++) seen.add(withDepth.owner[(j + b) * W + i + a]);
        if (seen.size > most) { most = seen.size; zi = i; zj = j; }
      }
      const gapX = 22, allW = w - 16, half = (allW - gapX) / 2, s7 = Math.min(half / W, (picH - 24) / H), bw7 = s7 * W, bh7 = s7 * H, zs = bw7 / zw;   // no data column here: the pictures take the width
      const ax = px0 + (allW - 2 * bw7 - gapX) / 2, ay = top + 22 + (picH - 24 - bh7) / 2, bx = ax + bw7 + gapX;
      label(ctx, `Close up: ${zw} × ${zh} pixels = ${fmtInt(zw * zh * 3)} lights`, ax, ay - 7, { color: ink, size: 12.5, weight: 600 });
      label(ctx, `From a distance: all ${W} × ${H} pixels = ${fmtInt(W * H * 3)} lights`, bx, ay - 7, { color: ink, size: 12.5, weight: 600 });
      ctx.fillStyle = 'rgb(0,0,0)'; ctx.fillRect(ax, ay, bw7, bh7);
      for (let j = 0; j < zh; j++) for (let i = 0; i < zw; i++) { const k = ((zj + j) * W + zi + i) * 3; subpixels(ctx, ax + i * zs, ay + j * zs, zs, withDepth.color[k], withDepth.color[k + 1], withDepth.color[k + 2]); }
      paintCells(ctx, bx, ay, s7, W, H, (i, j) => rgbStr(withDepth.color, (j * W + i) * 3));
      ctx.strokeStyle = css('--color-ink', 0.8); ctx.lineWidth = 1; ctx.strokeRect(ax, ay, bw7, bh7); ctx.strokeRect(bx, ay, bw7, bh7);
      const zx = bx + zi * s7, zy = ay + zj * s7;
      ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 3.5; ctx.strokeRect(zx, zy, zw * s7, zh * s7);
      ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.strokeRect(zx, zy, zw * s7, zh * s7);
      caption = 'The display reads the finished framebuffer row by row';
      caption2 = 'Each pixel is a red, a green and a blue light (stripe layout drawn); from a distance they blend';
    } else {
      // viewport frame
      ctx.fillStyle = css('--color-paper-2'); ctx.fillRect(fx, fy, fw, fh);
      ctx.fillStyle = rgbStr(clear8()); ctx.fillRect(vx, vy, W * s, H * s);
      const inFrame = (q) => q[0] >= fx && q[0] <= fx + fw && q[1] >= fy && q[1] <= fy + fh;
      if (stage === 2) {
        res.screen.forEach((p, i) => {
          if (!p) return;
          let q = S(p);
          const out = res.outside[i], seen = inFrame(q);
          q = [Math.min(fx + fw - 5, Math.max(fx + 5, q[0])), Math.min(fy + fh - 5, Math.max(fy + 5, q[1]))];
          ctx.beginPath();
          if (seen) ctx.arc(q[0], q[1], 3.5, 0, 2 * Math.PI); else ctx.rect(q[0] - 3.5, q[1] - 3.5, 7, 7);
          if (out) { ctx.strokeStyle = css('--color-error'); ctx.lineWidth = 1.5; ctx.stroke(); } else { ctx.fillStyle = partCss(MESH.part[i]); ctx.fill(); }
          if (i === TRACK || out) label(ctx, out ? `${i}: outside` : `${i}: the apex`, q[0] + (q[0] > fx + fw - 90 ? -7 : 7), q[1] - 6, { color: out ? css('--color-error') : ink, size: 12.5, font: mono(), align: q[0] > fx + fw - 90 ? 'right' : 'left' });
        });
        caption = 'Each vertex alone: position × model, view, projection. Hollow: outside the view volume';
        caption2 = 'Drawn after ÷ w and the viewport (stage 3) so it can be seen: the shader outputs only the x, y, z, w on the right';
      }
      if (stage === 3) {
        for (const pr of res.prims) {
          const orig = pr.ids.map((i) => res.screen[i] && S(res.screen[i]));
          if (pr.clipped && orig.every(Boolean)) {   // the part that clipping removes
            ctx.setLineDash([3, 3]); ctx.strokeStyle = css('--color-error', 0.8); ctx.lineWidth = 1;
            for (let k = 0; k < 3; k++) { const sgm = clipSeg(orig[k], orig[(k + 1) % 3], fx, fy, fx + fw, fy + fh); if (sgm) { ctx.beginPath(); ctx.moveTo(...sgm[0]); ctx.lineTo(...sgm[1]); ctx.stroke(); } }
            ctx.setLineDash([]);
          }
          if (!pr.pts.length) continue;
          polyPath(ctx, pr.pts.map((p) => S(p.s)));
          if (pr.state === 'front') { ctx.fillStyle = partCss(pr.part, 0.28); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = 1.2; ctx.stroke(); }
          else { ctx.setLineDash([2, 3]); ctx.strokeStyle = css('--color-muted', 0.75); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]); }
        }
        for (const pr of res.prims) for (const p of pr.pts) if (p.cut) { const q = S(p.s); ctx.fillStyle = css('--color-error'); ctx.fillRect(q[0] - 3, q[1] - 3, 6, 6); }
        caption = 'Solid: front faces, kept. Dotted: back faces, culled';
        caption2 = 'Red: cut off at the view volume; red squares are the new corners'; caption2Color = css('--color-error');
      }
      if (stage === 4) {
        const owner = noDepth.owner;
        const empty = rgbStr(clear8());
        paintCells(ctx, vx, vy, s, W, H, (i, j) => (owner[j * W + i] < 0 ? empty : triTone(owner[j * W + i])));
        gridLines(ctx, vx, vy, s, W, H, css('--color-paper', 0.5));
        for (const pr of drawn) { polyPath(ctx, pr.pts.map((p) => S(p.s))); ctx.strokeStyle = css('--color-ink', 0.55); ctx.lineWidth = 0.8; ctx.stroke(); }
        caption = 'One fragment for each pixel centre inside a triangle';
        caption2 = 'One tone per triangle, later ones drawn on top';
      }
      if (stage === 5 || stage === 6) {
        const buf = stage === 5 ? noDepth : withDepth;
        paintCells(ctx, vx, vy, s, W, H, (i, j) => rgbStr(buf.color, (j * W + i) * 3));
        gridLines(ctx, vx, vy, s, W, H, css('--color-paper', 0.35));
        if (stage === 5) crossCells(ctx, vx, vy, s, wrongNoDepth);
        caption = stage === 5 ? 'Every fragment lit and coloured, written in draw order: the last one wins, so far parts cover near ones'
          : 'A fragment is kept only if it is nearer than the depth already stored for its pixel';
        if (stage === 5) { caption2 = `× ${fmtInt(wrongNoDepth.length)} of ${fmtInt(W * H)} pixels are wrong: a farther part covers a nearer one. Stage 6 fixes them`; caption2Color = css('--color-error'); }
        else caption2 = `Stage 5 had ${fmtInt(wrongNoDepth.length)} wrong pixels; none are left`;
      }
      ctx.strokeStyle = css('--color-ink', 0.8); ctx.lineWidth = 1; ctx.strokeRect(vx, vy, W * s, H * s);
      if (wide) label(ctx, `viewport ${W} × ${H} px`, vx + 3, vy - 5, { size: 12 });
    }
    // caption under the picture: two short lines
    [[caption, css('--color-ink-2'), 400], [caption2, caption2Color, caption2Color === css('--color-error') ? 600 : 400]].forEach(([text, color, weight], n) => {
      let cs = 13;
      ctx.font = `${weight} ${cs}px ${sans()}`;
      const cwid = ctx.measureText(text).width;
      if (cwid > w - 16) cs *= (w - 16) / cwid;
      label(ctx, text, px0, capY + n * 18, { color, size: cs, weight });
    });

    // --- data column: what is in memory after this stage ---
    const dx = w - dataW, lh = 19, ds = 13, MAXROWS = 7;
    let y = top + 12;
    const head = (t) => { label(ctx, t, dx, y, { color: ink, size: 13.5, weight: 600 }); y += lh + 3; };
    const row = (t, color = css('--color-ink-2')) => { label(ctx, t, dx, y, { color, size: ds, font: mono() }); y += lh; };
    const room = () => Math.floor((h - 46 - y) / lh);
    const rows = (items, keep) => { const k = Math.min(items.length, MAXROWS, Math.max(1, keep)); items.slice(0, k).forEach((t) => row(t)); if (items.length > k) row(`… ${fmtInt(items.length - k)} more`, muted); };
    const v3 = (p, d = 2) => `(${signed(p[0], d)}, ${signed(p[1], d)}, ${signed(p[2], d)})`;
    if (stage === 1) {
      head(`Vertex buffer: ${MESH.nVerts} × (x, y, z)`);
      const half = Math.min(6, Math.floor((room() - 4) / 2));
      rows(MESH.pos.map((p, i) => `${String(i).padStart(2)}  ${v3(p)}`), half);
      y += 8; head(`Index buffer: ${MESH.nTris} × 3`);
      rows(MESH.triPart.map((_, t) => `${String(t).padStart(2)}  ${MESH.idx[3 * t]} ${MESH.idx[3 * t + 1]} ${MESH.idx[3 * t + 2]}`), Math.min(5, room() - 1));
    } else if (stage === 2) {
      head(`${MESH.nVerts} × clip position (x, y, z, w)`);
      rows(res.clip.map((p, i) => `${String(i).padStart(2)}  ${signed(p[0], 1)} ${signed(p[1], 1)} ${signed(p[2], 1)} ${signed(p[3], 1)}`), room() - 1);
    } else if (stage === 3) {
      const back = res.prims.filter((p) => p.state === 'back').length, cl = res.prims.filter((p) => p.clipped && p.drawn).length;
      head(`${MESH.nTris} triangles in`);
      row(`${String(back).padStart(2)}  back faces culled`); row(`${String(res.prims.filter((p) => p.state === 'outside').length).padStart(2)}  fully outside`);
      row(`${String(cl).padStart(2)}  clipped, then kept`); row(`${String(drawn.length).padStart(2)}  sent on`, ink);
      y += 8; head('Triangles sent on');
      // every corner counts: a clipped triangle leaves as a polygon with new corners
      const list = [...drawn].sort((a, b) => (b.clipped ? 1 : 0) - (a.clipped ? 1 : 0));
      const k3 = Math.min(list.length, MAXROWS, Math.max(1, room() - 1));
      list.slice(0, k3).forEach((pr) => { const nw = pr.pts.filter((p) => p.cut).length; row(`triangle ${String(pr.tri).padStart(2)}: ${pr.pts.length} corners${nw ? `, ${nw} new` : ''}`, nw ? css('--color-error') : undefined); });
      if (list.length > k3) row(`… ${fmtInt(list.length - k3)} more`, muted);
    } else if (stage === 4) {
      head(`${fmtInt(res.frags.length)} fragments`);
      rows(drawn.map((pr) => `triangle ${String(pr.tri).padStart(2)} → ${String(pr.fragEnd - pr.fragStart).padStart(3)}`), room() - 1);
    } else if (stage === 5) {
      head('Fragment: pixel, depth, R G B');
      const keep = Math.max(1, Math.min(res.frags.length, MAXROWS + 1, room() - 1));
      Array.from({ length: keep }, (_, n) => res.frags[Math.floor((n * res.frags.length) / keep)]).forEach((f) => {   // an even sample of the list
        ctx.fillStyle = rgbStr(f.rgb); ctx.fillRect(dx, y - 11, 12, 12);
        label(ctx, `(${String(f.i).padStart(2)},${String(f.j).padStart(3)}) ${fmt(f.z, 3)} ${f.rgb.map((c) => String(c).padStart(3)).join(' ')}`, dx + 18, y, { color: css('--color-ink-2'), size: ds, font: mono() });
        y += lh;
      });
      row(`… ${fmtInt(res.frags.length - keep)} more between`, muted);
    } else if (stage === 6) {
      head('Per-fragment depth test');
      row(`${fmtInt(withDepth.passed).padStart(5)}  nearer: written`); row(`${fmtInt(withDepth.rejected).padStart(5)}  farther: thrown away`);
      row(`${fmtInt(withDepth.overwritten).padStart(5)}  replaced an older one`);
      y += 8; head('Framebuffer');
      row(`colour  ${W} × ${H} × 3 bytes, sRGB`); row(`depth   ${W} × ${H} values, 0 to 1`);
    }

    sVerts.set(fmtInt(MESH.nVerts));
    sTris.set(fmtInt(drawn.length), ` of ${MESH.nTris}`);
    sFrags.set(fmtInt(res.frags.length));
    sPix.set(fmtInt(withDepth.owner.reduce((a, o) => a + (o >= 0 ? 1 : 0), 0)), ` of ${fmtInt(W * H)}`);
  }, { aria: 'The rendering pipeline stage by stage: picture of the data after the chosen stage, and the numbers beside it' });

  player(root, controls, { label: 'Stage', min: 1, max: STAGES.length, value: stage, pace: 2200, format: (v) => `${fmt(v, 0)} of ${STAGES.length}: ${STAGES[v - 1].name}`, show: (v) => { stage = v; view.redraw(); } });
  slider(controls, { label: 'Turn the mesh', min: -180, max: 180, step: 5, value: turn, format: (v) => `${fmt(v, 0)}°`, onInput: (v) => { turn = v; view.redraw(); } });
});

/* ================================================================== */
/* 2. the vertex stage: six coordinate spaces                           */
/* ================================================================== */
const SPACES = ['object', 'world', 'camera', 'clip', 'NDC', 'screen'];
demo('3d-pipe-vertex', ({ root, views, controls, readouts }) => {
  let target = 2, u = 2, turn = TURN, raf = 0, lastT = 0;
  const sOut = stat(readouts, { label: 'Vertices outside the view volume' });
  const sClip = stat(readouts, { label: 'Triangles clipped', hot: true });
  const sBack = stat(readouts, { label: 'Back faces' });

  // the outside observer's direction in each space; the screen is seen head-on
  const VIEWS = [{ yaw: 62, pitch: 18 }, { yaw: 62, pitch: 18 }, { yaw: 62, pitch: 18 }, { yaw: 62, pitch: 18 }, { yaw: 48, pitch: 20 }, { yaw: 0, pitch: 0 }];
  const flipZ = (p) => [p[0], p[1], -p[2]];   // clip and NDC are left-handed (z grows into the scene): drawn with z reversed so "into the scene" keeps its direction
  const scr = (s) => [s[0] - W / 2, H / 2 - s[1], -s[2] * 6];

  const left = canvasView(views[0], (ctx, w, h) => {
    const res = pipeline(turn), ink = css('--color-ink');
    const k = Math.max(0, Math.min(4, Math.floor(u))), t = u - k, near = Math.round(u);
    const Minv = invRigid(res.M), Vinv = invRigid(res.V);
    const mix = (a, b) => [0, 1, 2].map((i) => lerp(a[i], b[i], t));

    // every vertex in all six spaces (drawing coordinates)
    const verts = MESH.pos.map((_, i) => [res.obj[i], res.world[i], res.view[i], flipZ(res.clip[i]), res.ndc[i] ? flipZ(res.ndc[i]) : flipZ(res.clip[i]), res.screen[i] ? scr(res.screen[i]) : [0, 0, 0]]);
    // the view volume: 8 corners, known in NDC, carried back through the inverse matrices
    const tan = Math.tan((CAMERA.fov * Math.PI) / 360), asp = W / H;
    const corners = [];
    for (const z of [-1, 1]) for (const y of [-1, 1]) for (const x of [-1, 1]) {
      const d = z < 0 ? CAMERA.near : CAMERA.far, cam = [x * d * tan * asp, y * d * tan, -d, 1], wl = xf(Vinv, cam);
      corners.push([xf(Minv, wl), wl, cam, flipZ(xf(res.P, cam)), flipZ([x, y, z]), scr([(x * 0.5 + 0.5) * W, (1 - (y * 0.5 + 0.5)) * H, z * 0.5 + 0.5])]);
    }
    const eyeW = [...CAMERA.eye, 1], eye = [xf(Minv, eyeW), eyeW, [0, 0, 0], flipZ(xf(res.P, [0, 0, 0, 1]))];

    // the outside observer frames each space on what matters there, then glides between the framings
    const top = 98, bot = 22, side = 58;
    const fit = (f) => {
      const ob = observer(VIEWS[f].yaw, VIEWS[f].pitch);
      // object and world share one framing (the mesh at home and where the model matrix puts it), so only the mesh moves between them
      const pts = f <= 1 ? [...corners.map((c) => c[1]), eye[1], ...verts.map((v) => v[0]), ...verts.map((v) => v[1])] : f <= 2 ? [...corners.map((c) => c[f]), eye[f], ...verts.map((v) => v[f])] : f === 3 ? [...corners.map((c) => c[3]), eye[3]] : corners.map((c) => c[f]);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { const q = ob(p); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
      return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, sc: Math.min((w - 2 * side) / (x1 - x0), (h - top - bot) / (y1 - y0)) * (f === 4 ? 0.86 : 1) };
    };
    const fa = fit(k), fb = fit(k + 1);
    const ob = observer(lerp(VIEWS[k].yaw, VIEWS[k + 1].yaw, t), lerp(VIEWS[k].pitch, VIEWS[k + 1].pitch, t));
    const sc = Math.exp(lerp(Math.log(fa.sc), Math.log(fb.sc), t)), cx = lerp(fa.cx, fb.cx, t), cy = lerp(fa.cy, fb.cy, t), yc = top + (h - top - bot) / 2;
    const at = (p) => { const q = ob(p); return [w / 2 + (q[0] - cx) * sc, yc - (q[1] - cy) * sc]; };

    const vp = verts.map((sp) => at(mix(sp[k], sp[k + 1])));
    const cp = corners.map((sp) => at(mix(sp[k], sp[k + 1])));
    const volA = u < 1 ? t : 1;   // the camera does not exist in object space: it fades in with the world
    const line = (a, b) => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };

    // the pixel grid, once the volume has been flattened onto the screen
    if (u > 4) {
      const o = at(scr([0, 0, 0])), e = at(scr([W, H, 0]));
      gridLines(ctx, o[0], o[1], (e[0] - o[0]) / (W / 4), W / 4, H / 4, css('--color-muted', 0.22 * t));
      label(ctx, '(0, 0)', o[0], o[1] - 6, { size: 11, font: mono(), color: css('--color-muted', t) });
      label(ctx, `(${W}, ${H}) px`, e[0], e[1] + 14, { size: 11, font: mono(), align: 'right', color: css('--color-muted', t) });
    }
    // view volume
    for (const q of [[0, 1, 3, 2], [4, 5, 7, 6]]) { polyPath(ctx, q.map((i) => cp[i])); ctx.fillStyle = css('--color-accent', 0.07 * volA * (u > 4 ? 1 - t : 1)); ctx.fill(); }
    ctx.strokeStyle = css('--color-accent', 0.9 * volA); ctx.lineWidth = 1.4;
    for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) line(cp[a], cp[b]);
    if (u < 4) {   // the eye and its sight lines to the near plane; after the divide the eye is infinitely far away
      const kk = Math.min(k, 2), e = at(u >= 3 ? eye[3] : mix(eye[kk], eye[kk + 1])), a = volA * (u > 3 ? 1 - t : 1);
      ctx.strokeStyle = css('--color-accent', 0.5 * a); ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      for (let i = 0; i < 4; i++) line(e, cp[i]);
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(e[0], e[1], 4.5, 0, 2 * Math.PI); ctx.fillStyle = css('--color-accent', a); ctx.fill();
      if (u <= 3) label(ctx, 'camera', e[0] > w - 80 ? e[0] - 8 : e[0] + 8, e[1] + 30, { color: css('--color-accent', a), size: 12, weight: 600, align: e[0] > w - 80 ? 'right' : 'left' });
    }
    if (volA > 0.5 && u <= 4) {
      const top4 = (ids) => ids.map((i) => cp[i]).reduce((a, b) => (b[1] < a[1] ? b : a));
      const nq = top4([0, 1, 2, 3]), fq = top4([4, 5, 6, 7]);
      label(ctx, 'near plane', nq[0], nq[1] - 6, { color: css('--color-accent', volA), size: 11.5, align: 'center' });
      label(ctx, 'far plane', fq[0], fq[1] - 6, { color: css('--color-accent', volA), size: 11.5, align: 'center' });
    }

    // axes of the space the picture is closest to
    if (near < 5) {
      const fade = Math.abs(1 - 2 * t), len = 40 / sc, origin = at([0, 0, 0]), zs = near >= 3 ? -1 : 1;
      [[[len, 0, 0], 'x'], [[0, len, 0], 'y'], [[0, 0, len * zs], 'z']].forEach(([p, name]) => {
        const e = at(p);
        ctx.strokeStyle = css('--color-ink', 0.8 * fade); ctx.lineWidth = 1.3; line(origin, e);
        label(ctx, name, e[0] + (e[0] >= origin[0] ? 4 : -10), e[1] + (e[1] > origin[1] ? 12 : 0), { color: css('--color-ink', fade), size: 11.5, font: mono() });
      });
    }

    // object -> world: the mesh's own origin and axes leave the world origin; the arrow is the translation column of the model matrix
    if (u > 0 && u < 2) {
      const a = u <= 1 ? u : 2 - u, len = 40 / sc, M = res.M, VM = (p) => xf(res.V, xf(M, p));
      const sp = (p) => [p, xf(M, p), VM(p)], here = (p) => { const q = sp(p); return at(mix(q[k], q[k + 1])); };
      const o = here([0, 0, 0, 1]), wsp = [[0, 0, 0], [0, 0, 0], xf(res.V, [0, 0, 0, 1])], wo = at(mix(wsp[k], wsp[k + 1]));   // object -> world is drawn in the world's frame: its origin stays put and only the mesh travels
      ctx.strokeStyle = css('--color-accent', a); ctx.lineWidth = 1.6;
      [[len, 0, 0, 1], [0, len, 0, 1], [0, 0, len, 1]].forEach((p) => line(o, here(p)));
      ctx.setLineDash([5, 4]); line(wo, o); ctx.setLineDash([]);
      const d = Math.hypot(o[0] - wo[0], o[1] - wo[1]) || 1, ux = (o[0] - wo[0]) / d, uy = (o[1] - wo[1]) / d;
      if (d > 12) { ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(o[0] - ux * 9 - uy * 4.5, o[1] - uy * 9 + ux * 4.5); ctx.lineTo(o[0] - ux * 9 + uy * 4.5, o[1] - uy * 9 - ux * 4.5); ctx.closePath(); ctx.fillStyle = css('--color-accent', a); ctx.fill(); }
      if (near === 1) {
        label(ctx, 'world origin', wo[0] + 10, wo[1] + 34, { color: css('--color-ink', a), size: 12, weight: 600, align: 'center' });
        label(ctx, 'mesh origin', o[0], o[1] + 28, { color: css('--color-accent', a), size: 12, weight: 600, align: 'center' });
      }
    }

    // the mesh: whole triangles up to clip space, what is left after clipping from there on
    const whole = u <= 3 ? 1 : u < 4 ? Math.max(0, 1 - t * 1.6) : 0;
    if (whole > 0) {
      for (let tI = 0; tI < MESH.nTris; tI++) {
        const q = [0, 1, 2].map((j) => vp[MESH.idx[3 * tI + j]]), solid = u < 3;
        if (!solid && !res.prims[tI].clipped && res.prims[tI].pts.length) continue;   // red only where clipping changes something
        polyPath(ctx, q);
        if (solid) { ctx.fillStyle = partCss(MESH.triPart[tI], 0.18); ctx.fill(); }
        ctx.strokeStyle = solid ? partCss(MESH.triPart[tI], 0.95) : css('--color-error', 0.75 * whole); ctx.lineWidth = 1;
        if (!solid) ctx.setLineDash([3, 3]);
        ctx.stroke(); ctx.setLineDash([]);
      }
    }
    if (u >= 3) {
      for (const pr of res.prims) {
        if (!pr.pts.length) continue;
        const q = pr.pts.map((p) => { const sp = [null, null, null, flipZ(p.clip), flipZ(p.ndc), scr(p.s)]; return at(mix(sp[k], sp[k + 1])); });
        polyPath(ctx, q);
        const back = pr.state === 'back' && u >= 4;
        if (!back) { ctx.fillStyle = partCss(pr.part, 0.22); ctx.fill(); ctx.strokeStyle = partCss(pr.part, 0.95); ctx.lineWidth = 1.1; ctx.stroke(); }
        else { ctx.setLineDash([2, 3]); ctx.strokeStyle = css('--color-muted', 0.65); ctx.lineWidth = 0.9; ctx.stroke(); ctx.setLineDash([]); }
        pr.pts.forEach((p, j) => { if (p.cut) { ctx.fillStyle = css('--color-error'); ctx.fillRect(q[j][0] - 2.5, q[j][1] - 2.5, 5, 5); } });
      }
    }
    // the tracked vertex
    const tv = vp[TRACK];
    ctx.beginPath(); ctx.arc(tv[0], tv[1], 5.5, 0, 2 * Math.PI); ctx.fillStyle = css('--color-accent'); ctx.fill();
    ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 1.5; ctx.stroke();

    label(ctx, `${near + 1}  ${SPACES[near]} space`, 12, 50, { color: ink, size: 15, weight: 600 });
    const notes = ['the mesh as stored, around its own origin', `turned ${signed(turn, 0)}°, then moved by (${signed(res.M[3], 1)}, ${signed(res.M[7], 1)}, ${signed(res.M[11], 1)}): the dashed arrow. The camera stands elsewhere`, 'the same scene measured from the camera, which looks down −z',
      'x, y, z of clip space. Red: fails −w ≤ x, y, z ≤ w, cut off', 'after ÷ w the frustum is a cube from −1 to 1: far things shrank', 'x, y stretched to pixels. Dotted: back faces, culled'];
    label(ctx, notes[near], 12, 67, { size: 11.5 });
  }, { label: 'Seen from outside', aria: 'The mesh and the camera view volume drawn in the chosen coordinate space, seen by an outside observer' });

  const right = canvasView(views[1], (ctx, w, h) => {
    const res = pipeline(turn), ink = css('--color-ink'), muted = css('--color-muted'), k = target;
    const P = [res.obj[TRACK], res.world[TRACK], res.view[TRACK], res.clip[TRACK], res.ndc[TRACK], res.screen[TRACK]];
    const titles = ['position, from the vertex buffer', 'world = Model · object', 'camera = View · world', 'clip = Projection · camera', 'NDC = clip ÷ w', 'screen = viewport(NDC)'];
    label(ctx, titles[k], 12, 48, { color: ink, size: 15, weight: 600 });
    const cw = Math.min(54, (w - 28 - 46) / 6), rh = 27, mx0 = 14, my0 = 66, fs = Math.min(13, cw * 0.25);
    const num = (v, x, y, color = ink) => label(ctx, signed(v, 2), x, y, { color, size: fs, font: mono(), align: 'right' });
    const bracket = (x, y, wd, ht) => {
      ctx.strokeStyle = muted; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x + 5, y); ctx.lineTo(x, y); ctx.lineTo(x, y + ht); ctx.lineTo(x + 5, y + ht); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + wd - 5, y); ctx.lineTo(x + wd, y); ctx.lineTo(x + wd, y + ht); ctx.lineTo(x + wd - 5, y + ht); ctx.stroke();
    };
    const column = (v, x, color) => { bracket(x, my0, cw + 6, rh * 4 + 4); v.forEach((c, r) => num(c, x + cw, my0 + 17 + r * rh, color)); };
    if (k >= 1 && k <= 3) {
      const Mx = [res.M, res.V, res.P][k - 1];
      bracket(mx0, my0, cw * 4 + 6, rh * 4 + 4);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) num(Mx[r * 4 + c], mx0 + (c + 1) * cw, my0 + 17 + r * rh, Mx[r * 4 + c] === 0 ? muted : ink);
      const x1 = mx0 + cw * 4 + 14;
      label(ctx, '·', x1 - 5, my0 + rh * 2 + 6, { color: ink, size: 16, align: 'center' });
      column(P[k - 1], x1 + 2, css('--color-ink-2'));
      const x2 = x1 + cw + 22;
      label(ctx, '=', x2 - 7, my0 + rh * 2 + 7, { color: ink, size: 14, align: 'center' });
      column(P[k], x2 + 2, css('--color-accent'));
    } else if (k === 0) {
      column(P[0], mx0, css('--color-accent'));
      label(ctx, 'x, y, z from the buffer; w = 1 added', mx0 + cw + 20, my0 + rh * 2 + 6, { size: 11.5 });
    } else if (k === 4) {
      const c = P[3], nd = P[4];
      ['x', 'y', 'z'].forEach((a, r) => {
        const y = my0 + 17 + r * (rh + 6);
        label(ctx, `${a} / w  =  ${signed(c[r], 2)} / ${signed(c[3], 2)}  =`, mx0, y, { color: css('--color-ink-2'), size: 12, font: mono() });
        label(ctx, nd ? signed(nd[r], 3) : '–', w - 16, y, { color: css('--color-accent'), size: 12, font: mono(), align: 'right' });
      });
      label(ctx, `w = −z in camera space: depth along the view direction, ${fmt(c[3], 2)}`, mx0, my0 + 17 + 3 * (rh + 6), { size: 11.5 });
    } else {
      const nd = P[4], s = P[5];
      const lines = [[`x = (${signed(nd[0], 3)} + 1) / 2 · ${W}`, fmt(s[0], 2)], [`y = (1 − ${signed(nd[1], 3)}) / 2 · ${H}`, fmt(s[1], 2)], [`depth = (${signed(nd[2], 3)} + 1) / 2`, fmt(s[2], 3)]];
      lines.forEach(([a, b], r) => {
        const y = my0 + 17 + r * (rh + 6);
        label(ctx, `${a}  =`, mx0, y, { color: css('--color-ink-2'), size: 12, font: mono() });
        label(ctx, b, w - 16, y, { color: css('--color-accent'), size: 12, font: mono(), align: 'right' });
      });
      label(ctx, 'pixels from the top-left corner; depth 0 near, 1 far', mx0, my0 + 17 + 3 * (rh + 6), { size: 11.5 });
    }
    // the ladder: this vertex in every space
    const ly0 = my0 + rh * 4 + 58, lr = Math.min(42, (h - ly0 - 8) / 6);
    label(ctx, 'The same vertex in each space', 12, ly0 - 12, { color: ink, size: 12.5, weight: 600 });
    SPACES.forEach((name, i) => {
      const y = ly0 + i * lr, on = i === k, p = P[i];
      if (on) { ctx.fillStyle = css('--color-accent', 0.16); ctx.fillRect(8, y - 1, w - 16, lr - 2); }
      const color = on ? ink : i < k ? css('--color-ink-2') : css('--color-muted', 0.7);
      label(ctx, name, 14, y + lr / 2 + 3, { color, size: 12, weight: on ? 600 : 400 });
      const txt = !p ? '–' : i === 5 ? `(${fmt(p[0], 1)}, ${fmt(p[1], 1)})  depth ${fmt(p[2], 3)}` : `(${p.map((v) => signed(v, 2)).join(', ')})`;
      label(ctx, txt, w - 14, y + lr / 2 + 3, { color, size: 11.5, font: mono(), align: 'right' });
    });
  }, { label: 'One vertex: the dot', aria: 'The matrix of this step multiplied with the tracked vertex, and that vertex in all six spaces' });

  function refresh() {
    const res = pipeline(turn);
    sOut.set(fmtInt(res.outside.filter(Boolean).length), ` of ${MESH.nVerts}`);
    sClip.set(fmtInt(res.prims.filter((p) => p.clipped).length), ` of ${MESH.nTris}`);
    sBack.set(fmtInt(res.prims.filter((p) => p.state === 'back').length), ` of ${MESH.nTris}`);
    left.redraw(); right.redraw();
  }
  function frame(now) {
    raf = 0;
    const dt = Math.max(0, Math.min(0.05, (now - lastT) / 1000)); lastT = now;
    const d = target - u, stepLen = dt / 0.9;
    u = Math.abs(d) <= stepLen ? target : u + Math.sign(d) * stepLen;
    left.redraw();
    if (u !== target && root.offsetParent) raf = requestAnimationFrame(frame); else u = target;
  }
  function goTo(v) {
    target = v - 1;
    if (Math.abs(target - u) > 1) u = target - Math.sign(target - u);   // glide only over the last step of a jump
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !root.offsetParent) u = target;
    refresh();
    if (u !== target && !raf) { lastT = performance.now(); raf = requestAnimationFrame(frame); }
  }
  player(root, controls, { label: 'Space', min: 1, max: SPACES.length, value: target + 1, pace: 2600, format: (v) => `${fmt(v, 0)} of ${SPACES.length}: ${SPACES[v - 1]}`, show: goTo });
  slider(controls, { label: 'Turn the mesh', min: -180, max: 180, step: 5, value: turn, format: (v) => `${fmt(v, 0)}°`, onInput: (v) => { turn = v; refresh(); } });
  refresh();
});

/* ================================================================== */
/* 3. rasterisation: edge functions and barycentric weights            */
/* ================================================================== */
const GW = 18, GH = 20;
const CORNER_TOKENS = ['--channel-r', '--channel-g', '--channel-b'];   // v0 red, v1 green, v2 blue
/* ================================================================== */
/* 3a. why the edge function works: a cross product and its sign        */
/* ================================================================== */
demo('3d-pipe-edge', ({ views, controls, readouts }) => {
  const N = 12, SNAP = 4;                                   // a 12 x 12 patch of screen; points sit on quarter units
  const tri = [[2, 2.5], [10, 4.5], [4.5, 10.5]];           // clockwise on a y-down screen, as the rasteriser walks it
  let p = [6.5, 5.5], whole = false, tilt = false, grab = -1;
  // S maps a point of the screen plane (and a height above it) to the picture; unS maps the pointer back onto the plane
  let S = (q) => q, unS = (x, y) => [x, y];
  const YAW = -24, PITCH = 36, LIFT = 5, TALLEST = 5;   // the tilted view; LIFT units of E draw as one unit of height
  const num = (v, d = 2) => signed(v, d).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  const V = (k, text) => `<span class="px-v${k}">${text}</span>`, P = (text) => `<span class="px-p">${text}</span>`;
  const sym = (letter, index) => `${letter}<sub>${index}</sub>`;
  const sGood = stat(readouts, { label: 'Edges with p on the right', hot: true });
  const sSide = stat(readouts, { label: 'Verdict' });
  // edge k is opposite corner k, as on the next slide; the single-edge view uses edge v0 -> v1
  const ends = (k) => [(k + 1) % 3, (k + 2) % 3];
  const E = (k) => { const [ia, ib] = ends(k); return edge(...tri[ia], ...tri[ib], ...p); };
  const shown = () => (whole ? [0, 1, 2] : [2]);
  /** The part of a convex polygon on the positive side of the line a -> b. */
  function rightOf(poly, a, b) {
    const out = [];
    poly.forEach((q, i) => {
      const r = poly[(i + 1) % poly.length], eq = edge(...a, ...b, ...q), er = edge(...a, ...b, ...r);
      if (eq >= 0) out.push(q);
      if ((eq > 0 && er < 0) || (eq < 0 && er > 0)) { const t = eq / (eq - er); out.push([q[0] + t * (r[0] - q[0]), q[1] + t * (r[1] - q[1])]); }
    });
    return out;
  }
  function arrow(ctx, a, b, color, width) {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d, n = 11;
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0] - ux * n * 0.8, b[1] - uy * n * 0.8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(b[0] - ux * n - uy * n * 0.42, b[1] - uy * n + ux * n * 0.42); ctx.lineTo(b[0] - ux * n + uy * n * 0.42, b[1] - uy * n - ux * n * 0.42); ctx.closePath(); ctx.fill();
  }

  const left = canvasView(views[0], (ctx, w, h) => {
    const ink = css('--color-ink'), good = '--color-success', bad = '--color-error', box = [[0, 0], [N, 0], [N, N], [0, N]];
    if (!tilt) {
      const s = Math.min((w - 16) / N, (h - 60) / N), x0 = (w - s * N) / 2, y0 = 34 + (h - 60 - s * N) / 2;
      S = (q) => [x0 + q[0] * s, y0 + q[1] * s];
      unS = (x, y) => [(x - x0) / s, (y - y0) / s];
    } else {   // the screen lies flat like a table, seen from the viewer's side: "up" is out of the screen, toward you
      const see = observer(YAW, PITCH), k = Math.min(w - 16, h - 70) / (N * 1.25), cx = w / 2, cy = 34 + (h - 60) / 2;
      S = (q, up = 0) => { const r = see([q[0] - N / 2, up, q[1] - N / 2]); return [cx + r[0] * k, cy - r[1] * k]; };
      const o = S([0, 0]), ex = S([1, 0]), ey = S([0, 1]), m = [ex[0] - o[0], ey[0] - o[0], ex[1] - o[1], ey[1] - o[1]], det = m[0] * m[3] - m[1] * m[2];
      unS = (x, y) => [(m[3] * (x - o[0]) - m[1] * (y - o[1])) / det, (m[0] * (y - o[1]) - m[2] * (x - o[0])) / det];
    }
    // u x w as an arrow through the screen. x right and y down make z = x cross y point INTO the screen, so a positive
    // E goes in (down, below the table) and a negative E comes out toward the viewer (up).
    const through = (k, text = false) => {
      const e = E(k), from = tri[ends(k)[0]], up = -Math.max(-TALLEST, Math.min(TALLEST, e / LIFT)), tone = css(e >= 0 ? good : bad), tip = S(from, up);
      if (!text) { arrow(ctx, S(from), tip, tone, 3); return; }
      label(ctx, `${whole ? `E${k}` : 'u × w'} = ${num(E(k))}`, tip[0] + 9, tip[1] + (up < 0 ? 4 : 2), { color: tone, size: 12, weight: 700 });
      label(ctx, e >= 0 ? 'into the screen' : 'out, toward you', tip[0] + 9, tip[1] + (up < 0 ? 18 : 16), { color: tone, size: 11 });
    };
    if (tilt) shown().filter((k) => E(k) >= 0).forEach((k) => through(k));          // these are behind the screen: drawn first, seen through it
    polyPath(ctx, box.map((q) => S(q))); ctx.fillStyle = css('--color-paper-2', tilt ? 0.62 : 1); ctx.fill();
    // the right-hand side of every shown edge, tinted: where all three overlap is the triangle
    for (const k of shown()) {
      const [ia, ib] = ends(k), side = rightOf(box, tri[ia], tri[ib]);
      if (side.length > 2) { polyPath(ctx, side.map((q) => S(q))); ctx.fillStyle = css(good, whole ? 0.1 : 0.14); ctx.fill(); }
    }
    ctx.strokeStyle = css('--color-muted', 0.25); ctx.lineWidth = 0.5; ctx.beginPath();
    for (let i = 0; i <= N; i++) { ctx.moveTo(...S([i, 0])); ctx.lineTo(...S([i, N])); ctx.moveTo(...S([0, i])); ctx.lineTo(...S([N, i])); }
    ctx.stroke();
    if (tilt) { const cx = S([N, 0]), cy = S([0, N]); label(ctx, 'x', cx[0] + 6, cx[1] + 4, { size: 12, weight: 600 }); label(ctx, 'y', cy[0] - 4, cy[1] + 15, { size: 12, weight: 600 }); }
    for (const k of shown()) {
      const [ia, ib] = ends(k), a = tri[ia], b = tri[ib], e = E(k), ux = b[0] - a[0], uy = b[1] - a[1], len2 = ux * ux + uy * uy;
      // the edge's whole line, dashed, clipped to the patch
      const far = [[a[0] - ux * 9, a[1] - uy * 9], [a[0] + ux * 9, a[1] + uy * 9]];
      const strip = rightOf(rightOf(rightOf(rightOf([far[0], far[1]], box[0], box[1]), box[1], box[2]), box[2], box[3]), box[3], box[0]);
      if (strip.length >= 2) {   // the clipped 2-point 'polygon' repeats its ends: [p, q, q, p]
         ctx.setLineDash([5, 4]); ctx.strokeStyle = css('--color-muted'); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(...S(strip[0])); ctx.lineTo(...S(strip[1])); ctx.stroke(); ctx.setLineDash([]); }
      // the distance from p to that line
      const t = ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / len2, foot = [a[0] + t * ux, a[1] + t * uy], tone = e >= 0 ? good : bad;
      if (!whole) {   // the triangle spanned by u and w: its area is |E| / 2
        polyPath(ctx, [a, b, p].map((q) => S(q))); ctx.fillStyle = css(tone, 0.2); ctx.fill();
        ctx.strokeStyle = css(tone, 0.7); ctx.lineWidth = 1; ctx.stroke();
      }
      ctx.setLineDash([3, 3]); ctx.strokeStyle = css(tone); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(...S(p)); ctx.lineTo(...S(foot)); ctx.stroke(); ctx.setLineDash([]);
      const mid = S([(p[0] + foot[0]) / 2, (p[1] + foot[1]) / 2]);
      label(ctx, whole ? (e >= 0 ? '+' : '−') : 'd', mid[0] + 6, mid[1] + 4, { color: css(tone), size: whole ? 16 : 13, weight: 700 });
      arrow(ctx, S(a), S(b), ink, 2.2);
      if (!whole) {
        arrow(ctx, S(a), S(p), css('--color-ink-2'), 1.6);
        const um = S([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), wm = S([(a[0] + p[0]) / 2, (a[1] + p[1]) / 2]);
        label(ctx, 'u', um[0] + 4, um[1] - 8, { color: ink, size: 14, weight: 700 });
        label(ctx, 'w', wm[0] - 14, wm[1] + 14, { color: ink, size: 14, weight: 700 });
      }
    }
    const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
    tri.forEach((q, k) => {
      if (!whole && k === 2) return;
      const c = S(q);
      ctx.beginPath(); ctx.arc(c[0], c[1], 7, 0, 2 * Math.PI); ctx.fillStyle = css(CORNER_TOKENS[k]); ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.stroke();
      label(ctx, `v${k} (${num(q[0])}, ${num(q[1])})`, c[0], c[1] + (q[1] < cy ? -13 : 23), { color: css(CORNER_TOKENS[k]), size: 12, weight: 600, align: 'center' });
    });
    const c = S(p);
    ctx.beginPath(); ctx.arc(c[0], c[1], 6, 0, 2 * Math.PI); ctx.fillStyle = ink; ctx.fill(); ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 2; ctx.stroke();
    label(ctx, `p (${num(p[0])}, ${num(p[1])})`, c[0] + 11, c[1] + 17, { color: ink, size: 12.5, weight: 700 });
    if (tilt) { shown().filter((k) => E(k) < 0).forEach((k) => through(k)); shown().forEach((k) => through(k, true)); }
    label(ctx, tilt ? 'The screen laid flat. The cross product is an arrow through it: in for E > 0, out for E < 0' : 'Green side: E > 0, the right of the arrow (screen y points down)', 8, h - 8, { size: 11.5 });
  }, { label: 'Drag p, or a corner', aria: 'A point p and an edge; the cross product of the edge and the arrow to p is positive on the right-hand side' });

  canvasView(views[1], () => {}, { label: 'The same thing in numbers', aria: 'The working for the cross product, as text beside this canvas' });
  const work = document.createElement('div');
  work.className = 'px-work';
  views[1].appendChild(work);
  function paintWork() {
    const es = [0, 1, 2].map(E);
    if (!whole) {
      const a = tri[0], b = tri[1], u = [b[0] - a[0], b[1] - a[1]], w = [p[0] - a[0], p[1] - a[1]], e = es[2];
      const lu = Math.hypot(...u), lw = Math.hypot(...w), theta = (Math.atan2(e, u[0] * w[0] + u[1] * w[1]) * 180) / Math.PI;
      work.innerHTML = `<p class="px-head">Which side of edge ${V(0, 'v0')} → ${V(1, 'v1')} is ${P('p')} on?</p>`
        + `<p>Two arrows from ${V(0, 'v0')}: u runs along the edge, w goes to the point</p>`
        + `<code>u = ${V(1, 'v1')} − ${V(0, 'v0')} = (${V(1, sym('x', 1))} − ${V(0, sym('x', 0))}, ${V(1, sym('y', 1))} − ${V(0, sym('y', 0))}) = (${num(u[0])}, ${num(u[1])})</code>`
        + `<code>w = ${P('p')} − ${V(0, 'v0')}  = (${P(sym('p', 'x'))} − ${V(0, sym('x', 0))}, ${P(sym('p', 'y'))} − ${V(0, sym('y', 0))}) = (${num(w[0])}, ${num(w[1])})</code>`
        + '<p class="px-gap">The edge function is their <b>2D cross product</b></p>'
        + `<code>E = u × w = ${sym('u', 'x')}·${sym('w', 'y')} − ${sym('u', 'y')}·${sym('w', 'x')}</code>`
        + `<code>  = ${num(u[0])}·${num(w[1])} − ${num(u[1])}·${num(w[0])} = <b>${num(e)}</b></code>`
        + '<p class="px-gap">Why the sign means a side: a cross product is also</p>'
        + '<code>u × w = |u|·|w|·sin θ      θ = turn from u to w</code>'
        + (lw > 0 ? `<code>      = ${fmt(lu, 2)}·${fmt(lw, 2)}·sin(${num(theta, 1)}°) = ${num(e)}</code>` : '')
        + '<p>Lengths are never negative, so only sin θ sets the sign: plus when w turns right of u, minus when it turns left</p>'
        + '<p class="px-gap">And |w|·sin θ is the distance d from p to the edge\'s line</p>'
        + `<code>d = E ÷ |u| = ${num(e)} ÷ ${fmt(lu, 2)} = ${num(e / lu)}</code>`
        + `<p class="px-verdict">${e > 0 ? 'E > 0: p is on the right of the edge' : e < 0 ? 'E < 0: p is on the left of the edge' : 'E = 0: p is exactly on the line'}</p>`
        + '<p class="px-gap">In 3D, u × w = (0, 0, E): an arrow straight through the screen. E > 0 points <b>into</b> the screen, E < 0 comes <b>out</b> toward you (Picture: 3D)</p>'
        + '<p class="px-note">|E| is also twice the area of the shaded triangle v0 v1 p</p>';
    } else {
      const rows = [0, 1, 2].map((k) => {
        const [ia, ib] = ends(k), a = tri[ia], b = tri[ib], e = es[k];
        return `<p class="px-gap"><b>E${sym('', k)}</b>, edge ${V(ia, `v${ia}`)} → ${V(ib, `v${ib}`)}: ${e >= 0 ? 'p on the right' : '<b>p on the left</b>'}</p>`
          + `<code>= (${V(ib, sym('x', ib))} − ${V(ia, sym('x', ia))})(${P(sym('p', 'y'))} − ${V(ia, sym('y', ia))}) − (${V(ib, sym('y', ib))} − ${V(ia, sym('y', ia))})(${P(sym('p', 'x'))} − ${V(ia, sym('x', ia))})</code>`
          + `<code>= (${V(ib, num(b[0]))} − ${V(ia, num(a[0]))})(${P(num(p[1]))} − ${V(ia, num(a[1]))}) − (${V(ib, num(b[1]))} − ${V(ia, num(a[1]))})(${P(num(p[0]))} − ${V(ia, num(a[0]))}) = <b>${num(e)}</b></code>`;
      }).join('');
      const inside = es.every((e) => e >= 0);
      work.innerHTML = '<p class="px-head">Inside = on the right of all three edges</p>'
        + `<p>Walk the corners in order, ${V(0, 'v0')} → ${V(1, 'v1')} → ${V(2, 'v2')} → ${V(0, 'v0')}: the inside stays on your right hand the whole way</p>`
        + rows
        + `<p class="px-verdict">${inside ? 'All three ≥ 0: p is inside the triangle' : `${es.filter((e) => e < 0).length} of 3 negative: p is outside`}</p>`
        + '<p>A point outside is on the left of at least one edge, so one test fails</p>'
        + '<p class="px-gap">In 3D (Picture: 3D): inside, all three cross products point <b>into</b> the screen; outside, at least one comes <b>out</b></p>'
        + '<p class="px-note">Next: run this test at the centre of every pixel</p>';
    }
  }
  function refresh() {
    const es = shown().map(E), ok = es.filter((e) => e >= 0).length;
    sGood.set(fmtInt(ok), ` of ${es.length}`);
    sSide.set(whole ? (ok === 3 ? 'inside' : 'outside') : es[0] > 0 ? 'right' : es[0] < 0 ? 'left' : 'on the line');
    example.value = [0, 1, 2].every((k) => E(k) >= 0) ? 'Inside' : 'Outside';   // follows p when it is dragged
    left.redraw(); paintWork();
  }
  // two ready-made points: one inside, one left of edge v0 -> v1 (so the single-edge view goes negative too)
  const EXAMPLE = { Inside: [6.5, 5.5], Outside: [8.5, 2.5] };
  const example = segmented(controls, { label: 'Example point p', options: ['Inside', 'Outside'], value: 'Inside', onChange: (v) => { p = EXAMPLE[v].slice(); refresh(); } });
  segmented(controls, { label: 'Picture', options: ['Flat', '3D'], value: 'Flat', onChange: (v) => { tilt = v === '3D'; refresh(); } });
  segmented(controls, { label: 'Test against', options: ['One edge', 'Whole triangle'], value: 'One edge', onChange: (v) => { whole = v === 'Whole triangle'; refresh(); } });
  left.onPointer(({ x, y, type, down }) => {
    const q = unS(x, y), near = (c) => { const at = S(c); return Math.hypot(at[0] - x, at[1] - y) < 16; };
    const handles = [p, ...tri.filter((_, k) => whole || k < 2)];
    if (type === 'down') grab = handles.findIndex(near);
    if (type === 'up' || type === 'leave') grab = -1;
    if (grab >= 0 && down && type === 'move') {
      const pin = (v) => Math.min(N - 0.25, Math.max(0.25, Math.round(v * SNAP) / SNAP)), next = [pin(q[0]), pin(q[1])];
      if (grab === 0) p = next; else tri[grab - 1] = next;
      // keep the corners clockwise: the "right-hand side" story needs it
      if (edge(...tri[0], ...tri[1], ...tri[2]) <= 0 && grab > 0) tri[grab - 1] = handles[grab];
      refresh();
    }
    left.canvas.style.cursor = grab >= 0 ? 'grabbing' : handles.some(near) ? 'grab' : 'default';
  });
  refresh();
});

demo('3d-pipe-raster', ({ root, views, controls, readouts }) => {
  // corners sit on quarter pixels: the working shown on the right then gives exactly the number beside it
  const tri = [[2.5, 2.25], [15.75, 6.5], [6.25, 17.5]], depth = [0.2, 0.55, 0.9], QUARTER = 4;
  const num = (v) => signed(v, 2).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');   // 6.50 -> 6.5, 3.00 -> 3
  // edge k faces corner k; the rasteriser walks the triangle clockwise, so the ends swap when it was given the other way
  const ends = (k) => (edge(...tri[0], ...tri[1], ...tri[2]) > 0 ? [(k + 1) % 3, (k + 2) % 3] : [(k + 2) % 3, (k + 1) % 3]);
  const cornerLin = CORNER_TOKENS.map((t) => rgb(t).map(toLinear));
  const enc = (lin) => { const c = Math.min(1, Math.max(0, lin)); return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); };
  let tests = [], step = 0, grab = -1, geo = { x: 0, y: 0, s: 1 };
  const sTested = stat(readouts, { label: 'Pixel centres tested' });
  const sIn = stat(readouts, { label: 'Fragments made', hot: true });
  const sArea = stat(readouts, { label: 'Triangle area', });

  function compute() {
    tests = [];
    rasterTriangle(tri[0], tri[1], tri[2], GW, GH, () => {}, (i, j, e0, e1, e2, inside) => {
      const e = [e0, e1, e2], sum = e0 + e1 + e2, l = e.map((v) => v / sum);
      tests.push({ i, j, e, l, inside, rgb: [0, 1, 2].map((ch) => enc(l[0] * cornerLin[0][ch] + l[1] * cornerLin[1][ch] + l[2] * cornerLin[2][ch])), z: l[0] * depth[0] + l[1] * depth[1] + l[2] * depth[2] });
    });
  }
  const area = () => Math.abs(edge(...tri[0], ...tri[1], ...tri[2])) / 2;
  function readout() {
    sTested.set(fmtInt(step), ` of ${fmtInt(tests.length)}`);
    sIn.set(fmtInt(tests.slice(0, step).filter((t) => t.inside).length));
    sArea.set(fmt(area(), 1), ' px²');
  }

  const left = canvasView(views[0], (ctx, w, h) => {
    const s = Math.min((w - 16) / GW, (h - 60) / GH), x0 = (w - s * GW) / 2, y0 = 34 + (h - 60 - s * GH) / 2;
    geo = { x: x0, y: y0, s };
    const S = (p) => [x0 + p[0] * s, y0 + p[1] * s], ink = css('--color-ink');
    label(ctx, 'Dot: a pixel centre, the only place the triangle is sampled', Math.min(x0, 10), y0 + GH * s + 16, { size: 11.5 });
    label(ctx, 'ring: tested, outside', Math.max(x0 + GW * s, w - 10), y0 + GH * s + 16, { size: 11.5, align: 'right' });
    ctx.fillStyle = css('--color-paper-2'); ctx.fillRect(x0, y0, GW * s, GH * s);
    // tested pixels
    const done = tests.slice(0, step);
    for (const t of done) if (t.inside) { ctx.fillStyle = rgbStr(t.rgb); ctx.fillRect(x0 + t.i * s, y0 + t.j * s, s + 0.3, s + 0.3); }
    gridLines(ctx, x0, y0, s, GW, GH, css('--color-muted', 0.3));
    // bounding box: the only pixels worth testing
    if (tests.length) {
      const i0 = Math.min(...tests.map((t) => t.i)), i1 = Math.max(...tests.map((t) => t.i)), j0 = Math.min(...tests.map((t) => t.j)), j1 = Math.max(...tests.map((t) => t.j));
      ctx.setLineDash([5, 4]); ctx.strokeStyle = css('--color-muted'); ctx.lineWidth = 1.2; ctx.strokeRect(x0 + i0 * s, y0 + j0 * s, (i1 - i0 + 1) * s, (j1 - j0 + 1) * s); ctx.setLineDash([]);
      label(ctx, 'bounding box', x0 + (i1 + 1) * s - 3, y0 + (j1 + 1) * s - 5, { size: 10.5, align: 'right' });
    }
    // pixel centres
    const state = new Map(done.map((t) => [t.j * GW + t.i, t]));
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const t = state.get(j * GW + i), cx = x0 + (i + 0.5) * s, cy = y0 + (j + 0.5) * s;
      ctx.beginPath(); ctx.arc(cx, cy, t ? Math.max(1.6, s * 0.09) : Math.max(1, s * 0.05), 0, 2 * Math.PI);
      if (t && !t.inside) { ctx.strokeStyle = css('--color-muted'); ctx.lineWidth = 1; ctx.stroke(); }
      else { ctx.fillStyle = t ? css('--color-paper', 0.9) : css('--color-muted', 0.45); ctx.fill(); }
    }
    // triangle
    polyPath(ctx, tri.map(S)); ctx.strokeStyle = ink; ctx.lineWidth = 1.6; ctx.stroke();
    // the pixel under test
    const cur = tests[step - 1];
    if (cur) {
      const c = S([cur.i + 0.5, cur.j + 0.5]);
      ctx.strokeStyle = css('--color-accent', 0.75); ctx.lineWidth = 1;
      tri.forEach((p) => { const q = S(p); ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); });
      ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 2.5; ctx.strokeRect(x0 + cur.i * s, y0 + cur.j * s, s, s);
    }
    tri.forEach((p, k) => {
      const q = S(p);
      ctx.beginPath(); ctx.arc(q[0], q[1], 7, 0, 2 * Math.PI); ctx.fillStyle = css(CORNER_TOKENS[k]); ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.stroke();
      const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
      // name and position, above or below the corner (whichever points away from the triangle), kept on the grid
      const text = `v${k} (${num(p[0])}, ${num(p[1])})`, lx = Math.min(x0 + GW * s - 44, Math.max(x0 + 44, q[0]));
      const ly = q[1] + (p[1] < cy ? -13 : 23);
      ctx.font = `600 12px ${sans()}`;
      const tw = ctx.measureText(text).width + 8;
      ctx.fillStyle = css('--color-paper-2', 0.9); ctx.fillRect(lx - tw / 2, ly - 11, tw, 15);
      label(ctx, text, lx, ly, { color: css(CORNER_TOKENS[k]), size: 12, weight: 600, align: 'center' });
    });
  }, { label: `One triangle on ${GW} × ${GH} pixels`, aria: 'A triangle on a coarse pixel grid; pixel centres inside it become fragments' });

  // The working is HTML laid over an empty view, not canvas text: it can be selected and copied. Every number that
  // comes from a corner carries that corner's colour; the pixel centre p is bold ink.
  canvasView(views[1], () => {}, { label: 'The pixel under test', aria: 'The working for the current pixel, as text beside this canvas' });
  const work = document.createElement('div');
  work.className = 'px-work';
  views[1].appendChild(work);
  const V = (k, text) => `<span class="px-v${k}">${text}</span>`, P = (text) => `<span class="px-p">${text}</span>`;
  const sym = (letter, index) => `${letter}<sub>${index}</sub>`;
  function paintWork() {
    const cur = tests[step - 1];
    if (!cur) { work.innerHTML = '<p class="px-head">Press Play all, or click a pixel</p>'; return; }
    const px = cur.i + 0.5, py = cur.j + 0.5, emax = 2 * area();
    const rows = cur.e.map((e, k) => {
      const [ia, ib] = ends(k), a = tri[ia], b = tri[ib];
      const len = Math.max(-25, Math.min(75, (e / emax) * 75));
      return `<div class="px-row"><b>E${sym('', k)}</b><span class="px-edge">edge ${V(ia, `v${ia}`)} → ${V(ib, `v${ib}`)}</span>`
        + `<span class="px-bar"><i class="px-bg${k}" style="left:${fmt(Math.min(25, 25 + len), 2)}%;width:${fmt(Math.abs(len), 2)}%"></i></span>`
        + `<b class="px-val${e < 0 ? ' is-neg' : ''}">${signed(e, 2)}</b>`
        + `<code>= (${V(ib, sym('x', ib))} − ${V(ia, sym('x', ia))})(${P(sym('p', 'y'))} − ${V(ia, sym('y', ia))}) − (${V(ib, sym('y', ib))} − ${V(ia, sym('y', ia))})(${P(sym('p', 'x'))} − ${V(ia, sym('x', ia))})</code>`
        + `<code>= (${V(ib, num(b[0]))} − ${V(ia, num(a[0]))})(${P(num(py))} − ${V(ia, num(a[1]))}) − (${V(ib, num(b[1]))} − ${V(ia, num(a[1]))})(${P(num(px))} − ${V(ia, num(a[0]))})</code></div>`;
    }).join('');
    const onEdge = cur.e.some((e) => e === 0);
    let html = `<p class="px-head">Pixel (${cur.i}, ${cur.j}), centre ${P(`p = (${sym('p', 'x')}, ${sym('p', 'y')}) = (${num(px)}, ${num(py)})`)}</p>`
      + `<p>Corners ${[0, 1, 2].map((k) => V(k, `v${k} = (${sym('x', k)}, ${sym('y', k)}) = (${num(tri[k][0])}, ${num(tri[k][1])})`)).join(', ')}</p>`
      + '<p>Edge function E: positive when p is on the inner side of that edge</p>' + rows
      + `<p class="px-verdict${cur.inside ? '' : ' is-out'}">${cur.inside ? `All three ≥ 0: inside${onEdge ? ' (on an edge: top-left rule)' : ''}, make a fragment` : cur.e.some((e) => e < 0) ? 'One is negative: outside, nothing happens' : 'E = 0 on a bottom or right edge: the top-left rule leaves it out'}</p>`;
    if (cur.inside) {
      const sum = cur.e[0] + cur.e[1] + cur.e[2], lam = (k) => V(k, fmt(cur.l[k], 3));
      html += `<p>Weights ${sym('λ', 'k')} = ${sym('E', 'k')} ÷ (${sym('E', 0)} + ${sym('E', 1)} + ${sym('E', 2)}); the sum is ${num(sum)}, twice the area</p>`
        + `<div class="px-share">${cur.l.map((l, k) => `<i class="px-bg${k}" style="width:${fmt(l * 100, 2)}%"></i>`).join('')}</div>`
        + `<div class="px-thirds">${cur.l.map((l, k) => `<code>${V(k, sym('λ', k))} = ${num(cur.e[k])} ÷ ${num(sum)} = ${lam(k)}</code>`).join('')}</div>`
        + `<p>Colour c = ${[0, 1, 2].map((k) => `${V(k, sym('λ', k))}·${V(k, sym('c', k))}`).join(' + ')}, each channel in linear light</p>`
        + `<div class="px-colour"><i style="background:${rgbStr(cur.rgb)}"></i><div>${['R', 'G', 'B'].map((name, ch) => {
          const lin = cur.l[0] * cornerLin[0][ch] + cur.l[1] * cornerLin[1][ch] + cur.l[2] * cornerLin[2][ch];
          return `<code>${name} = ${[0, 1, 2].map((k) => `${lam(k)}·${V(k, fmt(cornerLin[k][ch], 3))}`).join(' + ')} = ${fmt(lin, 3)} → ${cur.rgb[ch]}</code>`;
        }).join('')}</div></div>`
        + '<code>byte = round(255·(1.055·c^(1/2.4) − 0.055))</code><code>    (or 255·12.92·c when c ≤ 0.0031)</code>'
        + `<code class="px-depth">depth = ${[0, 1, 2].map((k) => `${V(k, sym('λ', k))}·${V(k, sym('z', k))}`).join(' + ')}</code>`
        + `<code>      = ${[0, 1, 2].map((k) => `${lam(k)}·${V(k, fmt(depth[k], 2))}`).join(' + ')} = ${fmt(cur.z, 3)}</code>`
        + '<p class="px-note">In 3D each colour weight is also divided by its corner\'s w (perspective-correct); in this flat example every w is 1</p>';
    }
    work.innerHTML = html;
  }

  const show = (v) => { step = v; readout(); left.redraw(); paintWork(); };
  compute();
  const firstGood = (() => { const k = tests.findIndex((t, i) => i > tests.length * 0.42 && t.inside && Math.min(...t.l) > 0.15); return (k < 0 ? tests.length - 1 : k) + 1; })();
  const pl = player(root, controls, { label: 'Pixel', min: 0, max: tests.length, value: firstGood, pace: 70, format: (v) => `${fmt(v, 0)} of ${fmt(tests.length, 0)}`, show });
  left.onPointer(({ x, y, type, down }) => {
    const p = [(x - geo.x) / geo.s, (y - geo.y) / geo.s];
    if (type === 'down') {
      grab = tri.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) * geo.s < 16);
      if (grab < 0) {   // a click on a pixel of the bounding box tests that pixel
        const k = tests.findIndex((t) => t.i === Math.floor(p[0]) && t.j === Math.floor(p[1]));
        if (k >= 0) { pl.stop(); pl.go(k + 1); }
      }
    }
    if (type === 'up' || type === 'leave') grab = -1;
    if (grab >= 0 && down && type === 'move') {
      const pin = (v, top) => Math.min(top - 0.25, Math.max(0.25, Math.round(v * QUARTER) / QUARTER));
      tri[grab] = [pin(p[0], GW), pin(p[1], GH)];
      pl.stop(); compute(); pl.setMax(tests.length); pl.go(tests.length);
    }
    left.canvas.style.cursor = grab >= 0 ? 'grabbing' : tri.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) * geo.s < 16) ? 'grab' : 'pointer';
  });
  show(firstGood);
});

/* ================================================================== */
/* 4. fragments and the depth test                                      */
/* ================================================================== */
demo('3d-pipe-depth', ({ root, views, controls, readouts }) => {
  let nTri = 0, depthTest = true, reversed = false;
  const sFrag = stat(readouts, { label: 'Fragments so far' });
  const sRej = stat(readouts, { label: 'Thrown away: farther' });
  const sWrong = stat(readouts, { label: 'Wrong pixels when all are drawn', hot: true });
  const geos = [null, null];
  // start on the pixel where the most parts overlap
  let sel = (() => {
    const res = pipeline(TURN), parts = new Map();
    for (const f of res.frags) { const k = f.j * W + f.i; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(res.prims[f.prim].part); }
    let best = 0, score = -1;
    for (const [k, list] of parts) { const sc = new Set(list).size * 10 + list.length; if (sc > score) { score = sc; best = k; } }
    return { i: best % W, j: Math.floor(best / W) };
  })();

  function state() {
    const res = pipeline(TURN);
    let drawn = res.prims.filter((p) => p.drawn);
    if (reversed) drawn = [...drawn].reverse();
    const frags = [], ends = [], orderOf = new Map();
    drawn.forEach((pr, n) => { orderOf.set(pr.tri, n + 1); for (let k = pr.fragStart; k < pr.fragEnd; k++) frags.push(res.frags[k]); ends.push(frags.length); });
    const ordered = { W, H, frags }, n = nTri ? ends[nTri - 1] : 0, from = nTri > 1 ? ends[nTri - 2] : 0;
    const now = replay(ordered, n, { depthTest, clear: clear8() }), end = replay(ordered, Infinity, { depthTest, clear: clear8() }), ref = replay(res, Infinity, { clear: clear8() });
    const wrong = differing(end.color, ref.color).length;
    // wrong so far: the same triangles drawn with the depth test on (empty when the test is on)
    const wrongNow = depthTest ? [] : differing(now.color, replay(ordered, n, { clear: clear8() }).color);
    let zmin = 1, zmax = 0;
    for (const f of res.frags) { zmin = Math.min(zmin, f.z); zmax = Math.max(zmax, f.z); }
    return { res, drawn, frags, n, from, now, wrong, wrongNow, zmin, zmax, orderOf, cur: nTri ? drawn[nTri - 1] : null };
  }
  function draw(which) {
    return (ctx, w, h) => {
      const st = state(), ink = css('--color-ink'), ink2 = css('--color-ink-2');
      const s = Math.min((w - 12) / W, (h - 34 - 170) / H), x0 = (w - s * W) / 2, y0 = 34, bw = W * s, bh = H * s;
      const tx0 = Math.min(x0, 10), tx1 = Math.max(x0 + bw, w - 10);   // text may use the whole view when the buffer is narrower
      geos[which] = { x: x0, y: y0, s };
      ctx.fillStyle = rgbStr(clear8()); ctx.fillRect(x0, y0, bw, bh);
      const tone = (z) => heatCss(0.08 + 0.92 * (1 - (z - st.zmin) / (st.zmax - st.zmin || 1))), empty = rgbStr(clear8());
      paintCells(ctx, x0, y0, s, W, H, (i, j) => {
        const k = j * W + i;
        if (which === 0) return rgbStr(st.now.color, k * 3);
        return st.now.owner[k] < 0 || !depthTest ? empty : tone(st.now.depth[k]);
      });
      gridLines(ctx, x0, y0, s, W, H, css('--color-paper', 0.3));
      // fragments of the current triangle that failed the test
      if (which === 1 && depthTest) {
        ctx.strokeStyle = css('--color-error'); ctx.lineWidth = 1.3; ctx.beginPath();
        for (let k = st.from; k < st.n; k++) if (!st.now.result[k]) {
          const f = st.frags[k], cx = x0 + (f.i + 0.5) * s, cy = y0 + (f.j + 0.5) * s, r = s * 0.28;
          ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r); ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
        }
        ctx.stroke();
      }
      if (which === 0) crossCells(ctx, x0, y0, s, st.wrongNow);
      if (which === 1 && !depthTest) label(ctx, `Depth test off: nothing stored, every pixel stays at ${fmt(1, 3)}`, x0 + bw / 2, y0 + 22, { color: ink, size: 12.5, weight: 600, align: 'center' });
      if (st.cur) { polyPath(ctx, st.cur.pts.map((p) => [x0 + p.s[0] * s, y0 + p.s[1] * s])); ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 2; ctx.stroke(); }
      ctx.strokeStyle = css('--color-ink', 0.8); ctx.lineWidth = 1; ctx.strokeRect(x0, y0, bw, bh);
      // the chosen pixel (and, on the depth side, its row)
      if (which === 1) { ctx.fillStyle = css('--color-ink', 0.14); ctx.fillRect(x0, y0 + sel.j * s, bw, s); }
      ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 3.5; ctx.strokeRect(x0 + sel.i * s, y0 + sel.j * s, s, s);
      ctx.strokeStyle = ink; ctx.lineWidth = 1.6; ctx.strokeRect(x0 + sel.i * s, y0 + sel.j * s, s, s);

      const fy = y0 + bh + 16;
      if (which === 0) {
        const rej = st.cur ? st.n - st.from - st.now.result.slice(st.from, st.n).reduce((a, b) => a + b, 0) : 0;
        label(ctx, st.cur ? `Outlined: draw ${nTri} of ${st.drawn.length}, triangle ${st.cur.tri} (${PARTS[st.cur.part]}), ${fmtInt(st.n - st.from)} fragments${depthTest ? `, ${fmtInt(rej)} thrown away` : ''}` : 'Both buffers cleared: nothing drawn yet', tx0, fy, { size: 12, color: ink2 });
        if (!depthTest) label(ctx, `× ${fmtInt(st.wrongNow.length)} wrong so far`, tx1, fy, { size: 12, color: css('--color-error'), weight: 600, align: 'right' });
        // every fragment that lands on the chosen pixel, in draw order, with the test it met
        let y = fy + 30, stored = 1;
        label(ctx, `Pixel (${sel.i}, ${sel.j}): its fragments in draw order`, tx0, y, { color: ink, size: 12.5, weight: 600 });
        label(ctx, 'click a pixel', tx1, y, { size: 12, align: 'right' });
        const mine = []; st.frags.forEach((f, k) => { if (f.i === sel.i && f.j === sel.j) mine.push(k); });
        label(ctx, 'depth z = λ0·z0 + λ1·z1 + λ2·z2 of the triangle\'s corners (the edge-test weights)', tx0, y + 17, { size: 11.5, font: mono() });
        label(ctx, 'test: write when z < stored depth (cleared to 1.000)', tx0, y + 32, { size: 11.5, font: mono() });
        y += 34;
        const lh = Math.min(22, (h - y - 10) / Math.max(1, mine.length));
        y += 6;
        if (!mine.length) label(ctx, 'no triangle covers this pixel', tx0, y + 14, { size: 11.5 });
        for (const k of mine) {
          const f = st.frags[k], pr = st.res.prims[f.prim], isDrawn = k < st.n;
          let verdict = 'not drawn yet', ok = true;
          if (isDrawn && !depthTest) verdict = 'no test: written';
          else if (isDrawn) { ok = f.z < stored; verdict = ok ? `${fmt(f.z, 3)} < ${fmt(stored, 3)}: written` : `${fmt(f.z, 3)} ≥ ${fmt(stored, 3)}: thrown away`; if (ok) stored = f.z; }
          ctx.globalAlpha = isDrawn ? 1 : 0.35;
          ctx.fillStyle = rgbStr(f.rgb); ctx.fillRect(tx0, y + 3, lh - 6, lh - 6);
          ctx.strokeStyle = css('--color-ink', 0.5); ctx.lineWidth = 0.8; ctx.strokeRect(tx0, y + 3, lh - 6, lh - 6);
          ctx.globalAlpha = 1;
          label(ctx, `draw ${st.orderOf.get(f.prim)}: triangle ${f.prim} (${PARTS[pr.part]})`, tx0 + lh + 2, y + lh * 0.68, { color: isDrawn ? ink2 : css('--color-muted', 0.7), size: 12 });
          label(ctx, verdict, tx1, y + lh * 0.68, { color: !isDrawn ? css('--color-muted', 0.7) : ok ? ink : css('--color-error'), size: 12, font: mono(), align: 'right' });
          y += lh;
        }
      } else {
        ctx.font = `12px ${mono()}`;
        const t0 = `near ${fmt(st.zmin, 3)} `, tw = ctx.measureText(t0).width, lw = Math.min(80, (tx1 - tx0) * 0.18);
        label(ctx, t0, tx0, fy, { size: 12, font: mono() });
        for (let k = 0; k < 22; k++) { ctx.fillStyle = tone(lerp(st.zmin, st.zmax, k / 21)); ctx.fillRect(tx0 + tw + 4 + (lw * k) / 22, fy - 9, lw / 22 + 0.4, 10); }
        label(ctx, `${fmt(st.zmax, 3)} far`, tx0 + tw + lw + 10, fy, { size: 12, font: mono() });
        if (depthTest) label(ctx, '× thrown away', tx1, fy, { size: 12, color: css('--color-error'), align: 'right', weight: 600 });
        // the chosen row seen from the side: depth of every fragment, and what the buffer holds
        const py0 = fy + 44, py1 = h - 12;
        label(ctx, `Row ${sel.j} from the side: depth of each part`, tx0, fy + 30, { color: ink, size: 12.5, weight: 600 });
        label(ctx, depthTest ? 'thick: kept = nearest' : 'thick: kept = last drawn', tx1, fy + 30, { size: 12, color: css('--color-accent'), align: 'right', weight: 600 });
        if (py1 - py0 > 30) {
          const onRow = st.res.frags.filter((f) => f.j === sel.j);
          let lo = 1, hi = 0;
          for (const f of onRow) { lo = Math.min(lo, f.z); hi = Math.max(hi, f.z); }
          if (!(hi > lo)) { lo -= 0.01; hi += 0.01; }
          const Y = (z) => py0 + 6 + ((z - lo) / (hi - lo)) * (py1 - py0 - 12);
          ctx.fillStyle = css('--color-paper-2'); ctx.fillRect(x0, py0, bw, py1 - py0);
          ctx.fillStyle = css('--color-ink', 0.1); ctx.fillRect(x0 + sel.i * s, py0, s, py1 - py0);
          label(ctx, `near ${fmt(lo, 3)}`, x0 + 5, py0 + 15, { size: 12.5, font: mono(), color: ink2 });
          label(ctx, `far ${fmt(hi, 3)}`, x0 + 5, py1 - 6, { size: 12.5, font: mono(), color: ink2 });
          // one polyline per triangle drawn so far, in the colour of its part; each part is named once, at its longest line
          const longest = new Map();
          for (let d = 0; d < nTri; d++) {
            const pr = st.drawn[d], pts = [];
            for (let k = pr.fragStart; k < pr.fragEnd; k++) { const f = st.res.frags[k]; if (f.j === sel.j) pts.push([x0 + (f.i + 0.5) * s, Y(f.z)]); }
            if (!pts.length) continue;
            pts.sort((a, b) => a[0] - b[0]);
            ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
            ctx.strokeStyle = partCss(pr.part); ctx.lineWidth = pr === st.cur ? 2.6 : 1.8; ctx.stroke();
            if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0][0], pts[0][1], 2.2, 0, 2 * Math.PI); ctx.fillStyle = partCss(pr.part); ctx.fill(); }
            if (!longest.has(pr.part) || longest.get(pr.part).length < pts.length) longest.set(pr.part, pts);
          }
          const placed = [];
          for (const [part, pts] of longest) {
            // the name sits past the right end of the line (or before its left end when there is no room), moved down if another name is there
            const end = pts[pts.length - 1], start = pts[0], name = PARTS[part], nw = name.length * 7.2 + 8, right = end[0] + nw < x0 + bw - 2;
            const lx = right ? end[0] + 6 : Math.max(x0 + 4, start[0] - nw);
            let ly = Math.min(py1 - 6, Math.max(py0 + 30, (right ? end[1] : start[1]) - 7));
            while (placed.some((q) => Math.abs(q[1] - ly) < 14 && lx < q[0] + q[2] && q[0] < lx + nw) && ly > py0 + 44) ly -= 14;
            placed.push([lx, ly, nw]);
            label(ctx, name, lx, ly, { color: partCss(part), size: 12.5, weight: 600 });
          }
          // the fragment each pixel of this row shows (with the test on, its depth is what the buffer stores)
          ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 2.6; ctx.beginPath();
          for (let i = 0; i < W; i++) { const k = sel.j * W + i; if (st.now.owner[k] < 0) continue; const y = Y(st.now.shown[k]); ctx.moveTo(x0 + i * s + 1, y); ctx.lineTo(x0 + (i + 1) * s - 1, y); }
          ctx.stroke();
          ctx.strokeStyle = css('--color-ink', 0.5); ctx.lineWidth = 1; ctx.strokeRect(x0, py0, bw, py1 - py0);
        }
      }
    };
  }
  const va = canvasView(views[0], draw(0), { label: 'Colour buffer: what you see', aria: 'Colour buffer after the triangles drawn so far, and the fragments that reached the chosen pixel' });
  const vb = canvasView(views[1], draw(1), { label: 'Depth buffer: one depth per pixel', aria: 'Depth buffer after the triangles drawn so far; crosses mark fragments that failed the depth test; below, the depth along the chosen row' });
  const refresh = () => {
    const st = state();
    sFrag.set(fmtInt(st.n), ` of ${fmtInt(st.frags.length)}`);
    sRej.set(depthTest ? fmtInt(st.now.rejected) : '–');
    sWrong.set(fmtInt(st.wrong), ` of ${fmtInt(W * H)}`);
    va.redraw(); vb.redraw();
  };
  [va, vb].forEach((v, which) => v.onPointer(({ x, y, type, down }) => {
    const g = geos[which];
    if (!g) return;
    const i = Math.floor((x - g.x) / g.s), j = Math.floor((y - g.y) / g.s), inside = i >= 0 && j >= 0 && i < W && j < H;
    v.canvas.style.cursor = inside ? 'crosshair' : 'default';
    if (inside && (type === 'down' || (type === 'move' && down)) && (i !== sel.i || j !== sel.j)) { sel = { i, j }; va.redraw(); vb.redraw(); }
  }));
  const total = pipeline(TURN).prims.filter((p) => p.drawn).length;
  player(root, controls, { label: 'Triangles drawn', min: 0, max: total, value: total, pace: 1300, format: (v) => `${fmt(v, 0)} of ${total}`, show: (v) => { nTri = v; refresh(); } });
  segmented(controls, { label: 'Draw order', options: ['as stored', 'reversed'], value: 'as stored', onChange: (v) => { reversed = v === 'reversed'; refresh(); } });
  checkbox(controls, { label: 'Depth test', checked: true, onChange: (on) => { depthTest = on; refresh(); } });
  nTri = total; refresh();
});

/* ================================================================== */
/* 5. framebuffer -> display                                            */
/* ================================================================== */
demo('3d-pipe-display', ({ root, views, controls, readouts }) => {
  const PREV = TURN - 20;   // the frame that was on the display before this one
  let zoom = 6, row = 12, focus = [16, 9 + H / 12], dragFrom = null;   // a window of 8 columns that starts on a whole pixel
  const geos = [null, null];
  const sPix = stat(readouts, { label: 'Pixels' });
  const sBytes = stat(readouts, { label: 'Colour buffer, 3 bytes a pixel' });
  const sSub = stat(readouts, { label: 'Subpixels refreshed', hot: true });
  const frame = (turn) => replay(pipeline(turn), Infinity, { clear: clear8() }).color;
  const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], lumInk = luma(rgb('--color-ink')), lumPaper = luma(rgb('--color-paper'));

  function draw(which) {
    return (ctx, w, h) => {
      const ink = css('--color-ink'), ink2 = css('--color-ink-2'), now = frame(TURN), old = frame(PREV);
      const base = Math.min((w - 12) / W, (h - 34 - 150) / H), fw = base * W, fh = base * H, x0 = (w - fw) / 2, y0 = 34, s = base * zoom;
      // the visible window of the image: centred on the focus, kept inside the image
      const vw = W / zoom, vh = H / zoom, cx = Math.min(W - vw / 2, Math.max(vw / 2, focus[0])), cy = Math.min(H - vh / 2, Math.max(vh / 2, focus[1]));
      const ox = cx - vw / 2, oy = cy - vh / 2;
      ctx.fillStyle = which === 0 ? css('--color-paper-2') : 'rgb(0,0,0)'; ctx.fillRect(x0, y0, fw, fh);
      const i0 = Math.floor(ox), i1 = Math.min(W - 1, Math.ceil(ox + vw) - 1), j0 = Math.floor(oy), j1 = Math.min(H - 1, Math.ceil(oy + vh) - 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        // cell rectangle, cut to the frame by hand (the PDF export has no clipping)
        const ax = x0 + (i - ox) * s, ay = y0 + (j - oy) * s;
        const rx0 = Math.max(x0, ax), ry0 = Math.max(y0, ay), rx1 = Math.min(x0 + fw, ax + s), ry1 = Math.min(y0 + fh, ay + s);
        if (rx1 - rx0 < 0.5 || ry1 - ry0 < 0.5) continue;
        const whole = rx1 - rx0 > s - 0.6 && ry1 - ry0 > s - 0.6;
        const src = which === 1 && j >= row ? old : now, k = (j * W + i) * 3, r = src[k], g = src[k + 1], b = src[k + 2];
        if (which === 0) {
          ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(rx0, ry0, rx1 - rx0 + 0.3, ry1 - ry0 + 0.3);
          if (whole && s >= 30) {
            // the numbers are printed in the ink or the paper colour, whichever stands out more from this pixel
            const lum = luma([r / 255, g / 255, b / 255]), col = Math.abs(lum - lumInk) > Math.abs(lum - lumPaper) ? css('--color-ink') : css('--color-paper'), fs = Math.min(12.5, s * 0.25);
            [r, g, b].forEach((v, n) => label(ctx, String(v), ax + s / 2, ay + s * (0.3 + n * 0.27), { color: col, size: fs, font: mono(), align: 'center' }));
          }
        } else if (whole) subpixels(ctx, ax, ay, s, r, g, b);
        else {   // a cell cut by the frame: draw the stripes that still fit
          const bw = s / 3;
          [[r, 0, 0], [0, g, 0], [0, 0, b]].forEach((c, n) => {
            const sx0 = Math.max(rx0, ax + n * bw + 0.6), sx1 = Math.min(rx1, ax + (n + 1) * bw - 0.6);
            if (sx1 > sx0) { ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; ctx.fillRect(sx0, ry0 + 0.5, sx1 - sx0, ry1 - ry0 - 1); }
          });
        }
      }
      if (which === 0) {
        ctx.beginPath();
        for (let i = Math.ceil(ox); i <= ox + vw; i++) { ctx.moveTo(x0 + (i - ox) * s, y0); ctx.lineTo(x0 + (i - ox) * s, y0 + fh); }
        for (let j = Math.ceil(oy); j <= oy + vh; j++) { ctx.moveTo(x0, y0 + (j - oy) * s); ctx.lineTo(x0 + fw, y0 + (j - oy) * s); }
        ctx.strokeStyle = css('--color-paper', 0.45); ctx.lineWidth = 0.6; ctx.stroke();
      }
      ctx.strokeStyle = css('--color-ink', 0.8); ctx.lineWidth = 1; ctx.strokeRect(x0, y0, fw, fh);
      // scan-out position on the display
      const scanLine = (lx0, lx1, ly) => { ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(lx0, ly); ctx.lineTo(lx1, ly); ctx.stroke(); };
      if (which === 1 && row < H) { const ly = y0 + (row - oy) * s; if (ly >= y0 - 0.5 && ly <= y0 + fh + 0.5) scanLine(x0 - 5, x0 + fw + 5, ly); }

      // the whole image below, with the window marked
      // the pixel in the middle of the window: its bytes and the light they ask for are spelled out below
      const ci = Math.min(W - 1, Math.floor(cx)), cj = Math.min(H - 1, Math.floor(cy)), cs = (which === 1 && cj >= row ? old : now), ck = (cj * W + ci) * 3;
      const mx = x0 + (ci - ox) * s, my = y0 + (cj - oy) * s;
      ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 4; ctx.strokeRect(mx, my, s, s);
      ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 2; ctx.strokeRect(mx, my, s, s);
      const ty = y0 + fh + 18, ts = Math.max(1, Math.min((h - ty - 8) / H, (fw * 0.5) / W)), tw = W * ts, th = H * ts;
      geos[which] = { x0, y0, s, fw, fh, tx: x0, ty, ts };
      if (which === 0) paintCells(ctx, x0, ty, ts, W, H, (i, j) => rgbStr(now, (j * W + i) * 3));
      else { paintCells(ctx, x0, ty, ts, W, H, (i, j) => rgbStr(j >= row ? old : now, (j * W + i) * 3)); if (row < H) scanLine(x0 - 4, x0 + tw + 4, ty + row * ts); }
      ctx.strokeStyle = css('--color-ink', 0.8); ctx.lineWidth = 1; ctx.strokeRect(x0, ty, tw, th);
      ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 3.5; ctx.strokeRect(x0 + ox * ts, ty + oy * ts, vw * ts, vh * ts);
      ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.strokeRect(x0 + ox * ts, ty + oy * ts, vw * ts, vh * ts);
      const nx = x0 + tw + 12;
      const note = (lines) => lines.forEach(([t, o], n) => label(ctx, t, nx, ty + 13 + n * 17.5, { size: 12, color: ink2, ...o }));
      const light = (v) => { const p = toLinear(v / 255) * 100; return `${fmt(p, p < 10 ? 1 : 0)}%`; };   // the sRGB transfer curve: what the byte asks the light to do
      const acc = { color: css('--color-accent'), weight: 600 }, mut = { color: css('--color-muted') };
      if (which === 0) note([['Front buffer: the finished frame', { color: ink, weight: 600 }], [`${W} × ${H} pixels; box: ${fmt(vw, 1)} × ${fmt(vh, 1)} above`], ['The next frame is drawn into a'], ['back buffer; then the two swap'], ['', {}], [`Outlined pixel (${ci}, ${cj}):`, acc], [`R ${now[ck]}  G ${now[ck + 1]}  B ${now[ck + 2]}`, { font: mono() }], ['drag either picture', mut]]);
      else note([['Whole display, from a distance', { color: ink, weight: 600 }], row >= H ? ['refresh complete'] : [`sending row ${row} of ${H}`, acc], row >= H ? [''] : ['below the line: previous frame'], row >= H ? [''] : [`(toy: the mesh turned by ${fmt(Math.abs(TURN - PREV), 0)}°)`, mut], ['', {}], ['Outlined pixel: byte → light', acc],
        [`R ${cs[ck]} → ${light(cs[ck])}  G ${cs[ck + 1]} → ${light(cs[ck + 1])}`, { font: mono() }], [`B ${cs[ck + 2]} → ${light(cs[ck + 2])}`, { font: mono() }],
        ['sRGB curve, with s = byte ÷ 255:', mut], ['light = ((s + 0.055) ÷ 1.055)^2.4', { font: mono(), size: 10.5 }], ['byte ≤ 10: light = s ÷ 12.92', { font: mono(), size: 10.5 }]]);
    };
  }
  const va = canvasView(views[0], draw(0), { label: 'Framebuffer: R, G, B numbers (0 to 255)', aria: 'The framebuffer as numbers: red, green and blue values of each pixel' });
  const vb = canvasView(views[1], draw(1), { label: 'Display: three lights per pixel (RGB stripe)', aria: 'The same pixels on the display: red, green and blue subpixel stripes, refreshed row by row' });
  const refresh = () => {
    sPix.set(`${W} × ${H}`);
    sBytes.set(fmtBytes(W * H * 3), ` = ${W} × ${H} × 3 bytes`);
    sSub.set(fmtInt(Math.min(row, H) * W * 3), ` of ${fmtInt(W * H * 3)} = ${Math.min(row, H)} rows × ${W} × 3`);
    va.redraw(); vb.redraw();
  };
  const clampFocus = (f) => { const vw = W / zoom, vh = H / zoom; return [Math.min(W - vw / 2, Math.max(vw / 2, f[0])), Math.min(H - vh / 2, Math.max(vh / 2, f[1]))]; };
  [va, vb].forEach((v, which) => v.onPointer(({ x, y, type, down }) => {
    const g = geos[which];
    if (!g) return;
    const onThumb = x >= g.tx && x <= g.tx + W * g.ts && y >= g.ty && y <= g.ty + H * g.ts;
    if (type === 'down') dragFrom = onThumb ? { thumb: true } : { x, y, f: clampFocus(focus) };
    if (type === 'up' || type === 'leave') dragFrom = null;
    if (dragFrom && down && (type === 'move' || type === 'down')) {
      if (dragFrom.thumb) focus = clampFocus([(x - g.tx) / g.ts, (y - g.ty) / g.ts]);
      else if (type === 'move') focus = clampFocus([dragFrom.f[0] - (x - dragFrom.x) / g.s, dragFrom.f[1] - (y - dragFrom.y) / g.s]);
      va.redraw(); vb.redraw();
    }
    v.canvas.style.cursor = dragFrom ? 'grabbing' : 'grab';
  }));
  player(root, controls, { label: 'Scan-out row', min: 0, max: H, value: row, pace: 160, format: (v) => `${fmt(v, 0)} of ${H}`, show: (v) => { row = v; refresh(); } });
  slider(controls, { label: 'Zoom', min: 1, max: 8, step: 0.5, value: zoom, format: (v) => `${fmt(v, 1)}×`, onInput: (v) => { zoom = v; refresh(); } });
  refresh();
});
