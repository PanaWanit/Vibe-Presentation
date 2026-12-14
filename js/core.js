// Shared library for live slide scenes.
// Everything a scene module needs: theme colours, 3D and 2D views, controls,
// plots, sample 3D data and small information-theory helpers.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export { THREE };

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ */
/* Theme colours: read from CSS tokens so no colour is hard-coded in JS */
/* ------------------------------------------------------------------ */
const probe = document.createElement('canvas');
probe.width = probe.height = 1;
const probeCtx = probe.getContext('2d', { willReadFrequently: true });
const rgbCache = new Map();

/** Resolve a CSS custom property (e.g. '--heat-3') or any CSS colour to [r,g,b] in 0..1 (sRGB). */
export function rgb(nameOrColor) {
  if (rgbCache.has(nameOrColor)) return rgbCache.get(nameOrColor);
  let value = nameOrColor;
  if (nameOrColor.startsWith('--')) value = getComputedStyle(document.documentElement).getPropertyValue(nameOrColor).trim();
  probeCtx.clearRect(0, 0, 1, 1);
  probeCtx.fillStyle = '#000';
  probeCtx.fillStyle = value;
  probeCtx.fillRect(0, 0, 1, 1);
  const d = probeCtx.getImageData(0, 0, 1, 1).data;
  const out = [d[0] / 255, d[1] / 255, d[2] / 255];
  rgbCache.set(nameOrColor, out);
  return out;
}
/** CSS colour string for canvas 2D, with optional alpha. */
export function css(name, alpha = 1) {
  const [r, g, b] = rgb(name);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${alpha})`;
}
/** THREE.Color for a token. */
export function color(name) {
  const [r, g, b] = rgb(name);
  return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
}
const HEAT = ['--heat-1', '--heat-2', '--heat-3', '--heat-4', '--heat-5', '--heat-6'];
/** Heat ramp, t in 0..1 -> [r,g,b] sRGB 0..1. Use for magnitudes: bits, error, probability, energy. */
export function heatRgb(t) {
  t = Math.min(1, Math.max(0, t)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(t)), f = t - i;
  const a = rgb(HEAT[i]), b = rgb(HEAT[i + 1]);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
export function heatCss(t, alpha = 1) {
  const [r, g, b] = heatRgb(t);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${alpha})`;
}
export function heatColor(t) {
  const [r, g, b] = heatRgb(t);
  return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
}
/** Categorical keys that stay inside the theme (ramp steps and ink). Use in order. */
export const CATEGORY_TOKENS = ['--heat-4', '--color-ink', '--heat-2', '--heat-6', '--color-muted', '--heat-3', '--heat-5'];
export const categoryCss = (i, alpha = 1) => css(CATEGORY_TOKENS[i % CATEGORY_TOKENS.length], alpha);
export const categoryColor = (i) => color(CATEGORY_TOKENS[i % CATEGORY_TOKENS.length]);

/* ------------------------------------------------------------------ */
/* Random numbers                                                       */
/* ------------------------------------------------------------------ */
export function mulberry32(seed = 1) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gaussian(rng) {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/* ------------------------------------------------------------------ */
/* Information theory                                                   */
/* ------------------------------------------------------------------ */
/** Shannon entropy in bits of a probability array (need not be normalised). */
export function entropy(probs) {
  let sum = 0;
  for (const p of probs) sum += p;
  if (sum <= 0) return 0;
  let h = 0;
  for (const p of probs) if (p > 0) h -= (p / sum) * Math.log2(p / sum);
  return h;
}
/** Empirical entropy (bits per symbol) of an array of integer symbols. */
export function symbolEntropy(symbols) {
  const counts = new Map();
  for (const s of symbols) counts.set(s, (counts.get(s) || 0) + 1);
  return entropy([...counts.values()]);
}
/** Huffman code lengths for a probability array. Returns {lengths, codes, average}. */
export function huffman(probs) {
  const total = probs.reduce((a, b) => a + b, 0) || 1;
  let nodes = probs.map((p, i) => ({ p: p / total, i, kids: null })).filter((n) => n.p > 0);
  const lengths = new Array(probs.length).fill(0);
  const codes = new Array(probs.length).fill('');
  if (nodes.length === 1) { lengths[nodes[0].i] = 1; codes[nodes[0].i] = '0'; return { lengths, codes, average: 1, tree: nodes[0] }; }
  while (nodes.length > 1) {
    nodes.sort((a, b) => a.p - b.p);
    const [a, b] = nodes.splice(0, 2);
    nodes.push({ p: a.p + b.p, i: -1, kids: [a, b] });
  }
  const walk = (n, code) => {
    if (!n.kids) { lengths[n.i] = code.length; codes[n.i] = code; return; }
    walk(n.kids[0], code + '0'); walk(n.kids[1], code + '1');
  };
  const tree = nodes[0];
  if (tree) walk(tree, '');
  let average = 0;
  probs.forEach((p, i) => { average += (p / total) * lengths[i]; });
  return { lengths, codes, average, tree };
}
/** Mean squared error between two numeric arrays. */
export function mse(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return s / a.length;
}
export const psnr = (mseValue, peak = 1) => (mseValue <= 0 ? Infinity : 10 * Math.log10((peak * peak) / mseValue));

/* ------------------------------------------------------------------ */
/* Formatting                                                           */
/* ------------------------------------------------------------------ */
export function fmt(value, digits = 2) {
  if (!isFinite(value)) return value > 0 ? '∞' : '–';
  if (Math.abs(value) < 0.5 * 10 ** -digits) value = 0;   // no "-0.00" for a tiny negative
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
export function fmtBytes(bytes) {
  if (bytes < 1024) return `${fmt(bytes, 0)} B`;
  if (bytes < 1024 ** 2) return `${fmt(bytes / 1024, 1)} kB`;
  if (bytes < 1024 ** 3) return `${fmt(bytes / 1024 ** 2, 1)} MB`;
  return `${fmt(bytes / 1024 ** 3, 2)} GB`;
}
export const fmtInt = (n) => Math.round(n).toLocaleString('en-US');

/* ------------------------------------------------------------------ */
/* DOM helpers and controls                                             */
/* ------------------------------------------------------------------ */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) if (c != null) node.append(c);
  return node;
}

