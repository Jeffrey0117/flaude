const test = require('node:test');
const assert = require('node:assert');
const { nodsOf } = require('../public/nod.js');

const labels = (nods) => nods.map((nod) => nod.label);

test('a yes-or-no question at the end gets 好 and 不要, each sent with the question quoted', () => {
  const nods = nodsOf('我建議用阿盒的牌子。\n\n帳號用「阿盒」的牌子開，三邊發，這樣可以嗎？');
  assert.deepStrictEqual(labels(nods), ['好', '不要', '改一下…']);
  assert.deepStrictEqual(nods[0], { label: '好', text: '好', quote: '帳號用「阿盒」的牌子開，三邊發，這樣可以嗎？', close: true });
  assert.strictEqual(nods[2].edit, true);
});

test('a question of two ways gets each way as its own button', () => {
  const nods = nodsOf('有兩條路。\n\n按鈕該讓 Flaude 直接重開，還是送回那一格對話？');
  assert.deepStrictEqual(labels(nods), ['讓 Flaude 直接重開', '送回那一格對話', '改一下…']);
  assert.strictEqual(nods[1].text, '送回那一格對話');
});

test('an open question only gets 改一下', () => {
  assert.deepStrictEqual(labels(nodsOf('做好了。\n\n新的專案要叫什麼名字？')), ['改一下…']);
});

test('no question at the end and nothing waiting: no buttons', () => {
  assert.deepStrictEqual(nodsOf('做完了，測試全過。'), []);
  assert.deepStrictEqual(nodsOf(''), []);
});

test('a wait for a yes in the middle of the answer gets its own button', () => {
  const text = '先說出片失敗的原因：拍吧的伺服器（port 4030）沒在跑。這是在別的專案，我還沒去動它，等你說好再重開。\n\n'
    + '計畫這樣走。\n\n帳號用「阿盒」的牌子開，這樣可以嗎？';
  const nods = nodsOf(text);
  assert.deepStrictEqual(labels(nods), ['好', '不要', '改一下…', '好，重開']);
  assert.strictEqual(nods[3].quote, '這是在別的專案，我還沒去動它，等你說好再重開。');
  assert.strictEqual(nods[3].text, '好，重開');
});

test('bold marks do not reach the quote or the buttons', () => {
  const nods = nodsOf('結論。\n\n**要照這樣做嗎？**');
  assert.strictEqual(nods[0].quote, '要照這樣做嗎？');
});

test('a question inside a code block is not a question to answer', () => {
  assert.deepStrictEqual(nodsOf('照這樣跑：\n\n```\nread -p "要繼續嗎？"\n```'), []);
});

test('the wait sentence is in a list item too', () => {
  const nods = nodsOf('- 資料庫要改一欄，等你點頭再套用。\n- 其他照舊。');
  assert.deepStrictEqual(labels(nods), ['好，套用']);
});

test('the buttons are drawn escaped, 改一下 quiet, each with what it sends in its title', () => {
  const { nodsHtml } = require('../public/blockedit.js');
  const html = nodsHtml([{ label: '<b>好</b>', text: '<b>好</b>', quote: 'q"' }, { label: '改一下…', text: '', quote: 'q', edit: true }]);
  assert.ok(!html.includes('<b>'));
  assert.match(html, /class="nod" data-n="0" title="送出「&lt;b&gt;好&lt;\/b&gt;」，引用「q&quot;」"/);
  assert.match(html, /class="nod alt" data-n="1"/);
});

test('a way that is a ! command is never offered as a button', () => {
  assert.deepStrictEqual(labels(nodsOf('兩條路。\n\n要保留現況，還是 !whoami？')), ['改一下…']);
});

test('each thing waited on is its own row; a wait in the middle shows a piece of its sentence before its button', () => {
  const { nodsHtml } = require('../public/blockedit.js');
  const nods = nodsOf('原因：拍吧沒在跑。這是在別的專案，我還沒去動它，等你說好再重開。\n\n帳號這樣開可以嗎？');
  const html = nodsHtml(nods);
  const rows = html.match(/<div class="nr">/g) || [];
  assert.strictEqual(rows.length, 2);
  assert.match(html, /^<div class="nr"><button[^>]*data-n="0"[^>]*>好<\/button>/);
  assert.match(html, /<div class="nr"><span class="nq"[^>]*>…我還沒去動它，等你說好再重開。<\/span><button[^>]*data-n="3"[^>]*>好，重開<\/button><\/div>$/);
});
