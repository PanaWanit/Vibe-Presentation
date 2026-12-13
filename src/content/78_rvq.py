from api import *

# Part 7, last topic: vector quantisation, residual VQ and neural audio codecs. Scenes: js/extra/78_rvq.js
# (numeric core in js/extra/78_rvq_core.js). Every codebook is trained in the page; the 2-D errors are measured on
# held-out points, the codec numbers on the clip. The last two slides are a toy (fixed transform + RVQ), labelled so.
subsection('RVQ')

scene('sp-rvq-vq', '7.10', 'One codebook: each extra bit doubles the table',
      step('', ul('Send only the <b>index</b> of the nearest codeword',
                  'K codewords cost log<sub>2</sub> K bits',
                  'Finer cells need a table that doubles per bit')),
      panel=PANEL_2, nav='VQ')

scene('sp-rvq-stages', '7.11', 'Residual VQ: quantise what is left, again',
      step('', ul('Each stage codes the <b>previous stage\'s error</b>',
                  'The decoder adds up the chosen codewords',
                  'Bits add up; every table stays small')),
      panel=PANEL_2, nav='Residual')

scene('sp-rvq-bits', '7.12', 'Same bits: more error, a far smaller table',
      step('', ul('One big codebook is <b>more accurate</b> at equal bits',
                  'RVQ stores N × K codewords, not K<sup>N</sup>',
                  'Drop late stages: lower bitrate, same codebooks')),
      panel=PANEL_2, nav='Trade-off')

subsection('Codec')

# The reference numbers in the last bullet: a neural codec at 24 kHz with 75 latent frames per second,
# 8 codebooks of 1,024 entries (10 bits each).
REF_FPS, REF_NQ, REF_BITS = 75, 8, 10
ref_kbps = REF_FPS * REF_NQ * REF_BITS / 1000

def chip(name, head, arrow=True):
    return (f'<span class="rvq__chip"><b>{head}</b><i data-pipe="{name}">…</i></span>'
            + ('<span class="rvq__to" aria-hidden="true">→</span>' if arrow else ''))

CODEC_PANEL = ('<p class="rvq__pipe">' + chip('in', 'Waveform') + chip('enc', 'Encoder*') + chip('rvq', 'RVQ')
               + chip('bits', 'Bitstream') + chip('dec', 'Decoder*') + chip('out', 'Waveform', arrow=False) + '</p>'
               '<div class="view"></div><div class="view"></div><div class="view"></div>'
               '<audio src="audio/voice.mp3" preload="auto" hidden></audio>'
               '<div class="controls"></div><div class="readouts"></div>'
               '<p class="rvq__note">* Toy codec, not a trained EnCodec: a fixed transform + RVQ codebooks fitted to this clip. '
               'A real codec learns its codebooks once, on a large corpus, so only indices are sent. Voice: LibriVox, public domain</p>')

FRAME_PANEL = ('<div class="view"></div><div class="view"></div>'
               '<audio src="audio/voice.mp3" preload="auto" hidden></audio>'
               '<div class="controls"></div><div class="readouts"></div>'
               '<p class="rvq__note">Toy codec: the codebooks are fitted to this clip, and a fixed transform stands in for the trained encoder. '
               'Voice: LibriVox, public domain</p>')

scene('sp-rvq-frame', '7.13', 'A frame is stored as a short stack of indices',
      step('', ul('Each stage stores <b>one index</b>, nothing else',
                  'The decoder looks the codewords up and adds them',
                  'Cut the stack short: fewer bits, rougher frame')),
      panel=FRAME_PANEL, nav='Frame')

scene('sp-rvq-codec', '7.14', 'A neural codec sends only codebook indices',
      step('', ul('Encoder → <b>RVQ tokens</b> → decoder',
                  f'EnCodec: {REF_FPS} frames/s × {REF_NQ} × {REF_BITS} bits = {ref_kbps:g} kbps',
                  'Speech language models predict these tokens')),
      panel=CODEC_PANEL, nav='Codec')
