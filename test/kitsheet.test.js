const test = require('node:test');
const assert = require('node:assert/strict');
const { underOf, rowsHtml, NONE } = require('../public/kitsheet.js');
const { actionOf, KEYS } = require('../public/keys.js');

const DOCS = { name: 'Docs', mark: 'D', open: 'https://example.com/docs', sends: false, status: false, options: [] };
const POSTER = { name: 'Poster', mark: { path: 'M0 0Z' }, open: '', sends: true, status: true, options: [] };

test('kitsheet: an empty list says how to add a site and where the ones that take text are written', () => {
  assert.match(rowsHtml({ things: [] }, 0, ''), /按 N 加一個網站/);
  assert.match(NONE, /installed\.json/);
});

test('kitsheet: each row says what the thing does, its status, or why its status cannot be read', () => {
  assert.equal(underOf(DOCS, {}), '視窗 · example.com');
  assert.equal(underOf(POSTER, { status: { Poster: '3 排隊中' } }), '可以送去 · 3 排隊中');
  assert.equal(underOf(POSTER, { trouble: { Poster: '連不上' } }), '可以送去 · 狀態讀不到：連不上');
  const html = rowsHtml({ things: [DOCS, POSTER] }, 1, 'Poster');
  assert.match(html, /class="row on" role="option" data-n="1"/);
  assert.match(html, /再按一次 X 拿掉/);
  assert.match(html, /<svg/);
});

test('kitsheet: Alt+K opens it, and the help sheet says so', () => {
  assert.deepEqual(actionOf({ altKey: true, code: 'KeyK' }), { name: 'kit' });
  assert.ok(KEYS.some((row) => row.keys === 'Alt+K' && row.does.includes('裝')));
});
