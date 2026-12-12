// Scene "sig-fourier": a closed outline is N complex points z[n] = x + iy. Its DFT gives one rotating vector per
// frequency; the "Vectors" slider keeps the K largest and the arms, drawn tip to tail, trace the reconstruction.
// The centroid is removed first, so the constant term is zero and K = 1 already draws a circle.
// Readouts are measured: K, its share of the N - 1 vectors, and the RMS distance to the original points.
import { demo, view2D, slider, segmented, button, stat, css, heatCss, fmt } from '../core.js';

const N = 128;   // points on the outline = number of Fourier coefficients

// corner points -> n points evenly spaced along the closed polygon
function resample(verts, n) {
  const seg = verts.map((p, i) => { const q = verts[(i + 1) % verts.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
  const total = seg.reduce((a, b) => a + b), out = [];
  let i = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const d = (k / n) * total;
    while (acc + seg[i] < d) { acc += seg[i]; i++; }
    const p = verts[i], q = verts[(i + 1) % verts.length], u = (d - acc) / seg[i];
    out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]);
  }
  return out;
}
const SHAPES = {   // y points up here; the view flips it
  Heart: () => Array.from({ length: N }, (_, i) => { const t = (2 * Math.PI * i) / N; return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]; }),
  Star: () => resample(Array.from({ length: 10 }, (_, i) => { const a = (Math.PI * i) / 5, r = i % 2 ? 0.42 : 1; return [r * Math.sin(a), r * Math.cos(a)]; }), N),
  'Letter F': () => resample([[0, 5], [3.2, 5], [3.2, 4], [1, 4], [1, 3], [2.6, 3], [2.6, 2], [1, 2], [1, 0], [0, 0]], N),
};
// centre on the centroid and scale so the farthest point is at radius 1
function normalise(pts) {
  const n = pts.length, cx = pts.reduce((a, p) => a + p[0], 0) / n, cy = pts.reduce((a, p) => a + p[1], 0) / n;
  const c = pts.map(([px, py]) => [px - cx, py - cy]), r = Math.max(...c.map(([px, py]) => Math.hypot(px, py)));
  return c.map(([px, py]) => [px / r, py / r]);
}
// DFT of the complex points, as vectors {freq (turns per loop, signed), re, im, amp}, largest first, without the constant
function analyse(pts) {
  const n = pts.length, out = [];
  for (let k = 1; k < n; k++) {
    let re = 0, im = 0;
    for (let j = 0; j < n; j++) { const a = (-2 * Math.PI * k * j) / n, c = Math.cos(a), s = Math.sin(a); re += pts[j][0] * c - pts[j][1] * s; im += pts[j][0] * s + pts[j][1] * c; }
    out.push({ freq: k <= n / 2 ? k : k - n, re: re / n, im: im / n, amp: Math.hypot(re, im) / n });
  }
  return out.sort((a, b) => b.amp - a.amp);
}
// tips of the first K arms at time t (0..1 = once round); the last one is the pen
function arms(coefs, K, t) {
  const tips = [[0, 0]];
  let px = 0, py = 0;
  for (let i = 0; i < K; i++) { const c = coefs[i], a = 2 * Math.PI * c.freq * t, cs = Math.cos(a), sn = Math.sin(a); px += c.re * cs - c.im * sn; py += c.re * sn + c.im * cs; tips.push([px, py]); }
  return tips;
}

// Play loop: frame(dt) returns false to end; it also ends when the slide is no longer the current one
function player(root, btn, label, frame) {
  let id = 0, last = 0;
  const stop = () => { cancelAnimationFrame(id); id = 0; btn.textContent = label; };
  const loop = (now) => {
    id = 0;
    if (!root.classList.contains('is-current')) { stop(); return; }
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (frame(dt) === false) { stop(); return; }
    id = requestAnimationFrame(loop);
  };
  return { stop, start() { btn.textContent = 'Stop'; last = performance.now(); id = requestAnimationFrame(loop); }, get on() { return id !== 0; } };
}

