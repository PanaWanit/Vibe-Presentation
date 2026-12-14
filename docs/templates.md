# Templates

Each folder in `templates/` is one ready-to-copy slide: `slide.py` (the slide), `scene.js` (its scene, if it has one)
and sometimes `style.css`. Copy one into your talk with `new.py` ([details](guide.md#add-a-slide-from-a-template)):

    uv run src/new.py                          # list the templates
    uv run src/new.py slider learning-rate     # copy one, with your slide id

`uv run src/dev.py templates` shows them all, in the order set in `templates/gallery.py`. The animated previews
below are recorded from the live templates with `uv run scripts/template_gifs.py`; the static ones are still PNGs.

## Slide kinds

| Template | Preview | What it shows |
|---|---|---|
| `3d` | <img src="templates/3d.gif" width="360" alt="A knot mesh in a 3D view with shape, detail and wireframe controls"> | A mesh the audience can turn: `view3D`, shape choice, detail slider, wireframe switch |
| `slider` | <img src="templates/slider.gif" width="360" alt="A bell curve whose height and width follow two sliders"> | A parameter drives the picture: a plotted curve that follows sliders, with computed readouts |
| `signal` | <img src="templates/signal.gif" width="360" alt="A noisy signal over its spectrum with a cutoff line"> | Time on top, frequency below: a noisy signal, its spectrum and a low-pass cutoff |
| `pointer` | <img src="templates/pointer.gif" width="360" alt="Draggable points with their least-squares line and residuals"> | Drag points and the model follows: a least-squares line through draggable points |
| `zoom` | <img src="templates/zoom.gif" width="360" alt="A random colour grid with a red box, enlarged on the right"> | Click or drag on one view, the other enlarges the picked region |
| `player` | <img src="templates/player.gif" width="360" alt="Bubble sort bars mid-run with a frame slider"> | An algorithm that unfolds frame by frame, with Play / Step / Reset and a scrub slider |
| `code-step` | <img src="templates/code-step.gif" width="360" alt="A lit line of a summing loop beside the array and running total"> | A code listing whose lit line drives the scene |
| `pseudocode` | <img src="templates/pseudocode.png" width="360" alt="Euclid's algorithm and power iteration as pseudocode"> | Algorithms as pseudocode boxes with real maths |
| `audio` | <img src="templates/audio.gif" width="360" alt="A voice waveform over its loudness, with a Play button"> | A sound clip with its waveform, a playhead and click-to-seek |
| `synced-text` | <img src="templates/synced-text.gif" width="360" alt="A transcript with the current word lit over word bars on a time axis"> | A transcript whose words light up as they are spoken |
| `image` | <img src="templates/image.gif" width="360" alt="A photo and its edge-filtered version with the kernel weights"> | A photo in, pixels out: a 3x3 kernel applied to an image |
| `data` | <img src="templates/data.gif" width="360" alt="Collatz stopping times as a scatter, with one trajectory below"> | Numbers computed in Python at build time, drawn by the scene |
| `3d-twin` | <img src="templates/3d-twin.gif" width="360" alt="A bowl surface in 3D beside its contour map with a shared point"> | The same function as a 3D surface and as a flat map, side by side |

## Layouts

| Template | Preview | What it shows |
|---|---|---|
| `title` | <img src="templates/title.png" width="360" alt="Title slide with a one-line lead and the speaker"> | The first slide, with speaker, affiliations and logos from `src/deck.py` |
| `text` | <img src="templates/text.png" width="360" alt="A heading with three short bullets"> | A heading and a few words (prefer a figure) |
| `figure` | <img src="templates/figure.png" width="360" alt="Three boxes joined by arrows beside the words"> | Words left, an inline SVG diagram right (`fig_wide=True` for more room) |
| `twin` | <img src="templates/twin.gif" width="360" alt="The same noisy signal smoothed with two window sizes"> | `PANEL_TWIN`: the same thing under two settings, side by side |
| `stack` | <img src="templates/stack.gif" width="360" alt="A curve with its tangent above its slope"> | `PANEL_STACK`: two views that share an x axis |
| `main-strip` | <img src="templates/main-strip.gif" width="360" alt="A random walk over a plot of its distance from the start"> | `PANEL_MAIN_STRIP`: a picture over a plot of its numbers |
| `main-pair` | <img src="templates/main-pair.gif" width="360" alt="A Lissajous curve over its x(t) and y(t) plots"> | `PANEL_MAIN_PAIR`: a picture over two small plots |
| `divider` | <img src="templates/divider.png" width="360" alt="Section opener with a big 1 and three bullets"> | A section opener: big number, heading, a few bullets |
