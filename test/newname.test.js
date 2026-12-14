// The 開新專案 sheet's words: a name offered from the chat, and the path line under the field.
const test = require('node:test');
const assert = require('node:assert/strict');
const { suggestName, pathView, enterDoes } = require('../public/newname.js');

test('new name: offered from a code-ish name Claude used, in backticks, the most used first', () => {
  assert.equal(suggestName({ title: '我想寫小說 最低vibe出來一個東西', answer: '先做一個最小的 `novel-tool`：一個 `index.html`，跑 `npm start`。之後 `novel-tool` 再加存檔。' }), 'novel-tool');
  assert.equal(suggestName({ title: 'webshop 的購物車', answer: '' }), 'webshop', 'an ASCII word of the title');
  assert.equal(suggestName({ title: 'Price Tracker 想法', answer: '' }), 'price-tracker');
  assert.equal(suggestName({ title: '我想寫小說 最低vibe出來一個東西', answer: '可以先從大綱開始。' }), '', 'nothing usable: empty');
  assert.equal(suggestName({ title: '聊聊', answer: '用 `git init` 再 `npm install`，改 `src/app.js`' }), '', 'commands and file names are not names');
  assert.equal(suggestName({ title: '', answer: '叫它 `MoodBoard` 好了' }), 'moodboard');
  assert.equal(suggestName({}), '');
});

test('new name: the path line: the parent dim, the name in the accent, never red before he typed', () => {
  assert.deepEqual(pathView('C:\\code', '\\', ''), { parent: 'C:\\code\\', name: '', state: 'empty' });
  assert.deepEqual(pathView('C:\\code\\', '\\', 'novel-tool'), { parent: 'C:\\code\\', name: 'novel-tool', state: 'ok' });
  assert.deepEqual(pathView('C:\\code', '\\', '   '), { parent: 'C:\\code\\', name: '', state: 'empty' }, 'spaces are still empty, not an error');
  const bad = pathView('C:\\code', '\\', 'a/b');
  assert.equal(bad.state, 'bad');
  assert.match(bad.error, /斜線/);
  assert.equal(pathView('', '\\', 'x').state, 'bad', 'no parent known: said, in red');
  assert.equal(pathView('C:\\Users\\someone\\Desktop\\projects\\code', '\\', 'novel-tool').parent, 'C:\\…\\code\\', 'a long parent: its drive and last folder');
});

test('new name: Enter on an empty field does nothing; a held Enter does not repeat into it', () => {
  assert.equal(enterDoes({ value: '', repeat: false }), 'shake');
  assert.equal(enterDoes({ value: '  ', repeat: false }), 'shake');
  assert.equal(enterDoes({ value: 'novel-tool', repeat: true }), 'none');
  assert.equal(enterDoes({ value: 'novel-tool', repeat: false }), 'make');
});
