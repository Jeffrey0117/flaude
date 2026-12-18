/**
 * What an answer waits on the person for, as rows of buttons: the closing question, and each "等你說好再…" in
 * the middle of the answer that would otherwise be missed. One row per thing, in the order they are said. Each
 * answer goes out with the sentence it answers quoted, so Claude knows which question it was. 改一下… sends
 * nothing: it puts the sentence above the line to be answered in words. No DOM here: public/blockedit.js draws
 * the rows and marks the sentences in the answer, public/tile.js sends.
 *
 * Reading a question wrong costs a row nobody uses; nothing is ever sent without a press.
 */
(function (root, factory) {
  const inNode = typeof require === 'function';
  const api = factory(inNode ? require('./md.js') : root.FlaudeMd);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeNod = api;
})(typeof self !== 'undefined' ? self : this, function (Md) {
  const LI_MARK = /^\s*(?:[-*+]|\d+[.)])\s+/;
  const YES_NO = /(?:嗎|吗|好不好|要不要|可不可以|可以不|對不對|是不是|行不行|OK\s*嗎)\s*[?？]$|^(?:要不要|可不可以|能不能)/;
  // "等你說好再重開", "你點頭我就套用": the yes it waits for.
  const WAIT = /(?:等你|你說好|你點頭|你同意|你確認)[^。！？!?\n]*?(?:再|就)[^，,。！？!?\n]{1,16}/;
  const KEYS = ['①', '②', '③'];
  const MAX_WAITS = 2;
  const MAX_WAY = 24;
  const YES = { label: '好', text: '好' };
  const NO = { label: '不要', text: '不要' };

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

  function closingChoices(question) {
    const ways = waysOf(question);
    if (ways) return ways.map((way) => ({ label: way, text: way }));
    return YES_NO.test(question) ? [YES, NO] : [];
  }

  /** The sentences in the middle of the answer that wait for a yes, with the words that find them in the drawn answer. */
  function waitsOf(blocks, question) {
    return blocks.filter((block) => block.type === 'p' || block.type === 'li')
      .flatMap((block) => sentencesOf(plain(block.raw)).map((one) => one.trim()))
      .filter((one) => one && one !== question)
      .map((one) => ({ one, hit: WAIT.exec(one) }))
      .filter(({ hit }) => hit)
      .slice(0, MAX_WAITS)
      .map(({ one, hit }) => ({ quote: one, mark: hit[0], choices: [YES, NO] }));
  }

  /**
   * @param {string} text an answer, as markdown
   * @returns {Array<{key:string, quote:string, mark?:string, close?:boolean, choices:Array<{label:string, text:string}>}>}
   *   the rows, in the order they are said; key numbers them (①②) when there is more than one. mark: words of a
   *   mid-answer sentence to find it by; close: the closing question.
   */
  function nodsOf(text) {
    const blocks = Md.splitBlocks(String(text || ''));
    const last = blocks[blocks.length - 1];
    const tail = last && last.type === 'p' ? Md.splitTrailingQuestion(last.raw.replace(/\*\*/g, ''))[1] : '';
    const question = plain(tail);
    const rows = waitsOf(blocks, question).concat(question ? [{ quote: question, close: true, choices: closingChoices(question) }] : []);
    return rows.map((row, i) => ({ ...row, key: rows.length > 1 ? KEYS[i] : '' }));
  }

  /** Several answers in one message, a line each: the sentence it answers, then the answer. */
  function combined(answers) {
    return answers.map(({ quote, text }) => `「${quote}」：${text}`).join('\n');
  }

  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const clip = (text) => (text.length > 40 ? `${text.slice(0, 40)}…` : text);

  /** What is picked, each with its sentence, in the order of the rows. */
  function pickedOf(rows, picks) {
    return rows.map((row, r) => ({ row, choice: row.choices[picks[r]] })).filter(({ choice }) => choice)
      .map(({ row, choice }) => ({ key: row.key, quote: row.quote, text: choice.text }));
  }

  /**
   * The rows of buttons. One row alone: a press sends. Several: a press picks (again to unpick), and 送出 sends
   * every pick at once, saying on itself what it sends.
   * @param {Array} rows from nodsOf  @param {Object<number, number>} picks row → the choice picked in it
   * @param {string[]} [marked] the keys numbered in the answer itself; a row whose sentence is not shows the sentence
   */
  function nodsHtml(rows, picks, marked = []) {
    const several = rows.length > 1;
    const html = rows.map((row, r) => {
      const choices = row.choices.map((choice, c) => {
        const on = several && picks[r] === c;
        const says = several ? `${row.key} 選「${choice.text}」` : `送出「${choice.text}」，引用「${row.quote}」`;
        return `<button type="button" class="nod${on ? ' on' : ''}" data-r="${r}" data-c="${c}" title="${escapeText(says)}">${escapeText(choice.label)}</button>`;
      }).join('');
      const edit = `<button type="button" class="nod alt" data-r="${r}" data-c="edit" title="${escapeText(`把「${row.quote}」帶到輸入框，自己回`)}">改一下…</button>`;
      const key = row.key ? `<b class="nk" title="${escapeText(row.quote)}">${row.key}</b>` : '';
      const said = row.key && !marked.includes(row.key) ? `<span class="nq">${escapeText(clip(row.quote))}</span>` : '';
      return `<div class="nr">${said}${key}${choices}${edit}</div>`;
    }).join('');
    if (!several) return html;
    const picked = pickedOf(rows, picks);
    const label = picked.length ? `送出：${picked.map((one) => `${one.key}${one.text}`).join(' ')}` : '每一題選好再送出';
    return `${html}<div class="nr"><button type="button" class="nod go" data-go="1"${picked.length ? '' : ' disabled'}>${escapeText(label)}</button></div>`;
  }

  return { nodsOf, waysOf, combined, pickedOf, nodsHtml };
});
