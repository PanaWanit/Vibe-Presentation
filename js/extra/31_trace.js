// Scenes "code-queens", "code-region" and "code-sort": an algorithm runs once with a recorder in it, then the slide replays the
// recording. Each recorded event names the listing line that produced it and carries a copy of the data at that
// moment, so any "Step" slider position is a complete state. "Play all" walks the events; moving the slider stops it.
// Line numbers are never typed here: listing(root).line('<code fragment>') looks each one up in the listing that
// src/content/30_code.py printed, so the two cannot drift apart silently (a missing fragment fails the scene).
import { demo, view2D, slider, segmented, button, stat, css, heatCss, fmt, fmtInt, mulberry32 } from '../core.js';

const mono = () => getComputedStyle(document.documentElement).getPropertyValue('--font-outlier').trim() || 'monospace';

/** The numbered listing of a slide: find a line by its code, light one line. */
function listing(root) {
  const rows = [...root.querySelectorAll('.code__line')];
  const text = rows.map((r) => r.textContent.slice(r.querySelector('.code__no')?.textContent.length ?? 0));
  return {
    line(fragment) {
      const i = text.findIndex((t) => t.includes(fragment));
      if (i < 0) throw new Error(`listing has no line with "${fragment}"`);
      return i + 1;
    },
    light(n) { rows.forEach((r, i) => r.classList.toggle('is-hot', i + 1 === n)); },
  };
}

