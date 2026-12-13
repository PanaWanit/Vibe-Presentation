// Building blocks behind the helpers in src/api.py; imported on every page by the generated js/scenes.js.
// Styles: css/blocks.css. Each part runs once per page and only touches its own markup.
import { tex, copyAsTex } from './tex.js';

// pseudo(): each <span class="tex"> holds LaTeX source; typeset it as MathML. The result is real text: it can be
// drag-selected, and copying gives the lines back with their $..$ LaTeX.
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

// keys(): each keycap is a button. Clicking one sends the same keydown the real key would, so it goes through the
// one keydown handler in js/deck.js and can never drift from it.
for (const cap of document.querySelectorAll('.keys button[data-key]:not([data-wired])')) {
  cap.dataset.wired = '';
  cap.addEventListener('click', () => {
    cap.blur();   // keep Space / Enter for the deck, not for this keycap again
    document.dispatchEvent(new KeyboardEvent('keydown', { key: cap.dataset.key, bubbles: true, cancelable: true }));
  });
}
