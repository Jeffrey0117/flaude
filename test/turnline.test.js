/**
 * The turn's own progress: a line under the tile's top edge that breathes while Claude works and runs out to
 * full when the answer lands; the baggage figure is a small gauge that fills and turns yellow, then red.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { gaugeOf, phaseOf, gaugeHtml } = require('../public/turnline.js');

test('turnline: the gauge fills toward the relay point and takes the level\'s colour', () => {
  assert.deepEqual(gaugeOf({ baggage: 175000, relayAt: 350000, level: 'ok' }), { fill: 0.5, level: 'ok', text: '行李 18 萬', figure: '18 萬' });
  assert.equal(gaugeOf({ baggage: 900000, relayAt: 350000, level: 'red' }).fill, 1);
  assert.equal(gaugeOf({ baggage: 35000, relayAt: 0, level: 'yellow' }).fill, 0.1, 'no relay point known: the usual one');
  assert.equal(gaugeOf({ baggage: 35000, relayAt: 0, level: 'yellow' }).level, 'yellow');
  assert.equal(gaugeOf({ baggage: 0, relayAt: 350000, level: 'ok' }), null);
});

test('turnline: the gauge is drawn with classes, its fill set by script (the page drops style attributes)', () => {
  assert.equal(gaugeHtml(), '<span class="bn"></span><span class="gauge" aria-hidden="true"><i></i></span>');
});

test('turnline: the line works while the turn does, lands once when it ends, and is still on a page just opened', () => {
  assert.equal(phaseOf(undefined, true), 'work');
  assert.equal(phaseOf(undefined, false), '');
  assert.equal(phaseOf(false, true), 'work');
  assert.equal(phaseOf(true, true), 'work');
  assert.equal(phaseOf(true, false), 'land');
  assert.equal(phaseOf(false, false), '');
});
