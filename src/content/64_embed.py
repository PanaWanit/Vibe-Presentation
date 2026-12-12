from api import *

import json
import math
import random

# Part 6, NLP: word embeddings. Two slides on one set of toy vectors, scene code in js/extra/64_embed.js.
#
# The vectors are learned here at build time, not typed in: a made-up corpus is generated from a few word traits
# (gender / royalty / age for people, city-or-country / nation for places, tense / verb for verbs), then the classic
# count-based recipe runs on it: co-occurrence counts within a sentence -> positive PMI (context counts smoothed
# with the 0.75 power) -> truncated SVD, keeping DIMS dimensions (rows of U * sqrt(S)), each row scaled to length 1.
# The page receives only the words and their vectors; every cosine, sum, projection and ranking on screen is
# computed there. The traits only shape the made-up sentences; the scene never sees them, except to colour the
# three word groups.
subsection('Embedding')

DIMS = 12
SENTENCES_PER_WORD = 40
NOISE = 0.3            # share of context slots filled with a random word from any trait
SEED = 7

PEOPLE = {  # word: (gender, status, age)
    'king': ('m', 'royal', 'adult'), 'queen': ('f', 'royal', 'adult'),
    'man': ('m', 'common', 'adult'), 'woman': ('f', 'common', 'adult'),
    'prince': ('m', 'royal', 'child'), 'princess': ('f', 'royal', 'child'),
    'boy': ('m', 'common', 'child'), 'girl': ('f', 'common', 'child'),
}
PLACES = {  # word: (kind, nation)
    'france': ('country', 'fr'), 'paris': ('city', 'fr'), 'italy': ('country', 'it'), 'rome': ('city', 'it'),
    'japan': ('country', 'jp'), 'tokyo': ('city', 'jp'), 'spain': ('country', 'es'), 'madrid': ('city', 'es'),
}
VERBS = {  # word: (tense, verb)
    'walk': ('now', 'walk'), 'walked': ('past', 'walk'), 'swim': ('now', 'swim'), 'swam': ('past', 'swim'),
    'run': ('now', 'run'), 'ran': ('past', 'run'), 'eat': ('now', 'eat'), 'ate': ('past', 'eat'),
}
POOLS = {k: v.split() for k, v in {   # context words that go with each trait
    'm': 'he his him', 'f': 'she her hers',
    'royal': 'crown throne palace castle royal', 'common': 'job street shop bus town',
    'adult': 'tax office married wine', 'child': 'school toy play candy',
    'city': 'city mayor downtown metro', 'country': 'country nation border flag',
    'fr': 'french croissant seine', 'it': 'italian pizza tiber', 'jp': 'japanese sushi yen', 'es': 'spanish tapas flamenco',
    'now': 'will to every now', 'past': 'yesterday ago had last',
    'walk': 'park dog slowly', 'swim': 'pool water lake', 'run': 'race fast track', 'eat': 'food lunch bread',
}.items()}
FILLER = 'the a was in and'.split()


def corpus():
    """Short made-up sentences, each one target word with context words drawn from its traits' pools."""
    rnd = random.Random(SEED)
    every = [t for p in POOLS.values() for t in p]
    pick = lambda trait: rnd.choice(every) if rnd.random() < NOISE else rnd.choice(POOLS[trait])
    capital = {nat: w for w, (k, nat) in PLACES.items() if k == 'city'}
    country = {nat: w for w, (k, nat) in PLACES.items() if k == 'country'}
    out = []
    for _ in range(SENTENCES_PER_WORD):
        for w, traits in PEOPLE.items():
            out.append(['the', w] + [pick(t) for t in traits] + [rnd.choice(FILLER)])
        for w, (kind, nat) in PLACES.items():
            s = [w, pick(kind), pick(kind), pick(nat), rnd.choice(FILLER)]
            if rnd.random() < 0.3:   # "paris ... france": a city and its country sometimes share a sentence
                s.append(country[nat] if kind == 'city' else capital[nat])
            out.append(s)
        for w, (tense, verb) in VERBS.items():
            out.append([rnd.choice(['i', 'we', 'they']), w, pick(tense), pick(verb), rnd.choice(FILLER)])
    rnd.shuffle(out)
    return out


def jacobi(a):
    """Eigenvalues and eigenvectors (columns of v) of a small symmetric matrix, by cyclic Jacobi rotations."""
    n = len(a); a = [r[:] for r in a]; v = [[float(i == j) for j in range(n)] for i in range(n)]
    for _ in range(100):
        if sum(a[i][j] ** 2 for i in range(n) for j in range(n) if i != j) < 1e-20:
            break
        for p in range(n):
            for q in range(p + 1, n):
                if abs(a[p][q]) < 1e-15:
                    continue
                th = (a[q][q] - a[p][p]) / (2 * a[p][q])
                t = (1 if th >= 0 else -1) / (abs(th) + math.sqrt(th * th + 1))
                c = 1 / math.sqrt(t * t + 1); s = t * c
                for k in range(n):
                    a[k][p], a[k][q] = c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]
                for k in range(n):
                    a[p][k], a[q][k] = c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]
                for k in range(n):
                    v[k][p], v[k][q] = c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]
    return [a[i][i] for i in range(n)], v


