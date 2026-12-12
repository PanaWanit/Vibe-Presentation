import html
import json
from pathlib import Path

from api import *

# Part 7: the vocabulary of sound. Three slides share one synthesised harmonic tone (js/extra/76_terms.js) and change
# ONE property each: pitch (F0), loudness (level), timbre (spectral envelope). The fourth slide measures the same
# words on the real voice clip: an autocorrelation F0 estimate, the level contour and the word durations.
# The word timings are read here at build time and written into the panel markup (as in 77_asr.py); the clip is
# named in an <audio> element so the single-file build inlines it.
subsection('Terms')

TONE_PANEL = ('<div class="views"><div class="view"></div><div class="view"></div></div>'
              '<div class="controls"></div><div class="readouts"></div>')

scene('sp-terms-pitch', '7.4', 'Pitch is how often the wave repeats',
      step('', ul('Period T shrinks as F0 = 1/T grows',
                  'Harmonics at F0, 2F0, 3F0: <b>spacing = F0</b>',
                  'Heard on a log scale: ×2 = one octave')),
      panel=TONE_PANEL, nav='Pitch')

scene('sp-terms-loud', '7.5', 'Level is how big the wave is; loudness, how big it sounds',
      step('', ul('Same shape: every harmonic scaled alike',
                  'Level in dB: <b>20 dB = ×10 in amplitude</b>',
                  'Same level, lower pitch: sounds quieter')),
      panel=TONE_PANEL, nav='Loudness')

scene('sp-terms-timbre', '7.6', 'Same pitch, same level, different sound',
      step('', ul('Harmonics stay put; the <b>envelope shape</b> changes',
                  'Vowels: formant peaks set by the vocal tract',
                  'Move F0 under a vowel: harmonics slide, formants stay')),
      panel=TONE_PANEL, nav='Timbre')

WORDS = json.loads((Path(__file__).resolve().parents[2] / 'audio' / 'voice.words.json').read_text(encoding='utf-8'))['words']
words_attr = html.escape(json.dumps([[w['w'], w['start'], w['end']] for w in WORDS]), quote=True)

VOICE_PANEL = ('<div class="view"></div><div class="view view--short"></div>'
               f'<audio src="audio/voice.mp3" preload="auto" hidden data-words="{words_attr}"></audio>'
               '<div class="controls"></div><div class="readouts"></div>'
               '<p class="terms__credit">Voice: LibriVox, public domain · word times: Whisper</p>')

scene('sp-terms-voice', '7.7', 'In real speech, pitch and level never sit still',
      step('', ul('Line: F0 estimate; blank where no pitch is found',
                  'Its rise and fall is <b>intonation</b>',
                  'Unvoiced, like /s/: noise up high, no F0')),
      panel=VOICE_PANEL, nav='Real voice')
