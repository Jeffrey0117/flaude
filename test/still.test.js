'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { oneTime, settle } = require('../public/still.js');

const anim = (iterations, playState = 'running') => {
  const one = { playState, finished: 0, effect: { getTiming: () => ({ iterations }) } };
  return { ...one, finish() { this.finished += 1; } };
};

test('still: a rise, a settle and a landing play once; a sweep that goes round is left alone', () => {
  assert.equal(oneTime(anim(1)), true);
  assert.equal(oneTime(anim(3)), true);
  assert.equal(oneTime(anim(Infinity)), false);
  assert.equal(oneTime(anim(1, 'finished')), false, 'one that is over is not ended again');
  assert.equal(oneTime({ playState: 'running', effect: null }), false);
});

test('still: what comes back into sight stands as it was left: its one-time movement is ended, not played again', () => {
  const rise = anim(1);
  const tick = anim(1);
  const sweep = anim(Infinity);
  const el = { getAnimations: (opts) => { assert.deepEqual(opts, { subtree: true }); return [rise, tick, sweep]; } };
  assert.equal(settle(el), 2);
  assert.deepEqual([rise.finished, tick.finished, sweep.finished], [1, 1, 0]);
  assert.equal(settle({}), 0, 'a page that cannot say what moves is left as it is');
});

test('still: a tile brought back, and a run of tool lines unfolded, are settled', () => {
  const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'public', name), 'utf8');
  assert.match(read('tile.js'), /if \(back\) root\.FlaudeStill\.settle\(el\);/);
  // Only the lines that were folded away: a bar still filling elsewhere in the thread is not cut short.
  assert.match(read('fold.js'), /away\.forEach\(\(row\) => still\.settle\(row\)\)/);
  const page = read('index.html');
  assert.ok(page.indexOf('/still.js') > 0 && page.indexOf('/still.js') < page.indexOf('/fold.js'), 'loaded before what uses it');
});
