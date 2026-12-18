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

/** The last line of the answer that has words in it, without markdown marks. */
function lastLine(text) {
  const lines = String(text || '').split(/\r?\n/).map((line) => line.replace(/[*_`>#-]/g, '').trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : '';
}

/** @returns {boolean} true when the answer's last line says what comes next, and does not ask the person anything */
function onwardOf(text) {
  const line = lastLine(text);
  if (!line || line.length > 120) return false;
  return NEXT.test(line) && !WAITS.test(line);
}

module.exports = { onwardOf, lastLine };
