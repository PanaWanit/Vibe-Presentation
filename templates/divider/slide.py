"""Divider: opens a section.
Layout: divider(id, big, heading, meta, *bullets, where=, nav=): big is a short mark ('1', 'A'), meta the line under the
heading, bullets preview the section. where= is the bottom-bar label (default "Part <big>: <heading>"), nav= the short
top-navigation tab name. After it, put subsection('Name') before each group of slides to give them their own tab."""
from api import *

divider('tpl-divider', '1', 'Section name', 'One line on what this part is about',
        'First thing the section shows',
        'Second thing, one short phrase',
        'Third thing, then on to the slides',
        where='Part 1: your bar label', nav='Section')
