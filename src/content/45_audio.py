from api import *

# Part 4 continues (the divider is in 40_signal.py). One slide: a real voice as waveform and spectrogram, with a player.
# The scene is js/extra/45_audio.js; the clip is inlined by the single-file build because it is named in the panel markup.
subsection('Audio')

AUDIO_PANEL = ('<div class="view view--short"></div><div class="view"></div>'
               '<audio src="audio/voice.mp3" preload="auto" hidden></audio>'
               '<div class="controls"></div><div class="readouts"></div>'
               '<p class="audio__credit">Voice: LibriVox, public domain</p>')

scene('sig-audio', '2.4', 'Sharp in time or in frequency, not both',
      step('A voice, two pictures',
           ul('Top: pressure over time', 'Bottom: <b>energy per frequency</b>', 'Press Play; drag to seek'),
           controls=['Play'], readouts=[], set={'FFT size': '1024'}),
      step('Short window: sharp in time', ul('Syllables start on a crisp edge', 'Pitch lines <b>smear</b> vertically'),
           controls=['Play', 'FFT size'], set={'FFT size': '256'}),
      step('Long window: sharp in frequency', ul('Harmonics split into <b>thin lines</b>', 'Onsets blur sideways'),
           set={'FFT size': '2048'}),
      panel=AUDIO_PANEL, nav='Audio')
