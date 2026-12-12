from api import *

# Part 6 continues (the divider is in 60_ml.py). One slide: a tiny word-level LSTM that really runs in the page,
# unrolled one cell per word. The scene is js/extra/65_lstm.js; the model and its trained weights are
# js/extra/65_lstm_model.js and js/extra/65_lstm_weights.js. The "Step" slider and "Play all" walk the cells;
# the key-press steps below only park the slider on the cell they talk about and reveal one control at a time.
subsection('Predict')

scene('ai-lstm', '4.4', 'It writes a word, then reads it back',
      step('One word in, odds out', 'Each bar: the chance of one <b>next word</b>.',
           controls=['Step', 'Play all'], set={'Prompt': 'the', 'Temperature': 0, 'Step': 1}),
      step('The pick feeds back', 'The chosen word becomes the <b>next input</b>.',
           controls=['Step', 'Play all'], set={'Prompt': 'the', 'Temperature': 0, 'Step': 2}),
      step('The state remembers', 'Same "on the", other animal, <b>other ending</b>.',
           controls=['Prompt', 'Step', 'Play all'], set={'Prompt': 'the cat sat', 'Temperature': 0, 'Step': 5}),
      step('Temperature loosens the pick', 'Zero takes the top bar; higher <b>rolls dice</b>.',
           set={'Temperature': 1.2, 'Step': 5}),
      panel=PANEL_1, nav='Predict')
