# Vibe Presentation

A framework for interactive HTML slide decks (maths and computer science talks): templates for each slide kind and layout in `templates/`, and an example talk in `src/content/` built from them. No build tools beyond Python 3, run through uv (`pyproject.toml`, `.python-version`). Three.js is vendored in `vendor/`, so live scenes work offline (only web fonts need a connection).

## Run

```sh
uv run src/dev.py              # dev server + live reload: http://localhost:8000
uv run src/dev.py 40           # live preview of content/40_*.py alone
uv run src/dev.py templates    # template gallery (templates/); "templates zoom" for one
uv run src/new.py              # list templates; uv run src/new.py <template> <slide-id> [prefix] copies one into the deck
uv run src/build.py            # one-off build of index.html and js/scenes.js
uv run src/build.py --single   # also pack everything into dist/<SLUG>.html (one file, opens from file://);
                               # with a prefix or "templates [name]": dist/<SLUG>-<prefix>.html
uv run src/pdf.py               # vector PDF, one page per slide -> dist/<SLUG>.pdf (headless Chrome)
```

- `src/dev.py` watches `src/ css/ js/ img/ audio/ templates/`, rebuilds on save, and reloads open tabs via server-sent events (`/__reload`); the reload script is injected by the server only, never written into the build. Build errors appear as a banner in the page. Caching is off, so `VERSION` only matters for the served/hosted build.
- `index.html` must be served over http (ES modules are blocked on `file://`); the `--single` file is the exception: `src/bundle.py` inlines CSS (resolving `@import`), images and audio referenced from HTML (`<img>`, `<audio>`, `<source>` src) as data URIs, and every JS module as a data: URL in the import map, rewriting relative imports to `@deck/<path>` names. Any new module reached by `import` is picked up automatically. Keep imports static strings so the bundler can see them.
- Always run scripts with `uv run` (never bare `python3`). Standard library only; if a dependency is ever needed, add it with `uv add` so `pyproject.toml` and `uv.lock` stay the source of truth. Exception: one-off asset tools in `scripts/` (not run by the build) may declare their own inline `# /// script` dependencies, as `scripts/align_audio.py` does.

Deck keys: arrows / PageUp / PageDown / Space to move, swipe left/right on touch screens (touch handlers in js/deck.js), Home / End, M slide list, F full screen, L landscape lock (phones), A aspect lock, H bar pin/auto-hide, P export PDF, T theme (full table in docs/controls.md; keep it in sync with the keydown handler in js/deck.js). Light theme by default; switch it in the ☰ menu or with T (reloads the page).

## Layout

