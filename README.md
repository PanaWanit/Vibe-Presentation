# vibe-presentation

A simple presentation website that does what normal slides can't: code that runs line by line, 3D the audience
can turn, signals you can filter and hear, models you can push around, images you can poke, and words and speech. Slides are generated from Python
content files, with live Three.js / canvas scenes.
Light and dark themes, locked 16:9 stage that scales to any screen, step-by-step reveals, section navigation along
the top, page numbers, slide list, full screen, vector PDF export, talk timer.

| Title slide | Code: step through code, the lit line drives the scene |
|---|---|
| ![Title slide](docs/start.png) | ![A for loop stepping through an array with a running total](docs/code-walk.png) |
| **Code: N-Queens backtracking traced line by line** | **Signal: real voice as waveform + spectrogram, pick the FFT window** |
| ![N-Queens board with call stack beside the listing](docs/code-queens.png) | ![Waveform and spectrogram with playhead](docs/sig-audio.png) |
| **Signal: Fourier epicycles redraw a shape from N vectors** | **Vision: drag a predicted box, live IoU** |
| ![Star outline drawn by rotating vectors](docs/sig-fourier.png) | ![Annotated boxes on a portrait with a draggable prediction](docs/cv-boxes.png) |
| **Vision: k-means segmentation of a photo** | **ML: SVM with a kernel you can swap** |
| ![Photo with cluster overlay and label mask](docs/cv-segment.png) | ![RBF decision boundary on circles data](docs/ml-kernel.png) |
| **NLP: LSTM predicts the next word and reads it back** | **Speech: word timestamps light up as the voice plays** |
| ![Next-word loop: text, model, odds, pick fed back](docs/ai-lstm.png) | ![Transcript over a spectrogram with word and phoneme tiers](docs/ai-asr.png) |
| **3D: Gaussian splats with a mock training curve** | **3D: toy radiance field rendered ray by ray** |
| ![Knot made of soft splats beside a loss curve](docs/3d-splats.png) | ![Camera rays through blobs and the rendered image](docs/3d-nerf.png) |

Image: NASA portrait of Eileen Collins (public domain). Voice: LibriVox recording (public domain). See `img/NOTICE.md` and `audio/NOTICE.md`.

## Controls

| Key | Action |
|---|---|
| `→` `↓` `Space` `PageDown` | Next step, then next slide |
| `←` `↑` `Shift`+`Space` `PageUp` | Previous step, then previous slide |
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
the current slide and step (`#slide-id/2`), so a reload or a shared link opens at the same place.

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

One 16:9 page per slide step. The PDF is vector, not screenshots: text stays selectable and searchable, SVG diagrams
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
