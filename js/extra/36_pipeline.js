// A small software rasteriser: the real-time pipeline in plain JS (no DOM, no three.js), used by js/extra/36_render.js.
// Every picture on the "3d-pipe*" slides is the output of one of these stages.
//
// Conventions (OpenGL style):
//   column vectors, p' = M p; matrices are 16 numbers, row by row
//   object / world / camera space are right-handed, y up; the camera looks down -z
//   clip space: a vertex is inside the view volume when -w <= x, y, z <= w
//   NDC = clip / w, in [-1, 1] on each axis; front faces are counter-clockwise in NDC
//   screen: pixel (i, j) has its centre at (i + 0.5, j + 0.5), y down; depth = z_ndc / 2 + 0.5 in [0, 1]
//   depth buffer cleared to 1, test "less"
//   coverage: vertices snapped to 1/256 pixel, integer edge functions, top-left fill rule

/* ---- 4 x 4 matrices ---- */
export const mul = (A, B) => {
  const C = new Array(16).fill(0);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) C[r * 4 + c] += A[r * 4 + k] * B[k * 4 + c];
  return C;
};
export const xf = (A, v) => [0, 1, 2, 3].map((r) => A[r * 4] * v[0] + A[r * 4 + 1] * v[1] + A[r * 4 + 2] * v[2] + A[r * 4 + 3] * v[3]);
export const translate = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
export const rotateY = (deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
/** View matrix: world -> camera space, camera at eye looking at target. */
export function lookAt(eye, target, up = [0, 1, 0]) {
  const f = unit(sub(target, eye)), r = unit(cross(f, up)), u = cross(r, f);
  return [r[0], r[1], r[2], -dot(r, eye), u[0], u[1], u[2], -dot(u, eye), -f[0], -f[1], -f[2], dot(f, eye), 0, 0, 0, 1];
}
/** Inverse of a rigid transform (rotation + translation), such as the model or view matrix here. */
export function invRigid(A) {
  const t = [A[3], A[7], A[11]];
  const R = [A[0], A[4], A[8], A[1], A[5], A[9], A[2], A[6], A[10]];   // transpose of the rotation
  return [R[0], R[1], R[2], -(R[0] * t[0] + R[1] * t[1] + R[2] * t[2]), R[3], R[4], R[5], -(R[3] * t[0] + R[4] * t[1] + R[5] * t[2]),
    R[6], R[7], R[8], -(R[6] * t[0] + R[7] * t[1] + R[8] * t[2]), 0, 0, 0, 1];
}
/** Perspective projection: camera -> clip space. w_clip = -z_camera. */
export function perspective(fovYDeg, aspect, near, far) {
  const t = 1 / Math.tan((fovYDeg * Math.PI) / 360);
  return [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) / (near - far), (2 * far * near) / (near - far), 0, 0, -1, 0];
}

/* ---- the mesh: one vertex buffer, one index buffer ---- */
// Three parts in one mesh, each vertex carries a position and the number of its part (the scene gives each part a colour):
//   0 cube, sunk a little into the plate   1 plate, wider than the view   2 pyramid, its side pushed into the cube
// The index buffer lists the cube first and the pyramid last, so drawing in order without a depth test is wrong,
// and because the parts pass through each other no other order is right either.
function buildMesh() {
  const pos = [], part = [], idx = [], triPart = [];
  const add = (p, k) => { pos.push(p); part.push(k); return pos.length - 1; };
  const tri = (a, b, c, k) => { idx.push(a, b, c); triPart.push(k); };
  const quad = (a, b, c, d, k) => { tri(a, b, c, k); tri(a, c, d, k); };   // a b c d counter-clockwise seen from outside
  // cube
  const x0 = -0.95, x1 = 0.05, y0 = -0.2, y1 = 0.8, z0 = -0.45, z1 = 0.55;
  const c = [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]].map((p) => add(p, 0));
  quad(c[0], c[1], c[2], c[3], 0); quad(c[1], c[5], c[6], c[2], 0); quad(c[5], c[4], c[7], c[6], 0);
  quad(c[4], c[0], c[3], c[7], 0); quad(c[3], c[2], c[6], c[7], 0); quad(c[4], c[5], c[1], c[0], 0);
  // plate (seen from above)
  const g = [[-2.3, 0, 1.15], [2.3, 0, 1.15], [2.3, 0, -1.25], [-2.3, 0, -1.25]].map((p) => add(p, 1));
  quad(g[0], g[1], g[2], g[3], 1);
  // pyramid
  const a0 = -0.25, a1 = 1.15, b0 = -1.0, b1 = 0.4;
  const b = [[a0, 0, b1], [a1, 0, b1], [a1, 0, b0], [a0, 0, b0]].map((p) => add(p, 2));
  const apex = add([(a0 + a1) / 2, 1.3, (b0 + b1) / 2], 2);
  tri(b[0], b[1], apex, 2); tri(b[1], b[2], apex, 2); tri(b[2], b[3], apex, 2); tri(b[3], b[0], apex, 2);
  quad(b[3], b[2], b[1], b[0], 2);
  return { pos, part, idx, triPart, nVerts: pos.length, nTris: triPart.length };
}
export const MESH = buildMesh();
export const PARTS = ['cube', 'plate', 'pyramid'];

