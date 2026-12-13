# vibe-presentation

A simple presentation website that does what normal slides can't: code that runs line by line, 3D the audience
can turn, signals you can filter and hear, optimizers you can race, models you can push around, images you can poke, and words and speech. Slides are generated from Python
content files, with live Three.js / canvas scenes.
Light and dark themes, locked 16:9 stage that scales to any screen, section navigation along
the top, page numbers, slide list, full screen, vector PDF export, talk timer.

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

## This is not a slide generator

There is no "type a topic, get a deck" button here. This repository gives you a stage, a set of building blocks
(diagrams, plots, sliders, 2D and 3D scenes, code that steps line by line) and rules for keeping slides clean.
The slides themselves are yours to make.

It is made for working with an AI coding agent, but please don't stop at the first draft the agent hands you. Take your time with each slide:

- **Start from the idea, not the text.** Ask what the audience should see: a shape, a flow, a before and after,
  a number changing as you drag something. Then build that picture.
- **Make it something you can play with.** A slider the audience watches you move often explains more than a
  paragraph does. Keep to one idea per slide.
- **Keep reworking it.** Change the layout, cut words, try another view, and rehearse it out loud.
  A good slide usually takes several rounds before it reads well at a glance.
- **Check every number and every claim.** An agent can draw a confident plot of something wrong. You are the one
  standing in front of the room.

The agent saves you from writing canvas and Three.js code by hand. What to show, how to explain it, and whether a
slide actually makes the idea easier to understand is still your call, so be creative with it.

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

Along the top of every slide except title slides runs the **section navigation**: every section on the left, and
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

### Export to PDF

Choose **Export to PDF** in the ☰ menu (or press `P`), then choose **Save as PDF** in the print dialog. Or, without a browser window:

    uv run src/pdf.py              # -> dist/talk.pdf (needs Google Chrome or Chromium)

One 16:9 page per slide. The PDF is vector, not screenshots: text stays selectable and searchable, SVG diagrams
stay sharp, and 2D plots are redrawn as SVG. 3D (WebGL) views are the one exception and are embedded as images.

## Develop (live preview)

    uv run src/dev.py             # http://localhost:8000, opens the browser

Every save in `src/`, `css/`, `js/`, `img/` or `audio/` rebuilds the deck and reloads the page on the same slide.
A build error shows as a red banner in the page. `uv run src/dev.py 40` previews `content/40_*.py` alone.

## Build one file to present or share

    uv run src/build.py --single  # -> dist/talk.html (name from SLUG in src/deck.py)

One self-contained HTML file (CSS, images, three.js and all scenes inlined). Double-click to open; no server,
works offline (web fonts fall back to system fonts without internet).

Needs [uv](https://docs.astral.sh/uv/getting-started/installation/) (`brew install uv` on macOS). No Python packages: only the standard library, so the first
`uv run` just sets up Python 3.13 and a `.venv` for you.

## Start a new talk

1. Copy this folder (or use it as a GitHub template).
2. Edit `src/deck.py`: title, speaker, affiliations, logos (put logo files in `img/`).
3. Replace `src/content/*.py` (slide text) and `js/extra/*.js` (live scenes).
4. Rebuild.

`archive/` holds slides taken out of the deck but kept as templates (not built); each folder says how to restore it.

See `CLAUDE.md` for the layout, the slide helpers and the content rules (few words per slide; use diagrams and scenes instead of text).

## License

MIT, see [LICENSE](LICENSE). Bundled third-party code: [three.js](https://threejs.org/) r170 in `vendor/`
(MIT, see [vendor/LICENSE](vendor/LICENSE)). Fonts (Boska from Fontshare, Geist from Google Fonts) are loaded
from their CDNs at view time and are not part of this repository.
