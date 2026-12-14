const test = require('node:test');
const assert = require('node:assert/strict');
const { marksHtml, LIT_MS, SHOWN_MAX } = require('../public/marks.js');

const thing = (name, extra = {}) => ({ name, mark: name[0], open: 'https://example.com/', sends: false, status: false, options: [], ...extra });

test('marks: nothing installed, nothing on the bar', () => {
  assert.equal(marksHtml({ things: [], status: {}, lit: {} }, 0), '');
});

test('marks: each thing is a quiet mark; status text shows only when there is some; a send lights it for a moment', () => {
  const view = { things: [thing('Docs'), thing('Queue', { status: true })], status: { Queue: '3 排隊中' }, lit: { Docs: 1000 } };
  const html = marksHtml(view, 1000 + LIT_MS - 1);
  assert.equal((html.match(/class="mk/g) || []).length, 2);
  assert.match(html, /class="mk lit"[^>]*data-name="Docs"/);
  assert.match(html, /3 排隊中/);
  assert.doesNotMatch(marksHtml(view, 1000 + LIT_MS + 1), /lit/);
  assert.match(html, /title="Docs（Alt\+K 1）"/);
});

test('marks: names and marks are escaped, a path mark is drawn as a small picture', () => {
  const html = marksHtml({ things: [thing('<b>', { mark: { path: 'M0 0L16 16Z' } })], status: {}, lit: {} }, 0);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /<svg[^>]*><path d="M0 0L16 16Z"/);
});

test('marks: more than a few fold into one count, which lights when any of them does', () => {
  const things = Array.from({ length: SHOWN_MAX + 2 }, (_, n) => thing(`T${n}`));
  const html = marksHtml({ things, status: {}, lit: { T5: 50 } }, 60);
  assert.equal((html.match(/class="mk/g) || []).length, 1);
  assert.match(html, new RegExp(`>${SHOWN_MAX + 2}<`));
  assert.match(html, /mk many lit/);
});
