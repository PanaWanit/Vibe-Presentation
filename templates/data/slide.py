"""Data: compute in Python, draw in the scene.
Layout: PANEL_MAIN_STRIP as panel('view', 'short', before=data(...)): the build computes a table and hands it over as JSON;
the scene reads it with sceneData(root). Compute in Python what is expensive, comes from files, or must match a reference
implementation; compute in the scene what reacts to the controls and is cheap. Swap the Collatz table for your own numbers."""
from api import *

N = 300


def collatz(n):
    """The trajectory n, ..., 1 (halve if even, else 3n + 1)."""
    path = [n]
    while path[-1] != 1:
        m = path[-1]
        path.append(m // 2 if m % 2 == 0 else 3 * m + 1)
    return path


paths = [collatz(n) for n in range(1, N + 1)]
steps = [len(p) - 1 for p in paths]
peaks = [max(p) for p in paths]
longest = steps.index(max(steps)) + 1   # the n with the most steps

# the scene recomputes the trajectory of the chosen n itself (cheap); Python sends the table for all n
scene('tpl-data', '', 'Small starts, long journeys',
      step('', ul(f'Steps to reach 1, for every n up to {N}', f'n = {longest} takes <b>{max(steps)} steps</b>',
                  'Neighbours can differ wildly'),
           set={'Start n': longest}),
      panel=panel('view', 'short', before=data({'steps': steps, 'peaks': peaks})))