let uid = 0;
/** Range slider. Returns {input, get value, set value(v)}. onInput(value) fires on every change. */
export function slider(parent, { label, min = 0, max = 1, step = 0.01, value = 0, format = (v) => fmt(v, 2), onInput }) {
  const id = `ctl-${++uid}`;
  const out = el('span', { class: 'field__value' });
  const input = el('input', { type: 'range', id, min, max, step, value });
  const field = el('div', { class: 'field' }, [
    el('label', { class: 'field__label', for: id }, [el('span', { text: label }), out]),
    input,
  ]);
  const show = () => { out.textContent = format(parseFloat(input.value)); };
  input.addEventListener('input', () => { show(); if (onInput) onInput(parseFloat(input.value)); });
  show();
  parent.append(field);
  return {
    input, field,
    get value() { return parseFloat(input.value); },
    set value(v) { input.value = v; show(); },
  };
}
/** Segmented choice. options: [{value, label}] or strings. */
export function segmented(parent, { label, options, value, onChange }) {
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const group = el('div', { class: 'seg', role: 'group', 'aria-label': label });
  let current = value ?? opts[0].value;
  const buttons = opts.map((o) => {
    const b = el('button', { type: 'button', text: o.label, 'aria-pressed': String(o.value === current) });
    b.addEventListener('click', () => { api.value = o.value; if (onChange) onChange(o.value); });
    group.append(b);
    return b;
  });
  const field = el('div', { class: 'field' }, [el('span', { class: 'field__label', text: label }), group]);
  parent.append(field);
  const api = {
    field,
    get value() { return current; },
    set value(v) { current = v; buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i].value === v))); },
  };
  return api;
}
export function button(parent, { label, onClick, primary = false }) {
  const b = el('button', { type: 'button', class: `btn${primary ? ' btn--primary' : ''}`, text: label });
  b.dataset.deckLabel = label; // the slide deck shows and hides controls by this, even after the text changes (Play, Pause)
  if (onClick) b.addEventListener('click', onClick);
  parent.append(b);
  return b;
}
export function checkbox(parent, { label, checked = false, onChange }) {
  const input = el('input', { type: 'checkbox' });
  input.checked = checked;
  const wrap = el('label', { class: 'check' }, [input, el('span', { text: label })]);
  input.addEventListener('change', () => onChange && onChange(input.checked));
  parent.append(wrap);
  return input;
}
/**
 * A step player: Play / Pause, Step, Reset buttons and a scrub slider, all driving one frame index k in 0..frames.
 * The scene precomputes its whole sequence and draws frame k in onFrame(k), so scrubbing jumps instantly.
 * player(controls, { frames, onFrame, label: 'Iteration', fps: 12, step: true })
 *   .frames = n   change the length (e.g. after a drag recomputes the sequence); k is clamped and the slider rescaled
 *   .go(k)        jump to frame k (stops playback)     .k  current frame     .stop()
 * Playback stops by itself when the slide is left. With step: true there is a "Step" button, so do not also label
 * the scrub slider "Step" (step(controls=[...]) and press=[...] match controls by label).
 */
export function player(controls, { frames = 0, onFrame, label = 'Iteration', fps = 12, step = true }) {
  let k = 0, n = frames, raf = 0, last = 0;
  const show = (v) => { k = Math.max(0, Math.min(n, Math.round(v))); bar.value = k; onFrame(k); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; play.textContent = 'Play'; };
  const loop = (t) => {
    if (!controls.offsetParent) return stop();   // slide left (or hidden): stop instead of running on unseen
    if (t - last >= 1000 / fps) { last = t; show(k + 1); }
    raf = k < n ? requestAnimationFrame(loop) : (stop(), 0);
  };
  const play = button(controls, { label: 'Play', primary: true, onClick: () => {
    if (raf) return stop();
    if (k >= n) show(0);
    play.textContent = 'Pause'; last = 0; raf = requestAnimationFrame(loop);
  } });
  if (step) button(controls, { label: 'Step', onClick: () => { stop(); show(k + 1); } });
  button(controls, { label: 'Reset', onClick: () => { stop(); show(0); } });
  const bar = slider(controls, { label, min: 0, max: Math.max(1, n), step: 1, value: 0, format: (v) => `${Math.round(v)} / ${n}`,
    onInput: (v) => { stop(); show(v); } });
  return {
    get k() { return k; },
    get frames() { return n; },
    set frames(m) { n = Math.max(0, m); bar.input.max = Math.max(1, n); show(Math.min(k, n)); },
    go(v) { stop(); show(v); },
    stop,
  };
}

/** Readout tile. Returns {set(text, unit)}. hot=true tints the figure to mark the key number. */
export function stat(parent, { label, hot = false }) {
  const value = el('div', { class: 'stat__value', text: '–' });
  const labelEl = el('div', { class: 'stat__label', text: label });
  parent.append(el('div', { class: `stat${hot ? ' stat--hot' : ''}` }, [labelEl, value]));
  return {
    set(text, unit = '') {
      value.textContent = text;
      if (unit) value.append(el('small', { text: unit }));
    },
    label(text) { labelEl.textContent = text; },
  };
}
/** Legend keyed by short bars. items: [{label, color}] where color is a CSS colour string. */
export function legend(parent, items) {
  const list = el('ul', { class: 'legend' });
  for (const it of items) list.append(el('li', {}, [el('i', { style: `--key:${it.color}` }), el('span', { text: it.label })]));
  parent.append(list);
  return list;
}

/* ------------------------------------------------------------------ */
/* Views                                                                */
/* ------------------------------------------------------------------ */
const frameLoops = new Set();
let rafId = 0;
function tick(time) {
  rafId = 0;
  let again = false;
  for (const loop of frameLoops) again = loop(time) || again;
  if (again) wake(); // wake() is a no-op if something inside a loop already queued the next frame
}
function wake() { if (!rafId) rafId = requestAnimationFrame(tick); }

/* ------------------------------------------------------------------ */
/* Vector export: every view registers how to capture itself for the PDF export in js/deck.js.
   2D views replay their draw() into SvgContext and come out as real SVG; 3D (WebGL) views can only be
   captured as an image. Keyed by the live canvas element. */
export const captures = (window.__deckCaptures ??= new WeakMap());

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v) => Math.round(v * 100) / 100;
let clipSerial = 0;   // clipPath ids stay unique across every exported view on the page
/**
 * A recording stand-in for CanvasRenderingContext2D that writes SVG. Covers paths, rects, arcs, text,
 * transforms, dashes, alpha and clip(): what plot() and typical scene code use. Anything else (images, gradients,
 * pixel access) throws, and the caller falls back to an image of the canvas.
 */
