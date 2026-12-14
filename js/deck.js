// Slide navigation: one slide on screen, keyboard and buttons to move, hash keeps the place.
const slides = [...document.querySelectorAll('.slide')];
const $ = (s) => document.querySelector(s);
const where = $('.bar__where'), count = $('.bar__count'), progress = $('.bar__progress'), clock = $('.bar__clock'), menu = $('.menu');
let current = -1, step = 0, started = 0;

/* ---- steps: a scene slide keeps its panel while the words advance and the panel narrows ---- */
const stepsOf = (slide) => [...slide.querySelectorAll('.step')];
const parse = (el, key) => (el.dataset[key] === undefined ? null : JSON.parse(el.dataset[key]));
const labelOf = (node) => (node.querySelector('.field__label span, .field__label, .stat__label, span') || node).textContent.trim();
// a button's text can change while it runs (Play becomes Pause): match on the label it was built with
const keep = (node, list) => list === null || list.some((t) => (node.dataset.deckLabel ??= labelOf(node)).toLowerCase().includes(String(t).toLowerCase()));

function applyPreset(slide, set, press) {
  for (const [label, value] of Object.entries(set || {})) {
    const want = label.toLowerCase();
    const field = [...slide.querySelectorAll('.controls .field, .controls .check')].find((f) => labelOf(f).toLowerCase().startsWith(want));
    if (!field) { console.warn(`deck: no control "${label}" on slide ${slide.id}`); continue; }
    const range = field.querySelector('input[type="range"]'), box = field.querySelector('input[type="checkbox"]');
    if (range) { range.value = value; range.dispatchEvent(new Event('input', { bubbles: true })); }
    else if (box) { if (box.checked !== Boolean(value)) box.click(); }
    else {
      const b = [...field.querySelectorAll('.seg button')].find((x) => x.textContent.trim().toLowerCase() === String(value).toLowerCase());
      if (!b) console.warn(`deck: no option "${value}" for "${label}" on slide ${slide.id}`);
      else if (b.getAttribute('aria-pressed') !== 'true') b.click();
    }
  }
  for (const label of press || []) {
    const b = [...slide.querySelectorAll('.demo__panel button.btn')].find((x) => x.textContent.trim().toLowerCase() === label.toLowerCase());
    if (b) b.click(); else console.warn(`deck: no button "${label}" on slide ${slide.id}`);
  }
}

function applyStep(slide, stepEl) {
  const show = stepEl.dataset.show === undefined ? null : new Set(stepEl.dataset.show.split(',').filter(Boolean).map(Number));
  slide.querySelectorAll('.demo__panel .view').forEach((v, i) => v.classList.toggle('is-off', show !== null && !show.has(i)));
  slide.querySelectorAll('.demo__panel .views, .demo__panel .pair').forEach((w) => w.classList.toggle('is-off', ![...w.querySelectorAll('.view')].some((v) => !v.classList.contains('is-off'))));
  const controls = parse(stepEl, 'controls'), readouts = parse(stepEl, 'readouts');
  slide.querySelectorAll('.controls > *').forEach((c) => c.classList.toggle('is-off', !keep(c, controls)));
  slide.querySelectorAll('.readouts > *').forEach((c) => c.classList.toggle('is-off', !keep(c, readouts)));
  slide.querySelectorAll('.controls, .readouts').forEach((box) => box.classList.toggle('is-off', box.children.length > 0 && ![...box.children].some((c) => !c.classList.contains('is-off'))));
  applyPreset(slide, parse(stepEl, 'set'), parse(stepEl, 'press'));
}

let token = 0;
function showStep(k) {
  const slide = slides[current], steps = stepsOf(slide);
  step = Math.max(0, Math.min(steps.length - 1, k));
  steps.forEach((el, i) => el.classList.toggle('is-current', i === step));
  count.textContent = `${current + 1} / ${slides.length}${steps.length > 1 ? `, step ${step + 1} of ${steps.length}` : ''}`;
  window.__deck = { slide: slide.id, index: current, step, steps: steps.length, last: current === slides.length - 1 && step >= steps.length - 1 };
  if (!steps.length) return;
  history.replaceState(null, '', `#${slide.id}${step ? `/${step + 1}` : ''}`);
  // the scene mounts lazily when its slide is first shown; narrow the panel only once it exists
  const mine = ++token, t0 = performance.now();
  // a static view (code) holds no canvas, so it never counts as "not mounted yet"
  const live = () => [...slide.querySelectorAll('.demo__panel .view:not(.view--code)')];
  const ready = () => !live().length || live().every((v) => v.querySelector('canvas, svg, .view__error'));
  const apply = () => requestAnimationFrame(() => { if (mine === token) applyStep(slide, steps[step]); });
  let early = false;
  const go = () => {
    if (mine !== token) return;
    const waited = performance.now() - t0;
    if (ready()) { apply(); return; }
    if (slide.offsetParent) slide.dispatchEvent(new Event('deck:show')); // mount the scene now (core.js demo); a no-op once mounted
    // slow start: narrow the panel with what exists after 4 s, then again once the scene has mounted
    if (waited > 4000 && !early) { early = true; apply(); }
    if (waited < 30000) requestAnimationFrame(go);
  };
  go();
}

