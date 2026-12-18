const test = require('node:test');
const assert = require('node:assert');
const { nodsOf, nodsHtml, pickedOf, combined } = require('../public/nod.js');

const labels = (row) => row.choices.map((choice) => choice.label);
const TWO = '先說出片失敗的原因：拍吧的伺服器（port 4030）沒在跑。這是在別的專案，我還沒去動它，等你說好再重開。\n\n'
  + '計畫這樣走。\n\n帳號用「阿盒」的牌子開，這樣可以嗎？';

test('a yes-or-no question at the end is one row of 好 and 不要, unnumbered', () => {
  const rows = nodsOf('我建議用阿盒的牌子。\n\n帳號用「阿盒」的牌子開，三邊發，這樣可以嗎？');
  assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual(labels(rows[0]), ['好', '不要']);
  assert.strictEqual(rows[0].quote, '帳號用「阿盒」的牌子開，三邊發，這樣可以嗎？');
  assert.strictEqual(rows[0].key, '');
  assert.strictEqual(rows[0].close, true);
});

test('a question of two ways gets each way as its own button', () => {
  const [row] = nodsOf('有兩條路。\n\n按鈕該讓 Flaude 直接重開，還是送回那一格對話？');
  assert.deepStrictEqual(labels(row), ['讓 Flaude 直接重開', '送回那一格對話']);
});

test('an open question is a row with no choices (改一下… only)', () => {
  const rows = nodsOf('做好了。\n\n新的專案要叫什麼名字？');
  assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual(rows[0].choices, []);
  assert.match(nodsHtml(rows, {}), /改一下…/);
});

test('no question at the end and nothing waiting: no rows', () => {
  assert.deepStrictEqual(nodsOf('做完了，測試全過。'), []);
  assert.deepStrictEqual(nodsOf(''), []);
});

test('a wait in the middle and the closing question are two numbered rows, in the order they are said', () => {
  const rows = nodsOf(TWO);
  assert.deepStrictEqual(rows.map((row) => row.key), ['①', '②']);
  assert.strictEqual(rows[0].quote, '這是在別的專案，我還沒去動它，等你說好再重開。');
  assert.strictEqual(rows[0].mark, '等你說好再重開');
  assert.deepStrictEqual(labels(rows[0]), ['好', '不要']);
  assert.strictEqual(rows[1].close, true);
});

test('bold marks do not reach the quote', () => {
  assert.strictEqual(nodsOf('結論。\n\n**要照這樣做嗎？**')[0].quote, '要照這樣做嗎？');
});

test('a question inside a code block is not a question to answer', () => {
  assert.deepStrictEqual(nodsOf('照這樣跑：\n\n```\nread -p "要繼續嗎？"\n```'), []);
});

test('the wait sentence is found in a list item too', () => {
  const rows = nodsOf('- 資料庫要改一欄，等你點頭再套用。\n- 其他照舊。');
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].quote, '資料庫要改一欄，等你點頭再套用。');
});

test('a way that is a ! command is never offered as a button', () => {
  assert.deepStrictEqual(nodsOf('兩條路。\n\n要保留現況，還是 !whoami？')[0].choices, []);
});

test('one row: each button says it sends at once, and nothing to 送出', () => {
  const html = nodsHtml(nodsOf('結論。\n\n要照這樣做嗎？'), {});
  assert.match(html, /title="送出「好」，引用「要照這樣做嗎？」"/);
  assert.ok(!html.includes('data-go'));
  assert.ok(!html.includes('class="nk"'));
});

test('several rows: numbered, picks shown, and 送出 says everything it sends; nothing picked, it waits', () => {
  const rows = nodsOf(TWO);
  const none = nodsHtml(rows, {});
  assert.match(none, /<b class="nk"[^>]*>①<\/b>/);
  assert.match(none, /class="nod go" data-go="1" disabled>每一題選好再送出</);
  const some = nodsHtml(rows, { 0: 0, 1: 1 });
  assert.match(some, /class="nod on" data-r="0" data-c="0"/);
  assert.match(some, /class="nod on" data-r="1" data-c="1"/);
  assert.match(some, />送出：①好 ②不要<\/button>/);
});

test('送出 sends each answer under the sentence it answers, only what was picked', () => {
  const rows = nodsOf(TWO);
  assert.deepStrictEqual(pickedOf(rows, { 1: 0 }), [{ key: '②', quote: '帳號用「阿盒」的牌子開，這樣可以嗎？', text: '好' }]);
  assert.strictEqual(combined(pickedOf(rows, { 0: 0, 1: 1 })),
    '「這是在別的專案，我還沒去動它，等你說好再重開。」：好\n「帳號用「阿盒」的牌子開，這樣可以嗎？」：不要');
});

test('what is drawn is escaped', () => {
  const html = nodsHtml([{ key: '', quote: 'q"<', choices: [{ label: '<b>x</b>', text: '<b>x</b>' }] }], {});
  assert.ok(!html.includes('<b>x'));
  assert.ok(!html.includes('q"<'));
});

test('the sentence around a wait is found in its text: from the end of the one before to its own end', () => {
  const { sentenceAround } = require('../public/blockedit.js');
  const text = '拍吧沒在跑。這是在別的專案，等你說好再重開。計畫這樣走';
  const at = text.indexOf('等你說好再重開');
  const { from, to } = sentenceAround(text, at, '等你說好再重開'.length);
  assert.strictEqual(text.slice(from, to), '這是在別的專案，等你說好再重開。');
});

test('a numbered row whose sentence could not be marked in the answer shows the sentence itself', () => {
  const rows = nodsOf(TWO);
  const html = nodsHtml(rows, {}, ['②']);
  assert.match(html, /<div class="nr"><span class="nq">這是在別的專案，我還沒去動它，等你說好再重開。<\/span><b class="nk"/);
  assert.strictEqual((html.match(/class="nq"/g) || []).length, 1);
  assert.ok(!nodsHtml(rows, {}, ['①', '②']).includes('class="nq"'));
});
