/**
 * What is installed, as quiet marks at the right of the bar: one small mark each, its status word only when it
 * has one, a short light when something was just sent to it. More than a few fold into one count. A click opens
 * the thing (or the sheet, for the count).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeMarks = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const LIT_MS = 4000;
  const SHOWN_MAX = 4;
  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const isLit = (lit, name, now) => typeof lit[name] === 'number' && now - lit[name] < LIT_MS;

  /** A mark is one or two characters, or a small path drawn in the text's own colour. */
  function face(mark) {
    if (mark && typeof mark === 'object') return `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${escapeText(mark.path)}"/></svg>`;
    return `<b>${escapeText(mark)}</b>`;
  }

  /**
   * @param {{things:object[], status:Object<string,string>, lit:Object<string,number>}} view as /api/installed gives it
   * @param {number} now
   */
  function marksHtml(view, now) {
    const things = view.things || [];
    const lit = view.lit || {};
    if (!things.length) return '';
    if (things.length > SHOWN_MAX) {
      const any = things.some((one) => isLit(lit, one.name, now));
      return `<button type="button" class="mk many${any ? ' lit' : ''}" title="裝在 Flaude 裡的 ${things.length} 個東西（Alt+K）"><b>${things.length}</b></button>`;
    }
    return things.map((one, n) => {
      const word = (view.status || {})[one.name] || '';
      const says = `${one.name}${n < 9 ? `（Alt+K ${n + 1}）` : ''}${word ? ` · ${word}` : ''}`;
      return `<button type="button" class="mk${isLit(lit, one.name, now) ? ' lit' : ''}" data-name="${escapeText(one.name)}" title="${escapeText(says)}">`
        + `${face(one.mark)}${word ? `<span class="mw">${escapeText(word)}</span>` : ''}</button>`;
    }).join('');
  }

  /** The next moment the marks look different: when the last light goes out. */
  function nextChange(view, now) {
    const ends = Object.values(view.lit || {}).map((at) => at + LIT_MS).filter((end) => end > now);
    return ends.length ? Math.min(...ends) - now : 0;
  }

  return { marksHtml, nextChange, LIT_MS, SHOWN_MAX };
});
