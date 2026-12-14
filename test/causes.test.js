const test = require('node:test');
const assert = require('node:assert/strict');
const { explain, outlineText, chainText } = require('../lib/causes');
const { checkReport } = require('../lib/readback');

// What the harness reported for each fixture document, laid out in a real browser 600 px wide
// (dev/capture-causes.js makes these again).
const fixture = (name) => checkReport(require(`./fixtures/causes/${name}.json`));
const told = (name, n = 0) => { const r = fixture(name); return explain(r.problems[n], r.frame).join('\n'); };

test('causes: a flex child that will not shrink is named, with the pixels it is past each ancestor and why', () => {
  const text = told('flex');
  assert.match(text, /^Wider than its container: p\.link \[176,16 675×18\] reaches x=851; past div\.row by 251 px, body by 251 px, the frame \(600 px\) by 251 px\./);
  assert.match(text, /div\.main is a flex item of div\.row \(flex: 1 1 0%\) with min-width: auto, so it is not shrunk below its content's minimum width: 675 px wide where div\.row's content box is 560 px/);
  assert.match(text, /p\.link holds an unbroken string of 86 characters \("https:\/\/example\.com\/averylong[^"]*"\); overflow-wrap: normal and word-break: normal do not break it/);
  assert.match(text, /\n {2}div\.row \[0,0 600×50\] display:flex row nowrap; gap 16px; width 560px \(its styles\); box-sizing content-box; padding 0 20 0 20/);
});

test('causes: nowrap text is said as nowrap, and clipped text gets its scroll and client sizes', () => {
  const wide = told('nowrap', 0);
  assert.match(wide, /^Wider than its container: span\.tag \[0,0 480×17\] reaches x=480; past div\.tags by 180 px\./);
  assert.match(wide, /span\.tag has white-space: nowrap, which keeps its text on one line: 480 px where div\.tags's content box is 300 px/);
  const clipped = told('nowrap', 1);
  assert.match(clipped, /^Text clipped: h2\.title \[0,18 200×30\]: scrollWidth \d+ > clientWidth 200 \(scrollHeight 30, clientHeight 30\); overflow-x hidden; text-overflow ellipsis; white-space nowrap; font-size 24px; line-height 30px\./);
});

test('causes: an image without max-width is said with its natural size', () => {
  const text = told('image');
  assert.match(text, /^Wider than its container: img\.hero \[17,17 800×300\] reaches x=817; past div\.card by 463 px, body by 217 px, the frame \(600 px\) by 217 px\./);
  assert.match(text, /img\.hero has max-width: none and its natural size is 800×300, where div\.card's content box is 320 px/);
});

test('causes: a container of floats or absolute children with no height says what its children are', () => {
  assert.match(told('zero', 0), /^Zero height: div\.gallery \[0,0 600×0\] holds visible children, and all 3 shown are floated \(float: left\); floats do not give their container height\./);
  assert.match(told('zero', 1), /^Zero height: div\.hero \[0,0 600×0\] holds visible children, and all 2 shown are position: absolute; absolutely positioned boxes are out of the flow and give their container no height\./);
});

test('causes: the outline is the tree as laid out, indented, with its cap said', () => {
  const r = fixture('flex');
  assert.deepEqual(outlineText(r.outline, r.outlineLeft), ['div.row [0,0 600×50]', '  nav.side [20,0 140×50]', '  div.main [176,0 675×50]', '    p.link [176,16 675×18]']);
  assert.match(outlineText(r.outline, 12).pop(), /12 more elements not listed/);
  assert.equal(chainText(r.problems[0].chain).length, 4);
});

test('causes: a report from the page is held to its shapes', () => {
  const r = checkReport({ problems: [{ kind: 'evil', chain: [] }, { kind: 'wide', chain: [{ tag: 'div', box: [1, 2, 3, 4], display: 'x'.repeat(500), set: { width: '9px', onclick: 'no' }, margin: [1, 2, 3, 4, 5] }] }] });
  assert.equal(r.problems.length, 1);
  const one = r.problems[0].chain[0];
  assert.equal(one.display.length, 120);
  assert.deepEqual(one.set, { width: '9px' });
  assert.deepEqual(one.margin, [1, 2, 3, 4]);
});

test('causes: other elements reaching the same edge are named with their own facts', () => {
  const text = told('twin');
  assert.match(text, /^Wider than its container: p\.(ref|meta) /);
  assert.match(text, /\nAlso reaching x=\d+: p\.(meta|ref) \[[^\]]+\]/);
  assert.match(text, /p\.meta has white-space: nowrap/);
  assert.match(text, /p\.ref holds an unbroken string/);
  assert.doesNotMatch(text, /Also reaching x=\d+: h1/, 'a block that only fills its parent is no cause');
});
