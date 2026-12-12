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
      step('Two tones, buried', 'The tones are two bars. Noise is <b>everywhere</b>.',
           controls=['Cutoff', 'New noise'], set={'Pass': 'Low', 'Cutoff': 14}),
      step('Pick a band', 'A band at 9 keeps <b>one tone</b> only.',
           set={'Pass': 'Band', 'Cutoff': 9}),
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
      step('One vector, one circle', 'Each Fourier term is a <b>rotating vector</b>.',
           controls=['Vectors', 'Play'], set={'Shape': 'Heart', 'Vectors': 1}),
      step('Add vectors', 'Tip to tail, the pen finds the outline.',
           controls=['Vectors', 'Play'], set={'Shape': 'Heart', 'Vectors': 12}),
      step('Keep only the big ones', 'Sharp corners need <b>more</b> vectors.',
           set={'Shape': 'Star', 'Vectors': 20}),
      panel=PANEL_1)
