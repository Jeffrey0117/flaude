/**
 * The buttons under an answer that waits on the person: the closing question answered with one press, and a
 * "等你說好再…" in the middle of the answer that would otherwise be missed. Each button says exactly what it
 * sends, and sends it with the sentence it answers quoted, so Claude knows which question it was. 改一下… sends
 * nothing: it puts the question above the line to be answered in words. No DOM here: public/blockedit.js draws
 * the row, public/tile.js sends.
 *
 * Reading a question wrong costs a button nobody presses; nothing is ever sent without a press.
 */
(function (root, factory) {
  const inNode = typeof require === 'function';
  const api = factory(inNode ? require('./md.js') : root.FlaudeMd);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeNod = api;
})(typeof self !== 'undefined' ? self : this, function (Md) {
  const LI_MARK = /^\s*(?:[-*+]|\d+[.)])\s+/;
  const YES_NO = /(?:嗎|吗|好不好|要不要|可不可以|可以不|對不對|是不是|行不行|OK\s*嗎)\s*[?？]$|^(?:要不要|可不可以|能不能)/;
  // "等你說好再重開", "你點頭我就套用": the yes it waits for, and what comes after it.
  const WAIT = /(?:等你|你說好|你點頭|你同意|你確認)[^。！？!?\n]*?(?:再|就)([^，,。！？!?\n]{1,16})/;
  const MAX_WAITS = 2;
  const MAX_WAY = 24;

  const plain = (text) => String(text).replace(/\*\*/g, '').replace(LI_MARK, '').trim();
  const sentencesOf = (text) => String(text).match(/[^。！？!?\n]+[。！？!?]*/g) || [];

  /** "A，還是 B？" → [A, B]; a leading "按鈕該" is not part of the way. */
  function waysOf(question) {
    const body = question.replace(/[?？]\s*$/, '');
    const at = body.lastIndexOf('還是');
    if (at <= 0) return null;
    const before = body.slice(0, at).replace(/[，,、\s]+$/, '');
    const lead = before.split(/[，,：:]/).pop();
    const cut = /(?:應該|該|是要|想要)/.exec(lead);
    const first = (cut ? lead.slice(cut.index + cut[0].length) : lead).trim();
    const second = body.slice(at + 2).replace(/^[，,\s]+/, '').trim();
    if (!first || !second || first.length > MAX_WAY || second.length > MAX_WAY) return null;
    // Claude's words are never a command to run, even one press away.
    if ([first, second].some((way) => /^[!！]/.test(way))) return null;
    return [first, second];
  }

  function closingNods(question) {
    const nod = (label) => ({ label, text: label, quote: question, close: true });
    const ways = waysOf(question);
    const picks = ways ? ways.map(nod) : YES_NO.test(question) ? [nod('好'), nod('不要')] : [];
    return picks.concat({ label: '改一下…', text: '', quote: question, edit: true, close: true });
  }

  function waitNods(blocks, question) {
    const found = blocks.filter((block) => block.type === 'p' || block.type === 'li')
      .flatMap((block) => sentencesOf(plain(block.raw)).map((one) => one.trim()))
      .filter((one) => one && one !== question)
      .map((one) => ({ one, hit: WAIT.exec(one) }))
      .filter(({ hit }) => hit)
      .slice(0, MAX_WAITS);
    return found.map(({ one, hit }) => {
      const label = `好，${hit[1].trim()}`;
      return { label, text: label, quote: one };
    });
  }

  /**
   * @param {string} text an answer, as markdown
   * @returns {Array<{label:string, text:string, quote:string, edit?:boolean, close?:boolean}>} close: it answers the closing question; its buttons, in order; none when it waits on nothing
   */
  function nodsOf(text) {
    const blocks = Md.splitBlocks(String(text || ''));
    const last = blocks[blocks.length - 1];
    const tail = last && last.type === 'p' ? Md.splitTrailingQuestion(last.raw.replace(/\*\*/g, ''))[1] : '';
    const question = plain(tail);
    // The closing question's row first: it is the sentence right above the buttons.
    return (question ? closingNods(question) : []).concat(waitNods(blocks, question));
  }

  return { nodsOf, waysOf };
});
