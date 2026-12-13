from api import *

# Part 3 continues (the divider is in 40_signal.py). One slide: a real voice as waveform and spectrogram, with a player.
# The scene is js/extra/45_audio.js; the clip is inlined by the single-file build because it is named in the panel markup.
subsection('Audio')

AUDIO_PANEL = panel('short', 'view', media=audio('audio/voice.mp3'),
                    after=note('Voice: LibriVox, public domain', cls='audio__credit'))

scene('sig-audio', '3.4', 'Sharp in time or in frequency, not both',
      step('', ul('Top: pressure over time; bottom: <b>energy per frequency</b>', 'Short window: sharp onsets, smeared pitch', 'Long window: thin harmonics, blurred onsets'), set={'FFT size': '1024'}),
      panel=AUDIO_PANEL, nav='Audio')
