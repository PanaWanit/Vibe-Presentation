// Scene "ml-network": a 2-3-1 network drawn as a diagram, and its forward pass worked out one node at a time.
// The "Step" slider picks the node (inputs, three hidden units, output); "Play all" walks through them.
// Each step lights the edges into that node and writes its sum and activation below the diagram, from the live
// weights and inputs. Weights, biases and inputs are multiples of 0.1, so the arithmetic on screen is exact.
// The captions on the left are the .ml-cap blocks written in src/content/60_ml.py, one per step.
import { demo, view2D, slider, button, stat, css, fmt, mulberry32 } from '../core.js';

const SUB = ['₁', '₂', '₃'];
const num = (v, d = 2) => { const k = 10 ** d; return fmt(Math.round(v * k) / k + 0, d).replace('-', '−'); };   // "+ 0" turns -0 into 0
const par = (v, d) => (v < 0 ? `(${num(v, d)})` : num(v, d));

demo('ml-network', ({ root, views, controls, readouts }) => {
  const LAST = 5, PACE = 2200;   // steps: 1 inputs, 2..4 hidden units, 5 output; ms per step while playing
  let seed = 16, step = 1;
  const x = [0.6, -0.4];
  const net = { w1: [], b1: [], w2: [], b2: 0 };
  function randomize() {
    const rnd = mulberry32(seed), r = () => Math.round((rnd() * 2 - 1) * 10) / 10 || 0.5;   // -1 .. 1 in tenths, never 0
    net.w1 = [0, 1, 2].map(() => [r(), r()]); net.b1 = [0, 1, 2].map(r); net.w2 = [0, 1, 2].map(r); net.b2 = r();
  }
  function forward() {
    const z = net.w1.map((w, j) => w[0] * x[0] + w[1] * x[1] + net.b1[j]);
    const a = z.map((v) => Math.max(0, v));                                    // ReLU
    const zo = a.reduce((s, v, j) => s + net.w2[j] * v, net.b2);
    return { z, a, zo, y: 1 / (1 + Math.exp(-zo)) };                           // sigmoid
  }

  const sOut = stat(readouts, { label: 'Output ŷ', hot: true });
  const sZ = stat(readouts, { label: 'Weighted sum z' });
  const sA = stat(readouts, { label: 'Activation a' });
  const caps = [...root.querySelectorAll('.ml-cap')];
  const mono = () => getComputedStyle(document.documentElement).getPropertyValue('--font-outlier').trim() || 'monospace';

  const EQ = 96, TOP = 40;   // EQ: height of the band at the bottom that holds the written-out sum
  const view = view2D(views[0], (ctx, w, h) => {
    const f = forward(), font = mono();
    const y0 = TOP, y1 = h - EQ - 10, R = Math.max(15, Math.min(27, (y1 - y0) / 9));
    const col = [w * 0.14, w * 0.5, w * 0.86], row = (i, n) => y0 + ((y1 - y0) * (i + 0.5)) / n;
    // nodes: at = the step that computes it
    const ins = [0, 1].map((i) => ({ x: col[0], y: row(i + 0.5, 3), name: `x${SUB[i]}`, value: num(x[i], 1), at: 1 }));
    const hid = [0, 1, 2].map((j) => ({ x: col[1], y: row(j, 3), name: `h${SUB[j]}`, value: num(f.a[j]), at: 2 + j, bias: net.b1[j] }));
    const out = { x: col[2], y: row(0, 1), name: 'ŷ', value: num(f.y, 3), at: 5, bias: net.b2 };
    const edges = [];
    hid.forEach((n, j) => ins.forEach((m, i) => edges.push({ from: m, to: n, w: net.w1[j][i], t: 0.27 })));
    hid.forEach((m, j) => edges.push({ from: m, to: out, w: net.w2[j], t: 0.36 }));

    const state = (at) => (at === step ? 'now' : at < step ? 'done' : 'todo');
    const drawEdges = (which) => {
      for (const e of edges) {
        const st = state(e.to.at);
        if ((st === 'now') !== which) continue;   // the lit edges go on top
        const dx = e.to.x - e.from.x, dy = e.to.y - e.from.y, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
        ctx.beginPath(); ctx.moveTo(e.from.x + ux * R, e.from.y + uy * R); ctx.lineTo(e.to.x - ux * R, e.to.y - uy * R);
        ctx.lineWidth = st === 'now' ? 3 : 1.5;
        ctx.strokeStyle = st === 'now' ? css('--heat-4') : css('--color-ink', st === 'done' ? 0.4 : 0.16);
        ctx.stroke();
        // the weight rides on its edge, on a patch of background so crossing lines do not strike through it
        const label = num(e.w, 1), lx = e.from.x + dx * e.t, ly = e.from.y + dy * e.t;
        ctx.font = `${st === 'now' ? '600 ' : ''}12px ${font}`;
        const tw = ctx.measureText(label).width + 8;
        ctx.fillStyle = css('--color-paper', 0.92); ctx.fillRect(lx - tw / 2, ly - 9, tw, 18);
        ctx.fillStyle = st === 'now' ? css('--heat-5') : css('--color-muted', st === 'done' ? 1 : 0.6);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, lx, ly + 0.5);
      }
    };
    drawEdges(false); drawEdges(true);

    for (const n of [...ins, ...hid, out]) {
      const st = state(n.at);
      ctx.beginPath(); ctx.arc(n.x, n.y, R, 0, Math.PI * 2);
      ctx.fillStyle = css('--color-paper-2'); ctx.fill();
      ctx.lineWidth = st === 'now' ? 3 : 1.5;
      ctx.strokeStyle = st === 'now' ? css('--heat-4') : css('--color-ink', st === 'done' ? 0.7 : 0.25);
      ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `11px ${font}`; ctx.fillStyle = css('--color-muted'); ctx.fillText(n.name, n.x, n.y - R * 0.42);
      ctx.font = `600 ${R > 22 ? 13 : 11}px ${font}`;
      ctx.fillStyle = st === 'todo' ? css('--color-muted', 0.6) : css('--color-ink');
      ctx.fillText(st === 'todo' ? '?' : n.value, n.x, n.y + R * 0.28);
      if (n.bias !== undefined) {
        ctx.font = `11px ${font}`; ctx.fillStyle = st === 'now' ? css('--heat-5') : css('--color-muted', st === 'done' ? 1 : 0.6);
        ctx.fillText(`b = ${num(n.bias, 1)}`, n.x, n.y + R + 11);
      }
    }

    // the sum for the current node, written out: symbols, then the numbers, then the activation
    let lines;
    if (step === 1) lines = ['two numbers go in', `x₁ = ${num(x[0], 1)}    x₂ = ${num(x[1], 1)}`, ''];
    else if (step < 5) {
      const j = step - 2, wj = net.w1[j];
      lines = [`z = w₁·x₁ + w₂·x₂ + b`,
        `z = ${par(wj[0], 1)}×${par(x[0], 1)} + ${par(wj[1], 1)}×${par(x[1], 1)} + ${par(net.b1[j], 1)} = ${num(f.z[j])}`,
        `h${SUB[j]} = ReLU(z) = max(0, ${num(f.z[j])}) = ${num(f.a[j])}`];
    } else {
      lines = [`z = w₁·h₁ + w₂·h₂ + w₃·h₃ + b`,
        `z = ${net.w2.map((v, j) => `${par(v, 1)}×${num(f.a[j])}`).join(' + ')} + ${par(net.b2, 1)} = ${num(f.zo, 3)}`,
        `ŷ = sigmoid(z) = 1 / (1 + e^−z) = ${num(f.y, 3)}`];
    }
    ctx.strokeStyle = css('--color-ink', 0.14); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(16, h - EQ + 0.5); ctx.lineTo(w - 16, h - EQ + 0.5); ctx.stroke();
    const tints = [css('--color-muted'), css('--color-ink'), css('--heat-5')];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((text, i) => {
      let size = 15;
      ctx.font = `${i ? '600 ' : ''}${size}px ${font}`;
      const tw = ctx.measureText(text).width;
      if (tw > w - 32) { size = Math.max(9, (size * (w - 32)) / tw); ctx.font = `${i ? '600 ' : ''}${fmt(size, 1)}px ${font}`; }   // shrink a long line to fit
      ctx.fillStyle = tints[i]; ctx.fillText(text, w / 2, h - EQ + 22 + i * 26);
    });
  }, { label: 'Weights sit on the edges; the lit edges feed the current node' });

  function run() {
    const f = forward();
    caps.forEach((c, i) => { c.hidden = i !== step - 1; });
    sOut.set(num(f.y, 3));
    sZ.set(step === 1 ? '–' : step < 5 ? num(f.z[step - 2]) : num(f.zo, 3));
    sA.set(step === 1 ? '–' : step < 5 ? num(f.a[step - 2]) : num(f.y, 3));
    view.redraw();
  }

  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (s) => { step = s; pick.value = s; run(); };
  x.forEach((v, i) => slider(controls, { label: `Input x${SUB[i]}`, min: -1, max: 1, step: 0.1, value: v, format: (t) => num(t, 1), onInput: (t) => { x[i] = t; run(); } }));
  const pick = slider(controls, { label: 'Step', min: 1, max: LAST, step: 1, value: 1, format: (s) => `${fmt(s, 0)} of ${LAST}`, onInput: (s) => { stop(); step = s; run(); } });
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    go(1);
    const tick = () => { if (step >= LAST) { stop(); return; } go(step + 1); timer = setTimeout(tick, PACE); };
    timer = setTimeout(tick, PACE);
  } });
  button(controls, { label: 'Randomize weights', onClick: () => { seed += 1; randomize(); run(); } });
  randomize();
  run();
});
