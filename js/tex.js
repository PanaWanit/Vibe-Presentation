// LaTeX to MathML: the browser typesets the formulas as real text, no library and no images.
// Pure exports only (this file may be evaluated more than once). Used by js/blocks.js (pseudocode boxes) and scenes that typeset maths.
const TEX_LETTER = { alpha: 'α', beta: 'β', varepsilon: 'ε', epsilon: 'ϵ', sigma: 'σ', pi: 'π', theta: 'θ', mu: 'μ', eta: 'η', ell: 'ℓ', lambda: 'λ', gamma: 'γ', kappa: 'κ', rho: 'ρ', tau: 'τ', delta: 'δ', partial: '∂' };
const TEX_SIGN = { cdot: '⋅', times: '×', sim: '∼', approx: '≈', to: '→', le: '≤', ge: '≥', ne: '≠', neq: '≠', leftarrow: '←', gets: '←', in: '∈', dots: '…', '|': '‖', pm: '±', succeq: '⪰', top: '⊤', mid: '∣', geq: '≥', leq: '≤', cap: '∩', cup: '∪', subseteq: '⊆', forall: '∀', Rightarrow: '⇒', ldots: '…' };
const TEX_FENCE = { lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉' };
const TEX_UPRIGHT = { Delta: 'Δ', Lambda: 'Λ', nabla: '∇', infty: '∞' };
const TEX_SPACE = { ',': 0.17, ';': 0.28, quad: 1, qquad: 2 };
const TEX_NAME = new Set(['sin', 'cos', 'exp', 'log', 'min', 'max', 'arg', 'det', 'tr']);
export const escapeXml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/**
 * A LaTeX subset, not all of LaTeX: letters, numbers, signs, _ and ^ (with {groups}), \hat, \frac / \tfrac, \sqrt, \sum,
 * \text{..}, \mathrm{..} (a name of several letters), \mathcal{N}, \Delta, \nabla, \infty, Greek letters (the table above),
 * \sin \cos \exp \log \min \max \arg \det \tr, \pm \succeq \top \mid \cap \cup \subseteq \forall \Rightarrow, \cdot \times \sim \approx \to \le \ge \ne \leftarrow \in \dots, \lfloor \rfloor \lceil \rceil, \|,
 * and the spaces \, \; \quad. An unknown command throws. Returns a <math> string that keeps the source in data-tex.
 * display: true sets the formula in display style (full-size fractions, limits above and below a sum).
 */
export function tex(source, { display = false } = {}) {
  const tokens = source.match(/\\(?:text|mathrm)\{[^}]*\}|\\[a-zA-Z]+|\\.|[0-9]+(?:\.[0-9]+)?|\s+|./g) ?? [];
  let at = 0;
  const row = (nodes) => (nodes.length === 1 ? nodes[0] : `<mrow>${nodes.join('')}</mrow>`);
  function atom() {
    let tk = tokens[at++];
    while (tk !== undefined && /^\s+$/.test(tk)) tk = tokens[at++];
    if (tk === undefined) return '<mrow></mrow>';
    if (tk === '{') { const inner = sequence('}'); at++; return row(inner); }
    if (tk.startsWith('\\text{')) return `<mtext>${escapeXml(tk.slice(6, -1))}</mtext>`;
    if (tk.startsWith('\\mathrm{')) return `<mi mathvariant="normal">${escapeXml(tk.slice(8, -1))}</mi>`;
    if (tk[0] === '\\') {
      const name = tk.slice(1);
      if (name === 'hat') return `<mover accent="true">${atom()}<mo stretchy="false">^</mo></mover>`;
      if (name === 'frac' || name === 'tfrac') { const top = atom(), under = atom(); return `<mfrac>${top}${under}</mfrac>`; }
      if (name === 'sqrt') return `<msqrt>${atom()}</msqrt>`;
      if (name === 'sum') return '<mo>∑</mo>';
      if (name === 'mathcal') { atom(); return '<mi mathvariant="normal">𝒩</mi>'; }   // only \mathcal{N} is needed
      // hasOwn, not `in`: \constructor or \toString must be unknown commands, not Object.prototype members
      if (Object.hasOwn(TEX_UPRIGHT, name)) return `<mi mathvariant="normal">${TEX_UPRIGHT[name]}</mi>`;
      if (Object.hasOwn(TEX_LETTER, name)) return `<mi>${TEX_LETTER[name]}</mi>`;
      if (Object.hasOwn(TEX_SIGN, name)) return `<mo>${TEX_SIGN[name]}</mo>`;
      if (Object.hasOwn(TEX_FENCE, name)) return `<mo stretchy="false">${TEX_FENCE[name]}</mo>`;
      if (Object.hasOwn(TEX_SPACE, name)) return `<mspace width="${TEX_SPACE[name]}em"></mspace>`;
      if (TEX_NAME.has(name)) return `<mrow><mi mathvariant="normal">${name}</mi><mo>&#x2061;</mo></mrow>`;
      throw new Error(`tex(): unknown command ${tk}`);
    }
    if (/^[0-9]/.test(tk)) return `<mn>${tk}</mn>`;
    if (/^[a-zA-Z]$/.test(tk)) return `<mi>${tk}</mi>`;
    if ('()[]'.includes(tk)) return `<mo stretchy="false">${tk}</mo>`;
    return `<mo>${tk === '-' ? '−' : escapeXml(tk)}</mo>`;
  }
  function sequence(end) {
    const out = [];
    for (;;) {
      while (at < tokens.length && /^\s+$/.test(tokens[at])) at++;
      if (at >= tokens.length || tokens[at] === end) return out;
      const limits = tokens[at] === '\\sum';   // a sum carries its bounds below and above in display style
      let node = atom(), sub = '', sup = '';
      while (tokens[at] === '_' || tokens[at] === '^') { if (tokens[at++] === '_') sub = atom(); else sup = atom(); }
      if (sub && sup) node = limits ? `<munderover>${node}${sub}${sup}</munderover>` : `<msubsup>${node}${sub}${sup}</msubsup>`;
      else if (sub) node = limits ? `<munder>${node}${sub}</munder>` : `<msub>${node}${sub}</msub>`;
      else if (sup) node = limits ? `<mover>${node}${sup}</mover>` : `<msup>${node}${sup}</msup>`;
      out.push(node);
    }
  }
  return `<math${display ? ' displaystyle="true"' : ''} data-tex="${escapeXml(source).replace(/"/g, '&quot;')}">${sequence().join('')}</math>`;
}
/** A sentence with $..$ maths in it, as HTML. */
export const prose = (text) => text.split('$').map((part, i) => (i % 2 ? tex(part) : escapeXml(part))).join('');
/**
 * Copying a selection inside `box` puts the LaTeX source of each formula on the clipboard ($..$), not its loose glyphs.
 * drop: selector of parts to leave out (hidden text, line numbers). breaks: { selector: text added after each match },
 * such as a new line after each row. An element with data-indent="n" starts its line with 2n spaces.
 *
 * Browsers paint a selection inside MathML unevenly (Firefox hides stretchy operators under a block, Chrome leaves them
 * unlit), so css/blocks.css makes the native paint transparent there and each formula the selection touches is
 * lit as one block instead (.is-picked). A click on a formula selects that formula.
 */