// The model matrix turns the mesh about y and then moves it to PLACE: far enough from the world origin that the step
// object -> world is easy to see. The camera is given relative to PLACE, so it frames the mesh wherever that is.
export const PLACE = [-1.4, 0, -2.4];      // where the model matrix puts the mesh in the world
const fromPlace = (p) => [p[0] + PLACE[0], p[1] + PLACE[1], p[2] + PLACE[2]];
export const CAMERA = { eye: fromPlace([0, 1.75, 3.7]), target: fromPlace([0.1, 0.42, 0.2]), fov: 38, near: 1.5, far: 7 };
export const LIGHT = unit([0.45, 0.8, 0.55]);   // direction towards the light, world space
export const AMBIENT = 0.22;

const srgb8 = (lin) => { const c = Math.min(1, Math.max(0, lin)); return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); };
export const toLinear = (s) => (s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4));

/* ---- clipping: Sutherland-Hodgman against the six planes of the view volume, in clip space ---- */
const PLANES = [[1, 0, 0, 1], [-1, 0, 0, 1], [0, 1, 0, 1], [0, -1, 0, 1], [0, 0, 1, 1], [0, 0, -1, 1]];   // a.x + b.y + c.z + d.w >= 0
export const PLANE_NAMES = ['left', 'right', 'bottom', 'top', 'near', 'far'];
/** poly: [{clip: [x, y, z, w], a: [attributes]}]. Returns the part inside; new vertices get interpolated attributes. */
export function clipPolygon(poly) {
  let out = poly;
  for (const pl of PLANES) {
    if (!out.length) break;
    const inp = out; out = [];
    const d = inp.map((v) => pl[0] * v.clip[0] + pl[1] * v.clip[1] + pl[2] * v.clip[2] + pl[3] * v.clip[3]);
    for (let i = 0; i < inp.length; i++) {
      const j = (i + 1) % inp.length, A = inp[i], B = inp[j];
      if (d[i] >= 0) out.push(A);
      if ((d[i] >= 0) !== (d[j] >= 0)) {
        const t = d[i] / (d[i] - d[j]);
        out.push({ clip: A.clip.map((v, k) => v + t * (B.clip[k] - v)), a: A.a.map((v, k) => v + t * (B.a[k] - v)), cut: true });
      }
    }
  }
  return out;
}

/* ---- rasterising one screen triangle ---- */
const SUB = 256;   // sub-pixel steps per pixel
const snap = (v) => Math.round(v * SUB);
/** Twice the signed area of (a, b, p): positive when p is on the inner side of edge a -> b of a triangle that
 *  runs clockwise on a y-down screen. */
export const edge = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
const topLeft = (ax, ay, bx, by) => (ay === by && bx > ax) || by < ay;   // top edge, or left edge (clockwise, y down)
/**
 * Coverage of a triangle with screen vertices s0, s1, s2 ([x, y] in pixels). Calls hit(i, j, l0, l1, l2) for every
 * pixel whose centre is inside, with barycentric weights that belong to s0, s1, s2 in the order given.
 * tested(i, j, e0, e1, e2, inside) is called for every pixel of the bounding box (e are the edge functions in
 * pixel^2 units, already made positive-inside).
 */
