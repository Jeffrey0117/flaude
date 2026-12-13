const test = require('node:test');
const assert = require('node:assert/strict');
const { openHere, browserCommand } = require('../lib/here');

function fake({ up = true, comesUp = true } = {}) {
  const log = [];
  let running = up;
  return { log,
    deps: {
      alive: async () => running,
      start: () => { log.push('start'); if (comesUp) running = true; },
      post: async (path, body) => { log.push(['post', path, body]); return { id: 'c-1' }; },
      show: (url) => { log.push(['show', url]); },
      sleep: async () => undefined,
    } };
}

test('flaude <folder>: a work tile on that folder in the Flaude that is running, and the page is brought up', async () => {
  const f = fake();
  const made = await openHere({ dir: 'C:\\code\\site', url: 'http://127.0.0.1:4497', ...f.deps });
  assert.deepEqual(made, { id: 'c-1', url: 'http://127.0.0.1:4497', started: false });
  assert.deepEqual(f.log, [['post', '/api/new', { cwd: 'C:\\code\\site' }], ['show', 'http://127.0.0.1:4497']]);
});

test('flaude <folder>: with no Flaude running it is started first, in the background', async () => {
  const f = fake({ up: false });
  const made = await openHere({ dir: '/home/me/site', url: 'http://127.0.0.1:4497', ...f.deps });
  assert.equal(made.started, true);
  assert.deepEqual(f.log.map((one) => (Array.isArray(one) ? one[0] : one)), ['start', 'post', 'show']);
});

test('flaude <folder>: a Flaude that does not come up is said so, and nothing is opened', async () => {
  const f = fake({ up: false, comesUp: false });
  await assert.rejects(openHere({ dir: '/x', url: 'http://127.0.0.1:4497', waitMs: 500, stepMs: 250, ...f.deps }), /did not come up/);
  assert.deepEqual(f.log, ['start']);
});

test('flaude <folder>: the page is not brought up when asked not to', async () => {
  const f = fake();
  await openHere({ dir: '/x', url: 'http://127.0.0.1:4497', quiet: true, ...f.deps });
  assert.deepEqual(f.log.map((one) => one[0]), ['post']);
});

test('the command that brings a page up, by system; the address is never handed to a shell to read', () => {
  assert.deepEqual(browserCommand('win32', 'http://127.0.0.1:4497'), ['rundll32', ['url.dll,FileProtocolHandler', 'http://127.0.0.1:4497']]);
  assert.deepEqual(browserCommand('darwin', 'http://127.0.0.1:4497'), ['open', ['http://127.0.0.1:4497']]);
  assert.deepEqual(browserCommand('linux', 'http://127.0.0.1:4497'), ['xdg-open', ['http://127.0.0.1:4497']]);
});
