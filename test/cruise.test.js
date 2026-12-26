/** 巡航 (lib/cruise.js): which stopped tiles are put away, which stay, and the summary (public/cruisetile.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCruise, endingOf, leftAlone, byRule, readVerdict } = require('../lib/cruise');
const { createWorkspace } = require('../lib/workspace');
const { createStore } = require('../lib/store');
const { createOthers } = require('../lib/others');
const { createUpdateRoutes } = require('../lib/updateroutes');
const { claudeArgs } = require('../lib/claude');
const { tidy } = require('../lib/tidy');
const Tile = require('../public/cruisetile.js');
const { tempDir } = require('./fixtures/tmp');

const NOW = Date.now();
const OLD = NOW - 3600000;
const user = { id: 'u', kind: 'user', text: '做這個' };
const say = (text, id = 'a') => ({ id, kind: 'text', text });

/** A workspace with a tile for each answer, and an empty one in front. */
function desk(answers, { ask = async () => '{"verdict":"unsure"}', drafted = () => false, more = {} } = {}) {
  const dir = tempDir('flaude-cruise-');
  const store = createStore(dir);
  const ids = Object.keys(answers);
  const state = (items) => ({ cwd: dir, chat: false, sessionId: null, started: false, turns: 1, baggage: 0, lastMsgId: '', era: 0, blockedUntilTurn: 0, baton: '', items });
  ids.forEach((id) => store.forConv(id, {}).save(state(Array.isArray(answers[id]) ? answers[id] : [user, say(answers[id])])));
  store.saveWorkspace({ space: 1, spaces: { 1: { tiles: ids, focus: ids[0], full: false } }, workDir: dir,
    convs: Object.fromEntries(ids.map((id, slot) => [id, { name: id, title: '', slot, at: OLD, unreadAt: OLD, sessionIds: [], summary: {}, ...(more[id] || {}) }])) });
  const ws = createWorkspace({ store, emit: () => {}, others: createOthers({ emit: () => {} }), spawnClaude: () => ({ send() {}, interrupt() {}, close() {} }),
    relayAt: 250000, homeDir: dir, chatDir: dir, saveBaton: () => 'b.md', sessions: { list: async () => [], load: async () => null }, keepImage: () => 'i', saveDelayMs: 0 });
  const asked = [];
  const make = () => createCruise({ workspace: ws, dataDir: dir, drafted, now: () => NOW, ask: async (prompt, model) => { asked.push({ prompt, model }); return ask(prompt); } });
  return { ws, asked, make, cruise: make(), open: () => ws.snapshot().tiles.filter((id) => id.startsWith('c-')) };
}
const byWord = async (prompt) => JSON.stringify(/順便/.test(prompt) ? { verdict: 'done', result: '改好了', ask: '要不要順便改 B？' } : { verdict: 'waiting', ask: '照這樣做嗎？' });

test('cruise: what is over is closed and stays findable; a plan not begun and a push are left for him', async () => {
  const d = desk({ 'c-over': '改好了，測試都過。\n\n要不要順便改 B？', 'c-plan': '我打算分三步。\n\n照這樣做嗎？', 'c-push': '文章寫好了。\n\n要我現在推上線嗎？',
    'c-list': '全部好了。\n\n做完：\n1. ✓ 測試 12 個過\n2. ✓ 畫面看過' }, { ask: byWord });
  const done = await d.cruise.go();
  assert.deepEqual([done.shut, done.waits], [2, 2]);
  assert.deepEqual(d.open(), ['c-plan', 'c-push']);
  assert.deepEqual(d.asked.map((one) => one.model), ['haiku', 'haiku'], 'a checked-off list and a push are told by the rules alone');
  const view = d.cruise.view();
  assert.deepEqual(view.waits.map((one) => [one.id, one.ask]), [['c-plan', '照這樣做嗎？'], ['c-push', '要我現在推上線嗎？']]);
  assert.deepEqual(view.shut.map((one) => [one.id, one.result, one.ask]), [['c-over', '改好了', '要不要順便改 B？'], ['c-list', '全部好了。', '']]);
  assert.equal(d.ws.summary('c-over').unreadAt, 0, 'what the summary says is not unread as well');
  assert.equal(Object.values(d.ws.snapshot().files).filter((one) => one.cruise).length, 1, 'the summary has a tile');
  assert.equal(d.ws.snapshot().focus, 'c-plan', 'and takes no focus');
  assert.equal(d.ws.items('c-over').length, 2, 'the conversation is all there');
  d.cruise.stop(); d.ws.shutdown();
});