function show(i, { push = true, at = 0 } = {}) {
  i = Math.max(0, Math.min(slides.length - 1, i));
  if (i !== current) {
    if (current >= 0) slides[current].classList.remove('is-current');
    if (current >= 0 && i > current && !started) started = Date.now();
    current = i;
    const s = slides[i];
    s.classList.add('is-current');
    where.textContent = s.dataset.where || '';
    progress.style.transform = `scaleX(${(i + 1) / slides.length})`;
    document.title = `${s.dataset.title} — ${document.body.dataset.deck || 'slides'}`;
    if (push) history.replaceState(null, '', `#${s.id}`);
    menu.querySelectorAll('a').forEach((a) => a.setAttribute('aria-current', a.getAttribute('href') === `#${s.id}` ? 'true' : 'false'));
    // top navigation: sections on the left, the current section's subsections on the right; earlier tabs are marked past
    const sec = Number(s.dataset.sec), sub = s.dataset.sub === '' ? -1 : Number(s.dataset.sub);
    const mark = (li, k, at) => { li.classList.toggle('is-current', k === at); li.classList.toggle('is-past', k < at); if (k === at) li.firstChild.setAttribute('aria-current', 'location'); else li.firstChild.removeAttribute('aria-current'); };
    document.querySelectorAll('.topnav__secs > li').forEach((li) => mark(li, Number(li.dataset.sec), sec));
    document.querySelectorAll('.topnav__subs').forEach((ol) => ol.classList.toggle('is-current', Number(ol.dataset.sec) === sec));
    document.querySelectorAll('.topnav__subs.is-current > li').forEach((li) => mark(li, Number(li.dataset.sub), sub));
    window.dispatchEvent(new Event('resize'));
  }
  showStep(at === 'last' ? stepsOf(slides[current]).length - 1 : at);
}
function next() {
  if (step < stepsOf(slides[current]).length - 1) { if (!started) started = Date.now(); showStep(step + 1); }
  else if (current < slides.length - 1) show(current + 1);
}
function prev() {
  if (step > 0) showStep(step - 1);
  else if (current > 0) show(current - 1, { at: 'last' });
}

function fromHash() {
  const [id, n] = location.hash.slice(1).split('/');
  const i = slides.findIndex((s) => s.id === id);
  show(i >= 0 ? i : 0, { push: false, at: (parseInt(n, 10) || 1) - 1 }); // "#id/abc" would give a NaN step: no words shown
}
window.addEventListener('hashchange', fromHash);

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target, tag = t.tagName;
  const typing = tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox');
  if (typing) return;
  if (menu.open) { if (e.key === 'm' || e.key === 'M') menu.close(); return; }
  if (tools?.matches(':popover-open') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    // move through the menu items; the popover closes itself on Escape or a click outside
    e.preventDefault();
    const items = [...tools.querySelectorAll('.tools__item')], at = items.indexOf(document.activeElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    return;
  }
  const onRange = tag === 'INPUT' && t.type === 'range';
  const onButton = tag === 'BUTTON' || tag === 'A' || (tag === 'INPUT' && t.type === 'checkbox');
  switch (e.key) {
    case 'PageDown': e.preventDefault(); next(); break;
    case 'PageUp': e.preventDefault(); prev(); break;
    case 'ArrowRight': case 'ArrowDown': if (!onRange) { e.preventDefault(); next(); } break;
    case 'ArrowLeft': case 'ArrowUp': if (!onRange) { e.preventDefault(); prev(); } break;
    case ' ': if (!onButton && !onRange) { e.preventDefault(); e.shiftKey ? prev() : next(); } break;
    case 'Home': if (!onRange) { e.preventDefault(); show(0); } break;
    case 'End': if (!onRange) { e.preventDefault(); show(slides.length - 1); } break;
    case 'm': case 'M': closeTools(); menu.showModal(); break;
    case 'a': case 'A': toggleLock(); break;
    case 'h': case 'H': toggleBar(); break;
    case 't': case 'T': toggleTheme(); break;
    case 'p': case 'P': closeTools(); exportPdf(); break;
    case 'f': case 'F': toggleFull(); break;
    case 'l': case 'L': toggleLandscape(); break;
    default:
  }
});
// a slider dragged with the pointer gives the arrow keys back to the deck when released
document.addEventListener('pointerup', (e) => { if (e.target.matches?.('input[type="range"]')) e.target.blur(); });

