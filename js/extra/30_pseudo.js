// Pseudocode boxes (pseudo() in src/api.py): each <span class="tex"> holds LaTeX source; typeset it as MathML here.
// The result is real text: it can be drag-selected, and copying gives the lines back with their $..$ LaTeX.
import { tex, copyAsTex } from '../tex.js';

for (const box of document.querySelectorAll('.pseudo:not([data-typeset])')) {
  box.dataset.typeset = '';   // this file can be evaluated twice (with and without ?v=)
  for (const span of box.querySelectorAll('span.tex')) {
    try {
      span.outerHTML = tex(span.textContent, { display: span.classList.contains('tex--display') });
    } catch (err) {
      console.error(err);     // an unsupported command: the source stays on screen as it was written
    }
  }
  copyAsTex(box, { drop: '.pseudo__no', breaks: { '.pseudo__line, figcaption': '\n' } });
}
