# vibe-presentation

A simple presentation website that does what normal slides can't: 3D objects the audience can turn, plots that
react to a slider, and code that runs line by line as you step through it. Slides are generated from Python
content files, with live Three.js / canvas scenes.
Light and dark themes, locked 16:9 stage that scales to any screen, step-by-step reveals, section navigation along
the top, page numbers, slide list, full screen, vector PDF export, talk timer.

| Title slide | Diagram slide |
|---|---|
| ![Title slide](docs/start.png) | ![Slide with an SVG diagram](docs/pipeline.png) |
| **Live scene: 2D plot with a slider** | **Live scene: 3D mesh you can orbit** |
| ![Live scene with a quantization plot](docs/x-example-2.png) | ![Live scene with a 3D mesh](docs/orbit.png) |
| **Code walk: highlighted lines run in the scene; a slider picks the step, Play runs all** | **Zoom: click or drag the red box on a random pattern** |
| ![Code walk with step slider and play button](docs/code-walk.png) | ![Zoom scene: pattern on the left, enlarged box on the right](docs/zoom.png) |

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
A build error shows as a red banner in the page. `uv run src/dev.py 20` previews `content/20_*.py` alone.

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

See `CLAUDE.md` for the layout, the slide helpers and the content rules (few words per slide; use diagrams and scenes instead of text).

## License

MIT, see [LICENSE](LICENSE). Bundled third-party code: [three.js](https://threejs.org/) r170 in `vendor/`
(MIT, see [vendor/LICENSE](vendor/LICENSE)). Fonts (Boska from Fontshare, Geist from Google Fonts) are loaded
from their CDNs at view time and are not part of this repository.