/* ---- touch: swipe left for next, right for previous (one finger, mostly sideways, quick).
   Left alone: sliders, scene views (they drag and orbit), anything that scrolls sideways, pinch zoom, open menus. ---- */
let swipe = null;
const scrollsX = (el) => {
  for (; el && el !== document.body; el = el.parentElement) {
    const ox = getComputedStyle(el).overflowX;
    if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth) return true;
  }
  return false;
};
document.addEventListener('touchstart', (e) => {
  swipe = null;
  if (e.touches.length !== 1 || menu.open || tools?.matches(':popover-open') || exporting) return;
  if ((window.visualViewport?.scale ?? 1) > 1.01) return; // zoomed in: a sideways drag pans the page
  const t = e.target;
  if (t.closest?.('input, textarea, select, .demo__panel .view, .demo__panel .controls') || scrollsX(t)) return;
  const p = e.touches[0];
  swipe = { x: p.clientX, y: p.clientY, t: performance.now() };
}, { passive: true });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) swipe = null; }, { passive: true });
document.addEventListener('touchcancel', () => { swipe = null; }, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!swipe) return;
  const p = e.changedTouches[0], dx = p.clientX - swipe.x, dy = p.clientY - swipe.y, dt = performance.now() - swipe.t;
  swipe = null;
  if (dt > 800 || Math.abs(dx) < 50 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
  if (dx < 0) next(); else prev();
}, { passive: true });

$('#deck-prev').addEventListener('click', prev);
$('#deck-next').addEventListener('click', next);
menu.addEventListener('click', (e) => { if (e.target === menu || e.target.closest('a')) menu.close(); });

// elapsed time since the first move forward; click to restart
setInterval(() => {
  if (!started) return;
  const s = Math.floor((Date.now() - started) / 1000);
  clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}, 1000);
clock.addEventListener('click', () => { started = Date.now(); clock.textContent = '0:00'; });

/* ---- minimum font size: some in-app browsers (Messenger, LINE) and a browser setting force small text up to a
   minimum, which breaks the layout of a small locked stage (a phone held upright gives 1rem of about 4px). Where a
   minimum is found, the stage is laid out at a size whose smallest text (about 0.7rem) clears it and scaled down
   to fit the screen (css: .is-floored; core.js screenScale() keeps canvases sharp and pointers aligned). ---- */
const SMALLEST_TEXT_REM = 0.7;
const minFontPx = (() => {
  const p = document.createElement('span');
  p.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:100px/1 sans-serif';
  p.textContent = 'MMMMMMMMMM';
  document.body.append(p);
  const w100 = p.getBoundingClientRect().width;
  p.style.fontSize = '1px';
  const w1 = p.getBoundingClientRect().width;
  p.remove();
  return w100 ? w1 / (w100 / 100) : 1;
})();
const fontFloor = minFontPx > 1.5 ? Math.ceil(minFontPx / SMALLEST_TEXT_REM) : 0;
let stageProbe = null;
function fitStage() {
  if (!fontFloor) return;
  const de = document.documentElement;
  if (!stageProbe) {
    stageProbe = document.createElement('div');
    stageProbe.style.cssText = 'position:fixed;left:0;top:0;height:0;visibility:hidden;pointer-events:none;width:var(--stage-w)';
    document.body.append(stageProbe);
    de.style.setProperty('--font-floor', `${fontFloor}px`);
  }
  const stageW = stageProbe.getBoundingClientRect().width;
  const floored = de.classList.contains('is-locked') && stageW > 0 && stageW / 100 < fontFloor;
  const s = floored ? stageW / (100 * fontFloor) : 1;
  const was = de.classList.contains('is-floored'), prev = parseFloat(de.style.getPropertyValue('--stage-s')) || 1;
  de.classList.toggle('is-floored', floored);
  if (floored) de.style.setProperty('--stage-s', String(s)); else de.style.removeProperty('--stage-s');
  if (floored !== was || Math.abs(s - prev) > 1e-4) window.dispatchEvent(new Event('resize'));
}
window.addEventListener('resize', fitStage);
fitStage();

