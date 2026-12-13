from api import *

# Part 6: NLP. Self-attention as matrices. All three slides run the same toy model in js/extra/67_attention.js:
# five tokens, d = 4, d_k = 3, hand-set embeddings and weights (one head, no position signal), so that the
# pattern can be read ("it" looks at "cat"). Every number on screen is computed in the page from X and the W's.
subsection('Attention')

scene('nlp-attn-idea', '6.5', 'Each word asks, every word answers',
      step('', ul('Query: what this word is looking for',
                  'Key: what each word offers',
                  'The best match’s <b>value</b> dominates the mix')),
      panel=PANEL_1, nav='Attention')

scene('nlp-attn-matrix', '6.6', 'All words at once: five matrix products',
      step('', ul('One product per step, rows are tokens',
                  '<b>S</b> scores every pair; softmax makes weights',
                  'Hover a cell to see its sum')),
      panel=PANEL_1, nav='Q K V')

scene('nlp-attn-mask', '6.7', 'The mask lets each word see only the past',
      step('', ul('New word: <b>one new row</b>, looking back only',
                  'Later words score −∞, so their weight is 0',
                  'Earlier rows never change as the text grows')),
      panel=PANEL_1, nav='Mask')
