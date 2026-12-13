/**
 * What was typed comes back with the up arrow, as in a terminal: every line keeps what was entered in
 * it (a tile's line, the list's, the day sheet's), remembered at Enter before anything is sent, so a
 * sentence that went nowhere is one key away. Down comes back to what was being typed.
 * The first half is plain logic (also used by the server and tests); `store` and `attach` are the page's.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeRecall = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const LINES = ['tile', 'list', 'day'];
  const MAX = 200;
  const TEXT_MAX = 20000;
  const KEY = 'flaude.typed';

  /** @returns {string[]} the list with one more entry: trimmed, never empty, never the same twice in a row, the oldest dropped */
  function add(entries, text) {
    const said = String(text || '').trim();
    if (!said || said.length > TEXT_MAX || entries[entries.length - 1] === said) return entries;
    return entries.concat(said).slice(-MAX);
  }

  /** Anything read from a file or from storage, as { tile, list, day } of strings. */
  function clean(saved) {
    const from = saved && typeof saved === 'object' ? saved : {};
    return Object.fromEntries(LINES.map((line) => [line, Array.isArray(from[line])
      ? from[line].filter((one) => typeof one === 'string' && one && one.length <= TEXT_MAX).slice(-MAX) : []]));
  }

  /** Where a line stands: at -1 it shows what is being typed; at n, the n-th entry back. */
  const start = () => ({ at: -1, draft: '' });

  /**
   * @param {{at:number, draft:string}} state  @param {string[]} entries oldest first
   * @param {-1|1} dir -1 older (up), 1 newer (down)  @param {string} current what stands in the line now
   * @returns {{state:object, text:string|null}} text null: nothing to bring, the line stays as it is
   */
  function step(state, entries, dir, current) {
    if (dir < 0) {
      if (state.at >= entries.length - 1) return { state, text: null };
      const next = { at: state.at + 1, draft: state.at === -1 ? current : state.draft };
      return { state: next, text: entries[entries.length - 1 - next.at] };
    }
    if (state.at === -1) return { state, text: null };
    const next = { ...state, at: state.at - 1 };
    return { state: next, text: next.at === -1 ? state.draft : entries[entries.length - 1 - next.at] };
  }

  /** The person typed: whatever stands there now is the draft. */
  const typed = (state) => (state.at === -1 ? state : start());

  /** Is the caret on the first (last) row of what is typed? Elsewhere an arrow only moves it. */
  const atTop = (value, caret) => !value.slice(0, caret).includes('\n');
  const atBottom = (value, caret) => !value.slice(caret).includes('\n');

  /**
   * Which way a key recalls, 0 when it does not. mode 'plain': the arrows by themselves (a tile's line);
   * 'ctrl': only with Ctrl, where plain arrows already choose a row (the list, the day sheet).
   */
  function dirOf(event, mode) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return 0;
    if (event.altKey || event.shiftKey) return 0;
    const held = Boolean(event.ctrlKey || event.metaKey);
    if (mode === 'ctrl' && !held) return 0;
    return event.key === 'ArrowUp' ? -1 : 1;
  }

  /**
   * The page's memory of what was typed: read from the server once, kept in the browser beside it (so it is
   * there before the server answers), and written to both at Enter.
   * @param {{get:Function, post:Function, storage?:Storage}} deps
   */
  function store({ get, post, storage }) {
    const kept = () => { try { return clean(JSON.parse(storage.getItem(KEY) || '{}')); } catch { return clean({}); } };
    let all = kept();
    const keep = () => { try { storage.setItem(KEY, JSON.stringify(all)); } catch { /* remembered in this page only */ } };
    // The data folder has what other tabs and earlier days entered; what this page entered since is put after it.
    get('/api/typed').then((saved) => {
      const theirs = clean(saved);
      all = Object.fromEntries(LINES.map((line) => [line, all[line].filter((one) => !theirs[line].includes(one)).reduce(add, theirs[line])]));
      keep();
    }).catch(() => undefined);
    return {
      entries: (line) => all[line] || [],
      /** At Enter, before the sentence goes anywhere. */
      record(line, text) {
        const next = add(all[line] || [], text);
        if (next === all[line]) return;
        all = { ...all, [line]: next };
        keep();
        post('/api/typed', { line, text: next[next.length - 1] }).catch(() => undefined);
      },
    };
  }

  /**
   * One line's recall. @param {HTMLTextAreaElement} input
   * @param {{memory:object, line:string, mode:'plain'|'ctrl', onSet?:(text:string)=>void}} how onSet: after the line was given other words
   * @returns {{onKey:(event:KeyboardEvent)=>boolean, onInput:()=>void, record:(text:string)=>void}}
   */
  function attach(input, { memory, line, mode, onSet }) {
    let state = start();
    function onKey(event) {
      const dir = dirOf(event, mode);
      if (!dir || event.isComposing) return false;
      const plain = !(event.ctrlKey || event.metaKey);
      // In a line of several rows a plain arrow first moves the caret.
      if (plain && !(dir < 0 ? atTop(input.value, input.selectionStart) : atBottom(input.value, input.selectionEnd) && state.at !== -1)) return false;
      const out = step(state, memory.entries(line), dir, input.value);
      if (out.text === null) return state.at !== -1 || !plain;
      state = out.state;
      input.value = out.text;
      input.setSelectionRange(out.text.length, out.text.length);
      if (onSet) onSet(out.text);
      return true;
    }
    return {
      onKey,
      onInput: () => { state = typed(state); },
      record: (text) => { state = start(); memory.record(line, text); },
    };
  }

  return { add, clean, start, step, typed, atTop, atBottom, dirOf, store, attach, LINES, MAX, TEXT_MAX };
});