fromHash();

/* ---- the hamburger menu (popover #deck-tools): every deck command with its icon, label and key.
   Toggles show a check when on; each choice is kept in this browser. ---- */
const root = document.documentElement;
const tools = $('#deck-tools');
const ICON = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14l3 3 3-3"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  rotate: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M17.5 12h.01"/>',
  lock: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 9.5V9h1M17 9.5V9h-1M7 14.5v.5h1M17 14.5v.5h-1"/>',
  bar: '<path d="M4 20h16M12 4v10M8 10l4 4 4-4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
};
function item(id, { icon, label, key, checked }) {
  const b = $(`#${id}`);
  if (!b) return;
  const check = checked === undefined ? '<span></span>' : `<span class="tools__check" aria-hidden="true">${checked ? ICON(ICONS.check) : ''}</span>`;
  b.innerHTML = `${ICON(ICONS[icon])}<span class="tools__label">${label}</span>${check}<kbd>${key}</kbd>`;
  if (checked !== undefined) b.setAttribute('aria-checked', String(checked));
}
function closeTools() { if (tools?.matches(':popover-open')) tools.hidePopover(); }
function paintTools() {
  const aw = getComputedStyle(root).getPropertyValue('--aspect-w').trim() || '16';
  const ah = getComputedStyle(root).getPropertyValue('--aspect-h').trim() || '9';
  item('deck-menu', { icon: 'list', label: 'Slide list', key: 'M' });
  item('deck-pdf', { icon: 'pdf', label: 'Export to PDF', key: 'P' });
  item('deck-full', { icon: 'full', label: 'Full screen', key: 'F', checked: Boolean(document.fullscreenElement) });
  item('deck-landscape', { icon: 'rotate', label: 'Landscape', key: 'L', checked: landscape });
  item('deck-lock', { icon: 'lock', label: `Lock ${aw}:${ah} stage`, key: 'A', checked: root.classList.contains('is-locked') });
  item('deck-bar', { icon: 'bar', label: 'Auto-hide bar', key: 'H', checked: root.classList.contains('bar-auto') });
  item('deck-theme', { icon: 'moon', label: 'Dark theme', key: 'T', checked: root.dataset.theme === 'dark' });
}

/* theme: light by default. Scenes read their colours once, so a switch reloads the page; the hash keeps the place. */
function toggleTheme() {
  try { localStorage.setItem('deck-theme', root.dataset.theme === 'dark' ? 'light' : 'dark'); } catch {}
  location.reload();
}
function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen(); else root.requestFullscreen?.();
}
/* landscape (phones): full screen, then lock the screen sideways, for a phone whose auto-rotate is off.
   Turning the phone works without this. Android browsers allow the lock; iPhone Safari and desktops do not,
   so the menu item only shows on a touch screen whose browser has the lock. Leaving full screen releases it. */
let landscape = false;
const canLandscape = Boolean(screen.orientation?.lock) && matchMedia('(pointer: coarse)').matches;
$('#deck-landscape')?.toggleAttribute('hidden', !canLandscape);
async function toggleLandscape() {
  if (!canLandscape) return;
  if (landscape) {
    landscape = false;
    screen.orientation.unlock?.();
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  } else {
    const entered = !document.fullscreenElement;
    try {
      if (entered) await root.requestFullscreen();
      await screen.orientation.lock('landscape');
      landscape = true;
    } catch (err) {
      console.warn('[deck] landscape lock refused:', err?.message || err);
      if (entered && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    }
  }
  paintTools();
}
/* aspect lock: a fixed-shape stage that scales text, images and scenes together (css: .is-locked). No reload needed. */
function toggleLock() {
  const on = root.classList.toggle('is-locked');
  try { localStorage.setItem('deck-lock', on ? '1' : '0'); } catch {}
  paintTools();
  window.dispatchEvent(new Event('resize')); // scenes re-measure their canvases
}
/* bar mode: pinned (always shown) or auto-hide (shown while the pointer is at the bottom edge; css: .bar-auto) */
function toggleBar() {
  const auto = root.classList.toggle('bar-auto');
  try { localStorage.setItem('deck-bar', auto ? 'auto' : 'pinned'); } catch {}
  paintTools();
  window.dispatchEvent(new Event('resize'));
}

$('#deck-menu')?.addEventListener('click', () => { closeTools(); menu.showModal(); });
$('#deck-pdf')?.addEventListener('click', () => { closeTools(); exportPdf(); });
$('#deck-full')?.addEventListener('click', () => { closeTools(); toggleFull(); });
$('#deck-landscape')?.addEventListener('click', () => { closeTools(); toggleLandscape(); });
$('#deck-lock')?.addEventListener('click', toggleLock);
$('#deck-bar')?.addEventListener('click', toggleBar);
$('#deck-theme')?.addEventListener('click', toggleTheme);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) landscape = false; paintTools(); });
tools?.addEventListener('toggle', (e) => { if (e.newState === 'open') tools.querySelector('.tools__item')?.focus(); });
paintTools();

