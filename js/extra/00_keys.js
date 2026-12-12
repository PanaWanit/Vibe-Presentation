// "How to use" slide: each keycap is a button. Clicking one sends the same keydown the real key would,
// so it goes through the one keydown handler in js/deck.js and can never drift from it.
document.querySelectorAll('.keys button[data-key]').forEach((cap) => {
  cap.addEventListener('click', () => {
    cap.blur();   // keep Space / Enter for the deck, not for this keycap again
    document.dispatchEvent(new KeyboardEvent('keydown', { key: cap.dataset.key, bubbles: true, cancelable: true }));
  });
});
