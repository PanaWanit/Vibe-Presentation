# Example talk

The deck in `src/content/` is an example talk in eight parts: algorithms, 3D, signals, optimisation, machine learning,
vision, language and speech. It is built from the same [templates](templates.md) and helpers you get. Borrow its
scenes, then replace it with your own talk ([how](guide.md#start-a-new-talk)).

[Open it live](https://panawanit.github.io/Vibe-Presentation/) to drag and play with each one.

![Title slide](start.png)

## Algorithms

| Step through code: the lit line drives the scene | N-Queens backtracking with its call stack |
|---|---|
| ![A for loop stepping through an array with a running total](code-walk.png) | ![N-Queens board with the call stack beside the listing](code-queens.png) |

## 3D

| Three edge tests decide each pixel | Ray tracing with shadow rays and mirror bounces |
|---|---|
| ![A triangle rasterised on a pixel grid with the edge-function sums for one pixel](3d-pipe-raster.png) | ![Rays from one pixel in a 3D box beside the ray-traced image](3d-ray-trace.png) |
| **Ray tracing and path tracing, side by side** | **A toy radiance field rendered ray by ray** |
| ![The same room ray traced with hard shadows and path traced with soft shadows](3d-compare.png) | ![Camera rays through blobs, the rendered image and density along one ray](3d-nerf.png) |

## Signals

| Fourier epicycles redraw a shape from N vectors | A real voice as waveform and spectrogram; pick the FFT window |
|---|---|
| ![Heart outline drawn by rotating vectors](sig-fourier.png) | ![Waveform and spectrogram with playhead](sig-audio.png) |

## Optimisation

| Plain GD, momentum and Adam race down a valley | Newton fits a bowl and jumps to its bottom |
|---|---|
| ![Three descent paths on the Rosenbrock valley contour map](opt-race.png) | ![Fitted parabola in 1D and Newton steps on a 2D contour map](opt-newton.png) |
| **Simplex walks to the best corner of a linear program** | |
| ![Feasible polygon, cost direction and the optimal corner](opt-lp.png) | |

## Machine learning and vision

| An SVM with a kernel you can swap | Diffusion and flow matching turn noise into data |
|---|---|
| ![RBF decision boundary on circles data](ml-kernel.png) | ![Samples moving from noise onto a spiral under two samplers](cv-diff-many.png) |

## Language

| king − man + woman lands on queen | Self-attention as five matrix products |
|---|---|
| ![Word-vector offsets and the nearest words by cosine](nlp-embed-analogy.png) | ![Q, K transpose and the score matrix for a five-word sentence](nlp-attn-matrix.png) |
| **What a KV cache saves, and what it costs** | |
| ![Work with and without a cache on log-log axes, and cache memory by context length](nlp-kv-cost.png) | |

## Speech

| Source × filter: pitch moves the comb, the vowel the envelope | Word and phoneme timestamps light up as the voice plays |
|---|---|
| ![Glottal harmonics, vocal-tract response and the resulting speech spectrum](sp-voice-lti.png) | ![Transcript over a spectrogram with word and phoneme tiers](ai-asr.png) |
| **Residual vector quantisation, the core of neural codecs** | |
| ![Residual VQ stages walking toward a point, with the stage codebook zoomed in](sp-rvq-stages.png) | |

Image: NASA portrait of Eileen Collins (public domain). Voice: LibriVox recording (public domain). See
[img/NOTICE.md](../img/NOTICE.md) and [audio/NOTICE.md](../audio/NOTICE.md).