test('cruise: opened again, one is not put away twice on the same answer, also after a restart; asked for by hand it may be', async () => {
  const d = desk({ 'c-over': '好了。\n\n要不要順便改 B？', 'c-plan': '照這樣做嗎？' }, { ask: byWord });
  await d.cruise.go();
  await d.ws.open('c-over');
  d.ws.goSpace(2);
  assert.deepEqual(d.cruise.view().shut, [], 'open again: no longer listed as put away');
  await d.cruise.go();
  d.cruise.stop();
  const again = d.make();
  await again.go();
  assert.ok(d.open().includes('c-over') || d.ws.summary('c-over').open);
  await again.go({ all: true });
  assert.equal(d.ws.summary('c-over').open, false);
  again.stop(); d.ws.shutdown();
});

test('cruise: a tile looked at, typed in, just stopped, asking, at work, out of quota, or a 健檢 is never touched', async () => {
  const row = { open: true, mode: 'idle', at: OLD, movedAt: OLD };
  const how = { watched: false, drafted: false, stillMs: 600000, now: NOW };
  assert.equal(leftAlone(row, how), '');
  const kept = [[{ mode: 'chat' }], [{ queued: 1 }], [{ asking: 1 }], [{ tasks: 1 }], [{ shell: true }], [{ outside: 7 }], [{ spent: true }], [{ lost: 'x' }], [{ check: { kind: 'fix' } }],
    [{ audit: { of: 'c' } }], [{ empty: true }], [{ open: false }], [{ movedAt: NOW - 60000 }], [{}, { watched: true }], [{}, { drafted: true }]];
  kept.forEach(([change, now]) => assert.notEqual(leftAlone({ ...row, ...change }, { ...how, ...now }), '', JSON.stringify([change, now])));
  assert.equal(endingOf([user, say('做到一半'), { kind: 'error', text: "You've hit your 5-hour limit" }]), null);
  assert.equal(endingOf([user, say('做到一半'), { kind: 'line', text: '已停下' }]), null);
  assert.equal(endingOf([user]), null);

  const d = desk({ 'c-seen': '好了，要不要順便改 B？', 'c-typed': '好了，要不要順便改 B？' }, { ask: byWord, drafted: (id) => id === 'c-typed' });
  d.ws.setLayout({ space: 1, tiles: ['c-seen', 'c-typed'], focus: 'c-seen', full: false, visible: true });
  await d.cruise.go({ all: true });
  assert.deepEqual(d.open(), ['c-seen', 'c-typed'], 'the one he looked at stays even with the summary brought to the front');
  assert.equal(d.asked.length, 0);
  d.ws.goSpace(2);
  d.ws.setChosen('c-seen');
  await d.cruise.go({ all: true });
  assert.deepEqual(d.ws.summary('c-seen').open, false, 'only chosen in the list the button was pressed in: looked at like the rest');
  d.cruise.stop(); d.ws.shutdown();
});

test('cruise: one spoken to while it was being read stays; a model that cannot be asked puts nothing away', async () => {
  let ws = null;
  const d = desk({ 'c-over': '好了，要不要順便改 B？' }, { ask: async (prompt) => { await ws.send('c-over', { text: '好', images: [] }); return byWord(prompt); } });
  ws = d.ws;
  assert.equal((await d.cruise.go()).shut, 0);
  assert.deepEqual(d.open(), ['c-over']);
  d.cruise.stop(); d.ws.shutdown();
  const e = desk({ 'c-one': '好了，要不要順便改 B？', 'c-two': '好了，要不要順便改 B？' }, { ask: async () => { throw new Error('limit'); } });
  assert.deepEqual(await e.cruise.go(), { ok: true, shut: 0, waits: 0, failed: true });
  assert.equal(e.asked.length, 1, 'the rest could not be asked either');
  e.cruise.stop(); e.ws.shutdown();
});

