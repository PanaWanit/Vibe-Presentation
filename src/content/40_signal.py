from api import *

divider('p2', '2', 'Signal processing', 'Hear it, see it, change it',
        'Filters and convolution, live',
        'Fourier: a few circles draw a shape',
        'A real voice as waveform and spectrogram',
        where='Part 2: signal processing', nav='Signal')

# two plots stacked (time on top, frequency or output below), then controls and readouts
PANEL_STACK = '<div class="view"></div><div class="view"></div><div class="controls"></div><div class="readouts"></div>'

subsection('Filter')

# js/extra/40_filter.js: two tones in white noise, filtered in the frequency domain; SNR and noise removed are measured
scene('sig-filter', '2.1', 'Cut the highs, the noise goes',
      step('', ul('Two tones buried in noise', 'Slide the cutoff: <b>noise drops</b>', 'Band mode keeps one tone'), set={'Pass': 'Low', 'Cutoff': 14}),
      panel=PANEL_STACK)

subsection('Convolve')

# js/extra/40_conv.js: the flipped kernel slides over x; "Position" slider and Play, no key-press steps
scene('sig-conv', '2.2', 'Convolution is a sliding weighted sum',
      'Flip the kernel, slide it',
      'Multiply under the overlap',
      '<b>Add</b>: one output sample',
      panel=PANEL_STACK)

subsection('Fourier')

# js/extra/40_fourier.js: epicycles; the "Vectors" slider keeps the largest Fourier coefficients of a closed outline
scene('sig-fourier', '2.3', 'A few circles draw the shape',
      step('', ul('Each term is a <b>rotating vector</b>', 'Tip to tail, they trace the outline', 'Sharp corners need more vectors'), set={'Shape': 'Heart', 'Vectors': 12}),
      panel=PANEL_1)
