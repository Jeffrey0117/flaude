const test = require('node:test');
const assert = require('node:assert/strict');
const { readLimit, restNote, clock } = require('../lib/quota');
const { createOthers } = require('../lib/others');

const at = (h, m, day = 13) => new Date(2026, 11, day, h, m).getTime();
const CODEX = 'You\'ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 1:06 PM.';
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('readLimit: the time a model names is the time it comes back', () => {
  assert.deepEqual(readLimit(CODEX, at(11, 30)), { until: at(13, 6), guessed: false });
  // A time already past today is tomorrow's.
  assert.deepEqual(readLimit('usage limit reached, try again at 9:15 AM', at(22, 0)), { until: at(9, 15, 14), guessed: false });
  assert.deepEqual(readLimit('You have hit your usage limit. Try again at Dec 15th, 2026 8:00 AM.', at(11, 0)), { until: at(8, 0, 15), guessed: false });
  assert.deepEqual(readLimit('Rate limit exceeded. Try again in 2 hours 5 minutes.', at(11, 0)), { until: at(13, 5), guessed: false });
  assert.deepEqual(readLimit('quota exhausted', at(11, 0)), { until: at(11, 15), guessed: true });
});

test('readLimit: a failure that is not about a limit is not a rest', () => {
  assert.equal(readLimit('spawn codex ENOENT', at(11, 0)), null);
  assert.equal(readLimit('', at(11, 0)), null);
  assert.equal(readLimit('meeting at 1:06 PM', at(11, 0)), null);
});

test('the line shown in the column is short, in plain words, with the hour', () => {
  assert.equal(clock(at(13, 6), at(11, 0)), '13:06');
  assert.equal(clock(at(9, 5, 14), at(22, 0)), '12/14 09:05');
  assert.equal(restNote('codex', { until: at(13, 6), guessed: false }, at(11, 0), false), 'codex 額度用完，13:06 恢復');
  assert.equal(restNote('codex', { until: at(13, 6), guessed: false }, at(11, 0), true), 'codex 額度用完，13:06 恢復前先不問它');
  assert.equal(restNote('agy', { until: at(11, 15), guessed: true }, at(11, 0), false), 'agy 額度用完，11:15 再問它');
});

test('a model out of quota is told once, then left alone until the time it named', async () => {
  let now = at(11, 30);
  const asked = [];
  const others = createOthers({ emit: () => {}, now: () => now });
  others.setModels({ names: ['codex', 'agy'], ask: async ({ name }) => { asked.push(name); if (name === 'codex') throw new Error(CODEX); return '好'; } });
  others.ask({ conv: 'a', forId: 'u1', sentence: '一' });
  await settle();
  const first = others.snapshot('a').codex;
  assert.deepEqual([first.status, first.note, first.why], ['none', 'codex 額度用完，13:06 恢復', CODEX]);
  assert.equal(others.snapshot('a').agy.status, 'done');

  now = at(12, 0);
  others.ask({ conv: 'b', forId: 'u2', sentence: '二' });
  await settle();
  assert.deepEqual(asked, ['codex', 'agy', 'agy'], 'codex is not run again before 13:06, in any conversation');
  assert.deepEqual([others.snapshot('b').codex.status, others.snapshot('b').codex.note], ['resting', 'codex 額度用完，13:06 恢復前先不問它']);

  now = at(13, 7);
  others.ask({ conv: 'b', forId: 'u3', sentence: '三' });
  await settle();
  assert.deepEqual(asked.filter((name) => name === 'codex').length, 2, 'asked again once the time has passed');
});

test('an ordinary failure is one quiet line, and the model is asked again next time', async () => {
  const asked = [];
  const others = createOthers({ emit: () => {}, now: () => at(11, 0) });
  others.setModels({ names: ['agy'], ask: async () => { asked.push(1); throw new Error('timeout after 120s'); } });
  others.ask({ forId: 'u1', sentence: '一' });
  await settle();
  assert.deepEqual([others.snapshot().agy.status, others.snapshot().agy.note, others.snapshot().agy.why], ['none', 'agy 這次沒回答', 'timeout after 120s']);
  others.ask({ forId: 'u2', sentence: '二' });
  await settle();
  assert.equal(asked.length, 2);
});

test('a column says since when it has been waiting and answering', async () => {
  let now = 1000;
  const seen = [];
  const others = createOthers({ emit: (type, col) => seen.push([col.name, col.status, col.since]), now: () => now });
  let release;
  others.setModels({ names: ['codex', 'agy'], ask: ({ name }) => (name === 'codex' ? new Promise((resolve) => { release = resolve; }) : '好') });
  others.ask({ forId: 'u1', sentence: '一' });
  await settle();
  now = 4000;
  release('好');
  await settle();
  assert.deepEqual(seen.filter(([name]) => name === 'agy').map(([, status, since]) => [status, since]),
    [['waiting', 1000], ['running', 4000], ['done', 4000]]);
});
