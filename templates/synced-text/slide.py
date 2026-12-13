"""Synced text: words light up as they are spoken.
Layout: panel('view', before=<transcript>, media=audio(...), after=note(...)): the transcript above one timeline view.
Shows word timings read here at build time and written onto each word (data-s / data-e / data-p), a Play / Pause
button, click a word or the timeline to seek. Swap the clip and its word list (word, start, end, confidence) for your own."""
import html
import json
from pathlib import Path

from api import *

ROOT = Path(__file__).resolve().parents[2]   # the repo root, both in templates/<name>/ and once copied into src/content/
WORDS = json.loads((ROOT / 'audio' / 'voice.words.json').read_text(encoding='utf-8'))['words']
TRANSCRIPT = '<p class="sync__text" lang="en">' + ' '.join(
    f'<span class="sync__w" data-s="{w["start"]}" data-e="{w["end"]}" data-p="{w["p"]}">{html.escape(w["w"])}</span>'
    for w in WORDS) + '</p>'

scene('tpl-synced-text', '', 'Every word has a start and an end',
      step('', ul('Press Play: <b>the spoken word lights up</b>', 'Bar width: when; bar height: how sure', 'Click a word or the timeline to jump')),
      panel=panel('view', before=TRANSCRIPT, media=audio('audio/voice.mp3'),
                  after=note('Voice: LibriVox, public domain · word times: Whisper large-v3-turbo')))
