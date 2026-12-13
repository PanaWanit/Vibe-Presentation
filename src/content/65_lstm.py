from api import *

# Part 7: NLP, next-word prediction with a tiny word-level LSTM that really runs in the page.
# Scenes in js/extra/65_lstm.js; the model and its trained weights are js/extra/65_lstm_model.js and
# js/extra/65_lstm_weights.js. Slide 1 is the loop (a "Words written" slider + Play all walk it word by word);
# slide 2 is temperature: the same scores, flatter or sharper odds, and the sentences that come out.
subsection('Predict')

scene('ai-lstm', '7.3', 'Guess one word, append it, repeat',
      step('', ul('In: the last word, plus a memory of the rest',
                  'Out: <b>odds for the next word</b>',
                  'The pick is appended and read back in')),
      panel=PANEL_1, nav='Predict')

scene('ai-lstm-temp', '7.4', 'Temperature flattens or sharpens the odds',
      step('', ul('Divide the scores by <b>T</b>, then softmax',
                  'T near 0: always the top word',
                  'High T: rarer words, more variety')),
      panel=PANEL_2)
