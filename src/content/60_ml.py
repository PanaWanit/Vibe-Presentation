from api import *

divider('p5', '5', 'Machine learning', 'Models you can push around',
        'Drag a point, the line follows',
        'Move a point, watch the margin',
        'Swap the kernel, bend the boundary',
        'Follow one number through a network',
        where='Part 5: machine learning', nav='ML')

subsection('Regression')

# least squares solved in the page on every change (js/extra/60_linreg.js); the orange squares are the error it minimises
scene('ml-linreg', '5.1', 'The best line has the least squared error',
      step('', ul('Drag a point: the <b>line</b> follows', 'Each orange square: one point’s error, squared', 'By hand: can you beat the best fit?')),
      panel=PANEL_1)

subsection('Margin')

# a linear SVM trained in the page on every change (js/extra/60_svm.js holds the solver and both SVM scenes)
scene('ml-margin', '5.2', 'The widest gap wins',
      'Click to add a point, drag to move one',
      'Only the <b>ringed points</b> hold the line',
      'Lower C: wider margin, more mistakes allowed',
      panel=PANEL_1)

subsection('Kernel')

scene('ml-kernel', '5.3', 'A kernel bends the boundary',
      step('', ul('No straight line splits <b>rings</b>', 'Swap the kernel: same solver, curved boundary', 'High gamma hugs every point'), set={'Data': 'circles', 'Kernel': 'RBF', 'Gamma': 0.6}),
      panel=PANEL_1)

subsection('Network')

# forward pass, one node per slider step: the captions below are shown one at a time by js/extra/60_network.js
CAPS = [  # (heading, words) per slider step: inputs, three hidden units, output
    ('Inputs', 'Two numbers go in.'),
    ('Hidden unit 1', 'Weigh, add the bias, <b>clip at zero</b>.'),
    ('Hidden unit 2', 'Same recipe, other weights.'),
    ('Hidden unit 3', 'Below zero? The unit outputs <b>zero</b>.'),
    ('Output', 'One more sum, <b>squashed</b> into 0..1.'),
]
caps = ''.join(f'<div class="ml-cap"{"" if i == 0 else " hidden"}><h3>{h}</h3><p>{w}</p></div>' for i, (h, w) in enumerate(CAPS))

scene('ml-network', '5.4', 'A network is sums and bends',
      step('', caps),
      panel=PANEL_1)