export class SvgContext {
  constructor(width, height) {
    this.width = width; this.height = height; this.out = [];
    this.m = [1, 0, 0, 1, 0, 0]; this.stack = []; this.path = ''; this.dash = []; this.open = 0;   // open: <g> clip groups
    this.fillStyle = '#000'; this.strokeStyle = '#000'; this.lineWidth = 1; this.globalAlpha = 1;
    this.font = '10px sans-serif'; this.textAlign = 'start'; this.textBaseline = 'alphabetic';
    this.lineJoin = 'miter'; this.lineCap = 'butt';
    this.canvas = { width, height };
    this._measure = document.createElement('canvas').getContext('2d');
    return new Proxy(this, {
      get(t, k) {
        if (k in t) return typeof t[k] === 'function' ? t[k].bind(t) : t[k];
        if (typeof k === 'string' && /^[a-z]/.test(k)) throw new Error(`SvgContext: ${k} not supported`);
        return undefined;
      },
      set(t, k, v) {
        if ((k === 'fillStyle' || k === 'strokeStyle') && typeof v !== 'string') throw new Error('SvgContext: only colour strings');
        t[k] = v; return true;
      },
    });
  }
  // state
  save() { this.stack.push({ open: this.open, m: [...this.m], dash: [...this.dash], fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, globalAlpha: this.globalAlpha, font: this.font, textAlign: this.textAlign, textBaseline: this.textBaseline, lineJoin: this.lineJoin, lineCap: this.lineCap }); }
  restore() { const st = this.stack.pop(); if (!st) return; for (; this.open > st.open; this.open--) this.out.push('</g>'); Object.assign(this, st); }
  setTransform(a, b, c, d, e, f) { this.m = typeof a === 'object' ? [a.a, a.b, a.c, a.d, a.e, a.f] : [a, b, c, d, e, f]; }
  resetTransform() { this.m = [1, 0, 0, 1, 0, 0]; }
  transform(a, b, c, d, e, f) { const [A, B, C, D, E, F] = this.m; this.m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F]; }
  translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
  scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
  rotate(r) { const c = Math.cos(r), s = Math.sin(r); this.transform(c, s, -s, c, 0, 0); }
  setLineDash(d) { this.dash = [...d]; }
  getLineDash() { return [...this.dash]; }
  measureText(t) { this._measure.font = this.font; return this._measure.measureText(t); }
  // geometry, in output units
  _p(x, y) { const [a, b, c, d, e, f] = this.m; return [num(a * x + c * y + e), num(b * x + d * y + f)]; }
  _k() { const [a, b, c, d] = this.m; return Math.sqrt(Math.abs(a * d - b * c)) || 1; }
  beginPath() { this.path = ''; }
  moveTo(x, y) { const [X, Y] = this._p(x, y); this.path += `M${X} ${Y}`; }
  lineTo(x, y) { const [X, Y] = this._p(x, y); this.path += `L${X} ${Y}`; }
  closePath() { this.path += 'Z'; }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  arc(x, y, r, a0, a1, ccw = false) {
    let sweep = a1 - a0;
    if (!ccw && sweep < 0) sweep = (sweep % (2 * Math.PI)) + 2 * Math.PI;
    if (ccw && sweep > 0) sweep = (sweep % (2 * Math.PI)) - 2 * Math.PI;
    if (Math.abs(a1 - a0) >= 2 * Math.PI) sweep = ccw ? -2 * Math.PI : 2 * Math.PI;
    const n = Math.max(8, Math.ceil(Math.abs(sweep) / (Math.PI / 24)));
    for (let i = 0; i <= n; i++) {
      const t = a0 + (sweep * i) / n, px = x + r * Math.cos(t), py = y + r * Math.sin(t);
      if (i === 0 && this.path) this.lineTo(px, py); else if (i === 0) this.moveTo(px, py); else this.lineTo(px, py);
    }
  }
  ellipse(x, y, rx, ry, rot, a0, a1, ccw) { this.save(); this.translate(x, y); this.rotate(rot); this.scale(rx, ry); this.arc(0, 0, 1, a0, a1, ccw); this.restore(); }
  quadraticCurveTo(cx, cy, x, y) { const [A, B] = this._p(cx, cy), [X, Y] = this._p(x, y); this.path += `Q${A} ${B} ${X} ${Y}`; }
  bezierCurveTo(c1x, c1y, c2x, c2y, x, y) { const [A, B] = this._p(c1x, c1y), [C, D] = this._p(c2x, c2y), [X, Y] = this._p(x, y); this.path += `C${A} ${B} ${C} ${D} ${X} ${Y}`; }
  _alpha() { return this.globalAlpha < 1 ? `;opacity:${num(this.globalAlpha)}` : ''; }
  fill(rule) { if (this.path) this.out.push(`<path d="${this.path}" style="fill:${esc(this.fillStyle)};stroke:none${this._alpha()}"${rule === 'evenodd' ? ' fill-rule="evenodd"' : ''}/>`); }
  stroke() {
    if (!this.path) return;
    const k = this._k(), dash = this.dash.length ? `;stroke-dasharray:${this.dash.map((d) => num(d * k)).join(' ')}` : '';
    this.out.push(`<path d="${this.path}" style="fill:none;stroke:${esc(this.strokeStyle)};stroke-width:${num(this.lineWidth * k)};stroke-linejoin:${this.lineJoin};stroke-linecap:${this.lineCap}${dash}${this._alpha()}"/>`);
  }
  fillRect(x, y, w, h) { const p = this.path; this.beginPath(); this.rect(x, y, w, h); this.fill(); this.path = p; }
  strokeRect(x, y, w, h) { const p = this.path; this.beginPath(); this.rect(x, y, w, h); this.stroke(); this.path = p; }
  clearRect() {}
  clip(rule) {   // later drawing goes inside a group clipped to the current path, until the matching restore()
    if (!this.path) return;
    const id = `svgclip-${++clipSerial}`;
    this.out.push(`<clipPath id="${id}"><path d="${this.path}"${rule === 'evenodd' ? ' clip-rule="evenodd"' : ''}/></clipPath><g clip-path="url(#${id})">`);
    this.open++;
  }
  fillText(text, x, y) {
    // rotated or skewed: write the whole matrix on the <text>, so the glyphs turn with it (anchor and font stay in user units)
    const turned = Math.abs(this.m[1]) > 1e-9 || Math.abs(this.m[2]) > 1e-9;
    const [X, Y] = turned ? [num(x), num(y)] : this._p(x, y), k = turned ? 1 : this._k();
    const tf = turned ? ` transform="matrix(${this.m.map((v) => Math.round(v * 1e4) / 1e4).join(' ')})"` : '';
    const font = this.font.replace(/(\d*\.?\d+)px/, (_, v) => `${num(v * k)}px`);
    const anchor = { center: 'middle', right: 'end', end: 'end' }[this.textAlign] || 'start';
    const base = { top: 'text-before-edge', hanging: 'hanging', middle: 'central', bottom: 'text-after-edge', ideographic: 'ideographic' }[this.textBaseline] || 'alphabetic';
    this.out.push(`<text${tf} x="${X}" y="${Y}" text-anchor="${anchor}" dominant-baseline="${base}" style="font:${esc(font)};fill:${esc(this.fillStyle)};white-space:pre${this._alpha()}">${esc(text)}</text>`);
  }
  strokeText(text, x, y) { const f = this.fillStyle; this.fillStyle = this.strokeStyle; this.fillText(text, x, y); this.fillStyle = f; }
  toString() { return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(this.width)} ${num(this.height)}" preserveAspectRatio="none">${this.out.join('')}${'</g>'.repeat(this.open)}</svg>`; }
}

