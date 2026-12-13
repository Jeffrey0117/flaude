/**
 * Ask about a passage: select any text in an answer and a small button appears by the selection (問 AI);
 * the button, or Alt+Q, puts the selection in the input line as a quote, ready for a question to be typed
 * under it. Works in a tile, in the list's right side, and in a side column (whose quote goes to the
 * focused tile). There are no buttons that follow the pointer over paragraphs.
 *
 * The first half is plain logic, also run by the tests; `create` is the page's.
 */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./md.js') : root.FlaudeMd);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeAskAbout = api;
})(typeof self !== 'undefined' ? self : this, function ({ QUOTE_MAX }) {
  const GAP = 4;

  /** The selected text as a quote: trimmed, its lines kept, no longer than a quote may be. */
  function quoteOf(selected) {
    return Array.from(String(selected || '').trim()).slice(0, QUOTE_MAX).join('');
  }

  /**
   * Where the button goes: under the end of the selection; above it at the foot of the page; never off the page.
   * @param {{right:number, bottom:number, top:number}} rect the last line of the selection
   * @param {{w:number, h:number}} view  @param {{w:number, h:number}} size the button's own
   */
  function placeNear(rect, view, size) {
    const below = rect.bottom + GAP;
    const top = below + size.h > view.h ? rect.top - size.h - GAP : below;
    const clamp = (value, most) => Math.max(GAP, Math.min(value, most - GAP));
    return { left: clamp(rect.right, view.w - size.w), top: clamp(top, view.h - size.h) };
  }

  const within = (node, selector) => (node && node.closest ? node.closest(selector) : null);

  /**
   * Whose a selection is, from the elements it starts and ends in. Both ends must lie in the same place.
   * @returns {null|{kind:'tile'|'side'|'list', el:object, source?:string}}
   */
  function areaOf(from, to) {
    const one = (node) => {
      const side = within(node, '.side');
      if (side) return { kind: 'side', el: side, source: side.dataset.col };
      const peek = within(node, '#peek');
      if (peek) return { kind: 'list', el: peek };
      const thread = within(node, '.thread');
      const tile = thread ? within(thread, '.tile') : null;
      return tile ? { kind: 'tile', el: tile } : null;
    };
    const a = one(from);
    const b = one(to);
    return a && b && a.el === b.el ? a : null;
  }

  /**
   * @param {Document} doc
   * @param {{onAsk:(area:object, text:string)=>void}} deps onAsk puts the quote where it belongs
   */
  function create(doc, { onAsk }) {
    const button = doc.createElement('button');
    button.id = 'ask-about';
    button.type = 'button';
    button.hidden = true;
    button.textContent = '問 AI';
    button.title = '把選到的字放進輸入列當引用（Alt+Q）';
    doc.body.appendChild(button);
    const elementOf = (node) => (node && node.nodeType === 3 ? node.parentElement : node);

    /** The selection as it stands: its place and its words, or null when there is nothing to ask about. */
    function current() {
      const selection = doc.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
      const text = quoteOf(selection.toString());
      const area = text ? areaOf(elementOf(selection.anchorNode), elementOf(selection.focusNode)) : null;
      return area ? { area, text, range: selection.getRangeAt(0) } : null;
    }

    function show() {
      const now = current();
      if (!now) { button.hidden = true; return; }
      const rects = now.range.getClientRects();
      const last = rects.length ? rects[rects.length - 1] : now.range.getBoundingClientRect();
      button.hidden = false;
      const at = placeNear(last, { w: doc.documentElement.clientWidth, h: doc.documentElement.clientHeight }, { w: button.offsetWidth, h: button.offsetHeight });
      button.style.left = `${at.left}px`;
      button.style.top = `${at.top}px`;
    }

    function ask() {
      const now = current();
      if (!now) return false;
      doc.getSelection().removeAllRanges();
      button.hidden = true;
      onAsk(now.area, now.text);
      return true;
    }

    // While the pointer is still dragging the selection out, nothing is shown: the button comes when it is let go.
    let dragging = false;
    doc.addEventListener('mousedown', (event) => { if (event.target !== button) { dragging = true; button.hidden = true; } });
    doc.addEventListener('mouseup', () => { dragging = false; setTimeout(show, 0); });
    doc.addEventListener('selectionchange', () => { if (!dragging) show(); });
    doc.addEventListener('scroll', () => { if (!button.hidden) show(); }, true);
    // The selection must outlive the press: the button never takes focus.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', ask);
    doc.addEventListener('keydown', (event) => {
      if (event.code !== 'KeyQ' || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (ask()) { event.preventDefault(); event.stopPropagation(); }
    }, true);
    return { ask };
  }

  /**
   * A quote put in front of what is typed in a line that holds its quote as text (the list's). Only the block this
   * put there last time is replaced: a quote the person typed themselves stays.
   * @param {string} draft the line now  @param {string} text what was selected  @param {string} last the block put there before, '' for none
   * @returns {{value:string, block:string}} the line with the quote, and the block to remember
   */
  function intoDraft(draft, text, last) {
    const block = String(text).split('\n').map((line) => `> ${line}`).join('\n');
    const typed = last && (draft === last || draft.startsWith(`${last}\n`)) ? draft.slice(last.length) : draft;
    return { value: `${block}\n\n${typed.replace(/^\n+/, '')}`, block };
  }

  return { quoteOf, placeNear, areaOf, intoDraft, create };
});
