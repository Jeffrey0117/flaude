/**
 * 全收: the reports done are taken, then each of their projects is pushed one after another; one still at work waits.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createHarvest, planOf, pushOne, noteOf } = require('../lib/harvest');
const Face = require('../public/checkface.js');
const { tempDir } = require('./fixtures/tmp');

const row = (id, cwd, kind, state) => ({ id, cwd, check: { kind, at: 1 }, job: { state } });

test('全收 plan: the reports done, their folders once each; a folder with a check at work or asking is not pushed', () => {
  const rows = [row('a', 'C:\\code\\duk', 'security', 'review'), row('b', 'C:\\code\\duk\\', 'speed', 'review'),
    row('c', 'C:\\code\\clipay', 'security', 'review'), row('d', 'C:\\code\\clipay', 'speed', 'wait'),
    row('e', 'C:\\code\\revid', 'site', 'review'), row('f', 'C:\\code\\x', 'security', 'taken'), { id: 'g', cwd: 'C:\\code\\y', job: { state: 'review' } }];
  const { reports, targets } = planOf(rows, 'C:\\site');
  assert.deepEqual(reports.map((one) => one.id), ['a', 'b', 'c', 'e']);
  assert.deepEqual(targets.map((one) => [one.name, one.busy]), [['duk', false], ['clipay', true], ['revid', false], ['site', false]],
    'a 官網 check is pushed in the site\'s repo too');
});

test('全收 run: each report is taken, then the projects are pushed in turn, and how each went is kept', async () => {
  const taken = [];
  const rows = [row('a', 'C:\\code\\duk', 'security', 'review'), row('b', 'C:\\code\\bad', 'speed', 'review'), row('c', 'C:\\code\\busy', 'speed', 'review'), row('d', 'C:\\code\\busy', 'pack', 'run')];
  const pushed = [];
  const harvest = createHarvest({ workspace: { jobAct: async (id, act) => { taken.push([id, act]); return { ok: true }; } }, rowsNow: async () => rows,
    push: async (cwd) => { pushed.push(cwd); if (cwd.endsWith('bad')) throw new Error('rejected\nhint: pull first'); return { state: 'ok', note: '推了 2 個 commit' }; }, now: () => 5 });
  assert.deepEqual(await harvest.preview(), { ids: ['a', 'b', 'c'], take: 3, push: ['duk', 'bad'], wait: ['busy'] });
  const done = await harvest.run();
  assert.deepEqual(done, { ok: true, taken: 3, pushing: 2 });
  assert.deepEqual((await harvest.run()).error, '全收還在推', 'one at a time');
  await harvest.settled();
  assert.deepEqual(taken, [['a', 'take'], ['b', 'take'], ['c', 'take']]);
  assert.deepEqual(pushed, ['C:\\code\\duk', 'C:\\code\\bad']);
  assert.deepEqual(harvest.state().items.map((one) => [one.name, one.state]), [['duk', 'ok'], ['bad', 'fail'], ['busy', 'skip']]);
  assert.equal(harvest.state().going, false);
  const report = Face.harvestOf(harvest.state());
  assert.match(report, /推好 \*\*1\/3\*\*/);
  assert.match(report, /bad\*\*：hint: pull first/);
});

test('全收 push: a real repo goes up to its remote; nothing ahead is nothing to do; no remote branch is said', async () => {
  const dir = tempDir('flaude-harvest-');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const remote = path.join(dir, 'remote.git');
  const work = path.join(dir, 'work');
  fs.mkdirSync(work);
  git(dir, 'init', '-q', '--bare', remote);
  git(work, 'init', '-q', '-b', 'main');
  git(work, 'config', 'user.email', 't@t');
  git(work, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(work, 'a.txt'), 'a');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'one');
  assert.equal((await pushOne(work)).state, 'fail', 'no remote branch yet');
  git(work, 'remote', 'add', 'origin', remote);
  git(work, 'push', '-q', '-u', 'origin', 'main');
  assert.deepEqual(await pushOne(work), { state: 'ok', note: '沒有新的 commit，不用推' });
  fs.writeFileSync(path.join(work, 'b.txt'), 'b');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'two');
  assert.deepEqual(await pushOne(work), { state: 'ok', note: '推了 1 個 commit' });
  assert.equal(git(remote, 'log', '--oneline', 'main').trim().split('\n').length, 2);
});