/**
 * A WebGL view with orbit controls. `mount` is a .view element.
 * Renders only when something changed, when animating, and when on screen.
 * Returns {scene, camera, renderer, controls, invalidate(), onFrame(fn), animate(bool), size(), dispose()}.
 * onFrame(fn): fn(dtSeconds, timeSeconds) runs each rendered frame; return nothing.
 * animate(true) keeps rendering every frame (use for playing animations); it is ignored if reduced motion is set
 * unless force is passed.
 */
export function view3D(mount, { camera: camPos = [1.7, 1.1, 2.3], target = [0, 0, 0], fov = 40, autoRotate = false, zoom = true, pan = false, ortho = false, orthoSize = 1.5, light = true, label, hint = 'drag to orbit' } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio());
  renderer.setClearColor(0x000000, 0);
  mount.append(renderer.domElement);
  renderer.domElement.setAttribute('role', 'img');
  if (label) { mount.append(el('span', { class: 'view__label', text: label })); renderer.domElement.setAttribute('aria-label', label); }
  if (hint) mount.append(el('span', { class: 'view__hint', text: hint }));

  const scene = new THREE.Scene();
  const camera = ortho
    ? new THREE.OrthographicCamera(-orthoSize, orthoSize, orthoSize, -orthoSize, 0.01, 100)
    : new THREE.PerspectiveCamera(fov, 1, 0.01, 200);
  camera.position.set(...camPos);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enableZoom = zoom;
  controls.enablePan = pan;
  controls.autoRotate = autoRotate && !reducedMotion;
  controls.autoRotateSpeed = 0.8;
  controls.update();

  if (light) {
    scene.add(new THREE.HemisphereLight(color('--color-ink'), color('--heat-1'), 1.1));
    const key = new THREE.DirectionalLight(color('--heat-6'), 1.6);
    key.position.set(3, 5, 4);
    scene.add(key);
  }

  let dirty = true, visible = false, animating = false, last = 0, disposed = false;
  const frameFns = [];
  const size = () => ({ width: mount.clientWidth, height: mount.clientHeight });
  function resize() {
    const { width, height } = size();
    if (!width || !height) return;
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(width, height, false);
    controls.rotateSpeed = 1 / screenScale(); // a drag across the scaled-down view turns it as far as at full size
    const aspect = width / height;
    if (ortho) { camera.left = -orthoSize * aspect; camera.right = orthoSize * aspect; camera.top = orthoSize; camera.bottom = -orthoSize; }
    else camera.aspect = aspect;
    camera.updateProjectionMatrix();
    dirty = true; wake();
  }
  const ro = new ResizeObserver(resize); ro.observe(mount);
  window.addEventListener('resize', resize); // the pixel ratio can change without the view changing size
  const io = new IntersectionObserver((entries) => { visible = entries[0].isIntersecting; if (visible) { dirty = true; wake(); } }, { rootMargin: '100px' });
  io.observe(mount);
  controls.addEventListener('change', () => { dirty = true; wake(); });

  const loop = (time) => {
    if (disposed) return false;
    if (!visible) return false;
    const t = time / 1000;
    const dt = last ? Math.min(0.1, t - last) : 0.016;
    const moving = controls.update();
    if (dirty || animating || moving || controls.autoRotate) {
      last = t;
      for (const fn of frameFns) fn(dt, t);
      renderer.render(scene, camera);
      dirty = false;
    } else last = 0;
    return animating || controls.autoRotate || moving || dirty;
  };
  frameLoops.add(loop);
  resize();
  captures.set(renderer.domElement, () => { resize(); controls.update(); for (const fn of frameFns) fn(0, performance.now() / 1000); renderer.render(scene, camera); return { png: renderer.domElement.toDataURL('image/png') }; });

  return {
    scene, camera, renderer, controls, size, mount,
    invalidate() { dirty = true; wake(); },
    onFrame(fn) { frameFns.push(fn); },
    animate(on, { force = false } = {}) { animating = on && (force || !reducedMotion); if (animating) wake(); else { dirty = true; wake(); } },
    get animating() { return animating; },
    dispose() { disposed = true; frameLoops.delete(loop); ro.disconnect(); io.disconnect(); renderer.dispose(); },
  };
}

/**
 * A 2D canvas view that handles device pixel ratio and resize.
 * draw(ctx, width, height) is called in CSS pixels whenever redraw() is called or the size changes.
 * Returns {canvas, ctx, redraw(), size(), onPointer(fn)} where fn({x, y, type, down}) gets CSS-pixel coordinates.
 */
/** Screen pixels per laid-out pixel of the deck: 1, except in a browser with a minimum font size, where a small
 * stage is laid out larger and scaled down (deck.js fitStage). */
export const screenScale = () => parseFloat(document.documentElement.style.getPropertyValue('--stage-s')) || 1;
/** Canvas pixels per laid-out CSS pixel: the device pixel ratio times screenScale(), capped at 2. */
const pixelRatio = () => Math.min((window.devicePixelRatio || 1) * screenScale(), 2);
/** Size of 1rem relative to 16px. 1 normally; with the deck's aspect ratio locked it follows the stage size. */
export const uiScale = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
/**
 * 2D canvas view. draw(ctx, w, h) works in layout units: 1 unit = 1 CSS px at normal size, scaled with
 * uiScale() when the deck is locked, so fonts, padding and line widths grow and shrink with the stage.
 * Pointer positions from onPointer and size() use the same units.
 */