export function rasterTriangle(s0, s1, s2, W, H, hit, tested) {
  let X = [snap(s0[0]), snap(s1[0]), snap(s2[0])], Y = [snap(s0[1]), snap(s1[1]), snap(s2[1])], order = [0, 1, 2];
  let area = edge(X[0], Y[0], X[1], Y[1], X[2], Y[2]);
  if (area === 0) return 0;
  if (area < 0) { order = [0, 2, 1]; X = [X[0], X[2], X[1]]; Y = [Y[0], Y[2], Y[1]]; area = -area; }   // make it clockwise
  const i0 = Math.max(0, Math.floor(Math.min(...X) / SUB)), i1 = Math.min(W - 1, Math.floor(Math.max(...X) / SUB));
  const j0 = Math.max(0, Math.floor(Math.min(...Y) / SUB)), j1 = Math.min(H - 1, Math.floor(Math.max(...Y) / SUB));
  // edge k is opposite vertex k: its function, divided by the area, is the weight of vertex k
  const E = [[1, 2], [2, 0], [0, 1]].map(([a, b]) => ({ ax: X[a], ay: Y[a], bx: X[b], by: Y[b], tl: topLeft(X[a], Y[a], X[b], Y[b]) }));
  const l = [0, 0, 0];
  let count = 0;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const px = i * SUB + SUB / 2, py = j * SUB + SUB / 2;
    const e = E.map((q) => edge(q.ax, q.ay, q.bx, q.by, px, py));
    const inside = e.every((v, k) => v > 0 || (v === 0 && E[k].tl));
    l[order[0]] = e[0] / area; l[order[1]] = e[1] / area; l[order[2]] = e[2] / area;
    if (tested) tested(i, j, l[0] * area / (SUB * SUB), l[1] * area / (SUB * SUB), l[2] * area / (SUB * SUB), inside);
    if (inside) { count++; hit(i, j, l[0], l[1], l[2]); }
  }
  return count;
}

/* ---- the whole pipeline ---- */
/**
 * run({turn, W, H, colors}) -> every intermediate result.
 *   turn    rotation of the mesh about y, degrees (part of the model matrix)
 *   colors  linear RGB per part, [[r, g, b] x 3]
 *   cull    discard back faces (default true)
 * Fragments are recorded in draw order with their depth and shaded colour; replay() runs the per-fragment
 * tests over a prefix of them, with or without the depth test.
 */
