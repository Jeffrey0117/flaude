const test = require('node:test');
const assert = require('node:assert/strict');
const { anchorOf, topFor, roomFor, pillOf, modeAfterScroll, MARGIN } = require('../public/follow.js');

// Rows as the thread lays them out: where each starts and how tall it is, in the scroller's own coordinates.
const ROWS = [{ id: 'a', top: 0, height: 300 }, { id: 'b', top: 300, height: 80 }, { id: 'c', top: 380, height: 900 }];

test('follow: the row being read is the first one whose bottom is below the top of the view, with how far down it starts', () => {
  assert.deepEqual(anchorOf(ROWS, 0), { id: 'a', offset: 0 });
  assert.deepEqual(anchorOf(ROWS, 320), { id: 'b', offset: -20 });
  assert.deepEqual(anchorOf(ROWS, 500), { id: 'c', offset: -120 });
  assert.equal(anchorOf([], 0), null);
});

test('follow: after the layout changes, the view moves by exactly what moved that row, so it stays where the eye was', () => {
  const folded = [{ id: 'a', top: 0, height: 40 }, { id: 'b', top: 40, height: 80 }, { id: 'c', top: 120, height: 900 }];
  assert.equal(topFor({ id: 'c', offset: -120 }, folded), 240);
  assert.equal(topFor({ id: 'gone', offset: 0 }, folded), null, 'a row that is gone keeps the view as it is');
});

test('follow: the room under his sentence lets it stand at the top while the answer is still short, and shrinks as the answer grows', () => {
  // A 600 px view, his sentence at 1000: with 100 px under it, 500 - MARGIN more is needed to scroll it up.
  assert.equal(roomFor({ view: 600, sentenceTop: 1000, contentEnd: 1100 }), 600 - 100 - MARGIN);
  assert.equal(roomFor({ view: 600, sentenceTop: 1000, contentEnd: 2000 }), 0);
});

test('follow: the pill shows while the end is out of sight: still writing, or written', () => {
  assert.equal(pillOf({ busy: true, top: 0, view: 600, height: 2000, room: 0 }), '↓ 還在寫');
  assert.equal(pillOf({ busy: false, top: 0, view: 600, height: 2000, room: 0 }), '↓ 到最新');
  assert.equal(pillOf({ busy: true, top: 1400, view: 600, height: 2000, room: 0 }), '', 'at the end');
  assert.equal(pillOf({ busy: true, top: 1000, view: 600, height: 2000, room: 400 }), '', 'what is below is only the empty room');
});

test('follow: his own scroll up ends following; reaching the real end by himself starts it again', () => {
  assert.equal(modeAfterScroll('end', { top: 900, was: 1000, view: 600, height: 1600, room: 0 }), 'free');
  assert.equal(modeAfterScroll('pin', { top: 1100, was: 1000, view: 600, height: 2000, room: 0 }), 'free', 'reading on down leaves the pin');
  assert.equal(modeAfterScroll('free', { top: 1398, was: 1300, view: 600, height: 2000, room: 0 }), 'end');
  assert.equal(modeAfterScroll('free', { top: 1400, was: 1300, view: 600, height: 2000, room: 300 }), 'free', 'the empty room is not the end');
});

test('follow: a view the browser pulled up because the page got taller or the thread shorter is not his scroll', () => {
  const { isClamp } = require('../public/follow.js');
  // The working line went away: 40 px more view, so the furthest the view can go is 40 px less.
  assert.equal(isClamp({ top: 7994, was: 8034, view: 788, height: 8782 }), true);
  assert.equal(isClamp({ top: 7900, was: 8034, view: 788, height: 8782 }), false, 'above the furthest point: he scrolled');
  assert.equal(isClamp({ top: 8040, was: 8034, view: 788, height: 8828 }), false, 'down is never the browser');
});

test('follow: a key that moves the thread up is his intent to read above, at once', () => {
  const { upward } = require('../public/follow.js');
  ['PageUp', 'ArrowUp', 'Home'].forEach((key) => assert.equal(upward({ key }), true, key));
  ['PageDown', 'ArrowDown', 'End', 'a'].forEach((key) => assert.equal(upward({ key }), false, key));
  assert.equal(upward({ key: 'ArrowUp', altKey: true }), false, 'Alt+arrow moves the focus, not the thread');
});

test('follow: Alt+End goes to the latest and follows it; the help sheet says so with End', () => {
  const { actionOf, KEYS } = require('../public/keys.js');
  assert.deepEqual(actionOf({ altKey: true, code: 'End' }), { name: 'latest' });
  assert.ok(KEYS.some((row) => row.keys === 'Alt+End' && row.does.includes('End')));
});

test('follow: the row he reads is the one across a line a third down the view, with the next few as stand-ins for when it folds away', () => {
  const { anchorsOf } = require('../public/follow.js');
  // His sentence at the top, three tool lines, then the answer: the reading line (top + 200) falls in a tool line.
  const rows = [{ id: 'q', top: 1000, height: 40 }, { id: 't1', top: 1040, height: 60 }, { id: 't2', top: 1100, height: 60 }, { id: 't3', top: 1160, height: 60 }, { id: 'a', top: 1220, height: 1400 }];
  const anchors = anchorsOf(rows, 1000, 200);
  assert.deepEqual(anchors.map((one) => one.id), ['t3', 'a']);
  // The turn ends: the tool lines fold to nothing and are no longer rows; the answer is where the eye was.
  const folded = [{ id: 'q', top: 1000, height: 40 }, { id: 'a', top: 1040, height: 1400 }];
  assert.equal(topFor(anchors, folded), 1000 - 180, 'the answer stands at the same y as before');
});