test('cruise: a model that says over of something that cannot be undone is not believed; nonsense is unsure', async () => {
  const d = desk({ 'c-dep': '都改好了。部署的事等你說。' }, { ask: async () => '{"verdict":"done","result":"改好了","ask":"要現在部署嗎？"}' });
  await d.cruise.go();
  assert.deepEqual(d.open(), ['c-dep']);
  assert.equal(d.cruise.view().waits.length, 1);
  d.cruise.stop(); d.ws.shutdown();
  assert.equal(readVerdict('I think it is done').verdict, 'unsure');
  assert.equal(readVerdict('{"verdict":"close it"}').verdict, 'unsure');
  assert.equal(byRule({}, '做完：\n1. ✓ a\n2. ✗ b').verdict, 'waiting');
  assert.equal(byRule({ job: { state: 'wait' } }, '選 A 還是 B，你決定').verdict, 'waiting');
});

test('cruise: the switch and the summary tile are kept across a restart', () => {
  const d = desk({ 'c-one': '好' });
  assert.equal(d.cruise.view().on, false, 'off until he turns it on');
  d.cruise.set(true);
  d.cruise.stop();
  const again = d.make();
  assert.equal(again.view().on, true);
  again.stop();
  const { id } = d.ws.openCruise({ front: true });
  assert.equal(d.ws.openCruise({ front: true }).id, id, 'one tile, always the same');
  d.ws.shutdown();
  const saved = { space: 1, spaces: { 1: { tiles: [id], focus: id } }, files: { [id]: { path: '', cruise: true, at: 1 } }, convs: {} };
  assert.equal(tidy(saved, 'C:\\home').files[id].cruise, true);
});

test('cruise: which lines hold unsent words is known by page; before any page has said, every one may', () => {
  const routes = createUpdateRoutes({ update: null, dataDir: '', emit: () => {}, busy: () => ({ convs: [], resting: false }) });
  assert.equal(routes.drafted('c-0123456789ab'), true);
  routes.post('/api/typing', { page: 'abc123', typing: true, convs: ['c-0123456789ab', '../x'] });
  assert.deepEqual([routes.drafted('c-0123456789ab'), routes.drafted('c-ba9876543210')], [true, false]);
  routes.pageGone('abc123');
  assert.deepEqual([routes.drafted('c-0123456789ab'), routes.drafted('c-ba9876543210')], [true, false], 'the page is gone, its words are not');
  routes.post('/api/typing', { page: 'def456', typing: false, convs: [] });
  assert.equal(routes.drafted('c-0123456789ab'), false);
});

test('cruise: the summary escapes what it shows and says yes in words; the question asked of haiku leaves no session', () => {
  const html = Tile.html({ on: true, at: NOW, waits: [{ id: 'c-1', name: '<b>', ask: '做嗎？', result: '', at: NOW }], shut: [{ id: 'c-2', name: 'n', ask: '順便改 B？', result: '好了', at: NOW }] });
  assert.ok(html.includes('&lt;b&gt;') && !html.includes('<b><b>'));
  assert.ok(html.indexOf('等你決定') < html.indexOf('收掉的'));
  assert.match(html, /它還問：順便改 B？/);
  assert.equal(Tile.yesOf('順便改 B？'), '好，就做這個：順便改 B？');
  const args = claudeArgs({ sessionId: '11111111-1111-4111-8111-111111111111', lean: true, model: 'haiku', unkept: true });
  assert.ok(args.includes('--no-session-persistence'));
  assert.ok(!claudeArgs({ sessionId: '11111111-1111-4111-8111-111111111111' }).includes('--no-session-persistence'));
});
