const test = require('node:test');
const assert = require('node:assert/strict');
const { runHtml, cellsOf, freshItem } = require('../public/testbar');

const run = (extra) => ({ runner: 'node:test', passed: 2, failed: 1, skipped: 1, total: 4, ms: 1234, cells: 'pfsp', failures: ['rounds <half>'], ...extra });
const count = (html, cls) => (html.match(new RegExp(`<i class="c ${cls}"></i>`, 'g')) || []).length;

test('testbar: one cell per test in order, coloured by how it went, with the counts and the time beside it', () => {
  const html = runHtml(run());
  assert.match(html, /^<div class="trun bad( fresh)?"><span class="tbar"><i class="c p"><\/i><i class="c f"><\/i><i class="c s"><\/i><i class="c p"><\/i><\/span>/);
  assert.match(html, /<b class="np">2<\/b> 過 · <b class="nf">1<\/b> 沒過 · 1 略過 · 1\.2 秒/);
  assert.match(html, /沒過：rounds &lt;half&gt;/, 'names are escaped');
  assert.doesNotMatch(html, /style=/, 'the page drops style attributes');
  assert.match(runHtml(run({ failed: 0, cells: 'ppsp', failures: [] })), /^<div class="trun ok/);
});

test('testbar: a long run is a hundred cells shared out in proportion, a failure never rounded away', () => {
  const cells = cellsOf(run({ passed: 4998, failed: 1, skipped: 1, total: 5000, cells: '' }));
  assert.equal(cells.length, 100);
  assert.equal(cells.split('').filter((c) => c === 'f').length, 1);
  assert.equal(cells.split('').filter((c) => c === 's').length, 1);
  const html = runHtml(run({ passed: 498, failed: 0, skipped: 0, total: 498, cells: '', failures: [] }));
  assert.equal(count(html, 'p'), 100);
  assert.match(html, /<span class="tbar share">/, 'shared out: one solid bar, not a hundred thin cells');
  assert.match(runHtml(run({ ms: 43 })), / 43 ms</);
});

test('testbar: after an earlier run in the turn, it says how that one went; a run that went from red to all green is marked', () => {
  const after = runHtml(run({ failed: 0, cells: 'ppsp', failures: [], before: { passed: 1, failed: 2 } }));
  assert.match(after, /<span class="tprev">上一次 <b class="nf">2<\/b> 沒過<\/span>/);
  assert.match(after, /class="trun ok[^"]*\bgreened\b/);
  assert.doesNotMatch(runHtml(run({ before: { passed: 1, failed: 2 } })), /greened/);
});

test('testbar: only a line written in the last few seconds plays its entrance', () => {
  const now = Date.parse('2026-12-14T10:00:00Z');
  assert.equal(freshItem({ id: `i${(now - 1000).toString(36)}-3` }, now), true);
  assert.equal(freshItem({ id: `i${(now - 60000).toString(36)}-3` }, now), false);
  assert.equal(freshItem({ id: 'x' }, now), false);
});
