/**
 * When a tab loads itself again. The server says which page it is serving now (a stamp); a tab that was
 * loaded with another one is behind and would draw new things with old code. It catches up by itself,
 * but never under the person's hands: not while a key was just pressed, an input method is open, a
 * pasted picture is waiting, or a sheet is up. What is typed is carried across. Runs in the page and in tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeReload = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const QUIET_MS = 3000;
  const DRAFT_MAX = 200000;

  /**
   * @param {{loaded:string, current:string, reloadedFor:string, pics:number, composing:boolean, sheetOpen:boolean, idleMs:number}} now
   *   loaded: the stamp this tab came with; current: the server's; reloadedFor: the stamp this tab last
   *   reloaded for (so a page that cannot catch up does not reload for ever); idleMs: since the last key
   */
  function shouldReload(now) {
    if (!now.loaded || !now.current || now.loaded === now.current) return false;
    if (now.reloadedFor === now.current) return false;
    if (now.pics > 0 || now.composing || now.sheetOpen) return false;
    return now.idleMs >= QUIET_MS;
  }

  const cleanQuote = (quote) => (quote && typeof quote === 'object' && typeof quote.text === 'string'
    ? { text: quote.text, source: typeof quote.source === 'string' ? quote.source : '' } : null);

  /** @param {Array<{id:string, text:string, quote:object|null}>} drafts every tile's line  @returns {string} '' when nothing is typed anywhere */
  function packDrafts(drafts) {
    const kept = drafts.filter((draft) => draft.text.trim() || draft.quote)
      .map((draft) => ({ id: draft.id, text: draft.text, quote: cleanQuote(draft.quote) }));
    return kept.length ? JSON.stringify(kept) : '';
  }

  /** What packDrafts wrote, read back; anything that is not that is dropped. */
  function readDrafts(packed) {
    let list = [];
    try { list = JSON.parse(packed || '[]'); } catch { return []; }
    if (!Array.isArray(list)) return [];
    return list.filter((draft) => draft && typeof draft.id === 'string' && typeof draft.text === 'string' && draft.text.length <= DRAFT_MAX)
      .map((draft) => ({ id: draft.id, text: draft.text, quote: cleanQuote(draft.quote) }));
  }

  return { shouldReload, packDrafts, readDrafts, QUIET_MS };
});
