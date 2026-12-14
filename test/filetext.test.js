const test = require('node:test');
const assert = require('node:assert/strict');
const { changedLines, languageOf, isMarkdown, describe, themeOf, forwards, hexOf } = require('../public/filetext.js');

test('filetext: a change on disk is the lines between what stayed the same at the start and at the end', () => {
  assert.deepEqual(changedLines('a\nb\nc\n', 'a\nB\nB2\nc\n'), { from: 2, toBefore: 2, toAfter: 3 });
  assert.deepEqual(changedLines('a\nb\n', 'a\nb\nc\n'), { from: 3, toBefore: 2, toAfter: 3 }, 'a line added at the end');
  assert.deepEqual(changedLines('a\nb\nc\n', 'a\nc\n'), { from: 2, toBefore: 2, toAfter: 1 }, 'a line taken out');
  assert.equal(changedLines('same\n', 'same\n'), null);
});

test('filetext: the language comes from what Monaco itself says it knows, by extension or by name', () => {
  const known = [{ id: 'javascript', extensions: ['.js', '.cjs'] }, { id: 'markdown', extensions: ['.md'] }, { id: 'dockerfile', filenames: ['Dockerfile'] }];
  assert.equal(languageOf('C:\\code\\a.CJS', known), 'javascript');
  assert.equal(languageOf('/x/Dockerfile', known), 'dockerfile');
  assert.equal(languageOf('C:\\notes.weird', known), 'plaintext');
  assert.equal(isMarkdown('C:\\README.md'), true);
  assert.equal(isMarkdown('C:\\a.mdx'), true);
  assert.equal(isMarkdown('C:\\a.js'), false);
});

test('filetext: what is not text says what it is, never its bytes', () => {
  assert.equal(describe({ kind: 'binary', size: 3072 }), '二進位檔（3 KB），不是文字，這裡不開');
  assert.equal(describe({ kind: 'large', size: 3.5 * 1024 * 1024 }), '這個檔案 3.5 MB，超過 2 MB 的文字檔不在這裡開');
  assert.equal(describe({ kind: 'missing' }), '檔案不在了');
  assert.equal(describe({ kind: 'folder' }), '這是資料夾，不是檔案');
});

test('filetext: the editor\'s colours are Flaude\'s palette, light or dark', () => {
  const vars = { bg: '#1a1b26', fg: '#c0caf5', dim: '#565f89', faint: '#3b4261', accent: '#7aa2f7', green: '#9ece6a', yellow: '#e0af68', red: '#f7768e', line: '#292e42', soft: '#24283b', mid: '#a9b1d6', tc: '#bb9af7' };
  const theme = themeOf(vars, true);
  assert.equal(theme.base, 'vs-dark');
  assert.equal(theme.colors['editor.background'], '#1a1b26');
  assert.equal(theme.colors['editor.foreground'], '#c0caf5');
  assert.ok(theme.rules.some((rule) => rule.token === 'string' && rule.foreground === '9ece6a'));
  assert.equal(themeOf(vars, false).base, 'vs');
  assert.equal(hexOf('rgb(26, 27, 38)'), '#1a1b26');
  assert.equal(hexOf('#ABC'), '#aabbcc');
});

test('filetext: inside the editor every Alt key is Flaude\'s, and Ctrl+S saves; the rest is the editor\'s', () => {
  assert.equal(forwards({ altKey: true, code: 'ArrowUp' }), 'flaude', 'Alt+Up moves the focus, not the line');
  assert.equal(forwards({ altKey: true, ctrlKey: true, code: 'KeyQ' }), '', 'AltGr (Ctrl+Alt) types characters');
  assert.equal(forwards({ ctrlKey: true, code: 'KeyS' }), 'save');
  assert.equal(forwards({ ctrlKey: true, shiftKey: true, code: 'KeyV' }), 'flip');
  assert.equal(forwards({ code: 'KeyS' }), '');
});
