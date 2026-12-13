const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { arrange, columns, firstFor, neighbour } = require('../public/layout.js');
const spaces = require('../public/spaces.js');
const { actionOf, KEYS, HINTS } = require('../public/keys.js');
const { createWorkspace } = require('../lib/workspace');
const { createStore } = require('../lib/store');
const { createOthers } = require('../lib/others');
const { checkMode } = require('../lib/http');

const key = (code, mods = {}) => ({ code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });
const BOX = { w: 1200, h: 800 };

test('scroll: columns stand in a row, full height, as many to a screen as asked for', () => {
  const two = columns(4, BOX, { first: 0, cols: 2 });
  assert.deepEqual(two.map((rect) => [rect.x, rect.y, rect.w, rect.h]), [[0, 0, 600, 800], [600, 0, 600, 800], [1200, 0, 600, 800], [1800, 0, 600, 800]]);
  assert.deepEqual(two.map((rect) => rect.off), [false, false, true, true]);
  assert.ok(two.every((rect) => rect.hidden === false), 'a column off the screen is still laid out, so an answer keeps streaming into it');
  const three = columns(4, BOX, { first: 1, cols: 3 });
  assert.deepEqual(three.map((rect) => rect.x), [-400, 0, 400, 800]);
  assert.deepEqual(three.map((rect) => rect.off), [true, false, false, false]);
  assert.deepEqual(columns(5, BOX, { first: 3, cols: 1 }).map((rect) => rect.x), [-3600, -2400, -1200, 0, 1200]);
});

test('scroll: fewer columns than asked for share the whole width', () => {
  assert.deepEqual(columns(1, BOX, { first: 0, cols: 3 }).map((rect) => [rect.x, rect.w, rect.off]), [[0, 1200, false]]);
  assert.deepEqual(columns(2, BOX, { first: 0, cols: 3 }).map((rect) => rect.w), [600, 600]);
  assert.deepEqual(columns(0, BOX, { first: 0, cols: 2 }), []);
});

test('scroll: tiles keep their places in screenfuls; the view shows the screenful that holds the focused one', () => {
  const inView = (focus, count, cols) => { const first = firstFor(0, focus, count, cols); return Array.from({ length: Math.min(count, cols) }, (_, i) => first + i + 1); };
  // Four tiles, two to a screen: [1 2] [3 4]. Going left from 4, nothing moves until 2, and then 2 is on the right.
  assert.deepEqual(inView(3, 4, 2), [3, 4]);
  assert.deepEqual(inView(2, 4, 2), [3, 4], '4 to 3: nothing moves');
  assert.deepEqual(inView(1, 4, 2), [1, 2], '3 to 2: the view turns, and 2 is on the right');
  assert.deepEqual(inView(0, 4, 2), [1, 2]);
  assert.deepEqual(inView(2, 4, 2), [3, 4], 'and back: 3 is on the left');
  // Where the view stood before does not matter: a tile is always found in the same place.
  assert.equal(firstFor(3, 1, 5, 2), firstFor(0, 1, 5, 2));
  // The last screenful is not left half empty: the last tile is at the right edge with its neighbours.
  assert.deepEqual(inView(4, 5, 2), [4, 5]);
  assert.deepEqual(inView(3, 5, 2), [3, 4]);
  assert.deepEqual(inView(6, 7, 3), [5, 6, 7]);
  assert.deepEqual(inView(4, 7, 3), [4, 5, 6]);
  assert.deepEqual(inView(2, 7, 3), [1, 2, 3]);
  // One to a screen, fewer tiles than columns, none at all, no focus.
  assert.deepEqual(inView(2, 3, 1), [3]);
  assert.deepEqual(inView(1, 2, 3), [1, 2]);
  assert.equal(firstFor(4, 0, 1, 2), 0);
  assert.equal(firstFor(7, -1, 0, 2), 0);
  assert.equal(firstFor(2, -1, 5, 2), 2, 'nothing focused: the view stays where it was');
  assert.equal(firstFor(9, -1, 5, 2), 3);
});

