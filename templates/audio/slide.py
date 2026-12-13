"""Audio: a clip with a playhead.
Layout: panel('short', 'view', media=audio(...), after=note(...)): a waveform strip over a loudness chart, one playhead.
Shows decoding the panel's hidden <audio> into samples, Play / Pause, click or drag on either view to seek, and readouts
measured from the samples. Swap audio/voice.mp3 (and its credit line) for your own clip; set RATE in the scene to its sample rate."""
from api import *

scene('tpl-audio', '', 'Speech comes in loud bursts',
      step('', ul('Waveform above, <b>loudness</b> below', 'Dips between bursts: gaps between words', 'Play, or click either view to seek')),
      panel=panel('short', 'view', media=audio('audio/voice.mp3'), after=note('Voice: LibriVox, public domain')))
