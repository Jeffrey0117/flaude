const test = require('node:test');
const assert = require('node:assert/strict');
const md = require('../public/md.js');
const { editKey, textFor, noteHtml, blockLabel, BLOCK_KINDS } = require('../public/blockedit.js');
const { sourceOf, firstStep } = require('../public/sendsheet.js');
const { actionOf, KEYS } = require('../public/keys.js');

const key = (code, mods = {}) => ({ code, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });

test('blockedit: a code block and a quote carry 複製 · 編輯 · 送去 at their top right; other blocks none', () => {
  const html = md.render('```js\nlet a;\n```\n\n> said once\n\nplain words').html;
  const tools = (i) => `<span class="btl"><button class="cp" type="button" data-act="copy" data-i="${i}">複製</button>`
    + `<button class="cp" type="button" data-act="edit" data-i="${i}">編輯</button><button class="cp bs" type="button" data-act="send" data-i="${i}">送去</button></span>`;
  assert.ok(html.includes(`<pre><code>let a;</code></pre>${tools(0)}`), html);
  assert.ok(html.includes(`<blockquote>said once</blockquote>${tools(1)}`), html);
  assert.equal((html.match(/class="btl"/g) || []).length, 2);
  assert.deepEqual(BLOCK_KINDS, ['code', 'quote']);
});

test('blockedit: an edit is kept by answer and block; with none, the block is as Claude wrote it', () => {
  assert.equal(editKey('i1-2', 3), 'i1-2:3');
  assert.equal(textFor({ 'i1-2:3': 'npm run test' }, 'i1-2', 3, 'npm test'), 'npm run test');
  assert.equal(textFor({ 'i1-2:3': '' }, 'i1-2', 3, 'npm test'), '', 'emptied on purpose is still an edit');
  assert.equal(textFor({}, 'i1-2', 3, 'npm test'), 'npm test');
  assert.equal(blockLabel('\n  const answer = 42;\nconsole.log(answer);'), 'const answer = 42;');
  assert.ok(blockLabel('x'.repeat(200)).length <= 61);
});

test('blockedit: under the card only what happened: where it was saved (a file tile opens on its name), what the send said', () => {
  assert.equal(noteHtml(null, ''), '');
  assert.equal(noteHtml(null, 'C:\\data\\docs\\2026-12-14-a<b.md'),
    '<span class="asaved">已存檔 · <span class="fl" data-path="C:\\data\\docs\\2026-12-14-a&lt;b.md">2026-12-14-a&lt;b.md</span></span>');
  assert.equal(noteHtml({ text: '已送去 Poster', bad: false }, ''), '<span class="asent">已送去 Poster</span>');
  assert.match(noteHtml({ text: '沒送到', bad: true }, ''), /asent bad/);
});

test('blockedit: Alt+S takes a selection; else the latest answer\'s one block, a choice among several (the last first), the whole answer only when it has none', () => {
  const latest = (blocks) => ({ text: 'whole answer', card: 'i1-2', blocks });
  assert.deepEqual(sourceOf({ selected: 'picked', selectedCard: 'i1-2', latest: latest([]) }), { text: 'picked', card: 'i1-2' });
  assert.deepEqual(sourceOf({ selected: '', latest: latest([]) }), { text: 'whole answer', card: 'i1-2' });
  assert.deepEqual(sourceOf({ selected: '', latest: latest([{ i: 2, text: 'npm test', label: 'npm test' }]) }), { text: 'npm test', card: 'i1-2', block: 2 });
  const many = sourceOf({ selected: '', latest: latest([{ i: 1, text: 'a', label: 'a' }, { i: 4, text: 'b', label: 'b' }]) });
  assert.deepEqual(many, { text: 'b', card: 'i1-2', block: 4, blocks: [{ i: 1, text: 'a', label: 'a' }, { i: 4, text: 'b', label: 'b' }] });
  assert.equal(firstStep([{ name: 'Poster' }], many), 'block');
  assert.equal(firstStep([], many), 'none', 'nothing to send to: no choosing first');
  assert.equal(firstStep([{ name: 'Poster' }], { text: 'b' }), 'options');
});

test('blockedit: 存檔 is Alt+Shift+S, beside 送去', () => {
  assert.deepEqual(actionOf(key('KeyS', { shiftKey: true })), { name: 'save-answer' });
  assert.deepEqual(actionOf(key('KeyS')), { name: 'sendto' });
  assert.ok(KEYS.some((row) => row.keys === 'Alt+Shift+S' && row.does.includes('存檔')));
});