export function run({ turn = 0, W = 48, H = 32, colors, cull = true }) {
  const M = mul(translate(...PLACE), rotateY(turn));
  const V = lookAt(CAMERA.eye, CAMERA.target);
  const P = perspective(CAMERA.fov, W / H, CAMERA.near, CAMERA.far);
  const VP = mul(P, V);
  // vertex shader: one vertex in, one vertex out
  const obj = MESH.pos.map((p) => [p[0], p[1], p[2], 1]);
  const world = obj.map((p) => xf(M, p));
  const view = world.map((p) => xf(V, p));
  const clip = view.map((p) => xf(P, p));
  const toNdc = (c) => [c[0] / c[3], c[1] / c[3], c[2] / c[3]];
  const toScreen = (n) => [(n[0] * 0.5 + 0.5) * W, (1 - (n[1] * 0.5 + 0.5)) * H, n[2] * 0.5 + 0.5];
  const ndc = clip.map((c) => (c[3] > 1e-9 ? toNdc(c) : null));          // null: behind the camera, no meaningful divide
  const screen = ndc.map((n) => (n ? toScreen(n) : null));
  const outside = clip.map((c) => PLANES.some((pl) => pl[0] * c[0] + pl[1] * c[1] + pl[2] * c[2] + pl[3] * c[3] < 0));

  // primitive assembly, clipping, perspective divide, viewport transform, face culling
  const prims = [];
  for (let t = 0; t < MESH.nTris; t++) {
    const ids = [MESH.idx[3 * t], MESH.idx[3 * t + 1], MESH.idx[3 * t + 2]], part = MESH.triPart[t];
    const n = unit(cross(sub(world[ids[1]], world[ids[0]]), sub(world[ids[2]], world[ids[0]])));   // face normal, world space
    const poly = clipPolygon(ids.map((i) => ({ clip: clip[i], a: colors[MESH.part[i]], id: i })));
    const pts = poly.map((v) => { const nd = toNdc(v.clip); return { clip: v.clip, ndc: nd, s: toScreen(nd), invW: 1 / v.clip[3], a: v.a, cut: !!v.cut, id: v.cut ? -1 : v.id }; });
    let area = 0;   // signed area in NDC (y up): positive = counter-clockwise = front
    for (let i = 0; i < pts.length; i++) { const a = pts[i].ndc, b = pts[(i + 1) % pts.length].ndc; area += a[0] * b[1] - b[0] * a[1]; }
    const state = !pts.length ? 'outside' : area <= 0 ? 'back' : 'front';
    prims.push({ tri: t, ids, part, normal: n, pts, clipped: pts.some((p) => p.cut), state, drawn: state === 'front' || (state === 'back' && !cull && area < 0), fragStart: 0, fragEnd: 0 });
  }

  // rasterisation + fragment shading (flat Lambert in linear light, then sRGB 8 bit)
  const frags = [];
  for (const pr of prims) {
    pr.fragStart = frags.length;
    if (pr.drawn) {
      const facing = pr.state === 'front' ? 1 : -1;
      const light = AMBIENT + (1 - AMBIENT) * Math.max(0, facing * dot(pr.normal, LIGHT));
      for (let k = 1; k + 1 < pr.pts.length; k++) {   // a clipped triangle is a convex polygon: draw it as a fan
        const A = pr.pts[0], B = pr.pts[k], C = pr.pts[k + 1];
        rasterTriangle(A.s, B.s, C.s, W, H, (i, j, l0, l1, l2) => {
          const z = l0 * A.s[2] + l1 * B.s[2] + l2 * C.s[2];                       // depth: linear on the screen
          const iw = l0 * A.invW + l1 * B.invW + l2 * C.invW;                       // 1/w: linear on the screen
          const p0 = (l0 * A.invW) / iw, p1 = (l1 * B.invW) / iw, p2 = (l2 * C.invW) / iw;   // perspective-correct weights
          const rgb = [0, 1, 2].map((ch) => srgb8((p0 * A.a[ch] + p1 * B.a[ch] + p2 * C.a[ch]) * light));
          frags.push({ i, j, z, rgb, prim: pr.tri });
        });
      }
    }
    pr.fragEnd = frags.length;
  }
  return { W, H, M, V, P, VP, obj, world, view, clip, ndc, screen, outside, prims, frags };
}

/**
 * Per-fragment tests and framebuffer writes for the first n fragments.
 * Returns {color: Uint8Array W*H*3, depth: Float32Array W*H, shown: Float32Array (depth of the fragment whose colour
 * each pixel holds), owner: Int16Array (prim that wrote each pixel, -1 none), passed, rejected, overwritten,
 * result: Uint8Array per fragment (1 written, 0 rejected)}.
 * As in OpenGL, switching the depth test off also stops writes to the depth buffer: it keeps its clear value.
 */
export function replay(res, n, { depthTest = true, clear = [0, 0, 0] } = {}) {
  const { W, H, frags } = res;
  const color = new Uint8Array(W * H * 3), depth = new Float32Array(W * H).fill(1), shown = new Float32Array(W * H).fill(1), owner = new Int16Array(W * H).fill(-1);
  const result = new Uint8Array(frags.length);
  for (let k = 0; k < W * H; k++) color.set(clear, k * 3);
  let passed = 0, rejected = 0, overwritten = 0;
  n = Math.min(n, frags.length);
  for (let k = 0; k < n; k++) {
    const f = frags[k], at = f.j * W + f.i;
    if (depthTest && !(f.z < depth[at])) { rejected++; continue; }
    if (owner[at] >= 0) overwritten++;
    passed++; result[k] = 1;
    if (depthTest) depth[at] = f.z;
    shown[at] = f.z; owner[at] = f.prim; color.set(f.rgb, at * 3);
  }
  return { color, depth, shown, owner, result, passed, rejected, overwritten };
}
