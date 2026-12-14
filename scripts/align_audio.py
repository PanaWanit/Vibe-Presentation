# /// script
# requires-python = ">=3.10"
# dependencies = ["mlx-whisper"]
# ///
"""Word timestamps for audio/voice.mp3 -> audio/voice.words.json (one-off asset prep, Apple silicon).

    uv run scripts/align_audio.py [audio/voice.mp3]

Not part of the build: the deck reads the JSON it writes. Uses Whisper (MIT licence) through mlx-whisper.
"""
import json
import sys
from pathlib import Path

import mlx_whisper

src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'audio' / 'voice.mp3'
out = src.with_suffix('.words.json')
result = mlx_whisper.transcribe(str(src), path_or_hf_repo='mlx-community/whisper-large-v3-turbo',
                                word_timestamps=True, language='en')
words = [{'w': w['word'].strip(), 'start': round(w['start'], 3), 'end': round(w['end'], 3),
          'p': round(w.get('probability', 1.0), 3)}
         for seg in result['segments'] for w in seg.get('words', [])]
out.write_text(json.dumps({'source': src.name, 'model': 'whisper-large-v3-turbo', 'words': words}, indent=1) + '\n')
print(out, len(words), 'words:', ' '.join(w['w'] for w in words))
