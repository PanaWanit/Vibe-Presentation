// Template "main-strip" (templates/main-strip/slide.py): a large picture over a short strip that plots its numbers.
// views[0] (main) = a seeded 2D random walk drawn up to step k; views[1] (strip) = distance from the start vs step,
// with step k marked. player() drives k (Play / Reset + scrub slider; drop step: false to add a Step button); the whole walk is computed up front, so each frame is just a redraw.
import { demo, view2D, plot, player, button, stat, css, fmt, fmtInt, mulberry32 } from '../../js/core.js';

demo('tpl-main-strip', ({ views, controls, readouts }) => {
  const N = 400;                       // steps in the walk
  let seed = 1, pts = [], dist = [], box, k = 0;

  // a walk of N unit steps in random directions, its distance from the start, and its bounding box
  function generate() {
    const rnd = mulberry32(seed);
    pts = [[0, 0]];
    for (let i = 0; i < N; i++) { const a = 2 * Math.PI * rnd(), [x, y] = pts[i]; pts.push([x + Math.cos(a), y + Math.sin(a)]); }
    dist = pts.map(([x, y]) => Math.hypot(x, y));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }

  const sDist = stat(readouts, { label: 'Distance from start', hot: true });
  const sSqrt = stat(readouts, { label: '√ steps' });
  const sSteps = stat(readouts, { label: 'Steps' });

  const main = view2D(views[0], (ctx, w, h) => {
    // equal scale on both axes, the whole walk fitted below the view label
    const top = 40, m = 16, s = Math.min((w - 2 * m) / (box.x1 - box.x0), (h - top - m) / (box.y1 - box.y0));
    const X = (x) => w / 2 + (x - (box.x0 + box.x1) / 2) * s, Y = (y) => top + (h - top - m) / 2 - (y - (box.y0 + box.y1) / 2) * s;
    const line = (a, b, color, width, dash = []) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(X(pts[a][0]), Y(pts[a][1]));
      for (let i = a + 1; i <= b; i++) ctx.lineTo(X(pts[i][0]), Y(pts[i][1]));
      ctx.stroke();
    };
    line(0, N, css('--color-ink', 0.1), 1);                       // the whole walk, faint: where it will go
    line(0, k, css('--color-ink', 0.8), 1.5);                     // walked so far
    ctx.strokeStyle = css('--heat-4'); ctx.lineWidth = 2; ctx.setLineDash([5, 4]);   // straight-line distance
    ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(pts[k][0]), Y(pts[k][1])); ctx.stroke(); ctx.setLineDash([]);
    for (const [p, c] of [[pts[0], css('--color-ink')], [pts[k], css('--heat-4')]]) {
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 5, 0, 2 * Math.PI); ctx.fill();
    }
  }, { label: 'Random walk, dashed line back to its start' });

  const strip = view2D(views[1], (ctx, w, h) => {
    const top = Math.ceil(Math.max(...dist, Math.sqrt(N)) / 10) * 10;   // room for the walk and the √ curve
    const p = plot(ctx, w, h, { x: [0, N], y: [0, top], xTicks: 4, yTicks: 2, pad: { l: 40, r: 16, t: 44, b: 28 }, xFormat: (v) => fmt(v, 0), yFormat: (v) => fmt(v, 0) });
    p.line(dist.map((_, i) => [i, Math.sqrt(i)]), { color: css('--color-muted'), width: 1.5, dash: [5, 4] });
    p.line(dist.map((d, i) => [i, d]), { color: css('--heat-4', 0.25), width: 1.5 });
    p.line(dist.slice(0, k + 1).map((d, i) => [i, d]), { color: css('--heat-4'), width: 2 });
    p.vline(k, { color: css('--color-muted') });
    p.dots([[k, dist[k]]], { color: css('--heat-4'), r: 4 });
  }, { label: 'Distance from start vs step' });

  function show(i) {
    k = i;
    sDist.set(fmt(dist[k], 1)); sSqrt.set(fmt(Math.sqrt(k), 1)); sSteps.set(fmtInt(k));
    main.redraw(); strip.redraw();
  }
  generate();
  const play = player(controls, { frames: N, onFrame: show, label: 'Step', fps: 30, step: false });
  button(controls, { label: 'New walk', onClick: () => { seed += 1; generate(); play.go(play.k); } });
  play.go(Math.round(N * 0.6));        // open on a walk part-way through, not an empty picture
});
