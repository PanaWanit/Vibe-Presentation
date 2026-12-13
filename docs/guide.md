# Guide

## Working with an agent

The project is made for working with an AI coding agent. The agent writes the canvas and Three.js code; you decide what
to show, how to explain it, and whether the slide makes the idea easier to understand. Expect each slide to take
several rounds:

- Start from what the audience should see: a shape, a flow, a before and after, a number changing as you drag
  something. Build that picture first and add words after.
- Give them something to play with. A slider the audience watches you move often explains more than a paragraph.
  Keep to one idea per slide.
- Keep reworking it. Change the layout, cut words, try another view, and rehearse out loud.
- Check every number and every claim. An agent can draw a confident plot of something wrong, and you are the one
  standing in front of the room.

## What a slide can hold

- 2D canvas plots, Three.js 3D views, sliders, switches and buttons, with readout tiles that show numbers computed from
  what is on screen.
- A Play / Step / Reset player with a scrub slider for an algorithm, an optimiser or a simulation. Scrubbing back and
  forth always shows a complete state.
- Code listings that light the line the scene is on, and pseudocode boxes with LaTeX maths typeset as MathML (it stays
  selectable and copies back as LaTeX).
- Inline SVG diagrams coloured with theme tokens, so every figure works in light and dark.
- Panel layouts for comparing: one view, two side by side, two stacked, or a large view over a strip or over a pair of
  small plots. Text slides can carry a figure instead.

Around the slides: a locked 16:9 stage that scales text, plots and 3D together, top navigation, page numbers, a slide
list, full screen, a talk timer and swipe on phones. The URL keeps your place. See [Controls](controls.md).

## Install and run

You need [uv](https://docs.astral.sh/uv/getting-started/installation/) (`brew install uv` on macOS) and, for the PDF
command, Google Chrome or Chromium. The project uses only Python's standard library and the vendored three.js, so the
first `uv run` just sets up Python and a `.venv`.

    uv run src/dev.py              # example talk at http://localhost:8000, live reload
    uv run src/dev.py templates    # every template, one slide each
    uv run src/dev.py 40           # src/content/40_*.py alone

Every save in `src/`, `css/`, `js/`, `img/`, `audio/` or `templates/` rebuilds and reloads the page on the same slide.
A build error shows as a red banner in the page.

## Start a new talk

1. Copy this folder (or use it as a GitHub template).
2. Edit `src/deck.py`: title, speaker, affiliations, logos (put logo files in `img/`), stage shape.
3. Keep `src/content/00_intro.py` and `90_close.py` as your first and last slides. Move the example talk's other files
   out of `src/content/`, `js/extra/` and `css/extra/`, and keep them somewhere to borrow from.
4. Add slides from templates, one idea per slide.

## Add a slide from a template

    uv run src/new.py                          # list the templates
    uv run src/new.py slider learning-rate     # copy one, with your slide id
    uv run src/new.py twin compare-sorts 42    # and choose its place in the running order

`new.py` copies the template's `slide.py` to `src/content/<prefix>_<id>.py`, its `scene.js` to `js/extra/` and its
`style.css` (if any) to `css/extra/`. It puts your id everywhere the template's id was, so the slide, its scene code
and its styles stay matched. Content files are read in file-name order; without a prefix the new slide goes after the
last one, before `90_close.py`. Nothing is overwritten. All templates are in [Templates](templates.md).

## Write the slide

- Words go in the content file, written with the helpers in `src/api.py` (its docstring is the reference): `title`,
  `divider`, `text(..., fig=svg)`, `scene(...)` with one `step(...)`, plus `ul`, `code`, `pseudo`, `stack`, `keys`.
  Use a heading that states the point and at most three short bullets.
- The panel layout is `panel=PANEL_1`, `PANEL_TWIN`, `PANEL_STACK`, `PANEL_MAIN_STRIP`, `PANEL_MAIN_PAIR`, or
  `panel(...)` for any other arrangement. `panel(..., before=, media=, after=)` adds a transcript or hidden data above
  the views, a sound clip or photo for the scene (`audio(src)`, `image(src)`), and a credit line (`note(text)`).
  `data(value)` hands numbers computed in Python to the scene, which reads them with `sceneData(root)`.
- The scene in `js/extra/<prefix>_<id>.js` calls `demo('<id>', ({ views, controls, readouts }) => {...})` and is
  built from `js/core.js` (`view2D`, `plot`, `view3D`, `slider`, `segmented`, `checkbox`, `button`, `stat`, `player`,
  theme colours).
- Styles, if the slide needs any, go in `css/extra/`, scoped to `#<id>`, sized in `rem` and coloured with tokens.

[CLAUDE.md](../CLAUDE.md) holds the full rules (scaling, PDF-safe drawing, content budget) and is what an agent reads
first.

## Present and share

    uv run src/build.py --single   # dist/talk.html, one self-contained file (name from SLUG in src/deck.py)
    uv run src/pdf.py              # dist/talk.pdf, one 16:9 page per slide

The single file has CSS, images, audio, three.js and every scene inlined. Double-click to open it: no server, and it
works offline (web fonts fall back to system fonts).

The PDF is vector: text stays selectable, SVG diagrams stay sharp and 2D plots are redrawn as SVG. 3D views are
embedded as images. **Export to PDF** in the ☰ menu (`P`) does the same from the browser's print dialog.

## Project layout

| Path | What it is |
|---|---|
| `src/deck.py` | Talk title, speaker, logos, stage shape, navigation settings: edit first |
| `src/content/*.py` | The slides, read in file-name order (the example talk until you replace it) |
| `src/api.py` | Slide helpers and panel layouts; its docstring is the reference |
| `src/build.py`, `bundle.py`, `dev.py`, `pdf.py`, `new.py` | Build, single-file packer, live-reload server, PDF, new slide from a template |
| `js/core.js` | Scene library: views, plots, controls, player, theme colours, sample meshes |
| `js/deck.js` | Navigation, keys, swipe, menu, theme, PDF export |
| `js/blocks.js`, `css/blocks.css` | Scripts and styles of the `pseudo`, `keys` and `stack` helpers |
| `js/extra/*.js`, `css/extra/*.css` | One scene and one stylesheet per slide, loaded automatically |
| `css/tokens.css`, `css/slides.css` | Colours and fonts (dark values, light overrides), slide layout |
| `templates/` | The templates and the gallery order |
| `img/`, `audio/` | Media, each with a `NOTICE.md` for sources and licences |
| `vendor/` | three.js r170 |

Do not edit `index.html`, `js/scenes.js`, `preview-*.html` or `dist/`: the build writes them.
