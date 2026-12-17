/**
 * What a tool printed, ready for the page: terminal colours from public/ansi.js, JSON set out by public/outjson.js,
 * and every letter escaped here, once, as the html is written.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./ansi.js') : root.FlaudeAnsi, node ? require('./outjson.js') : root.FlaudeOutJson);
  if (node) module.exports = api;
  else root.FlaudeToolOut = api;
})(typeof self !== 'undefined' ? self : this, function ({ readAnsi }, { findJson, setOut }) {
  const escape = (text) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** A reader of the runs between two places of the whole text; asked in order, `from` never goes back. */
  function slicer(runs) {
    let i = 0;
    let begun = 0;
    return (from, to) => {
      const out = [];
      while (i < runs.length && begun < to) {
        const { cls, text } = runs[i];
        const part = text.slice(Math.max(0, from - begun), to - begun);
        if (part) out.push({ cls, text: part });
        if (begun + text.length > to) break;
        begun += text.length;
        i += 1;
      }
      return out;
    };
  }

  // A commit's hash (7 to 40 hex letters, a digit and a letter among them), in plain output: each its own colour,
  // so the same commit is seen again at a glance. Colours go by first appearance in one output: different hashes
  // differ (up to sixteen), and the next one is far round the wheel from the last.
  // Not a piece of a path, a uuid or a file name: nothing of \ / - . right against it.
  const HASH = /(?<![\w\\/.-])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![\w\\/.-])/g;
  const HASH_HUES = 16;
  const HASH_STEP = 7;

  function markHashes(pieces) {
    const seen = new Map();
    const hueOf = (hash) => { if (!seen.has(hash)) seen.set(hash, (seen.size * HASH_STEP) % HASH_HUES); return seen.get(hash); };
    return pieces.flatMap((piece) => {
      if (piece.cls) return [piece];
      const out = [];
      let at = 0;
      piece.text.replace(HASH, (hash, from) => {
        if (from > at) out.push({ cls: '', text: piece.text.slice(at, from) });
        out.push({ cls: `hsh h${hueOf(hash)}`, text: hash });
        at = from + hash.length;
        return hash;
      });
      if (at < piece.text.length) out.push({ cls: '', text: piece.text.slice(at) });
      return out.length ? out : [piece];
    });
  }

  /** @returns {{text:string, pieces:Array<{cls:string, text:string}>}} text: as printed, without codes or blank end */
  function readOutput(raw) {
    const runs = readAnsi(raw || '');
    const text = runs.map((run) => run.text).join('').replace(/\s+$/, '');
    const between = slicer(runs);
    let from = 0;
    const pieces = findJson(text).flatMap((json) => {
      const before = between(from, json.start);
      from = json.end;
      return before.concat(setOut(text, json));
    });
    return { text, pieces: markHashes(pieces.concat(between(from, text.length))) };
  }

  /**
   * The end of it: at most so many lines and letters.
   * @returns {{pieces:Array, lines:number, cut:boolean}} lines: how many whole ones were left out
   */
  function tailOf(pieces, lines, chars) {
    const whole = pieces.map((piece) => piece.text).join('');
    const rows = whole.split('\n');
    const from = whole.length - Math.min(rows.slice(-lines).join('\n').length, chars);
    return { pieces: slicer(pieces)(from, whole.length), lines: Math.max(0, rows.length - lines), cut: from > 0 };
  }

  const htmlOf = (pieces) => pieces.map(({ cls, text }) => (cls ? `<span class="${cls}">${escape(text)}</span>` : escape(text))).join('');

  return { readOutput, tailOf, htmlOf };
});