export function view2D(mount, draw, { label } = {}) {
  const canvas = el('canvas', { class: 'flat', role: 'img' });
  if (label) { canvas.setAttribute('aria-label', label); mount.append(el('span', { class: 'view__label', text: label })); }
  mount.append(canvas);
  const ctx = canvas.getContext('2d');
  let width = 0, height = 0, queued = false, k = 1;
  function paint() {
    queued = false;
    if (!width || !height) return;
    const dpr = pixelRatio();
    k = uiScale();
    ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    ctx.clearRect(0, 0, width / k, height / k);
    ctx.font = `12px ${getComputedStyle(document.body).fontFamily}`;
    draw(ctx, width / k, height / k);
  }
  function redraw() { if (!queued) { queued = true; requestAnimationFrame(paint); } }
  const fit = () => {
    width = mount.clientWidth; height = mount.clientHeight;
    const dpr = pixelRatio();
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    redraw();
  };
  const ro = new ResizeObserver(fit);
  ro.observe(mount);
  window.addEventListener('resize', fit); // the pixel ratio can change without the view changing size
  captures.set(canvas, () => {
    const w = mount.clientWidth / uiScale(), h = mount.clientHeight / uiScale();
    try {
      const svg = new SvgContext(w, h);
      svg.font = `12px ${getComputedStyle(document.body).fontFamily}`;
      draw(svg, w, h);
      return { svg: svg.toString() };
    } catch (err) {
      console.warn('PDF export: drawing as an image instead of vector:', err.message);
      paint(); return { png: canvas.toDataURL('image/png') };
    }
  });
  return {
    canvas, ctx, redraw,
    size: () => ({ width: width / k, height: height / k }),
    onPointer(fn) {
      let down = false;
      const handle = (type) => (e) => {
        // the canvas may be drawn scaled (screenScale()): map screen pixels back to its laid-out pixels
        const r = canvas.getBoundingClientRect(), sx = r.width ? canvas.offsetWidth / r.width : 1, sy = r.height ? canvas.offsetHeight / r.height : 1;
        if (type === 'down') { down = true; canvas.setPointerCapture(e.pointerId); }
        if (type === 'up' || type === 'cancel') down = false;
        fn({ x: (e.clientX - r.left) * sx / k, y: (e.clientY - r.top) * sy / k, type, down, event: e });
      };
      canvas.addEventListener('pointerdown', handle('down'));
      canvas.addEventListener('pointermove', handle('move'));
      canvas.addEventListener('pointerup', handle('up'));
      canvas.addEventListener('pointerleave', handle('leave'));
      canvas.addEventListener('pointercancel', handle('cancel'));   // a touch the browser took over: the drag ends
    },
  };
}

/**
 * Plot helper for a 2D canvas context. Call inside a view2D draw function.
 * const p = plot(ctx, w, h, {x:[0,10], y:[0,1], xLabel, yLabel, xTicks:5, yTicks:4});
 * p.line(points, {color, width, dash}); p.dots(points, {color, r}); p.area(points, {color}); p.bars(...)
 * p.sx(x), p.sy(y) map data to pixels; p.ix(px), p.iy(py) map back. points are [[x,y],...].
 */
export function plot(ctx, w, h, { x = [0, 1], y = [0, 1], xLabel = '', yLabel = '', xTicks = 5, yTicks = 4, pad = { l: 48, r: 16, t: 16, b: 36 }, xFormat = (v) => fmt(v, 1), yFormat = (v) => fmt(v, 1), grid = true } = {}) {
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const sx = (v) => pad.l + ((v - x[0]) / (x[1] - x[0])) * iw;
  const sy = (v) => pad.t + ih - ((v - y[0]) / (y[1] - y[0])) * ih;
  const ix = (px) => x[0] + ((px - pad.l) / iw) * (x[1] - x[0]);
  const iy = (py) => y[0] + ((pad.t + ih - py) / ih) * (y[1] - y[0]);
  ctx.save();
  ctx.lineWidth = 1;
  ctx.fillStyle = css('--color-muted');
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= yTicks; i++) {
    const v = y[0] + ((y[1] - y[0]) * i) / yTicks, py = Math.round(sy(v)) + 0.5;
    if (grid) { ctx.strokeStyle = css('--color-ink', 0.08); ctx.beginPath(); ctx.moveTo(pad.l, py); ctx.lineTo(w - pad.r, py); ctx.stroke(); }
    ctx.textAlign = 'right'; ctx.fillText(yFormat(v), pad.l - 6, py);
  }
  ctx.textBaseline = 'top';
  for (let i = 0; i <= xTicks; i++) {
    const v = x[0] + ((x[1] - x[0]) * i) / xTicks, px = sx(v);
    ctx.textAlign = 'center'; ctx.fillText(xFormat(v), px, h - pad.b + 6);
  }
  ctx.strokeStyle = css('--color-ink', 0.3);
  ctx.beginPath(); ctx.moveTo(pad.l + 0.5, pad.t); ctx.lineTo(pad.l + 0.5, h - pad.b + 0.5); ctx.lineTo(w - pad.r, h - pad.b + 0.5); ctx.stroke();
  if (xLabel) { ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(xLabel, w - pad.r, h - 2); }
  if (yLabel) { ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(yLabel, 4, 2); }
  ctx.restore();
  const api = {
    sx, sy, ix, iy, pad, iw, ih,
    line(points, { color: c = css('--color-ink'), width = 2, dash = [] } = {}) {
      if (!points.length) return api;
      ctx.save(); ctx.strokeStyle = c; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineJoin = 'round';
      ctx.beginPath(); points.forEach(([a, b], i) => (i ? ctx.lineTo(sx(a), sy(b)) : ctx.moveTo(sx(a), sy(b)))); ctx.stroke(); ctx.restore();
      return api;
    },
    area(points, { color: c = css('--color-ink', 0.12), base = y[0] } = {}) {
      if (!points.length) return api;
      ctx.save(); ctx.fillStyle = c; ctx.beginPath();
      ctx.moveTo(sx(points[0][0]), sy(base));
      points.forEach(([a, b]) => ctx.lineTo(sx(a), sy(b)));
      ctx.lineTo(sx(points[points.length - 1][0]), sy(base)); ctx.closePath(); ctx.fill(); ctx.restore();
      return api;
    },
    dots(points, { color: c = css('--color-accent'), r = 4, ring = true } = {}) {
      ctx.save();
      for (const [a, b] of points) {
        ctx.beginPath(); ctx.arc(sx(a), sy(b), r, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
        if (ring) { ctx.lineWidth = 2; ctx.strokeStyle = css('--color-paper-2'); ctx.stroke(); }
      }
      ctx.restore(); return api;
    },
    /** bars: values at x positions, each bar `bw` data units wide. colors may be a string or fn(i). */
    bars(points, { color: c = css('--color-ink-2'), bw = 0.8, base = y[0] } = {}) {
      ctx.save();
      points.forEach(([a, b], i) => {
        ctx.fillStyle = typeof c === 'function' ? c(i) : c;
        const x0 = sx(a - bw / 2), x1 = sx(a + bw / 2), y0 = sy(base), y1 = sy(b);
        ctx.fillRect(x0, Math.min(y0, y1), Math.max(1, x1 - x0 - 1), Math.abs(y1 - y0));
      });
      ctx.restore(); return api;
    },
    text(str, a, b, { color: c = css('--color-ink-2'), align = 'left', baseline = 'middle', dx = 0, dy = 0 } = {}) {
      ctx.save(); ctx.fillStyle = c; ctx.textAlign = align; ctx.textBaseline = baseline; ctx.fillText(str, sx(a) + dx, sy(b) + dy); ctx.restore(); return api;
    },
    vline(a, { color: c = css('--color-accent'), dash = [4, 4] } = {}) {
      ctx.save(); ctx.strokeStyle = c; ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(sx(a), pad.t); ctx.lineTo(sx(a), h - pad.b); ctx.stroke(); ctx.restore(); return api;
    },
  };
  return api;
}