export function copyAsTex(box, { drop = '', breaks = { div: '\n' } } = {}) {
  box.classList.add('tex-box');
  const light = () => {
    const sel = getSelection(), range = sel.rangeCount > 0 && !sel.isCollapsed ? sel.getRangeAt(0) : null;
    for (const m of box.querySelectorAll('math')) m.classList.toggle('is-picked', !!range && range.intersectsNode(m));
  };
  document.addEventListener('selectionchange', light);
  box.addEventListener('click', (e) => {
    const m = e.target.closest?.('math'), sel = getSelection();
    if (!m || !box.contains(m) || !sel.isCollapsed) return;   // a drag that ends on a formula keeps its own selection
    const range = document.createRange();
    range.selectNode(m); sel.removeAllRanges(); sel.addRange(range); light();
  });
  box.addEventListener('copy', (e) => {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0), top = range.commonAncestorContainer;
    const inside = (top.nodeType === 1 ? top : top.parentElement)?.closest('math');
    let text;
    if (inside) text = inside.dataset.tex;                       // the selection is within one formula: all of it
    else {
      const part = range.cloneContents();
      const only = part.childNodes.length === 1 && part.firstChild.nodeName.toLowerCase() === 'math' ? part.firstChild : null;
      if (only) { e.clipboardData.setData('text/plain', only.dataset.tex); e.preventDefault(); return; }   // one formula, picked by a click
      if (drop) for (const gone of part.querySelectorAll(drop)) gone.remove();
      for (const m of part.querySelectorAll('math')) { const mark = m.hasAttribute('displaystyle') ? '$$' : '$'; m.replaceWith(`${mark}${m.dataset.tex}${mark}`); }
      for (const row of part.querySelectorAll('[data-indent]')) row.prepend('\u0001'.repeat(+row.dataset.indent));
      for (const [selector, after] of Object.entries(breaks)) for (const row of part.querySelectorAll(selector)) row.append(after);
      text = part.textContent.replace(/[ \t]*\n\s*/g, '\n').trim().replaceAll('\u0001', '  ');
    }
    e.clipboardData.setData('text/plain', text); e.preventDefault();
  });
}
