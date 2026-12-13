from api import *

subsection('Constraint')

# js/extra/57_constraint.js: one problem family on all three slides, a tilted quadratic bowl and a disc constraint.
# The constrained optimum is solved in the page (boundary scan + Newton, or projected gradient); every readout is computed.
scene('opt-lagrange', '4.10', 'At the best point, the gradients line up',
      step('', ul('Drag the circle: the dot is its best point',
                  'There the two arrows are <b>parallel</b>',
                  'λ: how hard f pushes against the curve'),
           set={'Radius': 1.3}),
      panel=PANEL_1)

scene('opt-kkt', '4.11', 'A constraint pushes only when it touches',
      step('', ul('Minimum inside: constraint idle, λ = 0',
                  'Outside: the best point sits on the edge, <b>λ &gt; 0</b>',
                  'SVM margin (5.2): support vectors are the active ones')),
      panel=PANEL_1)

scene('opt-barrier', '4.12', 'A barrier walks in from the inside',
      step('', ul('Wall off the edge: add minus μ log(−g)',
                  'Shrink μ: the <b>central path</b> reaches the optimum',
                  'A penalty gets there from outside'),
           set={'Barrier μ': 0}),
      panel=PANEL_1)