/* ---- first visit on a touch screen: a dimmed cover with a hand that swipes, showing how to move through the deck.
   A tap closes it; a swipe closes it and turns the slide (the document swipe handler still sees the touch).
   Shown once per browser (localStorage 'deck-hint'). ---- */
const HAND = '<svg class="coach__finger" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M10 11V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M13 10.5V9a1.5 1.5 0 0 1 3 0v2"/><path d="M16 10.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.6-2.2L4.3 15.6a1.5 1.5 0 0 1 2.2-2L10 16.5"/>'
  + '<circle cx="11.5" cy="3" r="2.6" stroke-width="1" opacity="0.55"/></svg>';
const TRAIL = '<svg class="coach__trail" viewBox="0 0 180 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M160 12H20M30 4l-10 8 10 8"/></svg>';
function coachMarks() {
  try { if (localStorage.getItem('deck-hint') === 'seen') return; } catch {}
  if (!matchMedia('(pointer: coarse)').matches) return;
  const el = document.createElement('div');
  el.className = 'coach';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'How to move through the slides');
  const sideways = matchMedia('(orientation: portrait)').matches ? '<p class="coach__line">Turn your phone sideways for a bigger view.</p>' : '';
  el.innerHTML = `<div class="coach__hand">${HAND}${TRAIL}</div>
    <p class="coach__title">Swipe to turn the slide</p>
    <p class="coach__line">Swipe left for the next slide, right to go back. Drag the pictures to play with them.</p>
    ${sideways}<p class="coach__tap">Tap anywhere to start</p>`;
  const close = () => {
    if (!el.isConnected) return;
    el.remove();
    document.removeEventListener('keydown', close);
    try { localStorage.setItem('deck-hint', 'seen'); } catch {}
  };
  el.addEventListener('click', close);
  el.addEventListener('touchend', close, { passive: true });
  document.addEventListener('keydown', close);
  document.body.append(el);
}
coachMarks();

/* ---- PDF export (P key or the download button): one vector page per slide step.
   The deck is laid out at a fixed 1600 px wide stage, every slide and step is shown in turn and copied into a
   print-only container, then the browser's print dialog opens: choose "Save as PDF". Text, HTML and SVG stay
   vector; 2D canvas views are redrawn as SVG (core.js SvgContext); 3D (WebGL) views become images. ---- */
