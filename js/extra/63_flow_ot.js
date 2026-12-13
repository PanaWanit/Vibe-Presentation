// Flow matching from a fixed set of (noise, data) training pairs, for cv-diff-many's "Flow pairing" toggle.
// Pure maths, no DOM: imported by 63_diffusion.js (and by node tests).
//
// Flow matching trains on pairs (x0 noise, x1 data) and the straight line x_t = (1 - t) x0 + t x1 between them.
// The best possible model is the average of x1 - x0 over every pair whose line passes through x at time t.
// With M pairs and a small Gaussian width h standing in for the network, that model is
//     v(x, t) = sum_i r_i (x1_i - x0_i),   r_i proportional to exp(-|x - x_t^i|^2 / 2h^2)
// and the density it moves is (1/M) sum_i N(x; x_t^i, h^2).
// The pairing decides everything: random pairs (what plain flow matching uses) cross, so the average turns as t
// grows and the paths bend; optimal-transport pairs (exact matching, least total squared distance) do not cross, so
// the field along each line is that line's own direction and the paths are nearly straight.

/**
 * Exact assignment (Hungarian algorithm, shortest augmenting paths, O(n^3)) on an n x n cost matrix (flat, row-major).
 * Returns col: row i is matched to column col[i].
 */
export function assign(cost, n) {
  const INF = Infinity, u = new Float64Array(n + 1), v = new Float64Array(n + 1);
  const p = new Int32Array(n + 1), way = new Int32Array(n + 1), minv = new Float64Array(n + 1), used = new Uint8Array(n + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i; let j0 = 0;
    minv.fill(INF); used.fill(0);
    do {
      used[j0] = 1;
      const i0 = p[j0], row = (i0 - 1) * n;
      let delta = INF, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[row + j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const col = new Int32Array(n);
  for (let j = 1; j <= n; j++) col[p[j] - 1] = j - 1;
  return col;
}

/**
 * Training pairs from M noise points and M data points (flat x, y arrays). pairing 'random' keeps them as drawn
 * (independent draws are already a random pairing); 'ot' re-matches them by least total squared distance.
 * Returns flat Float64Arrays x0, x1 (pair i is x0[2i..], x1[2i..]).
 */
export function makePairs(noise, data, pairing) {
  const M = noise.length / 2, x0 = Float64Array.from(noise), x1 = new Float64Array(M * 2);
  if (pairing === 'ot') {
    const cost = new Float64Array(M * M);
    for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) {
      const dx = noise[i * 2] - data[j * 2], dy = noise[i * 2 + 1] - data[j * 2 + 1];
      cost[i * M + j] = dx * dx + dy * dy;
    }
    const col = assign(cost, M);
    for (let i = 0; i < M; i++) { x1[i * 2] = data[col[i] * 2]; x1[i * 2 + 1] = data[col[i] * 2 + 1]; }
  } else x1.set(data);
  return { M, x0, x1 };
}

/**
 * The model of a set of pairs at width h: field(x, y, t, out) writes the velocity into out[0..1]; density(x, y, t)
 * and marginalX(x, t) give the density it moves. Positions at time t are cached (the samplers ask for one t at a time).
 */
export function pairModel({ M, x0, x1 }, h) {
  const xt = new Float64Array(M * 2), dv = new Float64Array(M * 2), w = new Float64Array(M), inv = 1 / (2 * h * h);
  for (let i = 0; i < M * 2; i++) dv[i] = x1[i] - x0[i];
  let at = NaN;
  function place(t) {
    if (t === at) return;
    at = t;
    for (let i = 0; i < M * 2; i++) xt[i] = x0[i] + t * dv[i];
  }
  function field(x, y, t, out) {
    place(t);
    let best = -Infinity;
    for (let i = 0; i < M; i++) {
      const dx = x - xt[i * 2], dy = y - xt[i * 2 + 1], e = -(dx * dx + dy * dy) * inv;
      w[i] = e; if (e > best) best = e;
    }
    let sum = 0, vx = 0, vy = 0;
    for (let i = 0; i < M; i++) {
      if (w[i] - best < -14) continue;  // weight under 1e-6 of the nearest: skip
      const r = Math.exp(w[i] - best); sum += r; vx += r * dv[i * 2]; vy += r * dv[i * 2 + 1];
    }
    out[0] = vx / sum; out[1] = vy / sum;
    return out;
  }
  function density(x, y, t) {
    place(t);
    let sum = 0;
    for (let i = 0; i < M; i++) {
      const dx = x - xt[i * 2], dy = y - xt[i * 2 + 1], e = (dx * dx + dy * dy) * inv;
      if (e < 14) sum += Math.exp(-e);
    }
    return sum / (M * 2 * Math.PI * h * h);
  }
  function marginalX(x, t) {
    place(t);
    let sum = 0;
    for (let i = 0; i < M; i++) { const dx = x - xt[i * 2], e = dx * dx * inv; if (e < 14) sum += Math.exp(-e); }
    return sum / (M * Math.sqrt(2 * Math.PI) * h);
  }
  return { field, density, marginalX };
}
