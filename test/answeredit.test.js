const test = require('node:test');
const assert = require('node:assert/strict');
const { toolsHtml, textFor, withEdit } = require('../public/answeredit.js');

test('answeredit: an edit is kept apart from the conversation; the same text as before is no edit', () => {
  const edits = withEdit({}, 'm1', 'new words', 'old words');
  assert.deepEqual(edits, { m1: 'new words' });
  assert.equal(textFor(edits, 'm1', 'old words'), 'new words');
  assert.equal(textFor(edits, 'm2', 'other'), 'other');
  assert.deepEqual(withEdit(edits, 'm1', 'old words', 'old words'), {}, 'put back as it was: no longer marked edited');
});

test('answeredit: the card says when it was edited; copy and edit are always there, send only when something can receive', () => {
  assert.doesNotMatch(toolsHtml(false, false), /已編輯|送去/);
  assert.match(toolsHtml(false, false), /data-act="copy"[^>]*>複製/);
  assert.match(toolsHtml(false, false), /data-act="edit"[^>]*>編輯/);
  assert.match(toolsHtml(true, false), /已編輯/);
  assert.match(toolsHtml(false, true), /data-act="send"[^>]*>送去/);
});
