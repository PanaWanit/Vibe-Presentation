import html
import json
from pathlib import Path

from api import *

# Part 7: speech. Two slides on one clip.
#   ai-asr       a transcript that lights up word by word while the clip plays, over the waveform, the spectrogram,
#                one band per phoneme, one per word (from its phonemes) and Whisper's word timings for reference.
#   ai-asr-zoom  one word at a time, large: its phonemes over the spectrogram, so each sound's look can be read.
# The scenes are in js/extra/77_asr.js (drawing, playback) and js/extra/77_align.js (spectrum, phoneme placement).
# The word timings are read here, at build time, and written into the transcript markup (data-s / data-e / data-p on
# each word), so the page never fetches the JSON; the clip is inlined by the single-file build because it is named
# in the panel markup.
subsection('Align')

WORDS = json.loads((Path(__file__).resolve().parents[2] / 'audio' / 'voice.words.json').read_text(encoding='utf-8'))['words']

# Phonemes of each word, written by hand: IPA, broad transcription, checked against formants measured on this clip
# (not by ear). The reader is non-rhotic (the third formant stays near 2.4 kHz through the vowel of "recording" and
# "are": no r colouring), so "recording" has a long /ɔː/ and no /ɹ/ after it. "LibriVox" is /lɪbɹəvɒks/ here: its
# first vowel is short with F1 near 350 Hz and F2 at 1.3-1.7 kHz, below the /ɪ/ of "This" (1.9 kHz) and far below an
# /iː/; its second vowel has F2 near 1.1 kHz, a schwa between /ɹ/ and /v/, not an /i/. "are" keeps an open quality
# (F1 near 650 Hz, against about 400 Hz in the schwa of "a"), so it is written /ɑː/ and not as the weak form /ə/.
# Each phoneme carries a sound class; js/extra/77_align.js knows what each class looks like in a spectrum and uses
# that to place the phoneme boundaries in the page. There are no phoneme timings in the repository, and the slide
# says the boundaries are estimated.
V, A, N, S_, F, P, B = 'vowel', 'approximant', 'nasal', 'sibilant', 'fricative', 'stop', 'vstop'   # P voiceless, B voiced
PHONES = {
    'this':       [('ð', F), ('ɪ', V), ('s', S_)],
    'is':         [('ɪ', V), ('z', S_)],
    'a':          [('ə', V)],
    'librivox':   [('l', A), ('ɪ', V), ('b', B), ('ɹ', A), ('ə', V), ('v', F), ('ɒ', V), ('k', P), ('s', S_)],
    'recording':  [('ɹ', A), ('ɪ', V), ('k', P), ('ɔː', V), ('d', B), ('ɪ', V), ('ŋ', N)],
    'all':        [('ɔː', V), ('l', A)],
    'recordings': [('ɹ', A), ('ɪ', V), ('k', P), ('ɔː', V), ('d', B), ('ɪ', V), ('ŋ', N), ('z', S_)],
    'are':        [('ɑː', V)],
    'in':         [('ɪ', V), ('n', N)],
    'the':        [('ð', F), ('ə', V)],
    'public':     [('p', P), ('ʌ', V), ('b', B), ('l', A), ('ɪ', V), ('k', P)],
    'domain':     [('d', B), ('ə', V), ('m', N), ('eɪ', V), ('n', N)],
}


def phones(word):
    return ' '.join(f'{ipa}:{cls}' for ipa, cls in PHONES[word.strip('.,!?;:').lower()])


def transcript(cls):
    return f'<p class="{cls}" lang="en">' + ' '.join(
        f'<span class="asr__w" data-i="{i}" data-s="{w["start"]}" data-e="{w["end"]}" data-p="{w["p"]}" '
        f'data-ph="{html.escape(phones(w["w"]), quote=True)}" data-w="{html.escape(w["w"], quote=True)}">{html.escape(w["w"])}</span>'
        for i, w in enumerate(WORDS)) + '</p>'


CLIP = '<audio src="audio/voice.mp3" preload="auto" hidden></audio>'
HONEST = 'phoneme edges: estimated here from the spectrum, not a forced aligner'

ASR_PANEL = (transcript('asr__text')
             + '<div class="view"></div>' + CLIP
             + '<div class="controls"></div><div class="readouts"></div>'
             + f'<p class="asr__credit">Whisper word timestamps for reference · {HONEST} · LibriVox, public domain</p>')

scene('ai-asr', '7.8', 'Every word, and every sound in it, has a time',
      step('', ul('Press Play: words light up as spoken', 'Below it: <b>each sound</b> of each word', 'Loud columns: vowels; high hiss: s, z'), set={'Speed': '1x'}),
      panel=ASR_PANEL, nav='Align')

ZOOM_PANEL = (transcript('asr__text asr__text--pick')
              + '<div class="view"></div>' + CLIP
              + '<div class="controls"></div><div class="readouts"></div>'
              + f'<p class="asr__credit">IPA, broad transcription · {HONEST} · LibriVox, public domain</p>')

scene('ai-asr-zoom', '7.9', 'Each sound has its own look',
      step('', ul('Vowels: broad <b>formant bands</b>', 's, z: noise high up', 'k, d: a gap, then a burst'), set={'Speed': '0.5x', 'Window': 'short'}),
      panel=ZOOM_PANEL, nav='Sounds')
