# Vibe Presentation

Everyone makes slides with AI now. This project is for doing it with more care. You and a coding agent build slides
about maths and computer science that do things normal slides can't: code that runs line by line, 3D the audience can
turn, signals you can filter and hear, algorithms you can scrub through, models you can push around.

Slides are short Python files, and live scenes are plain JavaScript (canvas and Three.js). The output is one web page
with light and dark themes, a locked 16:9 stage that scales to any screen, and vector PDF export. It ships with a
template for each slide kind and layout, and a full example talk built from them.

## This is not a slide generator

There is no "type a topic, get a deck" button here. You get a stage, building blocks (diagrams, plots, sliders, 2D
and 3D scenes, code that steps line by line) and rules that keep slides clean. You make the slides.

It is made for working with an AI coding agent, but don't stop at the first draft the agent hands you. Take your time
with each slide:

- Start from what the audience should see: a shape, a flow, a before and after, a number changing as you drag
  something. Build that picture first and add words after.
- Give them something to play with. A slider the audience watches you move often explains more than a paragraph
  does. Keep to one idea per slide.
- Keep reworking it. Change the layout, cut words, try another view, and rehearse out loud. A slide usually takes
  several rounds before it reads well at a glance.
- Check every number and every claim. An agent can draw a confident plot of something wrong, and you are the one
  standing in front of the room.

The agent writes the canvas and Three.js code so you don't have to. You still decide what to show, how to explain
it, and whether the slide makes the idea easier to understand.

## Outline

