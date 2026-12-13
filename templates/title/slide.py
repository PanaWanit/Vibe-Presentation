"""Title: the first slide, with speaker and logos.
Layout: title(); by=byline() fills the speaker, affiliations and logos from src/deck.py.
Use it first (and again as the closing "Thank you" slide); keep the lead to one line."""
from api import *

title('tpl-title', 'Say what the talk shows',
      'One line on what the audience will see and why it matters.',
      by=byline())