test('全收 words: typed alone it is 全收; git\'s refusal is one line without a password', () => {
  assert.equal(Face.TAKE_ALL.test('全收'), true);
  assert.equal(Face.TAKE_ALL.test(' 全收 '), true);
  assert.equal(Face.TAKE_ALL.test('全收 duk'), false);
  assert.equal(Face.readOrder('全收').kinds.length, 0, 'it orders no check');
  assert.equal(noteOf('To https://me:secret@github.com/x.git\n ! [rejected] main -> main (fetch first)\nerror: failed to push some refs to \'https://me:secret@github.com/x.git\''),
    "error: failed to push some refs to 'https://github.com/x.git'");
});

test('the page\'s policy refuses a style written in markup: no script of the page writes one (the bars stayed empty so)', () => {
  const dir = path.join(__dirname, '..', 'public');
  const writes = fs.readdirSync(dir).filter((name) => name.endsWith('.js'))
    .filter((name) => /style="/.test(fs.readFileSync(path.join(dir, name), 'utf8')));
  assert.deepEqual(writes, []);
});

test('全收 after review: two presses at once push once; a project whose 官網 check runs waits; one that begins meanwhile waits; only what was shown is taken', async () => {
  let rows = [row('a', 'C:\\code\\duk', 'security', 'review'), row('b', 'C:\\code\\duk', 'site', 'run'),
    row('c', 'C:\\code\\one', 'speed', 'review'), row('d', 'C:\\code\\two', 'speed', 'review'), row('e', 'C:\\code\\late', 'speed', 'review'),
    { id: 'f', cwd: 'C:\\code\\talk', mode: 'chat' }, row('g', 'C:\\code\\talk', 'readme', 'review')];
  const pushed = [];
  const taken = [];
  const harvest = createHarvest({ workspace: { jobAct: async (id) => { taken.push(id); if (id === 'e') rows = rows.concat(row('h', 'C:\\code\\two', 'upgrade', 'run')); await new Promise((r) => setTimeout(r, 5)); return { ok: true }; } },
    rowsNow: async () => rows, siteDir: 'C:\\site',
    push: async (cwd) => { pushed.push(cwd); return { state: 'ok', note: '' }; } });
  const shown = await harvest.preview();
  assert.deepEqual(shown.wait, ['duk', 'talk'], 'a 官網 check at work holds its own project too; a conversation answering holds its folder');
  rows = rows.concat(row('x', 'C:\\code\\new', 'speed', 'review'));
  const [first, second] = await Promise.all([harvest.run(shown.ids), harvest.run(shown.ids)]);
  assert.equal(first.ok, true);
  assert.equal(second.error, '全收還在推', 'the second press does nothing');
  await harvest.settled();
  assert.equal(taken.includes('x'), false, 'one that finished after it was shown is not taken');
  assert.equal(taken.filter((id) => id === 'a').length, 1);
  assert.deepEqual(pushed.sort(), ['C:\\code\\late', 'C:\\code\\one']);
  assert.equal(harvest.state().items.find((one) => one.name === 'two').state, 'skip', 'a check began there while others pushed');
});

test('全收 pushes three projects at once, side by side', async () => {
  const rows = ['p1', 'p2', 'p3', 'p4', 'p5'].map((name, n) => row(`r${n}`, `C:\\code\\${name}`, 'security', 'review'));
  let going = 0;
  let most = 0;
  const harvest = createHarvest({ workspace: { jobAct: async () => ({ ok: true }) }, rowsNow: async () => rows,
    push: async () => { going += 1; most = Math.max(most, going); await new Promise((r) => setTimeout(r, 20)); going -= 1; return { state: 'ok', note: '' }; } });
  await harvest.run();
  await harvest.settled();
  assert.equal(most, 3);
  assert.equal(harvest.state().items.filter((one) => one.state === 'ok').length, 5);
});
