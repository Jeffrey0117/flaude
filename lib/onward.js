'use strict';

/**
 * An answer that ends by saying what it does next ("現在繼續做 toeic/score。", "下一頁是第 7 頁。") and then stops:
 * Claude announced the next step and ended its turn without taking it. Such an answer is followed by a 繼續 of
 * Flaude's own (lib/conversation.js), so the person does not have to type it every time.
 * An answer that asks, or waits for a yes, is left to the person.
 */

// Saying what it does next is a doing word after a 'next': 現在繼續做、接著處理、下一頁是. "現在測試都通過了" is not.
const NEXT = /(現在|接著|接下來|然後|再來)[就]?(繼續|開始|來|去)?(做|處理|改|寫|跑|弄|修|補|進行|搬|換)|^繼續(做|處理|改|寫|跑|弄|修|補|進行)|下一(頁|個|步|件|項|章|篇|節|列|批)(是|就是|要|來|換)/;
const WAITS = /[？?]|嗎|吧$|等你|你說|你決定|你看|你要|要不要|可以的話|如果你|確認|同意|回覆我|告訴我/;

// A question about the next step itself ("要我開始嗎？") is not a question on the side: that one is the person's to answer.
const ABOUT_NEXT = /開始|繼續|接著|接下來|下一|往下/;

const GO = '繼續';
// The work goes on; what it asked on the side stays asked (the 好，照做 button under the answer, public/nod.js).
const GO_ASIDE = '繼續做下一步。你最後問的那件先不要動，等我回覆。';

/** The lines of the answer that have words in them, without markdown marks. */
function linesOf(text) {
  return String(text || '').split(/\r?\n/).map((line) => line.replace(/[*_`>#-]/g, '').trim()).filter(Boolean);
}

function lastLine(text) {
  const lines = linesOf(text);
  return lines.length ? lines[lines.length - 1] : '';
}

const saysNext = (line) => line.length <= 120 && NEXT.test(line) && !WAITS.test(line);

/**
 * What Flaude says by itself after this answer: '' when nothing.
 * Its last line says what comes next → 繼續. It says what comes next and then asks one thing on the side
 * ("下一頁是第 8 頁。\n要我關掉那 7 個殘留的程序嗎？") → the work goes on, and the side question waits for the person.
 * @returns {string}
 */
function onwardOf(text) {
  const lines = linesOf(text);
  const last = lines[lines.length - 1] || '';
  if (saysNext(last)) return GO;
  const asksAside = /[？?]\s*$/.test(last) && !ABOUT_NEXT.test(last);
  return asksAside && lines.slice(-4, -1).some(saysNext) ? GO_ASIDE : '';
}

module.exports = { onwardOf, lastLine, GO, GO_ASIDE };