const PAGE_W = 1600;
let exporting = false, pageSerial = 0;
const frames = (n) => new Promise((done) => { const f = () => (--n <= 0 ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function settle(slide) {
  // wait for the scene to mount (core.js demo) and for the step's presets to apply and redraw
  const live = () => [...slide.querySelectorAll('.demo__panel .view:not(.view--code)')];
  const t0 = performance.now();
  while (live().some((v) => !v.querySelector('canvas, svg, .view__error')) && performance.now() - t0 < 8000) await frames(1);
  await frames(4);
  await wait(120);
}

function snapshot(slide, index) {
  const page = document.createElement('section');
  page.className = 'print-page';
  const copy = slide.cloneNode(true);
  copy.classList.add('is-current');
  // ids inside the copy (SVG markers, gradients, clip paths) must be unique or url(#id) points at the hidden live slide
  const renamed = new Map();
  copy.querySelectorAll('[id]').forEach((el) => { const id = `${el.id}--p${++pageSerial}`; renamed.set(el.id, id); el.id = id; });
  if (renamed.size) {
    const fix = (v) => v.replace(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/g, (m, id) => (renamed.has(id) ? `url(#${renamed.get(id)})` : m))
      .replace(/^#(.+)$/, (m, id) => (renamed.has(id) ? `#${renamed.get(id)}` : m));
    copy.querySelectorAll('*').forEach((el) => { for (const a of el.attributes) if (a.value.includes('#')) { const v = fix(a.value); if (v !== a.value) el.setAttribute(a.name, v); } });
  }
  // form controls: the copy must show the live values, not the ones they were built with
  const liveInputs = slide.querySelectorAll('input'), copyInputs = copy.querySelectorAll('input');
  liveInputs.forEach((el, i) => { if (el.type === 'checkbox') copyInputs[i].toggleAttribute('checked', el.checked); else copyInputs[i].setAttribute('value', el.value); });
  // canvases: vector SVG when the view can redraw itself, otherwise an image
  const captures = window.__deckCaptures;
  const liveCanvases = slide.querySelectorAll('canvas'), copyCanvases = copy.querySelectorAll('canvas');
  liveCanvases.forEach((cv, i) => {
    let shot = null;
    try { shot = captures?.get(cv)?.() ?? null; } catch (err) { console.warn('PDF export:', err); }
    if (!shot) { try { shot = { png: cv.toDataURL('image/png') }; } catch { shot = null; } }
    const holder = document.createElement('div');
    holder.className = 'print-canvas';
    if (shot?.svg) holder.innerHTML = shot.svg;
    else if (shot?.png) { const img = new Image(); img.src = shot.png; img.alt = cv.getAttribute('aria-label') || ''; holder.append(img); }
    copyCanvases[i].replaceWith(holder);
  });
  if (index === 0) copy.querySelector('.slide__page')?.remove();
  page.append(copy);
  const mark = document.querySelector('.deck__mark');
  if (mark && index > 0) page.append(mark.cloneNode(true));
  const nav = document.querySelector('.deck > .topnav');
  if (nav && !slide.classList.contains('slide--title')) page.append(nav.cloneNode(true));
  return page;
}

async function exportPdf({ headless = false } = {}) {
  if (exporting) return;
  exporting = true;
  const root = document.documentElement;
  const keep = { index: current, step, started, locked: root.classList.contains('is-locked') };
  const aw = parseFloat(getComputedStyle(root).getPropertyValue('--aspect-w')) || 16;
  const ah = parseFloat(getComputedStyle(root).getPropertyValue('--aspect-h')) || 9;
  const pageH = Math.round((PAGE_W * ah) / aw);
  const note = document.createElement('div');
  note.className = 'export-note'; note.setAttribute('role', 'status');
  document.body.append(note);
  const style = document.createElement('style');
  style.textContent = `@page { size: ${PAGE_W}px ${pageH}px; margin: 0; } .print-page { width: ${PAGE_W}px; height: ${pageH}px; }`;
  document.head.append(style);
  const pages = document.createElement('div');
  pages.className = 'print-deck';
  root.classList.add('is-locked', 'is-exporting');
  window.dispatchEvent(new Event('resize'));
  await frames(2);
  try {
    const total = slides.reduce((n, sl) => n + Math.max(1, stepsOf(sl).length), 0);
    let done = 0;
    for (let i = 0; i < slides.length; i++) {
      const n = Math.max(1, stepsOf(slides[i]).length);
      for (let k = 0; k < n; k++) {
        note.textContent = `Preparing PDF: page ${++done} of ${total}`;
        show(i, { at: k });
        await settle(slides[i]);
        pages.append(snapshot(slides[i], i));
      }
    }
    document.body.append(pages);
    root.classList.add('is-printing');
    note.textContent = 'Choose "Save as PDF" in the print dialog';
    await document.fonts?.ready;
    await frames(2);
    if (headless) { note.remove(); document.title = 'pdf-ready'; return; } // src/pdf.py prints the page as it stands
    window.print();
  } finally {
    if (headless) return;
    pages.remove(); note.remove(); style.remove();
    root.classList.remove('is-exporting', 'is-printing');
    root.classList.toggle('is-locked', keep.locked);
    window.dispatchEvent(new Event('resize'));
    show(keep.index, { at: keep.step });
    started = keep.started; // walking the slides forward for the PDF must not start the talk clock
    exporting = false;
  }
}
if (new URLSearchParams(location.search).has('pdf')) exportPdf({ headless: true });