test('scroll: the page arranges by the layout of the workspace; filled or narrow, one tile shows in either', () => {
  const scroll = arrange(3, BOX, { focus: 2, layout: 'scroll', cols: 2, first: 1 });
  assert.deepEqual(scroll.map((rect) => [rect.x, rect.w, rect.off]), [[-600, 600, true], [0, 600, false], [600, 600, false]]);
  const tiling = arrange(3, BOX, { focus: 2, layout: 'tiling' });
  assert.deepEqual(tiling.map((rect) => rect.w), [600, 600, 600]);
  assert.deepEqual(tiling.map((rect) => rect.h), [800, 400, 400]);
  assert.deepEqual(arrange(3, BOX, { focus: 1, full: true, layout: 'scroll', cols: 2, first: 0 }).map((rect) => rect.hidden), [true, false, true]);
  assert.deepEqual(arrange(3, { w: 500, h: 800 }, { focus: 0, layout: 'scroll', cols: 3, first: 0 }).map((rect) => rect.hidden), [false, true, true]);
});

test('scroll: left and right go along the row, onto columns off the screen too, and stop at the ends', () => {
  const rects = columns(4, BOX, { first: 0, cols: 2 });
  assert.equal(neighbour(rects, 1, 'right'), 2);
  assert.equal(neighbour(rects, 2, 'left'), 1);
  assert.equal(neighbour(rects, 0, 'left'), 0);
  assert.equal(neighbour(rects, 3, 'right'), 3);
  assert.equal(neighbour(rects, 1, 'up'), 1);
});

test('modes: a workspace is tiling with two columns until told otherwise, and only what differs is kept', () => {
  assert.deepEqual(spaces.modeOf({}, 3), { layout: 'tiling', cols: 2 });
  const scrolling = spaces.withMode({}, 3, { layout: 'scroll' });
  assert.deepEqual(scrolling, { 3: { layout: 'scroll', cols: 2 } });
  assert.deepEqual(spaces.withMode(scrolling, 3, { cols: 3 }), { 3: { layout: 'scroll', cols: 3 } });
  assert.deepEqual(spaces.withMode(scrolling, 3, { layout: 'tiling' }), {}, 'back to the default: nothing to remember');
  assert.equal(spaces.withMode(scrolling, 3, { layout: 'floating' }), scrolling);
  assert.equal(spaces.withMode(scrolling, 3, { cols: 4 }), scrolling);
  assert.equal(spaces.withMode(scrolling, 12, { cols: 1 }), scrolling);
  assert.deepEqual([spaces.nextLayout('tiling'), spaces.nextLayout('scroll')], ['scroll', 'tiling']);
  assert.deepEqual([spaces.nextCols(1), spaces.nextCols(2), spaces.nextCols(3)], [2, 3, 1]);
  assert.deepEqual(spaces.tidyModes({ 2: { layout: 'scroll', cols: 3 }, 4: { layout: 'nope', cols: 9 }, 11: { layout: 'scroll', cols: 1 }, 5: null }),
    { 2: { layout: 'scroll', cols: 3 } });
  assert.deepEqual(spaces.tidyModes(undefined), {});
});

test('bar: the first five numbers are always there, as on Omarchy\'s bar, with any further one that holds something', () => {
  const held = { 1: { tiles: ['a'], focus: 'a', full: false }, 7: { tiles: ['b'], focus: 'b', full: false } };
  const convs = { a: { unreadAt: 0, mode: 'idle' }, b: { unreadAt: 5, mode: 'idle' } };
  const bar = spaces.bar(held, 2, convs, { 2: { layout: 'scroll', cols: 3 } });
  assert.deepEqual(bar.map((one) => one.n), [1, 2, 3, 4, 5, 7]);
  assert.deepEqual(bar.map((one) => one.occupied), [true, false, false, false, false, true]);
  assert.deepEqual(bar[1], { n: 2, current: true, occupied: false, dot: '', layout: 'scroll', cols: 3 });
  assert.deepEqual(bar[5], { n: 7, current: false, occupied: true, dot: 'unread', layout: '', cols: 0 });
  assert.deepEqual(spaces.bar({}, 9, {}, {}).map((one) => one.n), [1, 2, 3, 4, 5, 9]);
  assert.equal(spaces.bar({}, 1, {}, {})[0].layout, 'tiling');
});

