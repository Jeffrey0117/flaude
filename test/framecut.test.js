// A tile's header stands in a real gap of its frame line: no patch behind the words (public/framecut.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { rangesOf, cutMask } = require('../public/framecut.js');
const { gaugeOf, gaugeHtml } = require('../public/turnline.js');

const style = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const rule = (selector) => (new RegExp(`^${selector.replace(/[.:>()*+]/g, '\\$&')} \\{([^}]*)\\}`, 'm').exec(style) || [])[1] || '';

test('frame cut: the gaps are where the header pieces stand, a little wider, merged when they touch', () => {
  // The wrapper starts 12 px left of the frame; pieces are given in page pixels.
  const ranges = rangesOf({ left: 100, width: 600 }, [{ left: 120, right: 160 }, { left: 500, right: 580 }, { left: 585, right: 640 }], 6);
  assert.deepEqual(ranges, [[14, 66], [394, 546]]);
  assert.deepEqual(rangesOf({ left: 100, width: 600 }, [], 6), []);
  assert.deepEqual(rangesOf({ left: 100, width: 600 }, [{ left: 0, right: 2000 }], 6), [[0, 600]], 'never past the frame');
});

test('frame cut: the mask hides the line only in the top and bottom bands, in the gaps', () => {
  const mask = cutMask([[14, 66], [394, 546]], [], 15);
  assert.equal(mask, 'linear-gradient(to right, #000 0px 14px, transparent 14px 66px, #000 66px 394px, transparent 394px 546px, #000 546px) top / 100% 15px no-repeat, linear-gradient(#000 0 0) center / 100% calc(100% - 30px) no-repeat, linear-gradient(#000 0 0) bottom / 100% 15px no-repeat');
  assert.equal(cutMask([], [[200, 300]], 15), 'linear-gradient(#000 0 0) top / 100% 15px no-repeat, linear-gradient(#000 0 0) center / 100% calc(100% - 30px) no-repeat, linear-gradient(to right, #000 0px 200px, transparent 200px 300px, #000 300px) bottom / 100% 15px no-repeat', 'the bottom label stands in a gap of the bottom line');
  assert.equal(cutMask([], [], 15), 'none');
});

test('frame cut: the bottom label is words in a gap, not a filled box with a border', () => {
  const label = rule('.label');
  assert.ok(!/background|box-shadow/.test(label), label);
  assert.match(label, /border: 0/);
  assert.ok(!/background/.test(rule('.tile.focused .label')), rule('.tile.focused .label'));
  assert.match(rule('.tile:not(.focused) .label'), /opacity: \.\d+/);
});

test('frame cut: no patch behind the header words, and the line itself is cut', () => {
  // Nothing behind a header piece paints anything.
  assert.ok(!/background/.test(rule('.th > span')), rule('.th > span'));
  assert.ok(!/content: ""/.test(rule('.th::before')), 'the old notch marks are gone');
  // The frame keeps its place but draws no line of its own; the line is .edge, inside the cut.
  assert.match(rule('.frame'), /border: 1px solid transparent/);
  assert.match(rule('.cut'), /position: absolute/);
  assert.match(rule('.edge'), /border: 1px solid/);
  // The glass reaches under the line too, so a gap shows the same glass as the pane below it.
  assert.match(rule('.frame::before'), /inset: -1px/);
  // An unfocused tile's header is quieter than the focused one's.
  assert.match(rule('.tile:not(.focused) .th'), /opacity: \.\d+/);
  const tile = fs.readFileSync(path.join(__dirname, '..', 'public', 'tile.js'), 'utf8');
  assert.match(tile, /<div class="cut" aria-hidden="true"><div class="edge"><\/div><div class="glow"><\/div><\/div>/);
});

test('frame cut: fewer words: the gauge alone; its figure only past the first warning or on hover', () => {
  assert.equal(gaugeOf({ baggage: 175000, relayAt: 350000, level: 'ok' }).figure, '18 萬');
  assert.match(gaugeHtml(), /class="bn"/);
  assert.match(rule('.th .bag .bn'), /display: none/);
  assert.match(rule('.th .bag:hover .bn, .th .bag.yellow .bn, .th .bag.red .bn'), /display: inline/);
});

test('frame cut: 未讀 on the label is green words, not a green box', () => {
  const unread = rule('.label .ub');
  assert.match(unread, /background: none/);
  assert.match(unread, /color: var\(--green\)/);
});
