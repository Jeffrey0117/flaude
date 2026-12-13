/**
 * Select text in an answer, and a small button by the selection (or Alt+Q) puts it in the input line as a quote.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Ask = require('../public/askabout.js');
const md = require('../public/md.js');

test('what was selected becomes the quote: trimmed, its lines kept, cut when very long, nothing when empty', () => {
  assert.equal(Ask.quoteOf('  第一行\n第二行  \n'), '第一行\n第二行');
  assert.equal(Ask.quoteOf('   \n '), '');
  assert.equal(Ask.quoteOf(null), '');
  const long = Ask.quoteOf('字'.repeat(md.QUOTE_MAX + 500));
  assert.ok(Array.from(long).length <= md.QUOTE_MAX);
});

test('the button stands just under the end of the selection and never leaves the page', () => {
  const view = { w: 1000, h: 600 };
  const size = { w: 60, h: 24 };
  assert.deepEqual(Ask.placeNear({ right: 400, bottom: 200, top: 180 }, view, size), { left: 400, top: 204 });
  // At the right edge it is pulled in; at the foot of the page it goes above the selection.
  assert.deepEqual(Ask.placeNear({ right: 990, bottom: 200, top: 180 }, view, size), { left: 936, top: 204 });
  assert.deepEqual(Ask.placeNear({ right: 400, bottom: 590, top: 570 }, view, size), { left: 400, top: 542 });
  assert.deepEqual(Ask.placeNear({ right: -20, bottom: 10, top: -10 }, view, size), { left: 4, top: 14 });
});

test('where a selection belongs: an answer in a tile, the list\'s right side, a side column; nowhere else', () => {
  const el = (classes, parent = null, data = {}) => ({ classes, parentElement: parent, dataset: data, id: classes.find((c) => c.startsWith('#')) ? classes.find((c) => c.startsWith('#')).slice(1) : '',
    closest(sel) { let at = this; while (at) { if (sel.split(',').map((one) => one.trim()).some((one) => at.classes.includes(one))) return at; at = at.parentElement; } return null; } });
  const tile = el(['.tile']);
  const thread = el(['.thread'], tile);
  const para = el(['.blk'], thread);
  assert.deepEqual(Ask.areaOf(para, para), { kind: 'tile', el: tile });
  const side = el(['.side'], null, { col: 'codex' });
  const sideThread = el(['.thread'], side);
  assert.deepEqual(Ask.areaOf(sideThread, sideThread), { kind: 'side', el: side, source: 'codex' });
  const peek = el(['#peek']);
  const inPeek = el(['.thread'], peek);
  assert.deepEqual(Ask.areaOf(inPeek, inPeek), { kind: 'list', el: peek });
  // A selection that runs from one place into another, or lies in the bar or an input, is nobody's.
  assert.equal(Ask.areaOf(para, sideThread), null);
  assert.equal(Ask.areaOf(el(['.box'], tile), el(['.box'], tile)), null);
  assert.equal(Ask.areaOf(null, para), null);
});