test('keys: Alt+L changes the layout as Super+L does in Omarchy, Alt+D the columns; the arrows alone move among tiles', () => {
  assert.deepEqual(actionOf(key('KeyL', { altKey: true })), { name: 'layout' });
  assert.deepEqual(actionOf(key('KeyD', { altKey: true })), { name: 'cols' });
  assert.deepEqual(actionOf(key('KeyH', { altKey: true })), { name: 'time' }, 'H is the hours (the time sheet), not a direction');
  assert.equal(actionOf(key('KeyK', { altKey: true })), null);
  assert.deepEqual(actionOf(key('KeyJ', { altKey: true })), { name: 'day' }, "J is the day's sheet, not a direction");
  assert.deepEqual(actionOf(key('ArrowRight', { altKey: true })), { name: 'focus', dir: 'right' });
  assert.deepEqual(actionOf(key('ArrowLeft', { altKey: true, shiftKey: true })), { name: 'swap', dir: 'left' });
  assert.ok(KEYS.some((row) => row.keys === 'Alt+L'));
  assert.ok(KEYS.some((row) => row.keys === 'Alt+D'));
  assert.ok(HINTS.some(([keys]) => keys === 'Alt+L'));
});

function setup(dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaude-scroll-'))) {
  const events = [];
  const emit = (type, data) => events.push({ type, data });
  const spawnClaude = () => ({ send() {}, interrupt() {}, close() {} });
  let seq = 0;
  const ws = createWorkspace({ store: createStore(dataDir), emit, others: createOthers({ emit }), spawnClaude, relayAt: 250000,
    homeDir: 'C:\\home', chatDir: 'C:\\data\\chat', saveBaton: () => 'b.md', sessions: { list: async () => [], load: async () => null },
    newConvId: () => { seq += 1; return `c-m${seq}`; }, keepImage: () => 'i', saveDelayMs: 0 });
  return { ws, events, dataDir };
}

test('workspace: the layout and the columns belong to one workspace, are announced, and survive a restart', () => {
  const t = setup();
  assert.deepEqual(t.ws.snapshot().modes, {});
  assert.equal(t.ws.setMode({ layout: 'scroll' }), true);
  t.ws.goSpace(4);
  assert.equal(t.ws.setMode({ layout: 'scroll', cols: 3 }), true);
  assert.equal(t.ws.setMode({ n: 6, cols: 1 }), true, 'an empty workspace remembers too');
  assert.equal(t.ws.setMode({ layout: 'spiral' }), false);
  assert.deepEqual(t.ws.snapshot().modes, { 1: { layout: 'scroll', cols: 2 }, 4: { layout: 'scroll', cols: 3 }, 6: { layout: 'tiling', cols: 1 } });
  const told = t.events.filter((event) => event.type === 'workspace').pop();
  assert.deepEqual(told.data.modes[4], { layout: 'scroll', cols: 3 });
  t.ws.shutdown();
  const again = setup(t.dataDir);
  assert.deepEqual(again.ws.snapshot().modes, { 1: { layout: 'scroll', cols: 2 }, 4: { layout: 'scroll', cols: 3 }, 6: { layout: 'tiling', cols: 1 } });
});

test('http: a mode names a layout, a number of columns, or both; and may name its workspace', () => {
  assert.deepEqual(checkMode({ layout: 'scroll' }), { ok: true, value: { n: 0, layout: 'scroll' } });
  assert.deepEqual(checkMode({ n: 3, cols: 3 }), { ok: true, value: { n: 3, cols: 3 } });
  assert.deepEqual(checkMode({ layout: 'tiling', cols: 1 }), { ok: true, value: { n: 0, layout: 'tiling', cols: 1 } });
  assert.equal(checkMode({}).ok, false);
  assert.equal(checkMode({ layout: 'floating' }).ok, false);
  assert.equal(checkMode({ cols: 4 }).ok, false);
  assert.equal(checkMode({ cols: '2' }).ok, false);
  assert.equal(checkMode({ n: 10, cols: 2 }).ok, false);
});

test('focus follows the pointer only when the pointer itself has moved, and not in the middle of a drag', () => {
  const { pointerMoved } = require('../public/layout.js');
  const at = { x: 100, y: 100 };
  assert.equal(pointerMoved(at, { x: 100, y: 100 }, 0), false, 'the layout shifted under a still pointer');
  assert.equal(pointerMoved(at, { x: 102, y: 101 }, 0), false, 'a tremble is not a move');
  assert.equal(pointerMoved(at, { x: 106, y: 100 }, 0), true);
  assert.equal(pointerMoved(at, { x: 100, y: 95 }, 0), true);
  assert.equal(pointerMoved(at, { x: 300, y: 100 }, 1), false, 'a button is down: a selection is being dragged');
  assert.equal(pointerMoved(null, { x: 300, y: 100 }, 0), false, 'first sight of the pointer: where it rests is not a move');
});
