from api import *

# Part 8, first topic: how the voice is made, and the source-filter (LTI) model of it.
# Three scene slides that share one toy synthesiser, js/extra/75_voice.js: the organs and the block each becomes,
# then s[n] = e[n] * h[n] in time with the LTI block chain, then S(f) = E(f) H(f) in frequency. Every slide has a Listen button.
# Same split on all three: source = glottal flow (folds), filter = tract, radiation = lips.
subsection('Voice')

scene('sp-voice-anatomy', '8.1', 'Lungs push, folds chop, the tract shapes',
      'Lungs: steady air pressure, no sound yet',
      'Folds chop the air: <b>a buzz</b>; held apart: a hiss',
      'Tongue and lips reshape the tube: another vowel',
      panel=PANEL_1, nav='Voice')

scene('sp-voice-time', '8.2', 'Each fold closure rings the vocal tract',
      'Source → tract → lips: one <b>linear filter chain</b>',
      'Every pulse gets the same response; they add',
      'Tract shape is fixed only within a frame',
      panel=PANEL_1, nav='Source-filter')

scene('sp-voice-lti', '8.3', 'Pitch moves the comb, the vowel moves the envelope',
      'Convolved in time is <b>multiplied in frequency</b>',
      'F0 slider: the comb slides, the peaks stay',
      'Vowel: the peaks move, the comb stays',
      panel=PANEL_1, nav='Spectra')