- [This is not a slide generator](#this-is-not-a-slide-generator)
- [What it can do](#what-it-can-do)
- [Example talk](#example-talk)
- [How to use](#how-to-use)
  - [Install and run](#install-and-run)
  - [Start a new talk](#start-a-new-talk)
  - [Add a slide from a template](#add-a-slide-from-a-template)
  - [Write the slide](#write-the-slide)
  - [Present and share](#present-and-share)
- [Templates](#templates)
- [Controls](#controls)
- [Project layout](#project-layout)
- [License](#license)

## What it can do

A slide puts a few words on the left and a live panel on the right. The panel can hold 2D canvas plots, Three.js 3D
views, sliders, switches and buttons, with readout tiles that show numbers computed from what is on screen.

- A Play / Step / Reset player with a scrub slider walks through an algorithm, an optimiser or a simulation.
  Scrubbing back and forth always shows a complete state.
- Code listings light the line the scene is on. Pseudocode boxes take LaTeX maths, typeset as MathML, so it stays
  selectable and copies back as LaTeX.
- Diagrams are inline SVG coloured with theme tokens, so every figure works in light and dark.
- Panels come in several layouts for comparing: one view, two side by side, two stacked, or a large view over a strip
  or over a pair of small plots. Text slides can carry a figure instead.
- The locked 16:9 stage scales text, plots and 3D together. Around it: top navigation with sections and subsections,
  page numbers, a slide list, full screen, a talk timer and swipe on phones. The URL keeps your place.
- While you write, a dev server rebuilds and reloads on every save. To present, build one self-contained HTML file
  that runs offline, or a vector PDF where text stays selectable and plots are redrawn as SVG.
- It needs only Python's standard library and the vendored three.js: no npm, no bundler. `uv` sets up Python for you.

## Example talk

The deck in `src/content/` is an example talk in eight parts: algorithms, 3D, signals, optimisation, machine
learning, vision, language and speech. It uses the same templates and helpers you get. Read it for ideas, borrow its
scenes, then replace it with your own talk. A few of its slides:

| Title slide | Algorithm: step through code, the lit line drives the scene |
|---|---|
| ![Title slide](docs/start.png) | ![A for loop stepping through an array with a running total](docs/code-walk.png) |
| **Algorithm: N-Queens backtracking with its call stack** | **3D: three edge tests decide each pixel** |
| ![N-Queens board with the call stack beside the listing](docs/code-queens.png) | ![A triangle rasterised on a pixel grid with the edge-function sums for one pixel](docs/3d-pipe-raster.png) |
| **3D: ray tracing with shadow rays and mirror bounces** | **3D: ray tracing vs path tracing, side by side** |
| ![Rays from one pixel in a 3D box beside the ray-traced image](docs/3d-ray-trace.png) | ![The same room ray traced with hard shadows and path traced with soft shadows](docs/3d-compare.png) |
| **3D: toy radiance field rendered ray by ray** | **Signal: Fourier epicycles redraw a shape from N vectors** |
| ![Camera rays through blobs, the rendered image and density along one ray](docs/3d-nerf.png) | ![Heart outline drawn by rotating vectors](docs/sig-fourier.png) |
| **Signal: real voice as waveform + spectrogram, pick the FFT window** | **Optimization: plain GD, momentum and Adam race down a valley** |
| ![Waveform and spectrogram with playhead](docs/sig-audio.png) | ![Three descent paths on the Rosenbrock valley contour map](docs/opt-race.png) |
| **Optimization: Newton fits a bowl and jumps to its bottom** | **Optimization: simplex walks to the best corner of a linear program** |
| ![Fitted parabola in 1D and Newton steps on a 2D contour map](docs/opt-newton.png) | ![Feasible polygon, cost direction and the optimal corner](docs/opt-lp.png) |
| **Machine learning: SVM with a kernel you can swap** | **Vision: diffusion and flow matching turn noise into data** |
| ![RBF decision boundary on circles data](docs/ml-kernel.png) | ![Samples moving from noise onto a spiral under two samplers](docs/cv-diff-many.png) |
| **NLP: king − man + woman lands on queen** | **NLP: self-attention as five matrix products** |
| ![Word-vector offsets and the nearest words by cosine](docs/nlp-embed-analogy.png) | ![Q, K transpose and the score matrix for a five-word sentence](docs/nlp-attn-matrix.png) |
| **NLP: what a KV cache saves, and what it costs** | **Speech: source × filter, pitch moves the comb, the vowel the envelope** |
| ![Work with and without a cache on log-log axes, and cache memory by context length](docs/nlp-kv-cost.png) | ![Glottal harmonics, vocal-tract response and the resulting speech spectrum](docs/sp-voice-lti.png) |
| **Speech: word and phoneme timestamps light up as the voice plays** | **Speech: residual vector quantisation, the core of neural codecs** |
| ![Transcript over a spectrogram with word and phoneme tiers](docs/ai-asr.png) | ![Residual VQ stages walking toward a point, with the stage codebook zoomed in](docs/sp-rvq-stages.png) |

Image: NASA portrait of Eileen Collins (public domain). Voice: LibriVox recording (public domain). See `img/NOTICE.md` and `audio/NOTICE.md`.

## How to use

### Install and run

Needs [uv](https://docs.astral.sh/uv/getting-started/installation/) (`brew install uv` on macOS) and, for the PDF
command, Google Chrome or Chromium. No Python packages: only the standard library, so the first `uv run` just sets up
Python and a `.venv`.

    uv run src/dev.py              # example talk at http://localhost:8000, live reload
    uv run src/dev.py templates    # every template, one slide each

Every save in `src/`, `css/`, `js/`, `img/`, `audio/` or `templates/` rebuilds and reloads the page on the same slide.
A build error shows as a red banner in the page. `uv run src/dev.py 40` previews `src/content/40_*.py` alone.

### Start a new talk

1. Copy this folder (or use it as a GitHub template).
2. Edit `src/deck.py`: title, speaker, affiliations, logos (put logo files in `img/`), stage shape.
3. Keep `src/content/00_intro.py` and `90_close.py` as your first and last slides, and move the example talk's other
   files out of `src/content/`, `js/extra/` and `css/extra/` (keep them somewhere to borrow from).
4. Add slides from templates (below), one idea per slide.

### Add a slide from a template

    uv run src/new.py                          # list the templates
    uv run src/new.py slider learning-rate     # copy one, with your slide id
    uv run src/new.py twin compare-sorts 42    # and choose its place in the running order

`new.py` copies the template's `slide.py` to `src/content/<prefix>_<id>.py`, its `scene.js` to `js/extra/` and its
`style.css` (if any) to `css/extra/`, and puts your id everywhere the template's id was, so the slide, its scene code
and its styles stay matched. Content files are read in file-name order; without a prefix the new slide goes after the
last one, before `90_close.py`. Nothing is overwritten.

### Write the slide

- Words go in the content file, written with the helpers in `src/api.py` (its docstring is the reference): `title`,
  `divider`, `text(..., fig=svg)`, `scene(...)` with one `step(...)`, plus `ul`, `code`, `pseudo`, `stack`, `keys`.
  Keep to a heading that states the point and at most three short bullets.
- The panel layout is `panel=PANEL_1`, `PANEL_TWIN`, `PANEL_STACK`, `PANEL_MAIN_STRIP`, `PANEL_MAIN_PAIR`, or
  `panel(...)` for any other arrangement.
- The scene in `js/extra/<prefix>_<id>.js` calls `demo('<id>', ({ views, controls, readouts }) => {...})` and builds
  it from `js/core.js` (`view2D`, `plot`, `view3D`, `slider`, `segmented`, `checkbox`, `button`, `stat`, `player`,
  theme colours).
- Styles, if the slide needs any, go in `css/extra/`, scoped to `#<id>`, sized in `rem` and coloured with tokens.

`CLAUDE.md` holds the full rules (scaling, PDF-safe drawing, content budget) and is what an AI agent reads first.

### Present and share

    uv run src/build.py --single   # -> dist/talk.html, one self-contained file (name from SLUG in src/deck.py)
    uv run src/pdf.py              # -> dist/talk.pdf, one 16:9 page per slide

The single file has CSS, images, audio, three.js and every scene inlined: double-click to open, no server, works
offline (web fonts fall back to system fonts). The PDF is vector: text stays selectable, SVG diagrams stay sharp and
2D plots are redrawn as SVG; 3D views are embedded as images. **Export to PDF** in the ☰ menu (`P`) does the same
from the browser's print dialog.

## Templates

One folder per template in `templates/`: `slide.py` (the slide), `scene.js` (its scene, if it has one) and sometimes
`style.css`. See them all with `uv run src/dev.py templates`; the order is set in `templates/gallery.py`.

| Slide kinds | |
|---|---|
| `3d` | A mesh the audience can turn: `view3D`, shape choice, detail slider, wireframe switch |
| `slider` | A parameter drives the picture: a plotted curve that follows sliders, with computed readouts |
| `signal` | Time on top, frequency below: a noisy signal, its spectrum and a low-pass cutoff |
| `pointer` | Drag points and the model follows: a least-squares line through draggable points |
| `zoom` | Click or drag on one view, the other enlarges the picked region |
| `player` | An algorithm that unfolds frame by frame, with Play / Step / Reset and a scrub slider |
| `code-step` | A code listing whose lit line drives the scene |
| `pseudocode` | Algorithms as pseudocode boxes with real maths |

| Layouts | |
|---|---|
| `text` | A heading and a few words (prefer a figure) |
| `figure` | Words left, an inline SVG diagram right (`fig_wide=True` for more room) |
| `twin` | `PANEL_TWIN`: the same thing under two settings, side by side |
| `stack` | `PANEL_STACK`: two views that share an x axis |
| `main-strip` | `PANEL_MAIN_STRIP`: a picture over a plot of its numbers |
| `main-pair` | `PANEL_MAIN_PAIR`: a picture over two small plots |
| `divider` | A section opener: big number, heading, a few bullets |

## Controls

| Key | Action |
|---|---|
| `→` `↓` `Space` `PageDown` | Next slide |
| `←` `↑` `Shift`+`Space` `PageUp` | Previous slide |
| Swipe left / right (touch) | Next / previous, same as `→` / `←` (not on sliders or scene views) |
| `Home` / `End` | First / last slide |
| `M` | Open or close the slide list (`Esc` also closes it) |
| `F` | Toggle full screen |
| `A` | Lock or unlock the aspect ratio |
| `H` | Pin the bottom bar, or let it auto-hide |
| `P` | Export to PDF |
| `T` | Switch light / dark theme |

In the bottom bar: the **☰ menu** holds every command above (slide list, export to PDF, full screen, aspect lock,
auto-hide bar, dark theme) with its key and a check mark on the ones that are on; choices are remembered in this browser.
The clock shows time since the first move (click it to restart), and **Back** / **Next** step through. Each slide after
the first shows its page number bottom right.

Along the top of every slide except title slides runs the section navigation: every section on the left, and
the subsections of the current section on the right (they change with the section). Each tab has a line above it:
orange for where you are, dark for sections already covered, light for the rest. Click any tab to jump there.
In the content files, each `divider(...)` or `section(...)` starts a section and each `subsection('Name')` a
subsection; a section without `subsection()` calls gets one tab per slide (named by `nav=` or the slide title).
`TOP_NAV = False` in `src/deck.py` removes the band and its top margin.
Arrow keys go to a slider while you drag it; release and they control the deck again. The URL hash keeps
the current slide (`#slide-id`), so a reload or a shared link opens at the same place.

### Auto-hide bar

Pinned by default (`BAR_AUTOHIDE` in `src/deck.py`). In auto-hide mode the slides use the whole window, a thin progress
line stays on the bottom edge, and the bar slides up when the pointer reaches the bottom edge (or a bar control has
keyboard focus). On touch screens the bar always stays pinned.

### Locked aspect ratio

On by default (`LOCK_ASPECT` and `ASPECT` in `src/deck.py`, 16:9). The deck is drawn as a fixed-shape stage, centred
and letterboxed, and text, images, plots and 3D views all scale with it, so a slide looks the same on a laptop, an
external monitor or a projector. Unlocked, the slides fill the whole window and switch to a stacked layout on narrow screens.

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
| `js/extra/*.js`, `css/extra/*.css` | One scene / one stylesheet per slide, loaded automatically |
| `css/tokens.css`, `css/slides.css` | Colours and fonts (dark values, light overrides), slide layout |
| `templates/` | The templates and the gallery order |
| `img/`, `audio/` | Media, each with a `NOTICE.md` for sources and licences |
| `vendor/` | three.js r170 |

Do not edit `index.html`, `js/scenes.js`, `preview-*.html` or `dist/`: the build writes them.

Image: NASA portrait of Eileen Collins (public domain). Voice: LibriVox recording (public domain). See `img/NOTICE.md` and `audio/NOTICE.md`.

## License

MIT, see [LICENSE](LICENSE). Bundled third-party code: [three.js](https://threejs.org/) r170 in `vendor/`
(MIT, see [vendor/LICENSE](vendor/LICENSE)). Fonts (Boska from Fontshare, Geist from Google Fonts) are loaded
from their CDNs at view time and are not part of this repository.
