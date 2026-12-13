from api import *

# Part 7: NLP, right after the attention slides (the causal-mask slide leads into it). Two slides on the KV cache.
# The scenes are js/extra/68_kvcache.js: a toy one-layer, one-head attention really runs twice in the page, once
# recomputing everything each step and once with a cache, and every number on screen is counted while it runs.
subsection('KV cache')

scene('nlp-kv', '7.8', 'Old keys and values never change: keep them',
      step('', ul('Causal mask: earlier K, V rows are final',
                  'No cache: recompute all of them every step',
                  '<b>KV cache</b>: compute one new row, append it')),
      panel=PANEL_1, nav='KV cache')

scene('nlp-kv-cost', '7.9', 'The cache trades memory for work',
      step('', ul('Projections: 3 per token, not 3 × context',
                  'Attention still reads every cached row',
                  'Memory grows with <b>every token kept</b>')),
      panel=PANEL_2, nav='Cost')