/** "Step" slider, "Speed" slider and a Play all / Stop button over a list of events. load(count) starts a new trace. */
function player(root, controls, show) {
  let count = 1, timer = 0, rate = 4;
  const stop = () => { clearTimeout(timer); timer = 0; play.textContent = 'Play all'; };
  const go = (i) => { pick.value = i; show(i - 1); };
  const pick = slider(controls, { label: 'Step', min: 1, max: 1, step: 1, value: 1, format: (x) => `${fmtInt(x)} of ${fmtInt(count)}`, onInput: (x) => { stop(); show(x - 1); } });
  slider(controls, { label: 'Speed', min: 1, max: 20, step: 1, value: rate, format: (x) => `${fmt(x, 0)} steps/s`, onInput: (x) => { rate = x; } });
  const tick = () => {
    if (!root.offsetParent || pick.value >= count) { stop(); return; }   // slide left the screen, or the trace ended
    go(pick.value + 1);
    timer = setTimeout(tick, 1000 / rate);
  };
  const play = button(controls, { label: 'Play all', primary: true, onClick: () => {
    if (timer) { stop(); return; }
    play.textContent = 'Stop';
    if (pick.value >= count) go(1);
    timer = setTimeout(tick, 1000 / rate);
  } });
  return {
    load(n) { stop(); count = n; pick.input.max = n; go(1); },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// N-Queens: recursion and backtracking

/** Run the solver of the listing and record what it does. L maps event names to listing line numbers. */
function traceQueens(n, L) {
  const cols = Array(n).fill(-1), events = [];
  let calls = 0, backtracks = 0, depth = 0;
  const mark = (kind, more = {}) => events.push({ kind, line: L[kind], cols: [...cols], depth, calls, backtracks, ...more });

  function safe(row, c) {
    for (let r = 0; r < row; r++) {
      const d = Math.abs(cols[r] - c);
      if (d === 0 || d === row - r) { mark('attacked', { row, c, by: r }); return false; }
    }
    mark('free', { row, c });
    return true;
  }
  function place(row) {
    calls++; depth++;
    mark('call', { row });
    if (row === n) { mark('solved', { row }); depth--; return true; }
    for (let c = 0; c < n; c++) {
      mark('loop', { row, c });
      if (safe(row, c)) {
        cols[row] = c;
        mark('put', { row, c });
        mark('deeper', { row, c });
        if (place(row + 1)) { mark('unwind', { row, c }); depth--; return true; }
        cols[row] = -1; backtracks++;
        mark('undo', { row, c });
      }
    }
    mark('fail', { row });
    depth--;
    return false;
  }
  const solved = place(0);
  return { events, solved };
}

demo('code-queens', ({ root, views, controls, readouts }) => {
  const code = listing(root), cap = root.querySelector('.trace__cap');
  const L = {
    attacked: code.line('return false;  // attacked'),
    free: code.line('return true;  // free'),
    call: code.line('function place(row)'),
    solved: code.line('if (row === n) return true'),
    loop: code.line('for (let c = 0'),
    put: code.line('cols[row] = c'),
    deeper: code.line('if (place(row + 1))'),
    unwind: code.line('if (place(row + 1))'),
    undo: code.line('cols[row] = -1'),
    fail: code.line('return false;  // no column'),
  };
  const say = {
    call: (e) => (e.row < n ? `place(${e.row}): fill row ${e.row}` : `place(${e.row}): nothing left to fill`),
    solved: () => `All ${n} queens stand`,
    loop: (e) => `Try column ${e.c}`,
    attacked: (e) => `Attacked from row ${e.by}`,
    free: () => 'No queen attacks this square',
    put: () => 'Put the queen down',
    deeper: (e) => `Recurse into row ${e.row + 1}`,
    unwind: () => 'Solved below: return true',
    undo: () => 'Dead end below: take it back',
    fail: () => 'No column works: return false',
  };
  let n = 4, events = [], at = 0;

  const sStep = stat(readouts, { label: 'Step' });
  const sCalls = stat(readouts, { label: 'Calls' });
  const sBack = stat(readouts, { label: 'Backtracks', hot: true });
  const sDepth = stat(readouts, { label: 'Stack depth' });

  const board = view2D(views[0], (ctx, w, h) => {
    const e = events[at];
    if (!e) return;
    const pad = 18, frameW = 96, gap = 22;
    const side = Math.max(40, Math.min(h - 2 * pad - 14, w - 2 * pad - frameW - gap));
    const cell = side / n, x0 = Math.max(pad, (w - side - gap - frameW) / 2), y0 = (h - side) / 2 + 7;
    const cx = (c) => x0 + (c + 0.5) * cell, cy = (r) => y0 + (r + 0.5) * cell;
    const queen = (r, c, fill, alpha = 1) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.arc(cx(c), cy(r), cell * 0.32, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = css('--color-paper');
      ctx.font = `600 ${cell * 0.34}px ${mono()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Q', cx(c), cy(r) + cell * 0.02);
      ctx.globalAlpha = 1;
    };

    // squares, with the row being filled tinted
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      ctx.fillStyle = css((r + c) % 2 ? '--color-paper-3' : '--color-paper-2');
      ctx.fillRect(x0 + c * cell, y0 + r * cell, cell, cell);
    }
    if (e.row < n) { ctx.fillStyle = css('--color-accent', 0.14); ctx.fillRect(x0, y0 + e.row * cell, side, cell); }
    ctx.strokeStyle = css('--color-muted', 0.6); ctx.lineWidth = 1; ctx.strokeRect(x0, y0, side, side);
    ctx.fillStyle = css('--color-muted'); ctx.font = `11px ${mono()}`; ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      ctx.textAlign = 'center'; ctx.fillText(String(i), cx(i), y0 - 9);
      ctx.textAlign = 'right'; ctx.fillText(String(i), x0 - 6, cy(i));
    }

    // queens that stand, then the square being tried
    const done = e.kind === 'solved' || e.kind === 'unwind';
    e.cols.forEach((c, r) => { if (c >= 0) queen(r, c, done ? heatCss(0.62) : css('--color-ink')); });
    if (e.c !== undefined && e.cols[e.row] !== e.c) {
      const bad = e.kind === 'attacked' || e.kind === 'undo';
      queen(e.row, e.c, bad ? css('--color-error') : css('--color-accent'), e.kind === 'loop' ? 0.45 : 0.9);
      if (e.kind === 'attacked') {   // the line of attack
        ctx.strokeStyle = css('--color-error'); ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.moveTo(cx(e.cols[e.by]), cy(e.by)); ctx.lineTo(cx(e.c), cy(e.row)); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(cx(e.cols[e.by]), cy(e.by), cell * 0.4, 0, 2 * Math.PI); ctx.stroke();
      }
      if (bad) {   // crossed out
        const d = cell * 0.2;
        ctx.strokeStyle = css('--color-paper'); ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(cx(e.c) - d, cy(e.row) - d); ctx.lineTo(cx(e.c) + d, cy(e.row) + d);
        ctx.moveTo(cx(e.c) + d, cy(e.row) - d); ctx.lineTo(cx(e.c) - d, cy(e.row) + d); ctx.stroke();
      }
    } else if (e.c !== undefined) {
      ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx(e.c), cy(e.row), cell * 0.4, 0, 2 * Math.PI); ctx.stroke();
    }

    // the call stack: one frame per active call, newest on top
    const fx = x0 + side + gap, fh = Math.min(30, (side - 4 * n) / (n + 1)), fy = (i) => y0 + side - (i + 1) * fh - i * 4;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i <= n; i++) {
      const live = i < e.depth, top = i === e.depth - 1;
      ctx.strokeStyle = css('--color-muted', live ? 0.9 : 0.25); ctx.lineWidth = 1;
      if (top) { ctx.fillStyle = css('--color-accent'); ctx.fillRect(fx, fy(i), frameW, fh); }
      else if (live) { ctx.fillStyle = css('--color-paper-3'); ctx.fillRect(fx, fy(i), frameW, fh); }
      ctx.strokeRect(fx, fy(i), frameW, fh);
      if (live) {
        ctx.fillStyle = top ? css('--color-accent-ink') : css('--color-ink');
        ctx.font = `12px ${mono()}`;
        ctx.fillText(`place(${i})`, fx + frameW / 2, fy(i) + fh / 2);
      }
    }
    ctx.fillStyle = css('--color-muted'); ctx.font = `11px ${mono()}`;
    ctx.fillText('call stack', fx + frameW / 2, y0 - 9);
  }, { label: 'The board at this step, the square being tried, and the call stack' });

  function show(i) {
    at = i;
    const e = events[i];
    code.light(e.line);
    cap.textContent = say[e.kind](e);
    sStep.set(`${fmtInt(i + 1)} of ${fmtInt(events.length)}`);
    sCalls.set(fmtInt(e.calls));
    sBack.set(fmtInt(e.backtracks));
    sDepth.set(fmtInt(e.depth));
    board.redraw();
  }
  const size = segmented(controls, { label: 'Board size', options: ['4', '5', '6'], value: String(n), onChange: (v) => { n = Number(v); run(); } });
  const play = player(root, controls, show);
  function run() { ({ events } = traceQueens(n, L)); play.load(events.length); }
  size.value = String(n);
  run();
});

// ---------------------------------------------------------------------------------------------------------------
// Largest region: depth-first flood fill

/** Run the listing's scan and flood fill on a land/water grid (1 = land, 0 = water) and record what it does.
 *  Each event carries the region id of every cell (-1 water, 0 land not seen yet, k >= 1 the k-th island found). */
function traceRegion(land, rows, cols, L) {
  const grid = land.map((row) => [...row]), id = land.flat().map((v) => (v ? 0 : -1)), events = [];
  const stack = [];
  let best = 0, bestId = 0, region = 0, cur = 0, calls = 0;
  const mark = (kind, more = {}) => events.push({ kind, line: L[kind], id: [...id], stack: stack.map((s) => [...s]), best, bestId, region, cur, calls, ...more });

  function size(r, c) {
    calls++;
    stack.push([r, c]);
    let n = 0;
    if (r < 0 || r >= rows || c < 0 || c >= cols) mark('off', { r, c });
    else if (grid[r][c] !== 1) mark('skip', { r, c, seen: grid[r][c] === 2 });
    else {
      grid[r][c] = 2; id[r * cols + c] = region; cur++;
      mark('seen', { r, c });
      n = 1 + size(r + 1, c) + size(r - 1, c) + size(r, c + 1) + size(r, c - 1);
      mark('back', { r, c, n });
    }
    stack.pop();
    return n;
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (grid[r][c] === 1) {
      region++; cur = 0;
      mark('found', { r, c });
      const n = size(r, c);
      const grew = n > best;
      if (grew) { best = n; bestId = region; }
      mark('keep', { r, c, n, grew });
    } else mark('scan', { r, c });
  }
  mark('done');
  return events;
}

demo('code-region', ({ root, views, controls, readouts }) => {
  const code = listing(root), cap = root.querySelector('.trace__cap');
  const L = {
    scan: code.line('for (let c = 0'),
    found: code.line('if (grid[r][c] === 1) best'),
    off: code.line('// off map'),
    skip: code.line('// water or seen'),
    seen: code.line('// seen'),
    back: code.line('return 1 + size'),
    keep: code.line('if (grid[r][c] === 1) best'),
    done: code.line('let best = 0'),
  };
  const say = {
    scan: (e) => `(${e.r}, ${e.c}) is ${e.id[e.r * COLS + e.c] < 0 ? 'water' : 'already counted'}: move on`,
    found: (e) => `New land at (${e.r}, ${e.c}): flood it`,
    off: (e) => `(${e.r}, ${e.c}) is off the map: 0`,
    skip: (e) => `(${e.r}, ${e.c}) is ${e.seen ? 'seen already' : 'water'}: 0`,
    seen: (e) => `Mark (${e.r}, ${e.c}), then try its 4 neighbours`,
    back: (e) => `(${e.r}, ${e.c}) and below it: ${e.n} cells, return`,
    keep: (e) => (e.grew ? `Island of ${e.n}: the biggest so far` : `Island of ${e.n}: not bigger than ${e.best}`),
    done: (e) => `Largest region: ${e.best} cells`,
  };
  const ROWS = 6, COLS = 8;
  let seed = 3, events = [], at = 0;
  function fresh() {   // a random map with a few islands
    const rng = mulberry32(seed++);
    return Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => (rng() < 0.45 ? 1 : 0)));
  }

  const sStep = stat(readouts, { label: 'Step' });
  const sCur = stat(readouts, { label: 'This island' });
  const sBest = stat(readouts, { label: 'Largest', hot: true });
  const sDepth = stat(readouts, { label: 'Stack depth' });

  const map = view2D(views[0], (ctx, w, h) => {
    const e = events[at];
    if (!e) return;
    const top = 58, pad = 30, cell = Math.min((w - 2 * pad) / COLS, (h - top - pad) / ROWS);   // top clears the view label
    const x0 = (w - cell * COLS) / 2, y0 = top + (h - top - pad - cell * ROWS) / 2;
    const cx = (c) => x0 + (c + 0.5) * cell, cy = (r) => y0 + (r + 0.5) * cell;
    const flooding = ['found', 'off', 'skip', 'seen', 'back'].includes(e.kind) ? e.region : 0;   // island still being counted
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const v = e.id[r * COLS + c];
      let fill = css('--color-paper-2');                                   // water
      if (v === 0) fill = css('--color-muted', 0.55);                      // land not reached yet
      else if (v > 0 && v === flooding) fill = css('--color-accent');      // being flooded
      else if (v > 0) fill = css('--color-success', 0.8);                  // counted: visited
      ctx.fillStyle = fill;
      ctx.fillRect(x0 + c * cell + 1.5, y0 + r * cell + 1.5, cell - 3, cell - 3);
    }
    ctx.strokeStyle = css('--color-muted', 0.6); ctx.lineWidth = 1; ctx.strokeRect(x0, y0, cell * COLS, cell * ROWS);
    ctx.fillStyle = css('--color-muted'); ctx.font = `11px ${mono()}`;
    for (let c = 0; c < COLS; c++) ctx.fillText(String(c), cx(c), y0 - 10);
    ctx.textAlign = 'right';
    for (let r = 0; r < ROWS; r++) ctx.fillText(String(r), x0 - 7, cy(r));
    ctx.textAlign = 'center';

    // counted islands: their number on the corner of the cell where the scan found them (largest so far in accent)
    const fs = Math.max(11, cell * 0.2), th = fs + 8;
    ctx.font = `600 ${fs}px ${mono()}`; ctx.textAlign = 'left';
    for (let k = 1; k <= e.region; k++) {
      const first = e.id.indexOf(k);
      if (k === flooding || first < 0) continue;
      const bx = x0 + (first % COLS) * cell + 5, by = y0 + Math.floor(first / COLS) * cell + 5, label = `#${k}`;
      ctx.fillStyle = css(k === e.bestId ? '--color-accent' : '--color-ink');
      ctx.fillRect(bx, by, label.length * fs * 0.62 + 10, th);
      ctx.fillStyle = css(k === e.bestId ? '--color-accent-ink' : '--color-paper');
      ctx.fillText(label, bx + 5, by + th / 2);
    }
    ctx.textAlign = 'center';

    // the recursion path: one dot per open call, joined in call order
    const path = e.stack.filter(([r, c]) => r >= 0 && r < ROWS && c >= 0 && c < COLS);
    if (path.length) {
      ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 2.5;
      ctx.beginPath(); path.forEach(([r, c], k) => (k ? ctx.lineTo(cx(c), cy(r)) : ctx.moveTo(cx(c), cy(r)))); ctx.stroke();
      ctx.fillStyle = css('--color-ink');
      path.forEach(([r, c]) => { ctx.beginPath(); ctx.arc(cx(c), cy(r), cell * 0.1, 0, 2 * Math.PI); ctx.fill(); });
    }
    // the cell this event is about
    if (e.r !== undefined) {
      const bad = e.kind === 'off' || e.kind === 'skip';
      ctx.strokeStyle = css(bad ? '--color-error' : '--color-ink'); ctx.lineWidth = 3;
      if (bad) ctx.setLineDash([5, 4]);
      ctx.strokeRect(x0 + e.c * cell + 1.5, y0 + e.r * cell + 1.5, cell - 3, cell - 3);
      ctx.setLineDash([]);
    }
    // the count a call returns: a paper disc with an accent ring in the cell's lower right, apart from the black path dots
    if (e.kind === 'back' || e.kind === 'keep') {
      const rad = cell * 0.2, nx = x0 + (e.c + 1) * cell - rad - 5, ny = y0 + (e.r + 1) * cell - rad - 5;
      ctx.fillStyle = css('--color-paper'); ctx.strokeStyle = css('--color-accent'); ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(nx, ny, rad, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      ctx.fillStyle = css('--color-accent'); ctx.font = `700 ${rad * 1.1}px ${mono()}`;
      ctx.fillText(String(e.n), nx, ny + 1);
    }
  }, { label: 'The map: water, land, the island being flooded, the recursion path and each counted island by number' });

  function show(i) {
    at = i;
    const e = events[i];
    code.light(e.line);
    cap.textContent = say[e.kind](e);
    sStep.set(`${fmtInt(i + 1)} of ${fmtInt(events.length)}`);
    sCur.set(e.region && e.kind !== 'scan' && e.kind !== 'done' ? fmtInt(e.cur) : '–');
    sBest.set(fmtInt(e.best));
    sDepth.set(fmtInt(e.stack.length));
    map.redraw();
  }
  let play = null;
  const run = () => { events = traceRegion(fresh(), ROWS, COLS, L); play.load(events.length); };
  button(controls, { label: 'New map', onClick: run });
  play = player(root, controls, show);
  run();
});

// ---------------------------------------------------------------------------------------------------------------
// Insertion sort on bars

function traceSort(values, L) {
  const a = [...values], events = [];
  let compares = 0, swaps = 0;
  const mark = (kind, more = {}) => events.push({ kind, line: L[kind], a: [...a], compares, swaps, ...more });

  mark('start', { i: 0, j: -1 });
  for (let i = 1; i < a.length; i++) {
    mark('outer', { i, j: -1 });
    let j = i;
    mark('pick', { i, j });
    const outOfOrder = () => {   // the while condition of the listing, with the recorder in it
      if (!(j > 0)) { mark('test', { i, j, edge: true }); return false; }
      compares++;
      const yes = a[j - 1] > a[j];
      mark('test', { i, j, pair: [j - 1, j], yes });
      return yes;
    };
    while (outOfOrder()) {
      [a[j - 1], a[j]] = [a[j], a[j - 1]];
      swaps++;
      mark('swap', { i, j, swapped: [j - 1, j] });
      j--;
      mark('left', { i, j });
    }
  }
  mark('done', { i: a.length, j: -1 });
  return events;
}

demo('code-sort', ({ root, views, controls, readouts }) => {
  const code = listing(root), cap = root.querySelector('.trace__cap');
  const L = {
    start: code.line('function insertionSort'),
    outer: code.line('for (let i = 1'),
    pick: code.line('let j = i'),
    test: code.line('while (j > 0'),
    swap: code.line('] = [a[j]'),
    left: code.line('j--'),
    done: code.line('return a'),
  };
  const say = {
    start: (e) => `${e.a.length} values, in any order`,
    outer: (e) => `Left of i = ${e.i} is sorted`,
    pick: (e) => `Pick up ${e.a[e.j]}`,
    test: (e) => (e.edge ? 'Reached the left edge' : e.yes ? `${e.a[e.j - 1]} > ${e.a[e.j]}: out of order` : `${e.a[e.j - 1]} ≤ ${e.a[e.j]}: it stays here`),
    swap: () => 'Swap the pair',
    left: () => 'Follow it one place left',
    done: () => 'Sorted',
  };
  const COUNT = 10;
  let seed = 1, events = [], at = 0;
  function fresh() {   // COUNT different heights in a random order
    const rng = mulberry32(seed++), v = Array.from({ length: COUNT }, (_, i) => 12 + i * 9 + Math.floor(rng() * 6));
    for (let i = v.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [v[i], v[k]] = [v[k], v[i]]; }
    return v;
  }

  const sStep = stat(readouts, { label: 'Step' });
  const sComp = stat(readouts, { label: 'Comparisons', hot: true });
  const sSwap = stat(readouts, { label: 'Swaps' });

  const bars = view2D(views[0], (ctx, w, h) => {
    const e = events[at];
    if (!e) return;
    const pad = { l: 24, r: 24, t: 34, b: 52 }, m = e.a.length, top = Math.max(...e.a);
    const slot = (w - pad.l - pad.r) / m, bw = slot * 0.68, base = h - pad.b, tall = base - pad.t;
    const bx = (k) => pad.l + k * slot + (slot - bw) / 2, by = (k) => base - (e.a[k] / top) * tall;
    const pair = e.pair || e.swapped || [];
    ctx.textAlign = 'center';
    for (let k = 0; k < m; k++) {
      const sorted = e.kind === 'done' || k < e.i || (e.j >= 0 && k <= e.i && k !== e.j);
      let fill = sorted ? css('--color-ink-2') : css('--color-muted', 0.45);
      if (e.kind === 'done') fill = heatCss(0.62);
      if (k === e.j) fill = css('--color-accent');
      if (e.swapped && pair.includes(k)) fill = css('--heat-4');
      ctx.fillStyle = fill;
      ctx.fillRect(bx(k), by(k), bw, base - by(k));
      if (pair.includes(k)) {
        ctx.strokeStyle = e.swapped || e.yes ? css('--color-error') : css('--color-ink'); ctx.lineWidth = 3;
        ctx.strokeRect(bx(k) - 3, by(k) - 3, bw + 6, base - by(k) + 3);
      }
      ctx.fillStyle = css('--color-ink'); ctx.font = `12px ${mono()}`; ctx.textBaseline = 'alphabetic';
      ctx.fillText(String(e.a[k]), bx(k) + bw / 2, by(k) - 8);
      ctx.fillStyle = css('--color-muted'); ctx.font = `11px ${mono()}`; ctx.textBaseline = 'top';
      ctx.fillText(String(k), bx(k) + bw / 2, base + 6);
    }
    ctx.strokeStyle = css('--color-muted'); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.l, base + 0.5); ctx.lineTo(w - pad.r, base + 0.5); ctx.stroke();
    // the loop variables of the listing, under their bars
    const tag = (k, name, color, row) => {
      if (k < 0 || k >= m) return;
      ctx.fillStyle = color; ctx.font = `600 13px ${mono()}`; ctx.textBaseline = 'top';
      ctx.fillText(name, bx(k) + bw / 2, base + 22 + row * 14);
    };
    if (e.kind !== 'done' && e.kind !== 'start') {
      tag(e.i, 'i', css('--color-ink'), e.j === e.i ? 1 : 0);
      tag(e.j, 'j', css('--color-accent'), 0);
    }
  }, { label: 'The array as bars: sorted part, the value being moved (j) and the pair compared' });

  function show(i) {
    at = i;
    const e = events[i];
    code.light(e.line);
    cap.textContent = say[e.kind](e);
    sStep.set(`${fmtInt(i + 1)} of ${fmtInt(events.length)}`);
    sComp.set(fmtInt(e.compares));
    sSwap.set(fmtInt(e.swaps));
    bars.redraw();
  }
  let play = null;
  const run = () => { events = traceSort(fresh(), L); play.load(events.length); };
  button(controls, { label: 'New array', onClick: run });
  play = player(root, controls, show);
  run();
});
