const test = require('node:test');
const assert = require('node:assert/strict');
const { whereLine, firstStep, sourceOf } = require('../public/sendsheet.js');
const { toolsHtml } = require('../public/answeredit.js');
const { actionOf, KEYS } = require('../public/keys.js');

const OPTIONS = [{ key: 'account', label: '帳號', choices: [{ label: 'shop-main', value: 'a1' }] }, { key: 'when', label: '什麼時候', choices: [{ label: '現在', value: 'now' }] }];

test('sendsheet: the confirm view names the destination and every choice in words', () => {
  assert.equal(whereLine('Poster', OPTIONS, { account: 'a1', when: 'now' }), '送去 Poster · 帳號 shop-main · 什麼時候 現在');
  assert.equal(whereLine('Notes', [], {}), '送去 Notes');
});

test('sendsheet: with one receiver the choosing is skipped; with none it says how to install one', () => {
  assert.equal(firstStep([{ name: 'Poster' }]), 'options');
  assert.equal(firstStep([{ name: 'A' }, { name: 'B' }]), 'pick');
  assert.equal(firstStep([]), 'none');
});

test('sendsheet: what is sent is the selection in an answer, else the focused tile\'s latest answer', () => {
  assert.deepEqual(sourceOf({ selected: 'two words', selectedCard: 'm1', latest: { text: 'all of it', card: 'm9' } }), { text: 'two words', card: 'm1' });
  assert.deepEqual(sourceOf({ selected: '  ', selectedCard: '', latest: { text: 'all of it', card: 'm9' } }), { text: 'all of it', card: 'm9' });
  assert.equal(sourceOf({ selected: '', selectedCard: '', latest: { text: '', card: '' } }), null);
});

test('sendsheet: the result is a line on the card; Alt+S sends, and the help sheet says so', () => {
  assert.match(toolsHtml(false, true, { text: '已送去 Poster · tomorrow 09:00', bad: false }), /class="asent">已送去 Poster/);
  assert.match(toolsHtml(false, true, { text: '沒送到 Poster：連不上', bad: true }), /class="asent bad"/);
  assert.deepEqual(actionOf({ altKey: true, code: 'KeyS' }), { name: 'sendto' });
  assert.ok(KEYS.some((row) => row.keys === 'Alt+S' && row.does.includes('送去')));
});