- `src/deck.py`: talk title, speaker, affiliations, logos, corner mark, favicon, web-font links, stage and bar defaults. Edit first for a new talk.
- `src/content/*.py`: slide text (the example talk until replaced), read in file-name order (`00_intro`, `30_code`, `40_signal`, ..., `90_close`). Use the helpers in `src/api.py`; its docstring is the reference.
- `src/build.py`: generator. Do not hand-edit `index.html`, `js/scenes.js`, `preview-*.html` or `dist/`; they are overwritten.
- `src/bundle.py`: single-file packer (run via `build.py --single`). `src/dev.py`: live-reload dev server. `src/new.py`: copies a template into the deck under a new id.
- `js/extra/*.js`: one file per live scene, `demo('<slide id>', ({ views, controls, readouts }) => {...})`. Imported automatically.
- `templates/<name>/`: one ready-to-copy slide per slide kind and layout: `slide.py` (docstring first line = summary shown by `new.py`; exactly one slide with id `tpl-<name>`), optional `scene.js` (imports via `'../../js/...'`, `demo('tpl-<name>', ...)`) and `style.css` (scoped to `#tpl-<name>`). `templates/gallery.py` sets the gallery order and must list every folder (the full gallery build checks it). Start a new slide with `uv run src/new.py <template> <id>` rather than from scratch; when adding a reusable pattern, add a template, list it in `gallery.py` and the table in docs/templates.md, and add its preview: an animated `docs/templates/<name>.gif` recorded by `uv run scripts/template_gifs.py <name>` (add an action for it in that script's `plan()`), or a still `docs/templates/<name>.png` for a slide that does not move.
- `js/core.js`: scene library (view3D, view2D, plot, slider, segmented, checkbox, button, stat, legend, player, theme colours, sample meshes). `player(controls, { frames, onFrame })` is the standard Play / Step / Reset + scrub slider for anything that unfolds.
- `js/blocks.js` + `css/blocks.css`: script and styles of the `pseudo()`, `keys()` and `stack()` helpers, loaded on every page. Shared building blocks go here, not in `js/extra` / `css/extra` (those belong to single slides).
- `js/optim.js`: drawing helpers of the example talk's optimization part.
- `js/deck.js`: navigation, steps, timer, theme switch.
- `css/tokens.css`: every colour and font (dark values); `css/slides.css` top: light-theme overrides. `css/site.css` + `css/base.css`: layout and controls. Per-slide styles go in `css/extra/*.css` (linked automatically), never in the shared files.
- `img/`: logos and images (`favicon.svg` is inlined into the page head by the build); `audio/`: sound clips. Scenes get media from an `<img>` / `<audio>` in their panel markup (read it from the DOM, never `fetch()` a project path), so the single-file build inlines it. Record source and licence of each asset in the folder's `NOTICE.md`; only public-domain / permissively licensed media.

## Locked aspect ratio (scaling rules)

`html.is-locked` (A key / ☰ menu; default from `LOCK_ASPECT` in `src/deck.py`, shape from `ASPECT`) turns the deck into a letterboxed stage. The root font size becomes 1% of the stage width, so **anything sized in rem scales with the stage**; the locked block (`:root.is-locked`, mid-file) of `css/slides.css` re-states every px / vw / dvh token in rem (values equal at a 1600 px wide stage). Keep new work scalable:

- In `css/extra/*.css` size text, spacing and images in `rem` or `%`, never px / vw / vh. If something must use the viewport, add an `.is-locked` override (use `var(--stage-w)` / `var(--stage-h)`).
- Narrow-screen rules in `slides.css` are scoped with `:root:not(.is-locked)` so the locked stage keeps the desktop layout; follow that for new media queries.
- 2D canvas scenes: `view2D` already draws in scaled units (`uiScale()` in `js/core.js`), so write `draw(ctx, w, h)` in plain px at normal size. Use the `w`, `h`, `size()` and `onPointer` values it gives, not `canvas.width` or the mount's pixel size.
- 3D scenes scale on their own (they fill their view).
- Browsers with a minimum font size (in-app browsers such as Messenger and LINE) would force a small stage's text up and break its layout. There `fitStage()` in `js/deck.js` sets `html.is-floored`: the root font stops at `--font-floor`, the stage is laid out at `100rem` wide and scaled down by `--stage-s` with a CSS transform. Scene code therefore must not map pointers with plain `clientX - rect.left`: use `onPointer` from `view2D`, or scale by `element.offsetWidth / rect.width`. For a canvas resolution, use `screenScale()` from `js/core.js`. Test with headless Chrome and `--blink-settings=minimumFontSize=8`.
- Page numbers (`.slide__page`) are added by the build; hidden on the first slide.
- PDF export (P key / ☰ menu, or `src/pdf.py`): `exportPdf()` in `js/deck.js` lays the deck out on a fixed 1600 px stage, shows every slide step, clones it into `.print-deck` and prints. Keep it vector: draw diagrams as inline SVG, and in 2D scenes use only plain canvas calls (paths, rects, arcs, text, transforms, dashes, alpha, clip) so `SvgContext` in `js/core.js` can replay `draw()` as SVG. Images, gradients or pixel access make that view fall back to a raster image (a console warning says so). 3D views are always images.
- Bottom bar: `html.bar-auto` (H key / ☰ menu; default `BAR_AUTOHIDE` in `src/deck.py`) hides the bar and sets `--bar-space: 0px`. Anything that must clear the bar uses `var(--bar-space)`, not `var(--bar-h)`.

## Slide kinds (src/api.py)

- `title`, `divider` (section opener, sets the bottom-bar label), `section` (label only)
- `text(..., fig=svg)`: few words left, figure right; `fig_wide=True` gives the figure more room
- `code(src, hot=[...])` inside a `step(...)`: a listing with highlighted lines. For code on the left that drives the scene on the right, see `src/content/30_code.py` and `js/extra/30_code.js`: one slide, a `Step` slider and a `Play all` button in the panel; the scene lights the lines (`.code__line.is-hot`) and derives its whole state from the slider value.
- Panel layouts (`panel=`): `PANEL_1` (one view), `PANEL_TWIN` / `PANEL_2` (side by side), `PANEL_STACK` (stacked), `PANEL_MAIN_STRIP` (large view over a short strip), `PANEL_MAIN_PAIR` (large view over two short ones), or `panel(...)` for others; views are numbered in reading order. Do not hand-write panel markup: `panel(..., before=, media=, after=)` with `audio(src)`, `image(src)`, `data(value)` (read back with `sceneData(root)` in js/core.js) and `note(text)` covers transcripts, hidden media, build-time data and credit lines.
- `scene(...)`: live panel on the right, words on the left. **One step per slide**: the page number must match what the audience sees, so no key-press sub-steps. Something that unfolds goes in the panel (a Step slider + Play all); a genuinely different view is its own slide; never a preview step followed by the interactive one.

## Content rules (follow these when writing slides)

**Show, don't write.** A slide is something the audience looks at while the speaker talks, not a document to read.

- Prefer a diagram, chart, live scene, or annotated figure over words whenever an idea has structure (a flow, a comparison, a trend, a shape, a before/after). If a slide is mostly text, first ask what picture would replace it.
- Text budget per slide: a heading plus at most ~3 short bullets or one sentence. Bullets are phrases, not paragraphs. No bullet over ~10 words.
- One idea per slide. If a slide needs more words, split it into slides, or move the detail to speaker notes / the talk itself.
- Headings say the point ("Fewer levels, more error"), not the topic ("Quantization").
- Numbers on screen should be measured or computed (in the build script or the scene), not typed in by hand.
- Diagrams: inline SVG built in the content file (a Python function in the content file that returns the `<svg>` markup), coloured only with CSS tokens (`var(--heat-4)`, `var(--color-ink)`, ...) so they work in both themes. No hard-coded hex colours. Every SVG gets `role="img"` and an `aria-label`.
- Scenes: one or two views, few controls, all visible on the one step. Sequences play inside the panel (Step slider + Play all), not as key-press steps.
- Use `<b>` to mark the single key phrase on a slide, not whole sentences.

## Conventions

- Styling uses tokens only; colours come from `tokens.css` / the light block in `slides.css`. Scene JS reads colours with `css('--token')` / `heatCss(t)`; 3D materials via `surfaceMaterial({ token })`.
- Slide ids are unique (build fails otherwise); a scene slide's id must match its `demo('<id>')`.
- Bump `VERSION` in `src/build.py` after changing JS/CSS so browsers reload them.
- After editing content, rebuild and check the slide count line the build prints.
- Bar commands live in the ☰ popover menu (`#deck-tools` in `src/build.py`, `paintTools()` in `js/deck.js`). A new command: add a `.tools__item` button there, an `item(...)` line in `paintTools()`, its click handler and its key in the keydown switch, and a row in the keys table in docs/controls.md.
- Top navigation (`TOP_NAV` in `src/deck.py`): sections on the left (each `divider` or `section()`; `divider(..., nav='Short')` sets the tab name), the current section's subsections on the right (each `subsection('Name')`; without any, one tab per slide named by `nav=` or the title). Built in `src/build.py`, highlighted in `show()` in `js/deck.js`. It takes `--topnav-h` of top margin on every non-title slide. Keep tab names to a word or two so the row fits; group slides with `subsection()` rather than letting long sections fall back to one tab per slide.
- Slide margins: `--slide-pad` (top), `--slide-pad-x` (left/right), `--slide-pad-b` (bottom) at the top of `css/slides.css`, and again in rem in the `:root.is-locked` block. The top navigation and page number follow them; change them there, not per slide.