demo('sig-fourier', ({ root, views, controls, readouts }) => {
  const S = 360, LOOP = 9;   // points on the drawn curve; seconds per turn while playing
  let pts = [], coefs = [], K = 12, curve = [], phase = 1;   // phase 0..1: how much of the curve the pen has drawn

  const sK = stat(readouts, { label: 'Vectors kept' });
  const sShare = stat(readouts, { label: 'Share of all vectors' });
  const sErr = stat(readouts, { label: 'RMS error, of radius', hot: true });

  const view = view2D(views[0], (ctx, w, h) => {
    const top = 34, s = Math.min(w, h - top) * 0.4, cx = w / 2, cy = top + (h - top) / 2;
    const X = (p) => cx + p[0] * s, Y = (p) => cy - p[1] * s;
    const path = (list, close) => { ctx.beginPath(); list.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)))); if (close) ctx.closePath(); };
    const ink = css('--color-ink'), hot = heatCss(0.7);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // the original outline
    ctx.setLineDash([5, 5]); ctx.lineWidth = 1.5; ctx.strokeStyle = css('--color-muted'); path(pts, true); ctx.stroke(); ctx.setLineDash([]);
    // the reconstruction: all of it faint, the part the pen has passed in full
    ctx.strokeStyle = hot; ctx.lineWidth = 3;
    ctx.globalAlpha = 0.3; path(curve, true); ctx.stroke(); ctx.globalAlpha = 1;
    const done = Math.round(phase * S);
    if (done >= S) { path(curve, true); ctx.stroke(); }
    else if (done > 0) { path(curve.slice(0, done + 1), false); ctx.stroke(); }
    // the vectors, tip to tail, each with the circle its tip runs on
    const tips = arms(coefs, K, phase % 1);
    ctx.lineWidth = 1; ctx.strokeStyle = ink; ctx.globalAlpha = 0.22;
    for (let i = 0; i < K; i++) {
      const r = coefs[i].amp * s;
      if (r < 1.5) continue;
      ctx.beginPath(); ctx.arc(X(tips[i]), Y(tips[i]), r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 0.85; ctx.lineWidth = 1.5; path(tips, false); ctx.stroke();
    ctx.globalAlpha = 1;
    const pen = tips[tips.length - 1];
    ctx.fillStyle = hot; ctx.beginPath(); ctx.arc(X(pen), Y(pen), 5, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = css('--color-paper'); ctx.stroke();
  }, { label: 'Outline (dashed) and what the kept vectors draw (bright)' });

  function update() {
    curve = Array.from({ length: S }, (_, i) => { const t = arms(coefs, K, i / S); return t[t.length - 1]; });
    // error at the original sample points
    const sq = pts.reduce((a, p, i) => { const t = arms(coefs, K, i / N), q = t[t.length - 1]; return a + (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; }, 0);
    sK.set(fmt(K, 0), ` of ${coefs.length}`);
    sShare.set(fmt((100 * K) / coefs.length, K / coefs.length < 0.1 ? 1 : 0), '%');
    sErr.set(fmt(100 * Math.sqrt(sq / N), 2), '%');
    view.redraw();
  }
  function setShape(name) {
    pts = normalise(SHAPES[name]());
    coefs = analyse(pts);
    update();
  }

  segmented(controls, { label: 'Shape', options: Object.keys(SHAPES), value: 'Heart', onChange: setShape });
  slider(controls, { label: 'Vectors', min: 1, max: N - 1, step: 1, value: K, format: (v) => fmt(v, 0), onInput: (v) => { K = v; update(); } });
  const play = button(controls, { label: 'Play', primary: true, onClick: () => {
    if (run.on) { run.stop(); return; }
    if (phase >= 1) phase = 0;
    run.start();
  } });
  const run = player(root, play, 'Play', (dt) => {
    phase += dt / LOOP;
    if (phase >= 1) phase -= 1;   // keep turning until stopped
    view.redraw();
    return true;
  });
  setShape('Heart');
});
