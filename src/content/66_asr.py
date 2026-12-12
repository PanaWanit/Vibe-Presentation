import html
import json
from pathlib import Path

from api import *

# Part 6 continues (the divider is in 60_ml.py). One slide: a transcript that lights up word by word while the clip
# plays, over the waveform with one band per word. The scene is js/extra/66_asr.js.
# The word timings are read here, at build time, and written into the transcript markup (data-s / data-e / data-p on
# each word), so the page never fetches the JSON; the clip is inlined by the single-file build because it is named
# in the panel markup.
subsection('Align')

WORDS = json.loads((Path(__file__).resolve().parents[2] / 'audio' / 'voice.words.json').read_text(encoding='utf-8'))['words']

transcript = ' '.join(
    f'<span class="asr__w" data-i="{i}" data-s="{w["start"]}" data-e="{w["end"]}" data-p="{w["p"]}" data-w="{html.escape(w["w"], quote=True)}">{html.escape(w["w"])}</span>'
    for i, w in enumerate(WORDS))

ASR_PANEL = (f'<p class="asr__text" lang="en">{transcript}</p>'
             '<div class="view"></div>'
             '<audio src="audio/voice.mp3" preload="auto" hidden></audio>'
             '<div class="controls"></div><div class="readouts"></div>'
             '<p class="asr__credit">Whisper word timestamps · LibriVox, public domain</p>')

scene('ai-asr', '4.5', 'Every word gets a start and an end',
      step('Text, pinned to time',
           ul('Press Play: words light up as spoken', 'One band per word: <b>start to end</b>', 'Click a word to jump there'),
           controls=['Play'], set={'Speed': '1x'}),
      step('Slow down, check the edges',
           ul('Half speed: hear where bands meet', '<b>Low confidence</b> marks a shaky word'),
           set={'Speed': '0.5x'}),
      panel=ASR_PANEL, nav='Align')