def learn():
    sents = corpus()
    words = list(PEOPLE) + list(PLACES) + list(VERBS)
    row = {w: i for i, w in enumerate(words)}
    vocab = sorted({t for s in sents for t in s})
    col = {t: i for i, t in enumerate(vocab)}
    cnt = [[0.0] * len(vocab) for _ in words]
    for s in sents:                                   # window = the whole (short) sentence
        for i, t in enumerate(s):
            if t in row:
                for j, u in enumerate(s):
                    if j != i:
                        cnt[row[t]][col[u]] += 1
    total = sum(map(sum, cnt))
    p_w = [sum(r) / total for r in cnt]
    smooth = [sum(r[c] for r in cnt) ** 0.75 for c in range(len(vocab))]
    p_c = [x / sum(smooth) for x in smooth]
    ppmi = [[max(0.0, math.log(r[c] / total / (p_w[i] * p_c[c]))) if r[c] else 0.0 for c in range(len(vocab))]
            for i, r in enumerate(cnt)]
    # SVD of the words x contexts PPMI matrix via the eigen-decomposition of its words x words Gram matrix
    lam, u = jacobi([[sum(x * y for x, y in zip(a, b)) for b in ppmi] for a in ppmi])
    keep = sorted(range(len(words)), key=lambda k: -lam[k])[:DIMS]
    vecs = []
    for i in range(len(words)):
        v = [u[i][k] * max(lam[k], 0) ** 0.25 for k in keep]      # U * sqrt(S), with S = sqrt(eigenvalue)
        n = math.sqrt(sum(x * x for x in v)); vecs.append([x / n for x in v])
    for k in range(DIMS):                                       # SVD signs are arbitrary: make each column's largest entry positive
        if max(vecs, key=lambda v: abs(v[k]))[k] < 0:
            for v in vecs:
                v[k] = -v[k]
    group = {**{w: 0 for w in PEOPLE}, **{w: 1 for w in PLACES}, **{w: 2 for w in VERBS}}
    return dict(words=words, group=[group[w] for w in words], groups=['people', 'places', 'verbs'],
                vecs=[[round(x, 4) for x in v] for v in vecs],
                sentences=len(sents), tokens=sum(map(len, sents)), contexts=len(vocab), dims=DIMS,
                kept=sum(lam[k] for k in keep) / sum(lam))


# slide 6.2 presets: A - B (take away). The words offered to add (C) come from the traits: C must be in A's group,
# match B on every trait where A and B differ, and not be B, so every option is a real analogy (king - man + girl,
# not king - man + queen). The answer the maths must reach is C with those traits switched to A's values; it is
# checked here for every option the slide offers, so the slide text cannot drift from the maths. The page gets
# only the option lists and computes its own answers.
PRESETS = [('king', 'man', 'woman'), ('king', 'queen', 'woman'), ('paris', 'france', 'italy'), ('walked', 'walk', 'swim')]
TRAITS = {**PEOPLE, **PLACES, **VERBS}


def options(a, b):
    group = next(g for g in (PEOPLE, PLACES, VERBS) if a in g)
    diff = [k for k, (x, y) in enumerate(zip(TRAITS[a], TRAITS[b])) if x != y]
    out = []
    for c, tc in group.items():
        if c != b and c != a and all(tc[k] == TRAITS[b][k] for k in diff):
            want = tuple(TRAITS[a][k] if k in diff else tc[k] for k in range(len(tc)))
            out.append((c, next(w for w, t in group.items() if t == want)))
    return out


EMB = learn()
EMB['presets'] = [dict(a=a, b=b, c=c, add=[w for w, _ in options(a, b)]) for a, b, c in PRESETS]


def check_presets():
    vec = dict(zip(EMB['words'], EMB['vecs']))
    cos = lambda a, b: sum(x * y for x, y in zip(a, b)) / math.sqrt(sum(x * x for x in a) * sum(y * y for y in b))
    for a, b, c0 in PRESETS:
        opts = options(a, b)
        assert c0 in [c for c, _ in opts], (a, b, c0)
        for c, want in opts:
            q = [x - y + z for x, y, z in zip(vec[a], vec[b], vec[c])]
            got = max((w for w in EMB['words'] if w not in (a, b, c)), key=lambda w: cos(q, vec[w]))
            if got != want:
                raise SystemExit(f'64_embed: {a} - {b} + {c} gives {got}, not {want}; the toy corpus changed')


check_presets()
DATA = f'<script type="application/json" class="embed-data">{json.dumps(EMB, separators=(",", ":"))}</script>'

scene('nlp-embed-lookup', '6.1', 'A word becomes a row of numbers',
      step('', ul('Token id picks one <b>row</b> of the table',
                  'Similar rows: small angle, close to the centre',
                  'Click any word to put it in the middle')),
      panel=DATA + PANEL_2, nav='Lookup')

scene('nlp-embed-analogy', '6.2', 'Directions carry meaning',
      step('', ul('king − man + woman: <b>same offset</b>, lands on queen',
                  'Bars: nearest words by cosine, inputs left out',
                  'Swap the added word: king − man + girl?')),
      panel=DATA + PANEL_2, nav='Analogy')
