from api import *

divider('p6', '6', 'Image and vision', 'Pixels you can poke',
        'Filters and what a network sees',
        'Boxes and segments around objects',
        'Noise to image: diffusion and flow',
        where='Part 6: image and vision', nav='Vision')

# the four scenes below share one photo and one file, js/extra/51_vision.js; the hidden <img> is how the scene
# gets its pixels (and how the single-file build inlines the photo)
PHOTO = image('img/astronaut.jpg', cls='cv-src')

subsection('Filter')

scene('cv-filter', '6.1', 'A filter is a small window, slid everywhere',
      step('', ul('Drag the <b>divider</b>: original left, filtered right', 'Right: the window slides, one output pixel per stop', 'Bigger kernel: stronger effect, more compute'), set={'Filter': 'Gaussian', 'Kernel size': 5}),
      panel=panel(('view', 'view'), before=PHOTO))

subsection('Features')

# one slide, no key-press steps: the "Stage" slider picks the caption (js/extra/51_vision.js shows the matching .cv-cap)
STAGES = [
    ('Start with brightness', 'One grey image in. Each tile is a <b>3 × 3 kernel</b>.'),
    ('Slide each kernel over it', 'A map lights up where <b>its pattern</b> is.'),
    ('Keep only the matches', '<b>ReLU</b> sets every negative response to zero.'),
    ('Shrink, keep the strongest', '<b>Max-pooling</b> halves the map, keeps the peaks.'),
]
caps = ''.join(f'<div class="cv-cap"{"" if i == 0 else " hidden"}><h3>{h}</h3><p>{w}</p></div>' for i, (h, w) in enumerate(STAGES))

scene('cv-features', '6.2', 'Each kernel sees one pattern',
      step('', caps),
      panel=panel(('view', 'view'), before=PHOTO))

subsection('Boxes')

scene('cv-boxes', '6.3', 'A detection is scored by overlap',
      step('', ul('Solid boxes: hand-drawn ground truth', 'Drag the dashed box: <b>IoU</b> = overlap ÷ union', 'At or above the threshold, it is a hit')),
      panel=panel('view', before=PHOTO))

subsection('Segments')

scene('cv-segment', '6.4', 'Segmentation labels every pixel',
      step('', ul('k-means sorts pixels into <b>K clusters</b>', 'Play the iterations until labels settle', 'Click a segment: its region gets a box')),
      panel=panel(('view', 'view'), before=PHOTO))