/* ------------------------------------------------------------------ */
/* Sample 3D content (all procedural, deterministic)                    */
/* ------------------------------------------------------------------ */
/**
 * Demo meshes, indexed BufferGeometry roughly inside the unit sphere, with normals.
 * kind: 'blob' (bumpy genus-0 sphere, good for mesh coding), 'knot' (torus knot), 'torus', 'figure' (a standing lathe figure).
 * detail: 1 (coarse) .. 5 (fine).
 */
export function demoMesh(kind = 'blob', detail = 3) {
  let g;
  if (kind === 'knot') g = new THREE.TorusKnotGeometry(0.55, 0.2, 24 * detail, 6 + 2 * detail);
  else if (kind === 'torus') g = new THREE.TorusGeometry(0.62, 0.28, 6 + 3 * detail, 10 + 6 * detail);
  else if (kind === 'figure') {
    const profile = [[0.0, -1.0], [0.26, -1.0], [0.22, -0.55], [0.3, -0.1], [0.36, 0.25], [0.2, 0.48], [0.12, 0.56], [0.2, 0.68], [0.22, 0.82], [0.14, 0.95], [0.0, 1.0]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    const curve = new THREE.SplineCurve(profile);
    g = new THREE.LatheGeometry(curve.getPoints(8 * detail), 8 + 6 * detail);
    g.scale(1, 0.95, 0.7);
  } else {
    g = new THREE.IcosahedronGeometry(0.8, detail);
    g = mergeVertices(g);
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const r = 0.72 + 0.12 * Math.sin(3.1 * v.x + 1.3) * Math.cos(2.7 * v.y) + 0.1 * Math.sin(4.3 * v.z + 2.1 * v.x) + 0.06 * Math.cos(6.0 * v.y + 1.7);
      p.setXYZ(i, v.x * r, v.y * r, v.z * r);
    }
  }
  if (!g.index) g = mergeVertices(g);
  g.computeVertexNormals();
  return g;
}
/** Weld identical vertices so the geometry is indexed with shared vertices (needed for connectivity demos). */
export function mergeVertices(geometry, tolerance = 1e-4) {
  const pos = geometry.attributes.position;
  const srcIndex = geometry.index ? geometry.index.array : null;
  const count = srcIndex ? srcIndex.length : pos.count;
  const map = new Map(), out = [], index = new Uint32Array(count);
  const k = 1 / tolerance;
  for (let i = 0; i < count; i++) {
    const vi = srcIndex ? srcIndex[i] : i;
    const x = pos.getX(vi), y = pos.getY(vi), z = pos.getZ(vi);
    const key = `${Math.round(x * k)},${Math.round(y * k)},${Math.round(z * k)}`;
    let id = map.get(key);
    if (id === undefined) { id = out.length / 3; out.push(x, y, z); map.set(key, id); }
    index[i] = id;
  }
  // drop degenerate triangles
  const clean = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    if (a !== b && b !== c && a !== c) clean.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.setIndex(clean);
  g.computeVertexNormals();
  return g;
}
/** Procedural surface colour used across the site, so every representation shows the same object. p, n are [x,y,z]. Returns [r,g,b] 0..1. */
export function surfaceColor(x, y, z) {
  const t = 0.5 + 0.5 * Math.sin(3.2 * y + 1.5 * Math.sin(2.4 * x + 1.1 * z));
  const band = 0.5 + 0.5 * Math.sin(7.0 * x * z + 2.0 * y);
  return heatRgb(0.25 + 0.6 * t * (0.75 + 0.25 * band));
}
/**
 * Sample a point cloud from a mesh surface (area-weighted).
 * Returns {positions: Float32Array(n*3), normals: Float32Array(n*3), colors: Float32Array(n*3), count}.
 */
