from api import *

# Part 5 (deep learning) continues (its divider is in 60_ml.py). One slide: a tiny word-level LSTM that really runs in the page,
# unrolled one cell per word. The scene is js/extra/65_lstm.js; the model and its trained weights are
# js/extra/65_lstm_model.js and js/extra/65_lstm_weights.js. The "Step" slider and "Play all" walk the cells;
# the key-press steps below only park the slider on the cell they talk about and reveal one control at a time.
subsection('Predict')

scene('ai-lstm', '5.2', 'It writes a word, then reads it back',
      step('', ul('Bars: the odds of each <b>next word</b>', 'The pick feeds back as the next input', 'Temperature 0 takes the top bar; higher rolls dice'), set={'Prompt': 'the cat sat', 'Temperature': 0}),
      panel=PANEL_1, nav='Predict')
