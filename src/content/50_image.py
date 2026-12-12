from api import *

divider('p3', '3', 'Image and vision', 'Pixels you can poke',
        'Zoom into the detail',
        'Filters and what a network sees',
        'Boxes and segments around objects',
        where='Part 3: image and vision', nav='Vision')

subsection('Zoom')

# zoom-in pattern: random colours on the left with a red box, the box enlarged on the right (js/extra/50_zoom.js)
scene('zoom', '3.1', 'Zoom into the detail',
      step('', ul('Random pattern, <b>red box</b> enlarged on the right', 'Click or drag on the left to move it', 'Smaller box, bigger zoom'), set={'Box size': 5}),
      panel=PANEL_2)

# the four scenes below share one photo and one file, js/extra/51_vision.js; the hidden <img> is how the scene
# gets its pixels (and how the single-file build inlines the photo)
PHOTO = '<img class="cv-src" src="img/astronaut.jpg" alt="" hidden>'

subsection('Filter')

scene('cv-filter', '3.2', 'A filter is a small window, slid everywhere',
      step('', ul('Drag the <b>divider</b>: original left, filtered right', 'Blur, denoise, sharpen or find edges', 'Bigger kernel: stronger effect, more compute'), set={'Filter': 'Gaussian', 'Kernel size': 5}),
      panel=PHOTO + PANEL_1)

subsection('Features')

# one slide, no key-press steps: the "Stage" slider picks the caption (js/extra/51_vision.js shows the matching .cv-cap)
STAGES = [
    ('Start with brightness', 'One grey image in. Each tile is a <b>3 × 3 kernel</b>.'),
    ('Slide each kernel over it', 'A map lights up where <b>its pattern</b> is.'),
    ('Keep only the matches', '<b>ReLU</b> sets every negative response to zero.'),
    ('Shrink, keep the strongest', '<b>Max-pooling</b> halves the map, keeps the peaks.'),
]
caps = ''.join(f'<div class="cv-cap"{"" if i == 0 else " hidden"}><h3>{h}</h3><p>{w}</p></div>' for i, (h, w) in enumerate(STAGES))

scene('cv-features', '3.3', 'Each kernel sees one pattern',
      step('', caps),
      panel=PHOTO + PANEL_2)

subsection('Boxes')

scene('cv-boxes', '3.4', 'A detection is scored by overlap',
      step('', ul('Solid boxes: hand-drawn ground truth', 'Drag the dashed box: <b>IoU</b> = overlap ÷ union', 'At or above the threshold, it is a hit')),
      panel=PHOTO + PANEL_1)

subsection('Segments')

scene('cv-segment', '3.5', 'Segmentation labels every pixel',
      step('', ul('k-means sorts pixels into <b>K clusters</b>', 'Play the iterations until labels settle', 'Click a segment: its region gets a box')),
      panel=PHOTO + PANEL_2)