export function samplePoints(geometry, n = 5000, seed = 7) {
  const rng = mulberry32(seed);
  const pos = geometry.attributes.position, idx = geometry.index.array;
  const triCount = idx.length / 3;
  const cdf = new Float32Array(triCount);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3(), nrm = new THREE.Vector3();
  let total = 0;
  for (let t = 0; t < triCount; t++) {
    a.fromBufferAttribute(pos, idx[t * 3]); b.fromBufferAttribute(pos, idx[t * 3 + 1]); c.fromBufferAttribute(pos, idx[t * 3 + 2]);
    total += ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() * 0.5;
    cdf[t] = total;
  }
  const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = rng() * total;
    let lo = 0, hi = triCount - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < r) lo = mid + 1; else hi = mid; }
    a.fromBufferAttribute(pos, idx[lo * 3]); b.fromBufferAttribute(pos, idx[lo * 3 + 1]); c.fromBufferAttribute(pos, idx[lo * 3 + 2]);
    let u = rng(), v = rng();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const x = a.x + (b.x - a.x) * u + (c.x - a.x) * v, y = a.y + (b.y - a.y) * u + (c.y - a.y) * v, z = a.z + (b.z - a.z) * u + (c.z - a.z) * v;
    nrm.copy(ab.subVectors(b, a).cross(ac.subVectors(c, a))).normalize();
    positions.set([x, y, z], i * 3); normals.set([nrm.x, nrm.y, nrm.z], i * 3);
    colors.set(surfaceColor(x, y, z), i * 3);
  }
  return { positions, normals, colors, count: n };
}
/** Convert sRGB 0..1 values (as returned by heatRgb, rgb, surfaceColor) to the linear values three.js expects in vertex colours. Returns a new Float32Array. */
export function toLinear(srgb) {
  const out = new Float32Array(srgb.length);
  for (let i = 0; i < srgb.length; i++) { const c = srgb[i]; out[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  return out;
}
/**
 * THREE.Points from flat arrays. `positions` is used directly: edit it in place and set
 * points.geometry.attributes.position.needsUpdate = true. `colors` are sRGB 0..1 (from heatRgb / surfaceColor);
 * to change them later call points.userData.setColors(newSrgbArray). size is in world units when attenuate is true.
 */
export function pointsObject(positions, colors, { size = 0.02, attenuate = true, opacity = 1 } = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const m = new THREE.PointsMaterial({ size, sizeAttenuation: attenuate, transparent: opacity < 1, opacity });
  if (colors) { g.setAttribute('color', new THREE.BufferAttribute(toLinear(colors), 3)); m.vertexColors = true; }
  else m.color = color('--color-ink');
  const points = new THREE.Points(g, m);
  points.userData.setColors = (srgb) => {
    if (!g.attributes.color || g.attributes.color.array.length !== srgb.length) { g.setAttribute('color', new THREE.BufferAttribute(toLinear(srgb), 3)); m.vertexColors = true; m.color.set(0xffffff); m.needsUpdate = true; }
    else { g.attributes.color.array.set(toLinear(srgb)); g.attributes.color.needsUpdate = true; }
  };
  return points;
}

/**
 * 3D Gaussian splats, drawn the way 3DGS does: each Gaussian's 3D covariance (rotation x scale) is projected
 * to a 2D ellipse on screen and blended back to front. Perspective cameras only.
 * data = { count, positions: Float32Array(n*3), scales: Float32Array(n*3) (standard deviations, world units),
 *          quats: Float32Array(n*4) (x,y,z,w), colors: Float32Array(n*3) (sRGB 0..1), opacities: Float32Array(n) }
 * Returns { mesh, data, update(), sort(camera), setCount(n), setSizeScale(k) }.
 * - Edit the data arrays in place, then call update() (re-uploads everything and marks the order stale).
 * - Call sort(camera) inside view.onFrame so blending stays back to front; it is cheap and skips work if the
 *   camera has not moved. Example: v.onFrame(() => splats.sort(v.camera));
 * - setCount(n) draws only the first n Gaussians (n <= data.count), e.g. after pruning to the front of the arrays.
 * Keep to about 30,000 splats or fewer.
 */
export function splatsObject(data) {
  const n = data.count;
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const gpu = {
    iCenter: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
    iScale: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
    iQuat: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
    iColor: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
    iOpacity: new THREE.InstancedBufferAttribute(new Float32Array(n), 1),
  };
  for (const [k, a] of Object.entries(gpu)) { a.setUsage(THREE.DynamicDrawUsage); quad.setAttribute(k, a); }
  quad.instanceCount = n;
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
    uniforms: { uViewport: { value: new THREE.Vector2(1, 1) }, uSizeScale: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec3 iCenter; attribute vec3 iScale; attribute vec4 iQuat; attribute vec3 iColor; attribute float iOpacity;
      uniform vec2 uViewport; uniform float uSizeScale;
      varying vec2 vUv; varying vec4 vColor;
      mat3 quatToMat(vec4 q) {
        float x = q.x, y = q.y, z = q.z, w = q.w;
        return mat3(1. - 2. * (y * y + z * z), 2. * (x * y + w * z), 2. * (x * z - w * y),
                    2. * (x * y - w * z), 1. - 2. * (x * x + z * z), 2. * (y * z + w * x),
                    2. * (x * z + w * y), 2. * (y * z - w * x), 1. - 2. * (x * x + y * y));
      }
      void main() {
        vec4 c = modelViewMatrix * vec4(iCenter, 1.0);
        vec3 s = iScale * uSizeScale;
        mat3 M = quatToMat(normalize(iQuat)) * mat3(s.x, 0., 0., 0., s.y, 0., 0., 0., s.z);
        mat3 cov3 = M * transpose(M);
        float fx = projectionMatrix[0][0] * uViewport.x * 0.5, fy = projectionMatrix[1][1] * uViewport.y * 0.5;
        float z = min(c.z, -0.05);
        mat3 J = mat3(fx / -z, 0., 0., 0., fy / -z, 0., fx * c.x / (z * z), fy * c.y / (z * z), 0.);
        mat3 T = J * mat3(modelViewMatrix);
        mat3 cov2 = T * cov3 * transpose(T);
        float a = cov2[0][0] + 0.3, b = cov2[0][1], d = cov2[1][1] + 0.3;
        float mid = 0.5 * (a + d), rad = sqrt(max(1e-6, mid * mid - (a * d - b * b)));
        float l1 = mid + rad, l2 = max(mid - rad, 0.1);
        vec2 v1 = abs(b) < 1e-6 ? (a >= d ? vec2(1., 0.) : vec2(0., 1.)) : normalize(vec2(b, l1 - a));
        vec2 v2 = vec2(-v1.y, v1.x);
        vec2 major = v1 * min(3.0 * sqrt(l1), 1024.0), minor = v2 * min(3.0 * sqrt(l2), 1024.0);
        vec4 clip = projectionMatrix * c;
        vec2 offset = (position.x * major + position.y * minor) / (uViewport * 0.5);
        gl_Position = clip + vec4(offset * clip.w, 0.0, 0.0);
        if (c.z > -0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vUv = position.xy * 3.0;
        vColor = vec4(iColor, iOpacity);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv; varying vec4 vColor;
      void main() {
        float alpha = vColor.a * exp(-0.5 * dot(vUv, vUv));
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vColor.rgb, alpha);
      }`,
  });
  const mesh = new THREE.Mesh(quad, material);
  mesh.frustumCulled = false;
  const size = new THREE.Vector2();
  mesh.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget(); // offscreen renders use the target's size, not the canvas
    if (target) size.set(target.width, target.height); else renderer.getDrawingBufferSize(size);
    material.uniforms.uViewport.value.copy(size);
  };

  let order = new Uint32Array(n).map((_, i) => i), drawCount = n, stale = true;
  const depth = new Float32Array(n), lastCam = new THREE.Matrix4(), mv = new THREE.Matrix4();
  function upload() {
    const { positions, scales, quats, colors, opacities } = data;
    const C = gpu.iCenter.array, S = gpu.iScale.array, Q = gpu.iQuat.array, K = gpu.iColor.array, O = gpu.iOpacity.array;
    for (let j = 0; j < drawCount; j++) {
      const i = order[j];
      C[j * 3] = positions[i * 3]; C[j * 3 + 1] = positions[i * 3 + 1]; C[j * 3 + 2] = positions[i * 3 + 2];
      S[j * 3] = scales[i * 3]; S[j * 3 + 1] = scales[i * 3 + 1]; S[j * 3 + 2] = scales[i * 3 + 2];
      Q[j * 4] = quats[i * 4]; Q[j * 4 + 1] = quats[i * 4 + 1]; Q[j * 4 + 2] = quats[i * 4 + 2]; Q[j * 4 + 3] = quats[i * 4 + 3];
      K[j * 3] = colors[i * 3]; K[j * 3 + 1] = colors[i * 3 + 1]; K[j * 3 + 2] = colors[i * 3 + 2];
      O[j] = opacities[i];
    }
    for (const a of Object.values(gpu)) a.needsUpdate = true;
    quad.instanceCount = drawCount;
  }
  const api = {
    mesh, data,
    update() { stale = true; },
    setCount(k) { drawCount = Math.max(0, Math.min(n, Math.floor(k))); stale = true; },
    setSizeScale(k) { material.uniforms.uSizeScale.value = k; },
    sort(camera) {
      mesh.updateMatrixWorld();
      mv.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
      if (!stale && mv.equals(lastCam)) return;
      lastCam.copy(mv); stale = false;
      const e = mv.elements, p = data.positions;
      for (let i = 0; i < drawCount; i++) depth[i] = e[2] * p[i * 3] + e[6] * p[i * 3 + 1] + e[10] * p[i * 3 + 2];
      if (order.length !== drawCount) order = new Uint32Array(drawCount);
      for (let i = 0; i < drawCount; i++) order[i] = i;
      order.sort((x, y) => depth[x] - depth[y]); // most negative view z (farthest) first
      upload();
    },
  };
  return api;
}
/** Random-ish but deterministic Gaussian splats fitted to a mesh surface: flat discs lying on the surface, coloured by surfaceColor. */
export function splatsFromMesh(geometry, n = 4000, seed = 11, { radius = 0.045, thickness = 0.008 } = {}) {
  const cloud = samplePoints(geometry, n, seed), rng = mulberry32(seed + 1);
  const scales = new Float32Array(n * 3), quats = new Float32Array(n * 4), opacities = new Float32Array(n);
  const q = new THREE.Quaternion(), spin = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1), nrm = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    nrm.set(cloud.normals[i * 3], cloud.normals[i * 3 + 1], cloud.normals[i * 3 + 2]);
    q.setFromUnitVectors(zAxis, nrm).multiply(spin.setFromAxisAngle(zAxis, rng() * Math.PI));
    quats.set([q.x, q.y, q.z, q.w], i * 4);
    const r = radius * (0.6 + 0.9 * rng());
    scales.set([r * (0.7 + 0.8 * rng()), r * (0.5 + 0.5 * rng()), thickness], i * 3);
    opacities[i] = 0.55 + 0.45 * rng();
  }
  return { count: n, positions: cloud.positions, normals: cloud.normals, scales, quats, colors: cloud.colors, opacities };
}

/** Wireframe overlay (LineSegments) for an indexed geometry. */
export function wireframe(geometry, token = '--color-ink', opacity = 0.35) {
  return new THREE.LineSegments(new THREE.WireframeGeometry(geometry), new THREE.LineBasicMaterial({ color: color(token), transparent: true, opacity }));
}
/** Standard lit material in theme colours. */
export function surfaceMaterial({ token = '--color-ink-2', flat = false, vertexColors = false, opacity = 1 } = {}) {
  return new THREE.MeshStandardMaterial({ color: vertexColors ? 0xffffff : color(token), roughness: 0.75, metalness: 0.05, flatShading: flat, vertexColors, transparent: opacity < 1, opacity, side: THREE.DoubleSide });
}
/** Remove and dispose every child of a group. */
export function clearGroup(group) {
  for (const child of [...group.children]) {
    group.remove(child);
    child.traverse?.((o) => { o.geometry?.dispose?.(); if (o.material) [].concat(o.material).forEach((m) => m.dispose?.()); });
  }
}

/** The JSON a content file put in the panel with data(...) in src/api.py (default class scene-data), or null. */
export function sceneData(root, selector = '.scene-data') {
  const node = root.querySelector(selector);
  return node ? JSON.parse(node.textContent) : null;
}

/* ------------------------------------------------------------------ */
/* Demo registration                                                    */
/* ------------------------------------------------------------------ */
/**
 * Register the scene of a slide; it is set up once, when the deck first shows that slide (or it nears the viewport).
 * demo('my-slide', ({root, view, views, controls, readouts, panel}) => { ... })
 * - root: the <section id="my-slide">
 * - view: first .view element; views: all .view elements (array)
 * - controls: .controls element; readouts: .readouts element; panel: .demo__panel
 */
export function demo(id, setup) {
  const root = document.getElementById(id);
  if (!root) { console.warn(`demo: no section #${id}`); return; }
  const ctx = {
    root,
    panel: root.querySelector('.demo__panel'),
    view: root.querySelector('.view'),
    views: [...root.querySelectorAll('.view')],
    controls: root.querySelector('.controls'),
    readouts: root.querySelector('.readouts'),
  };
  let mounted = false;
  const mount = () => {
    if (mounted) return;
    mounted = true;
    io.disconnect();
    try { setup(ctx); }
    catch (err) {
      console.error(`demo ${id} failed`, err);
      if (ctx.view) ctx.view.append(el('div', { class: 'view__error', text: `This demo failed to start: ${err.message}` }));
    }
  };
  const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) mount(); }, { rootMargin: '600px' });
  io.observe(root);
  // the slide deck asks directly when it shows a slide, so a scene never waits on the observer alone
  root.addEventListener('deck:show', mount);
}
