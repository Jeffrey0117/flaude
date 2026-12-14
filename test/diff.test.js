/**
 * An edit shown as a real diff: lines that stay, go and come, in order; long unchanged stretches folded to a
 * count; a long diff capped with "還有 n 行"; the +/- counts as a tiny two-colour bar.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { lineDiff, diffHtml, statHtml, SHOW } = require('../public/diff.js');

const lines = (n, word = 'line') => Array.from({ length: n }, (_, i) => `${word} ${i}`).join('\n');
const rowsOf = (html) => [...html.matchAll(/<span class="dr (\w)">(.*?)<\/span>/g)].map((m) => `${m[1]}${m[2]}`);

test('diff: the lines that stay, go and come, in their order', () => {
  assert.deepEqual(lineDiff('one\n<x>\n', 'one\ntwo\nthree'), [
    { t: 'c', text: 'one' }, { t: 'd', text: '<x>' }, { t: 'a', text: 'two' }, { t: 'a', text: 'three' }]);
  assert.deepEqual(lineDiff('', 'new\n'), [{ t: 'a', text: 'new' }]);
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nB\nc'), [{ t: 'c', text: 'a' }, { t: 'd', text: 'b' }, { t: 'a', text: 'B' }, { t: 'c', text: 'c' }]);
  const big = lineDiff(lines(1500, 'x'), lines(1500, 'y'));
  assert.equal(big.length, 3000, 'too big to match line by line: all out, then all in');
});

test('diff: drawn as rows, escaped, with the unchanged stretch between two changes folded to a count', () => {
  const del = ['top', ...lines(20).split('\n'), 'end'].join('\n');
  const add = ['TOP', ...lines(20).split('\n'), 'END'].join('\n');
  const rows = rowsOf(diffHtml({ file: 'C:\\w\\src\\a.js', del, add }));
  assert.deepEqual(rows, ['d- top', 'a+ TOP', 'c  line 0', 'c  line 1', 'g⋯ 16 行沒變', 'c  line 18', 'c  line 19', 'd- end', 'a+ END']);
  assert.match(diffHtml({ file: 'a.js', del: '<b>', add: '' }), /<span class="dr d">- &lt;b&gt;<\/span>/);
});

test('diff: the file is a small label, its folder quieter than its name', () => {
  const html = diffHtml({ file: 'C:\\w\\src\\a.js', del: 'a', add: 'b' });
  assert.match(html, /<div class="df"[^>]*><span class="dd">C:\\w\\src\\<\/span><b>a\.js<\/b><\/div>/);
});

test('diff: a full path on the label is kept for a click, which opens the file in a tile; a bare name is not', () => {
  assert.match(diffHtml({ file: 'C:\\w\\src\\a.js', del: 'a', add: 'b' }), /data-path="C:\\w\\src\\a\.js"/);
  assert.doesNotMatch(diffHtml({ file: 'a.js', del: 'a', add: 'b' }), /data-path/);
  assert.match(diffHtml({ file: 'C:\\a"b.js', del: 'a', add: 'b' }), /data-path="C:\\a&quot;b\.js"/, 'escaped');
});

test('diff: a long one shows its start and says how many more lines there are', () => {
  const rows = rowsOf(diffHtml({ file: 'a.txt', del: '', add: lines(2500) }));
  assert.equal(rows.length, SHOW + 1);
  assert.equal(rows[SHOW], 'm還有 2460 行');
});

test('diff: the counts as five small cells, green for what came in, red for what went', () => {
  const cells = (html) => [...html.matchAll(/<i class="(\w)"><\/i>/g)].map((m) => m[1]).join('');
  assert.equal(cells(statHtml(2, 3)), 'aaadd');
  assert.equal(cells(statHtml(0, 7)), 'aaaaa');
  assert.equal(cells(statHtml(1, 200)), 'aaaad', 'a single line out is never rounded away');
  assert.equal(cells(statHtml(0, 0)), 'nnnnn');
  assert.match(statHtml(2, 3), /^<span class="dstat" aria-hidden="true">/);
});
