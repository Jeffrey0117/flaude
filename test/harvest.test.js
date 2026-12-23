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
  assert.match(report, /bad\*\*：rejected$/m, 'the refusal, not the hint after it');
});

test('全收 push: a real repo goes up; behind its remote it goes on top first; a branch of its own goes up as that branch; work not committed is left alone', async () => {
  const dir = tempDir('flaude-harvest-');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const remote = path.join(dir, 'remote.git');
  const work = path.join(dir, 'work');
  const other = path.join(dir, 'other');
  const commit = (cwd, file, text) => { fs.writeFileSync(path.join(cwd, file), text); git(cwd, 'add', '.'); git(cwd, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', file); };
  fs.mkdirSync(work);
  git(dir, 'init', '-q', '--bare', remote);
  git(remote, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  git(work, 'init', '-q', '-b', 'main');
  commit(work, 'a.txt', 'a');
  assert.deepEqual(await pushOne(work), { state: 'fail', note: '沒有設定遠端 origin（GitHub），沒推' });
  git(work, 'remote', 'add', 'origin', remote);
  git(work, 'push', '-q', '-u', 'origin', 'main');
  assert.deepEqual(await pushOne(work), { state: 'ok', note: '沒有新的 commit，不用推' });
  commit(work, 'b.txt', 'b');
  assert.deepEqual(await pushOne(work), { state: 'ok', note: '推了 1 個 commit' });
  // Someone else pushed meanwhile: what is new here goes on top of theirs, then up.
  git(dir, 'clone', '-q', remote, other);
  commit(other, 'c.txt', 'c');
  git(other, 'push', '-q');
  commit(work, 'd.txt', 'd');
  assert.deepEqual(await pushOne(work), { state: 'ok', note: '推了 1 個 commit' });
  assert.deepEqual(git(remote, 'log', '--format=%s', 'main').trim().split('\n'), ['d.txt', 'c.txt', 'b.txt', 'a.txt']);
  // Behind again, with a change not committed: nothing is moved under it.
  commit(other, 'e.txt', 'e');
  git(other, 'pull', '-q', '--rebase');
  git(other, 'push', '-q');
  commit(work, 'f.txt', 'f');
  fs.writeFileSync(path.join(work, 'a.txt'), 'mine');
  assert.equal((await pushOne(work)).state, 'fail');
  assert.equal(fs.readFileSync(path.join(work, 'a.txt'), 'utf8'), 'mine');
  git(work, 'checkout', '-q', '--', 'a.txt');
  // A branch of its own: it goes up as that branch, and is said not to be live.
  git(work, 'checkout', '-q', '-b', 'audit');
  const side = await pushOne(work);
  assert.equal(side.state, 'branch');
  assert.match(side.note, /分支 audit，還沒進主線 main/);
  assert.ok(git(remote, 'branch', '--list', 'audit').includes('audit'));
});

test('全收 words: typed alone it is 全收; git\'s refusal is one line without a password', () => {
  assert.equal(Face.TAKE_ALL.test('全收'), true);
  assert.equal(Face.TAKE_ALL.test(' 全收 '), true);
  assert.equal(Face.TAKE_ALL.test('全收 duk'), false);
  assert.equal(Face.readOrder('全收').kinds.length, 0, 'it orders no check');
  assert.equal(noteOf('To https://me:secret@github.com/x.git\n ! [rejected] main -> main (fetch first)\nerror: failed to push some refs to \'https://me:secret@github.com/x.git\'\nhint: Updates were rejected\nhint: See the note'),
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

test('全收 push leaves alone: a history GitHub rewrote, a merge halfway, an ignored file the remote now brings, a branch that follows another remote', async () => {
  const dir = tempDir('flaude-harvest2-');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const commit = (cwd, file, text) => { fs.writeFileSync(path.join(cwd, file), text); git(cwd, 'add', '-f', file); git(cwd, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', file); };
  const remote = path.join(dir, 'remote.git');
  const work = path.join(dir, 'work');
  const other = path.join(dir, 'other');
  git(dir, 'init', '-q', '--bare', remote);
  git(remote, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  fs.mkdirSync(work);
  git(work, 'init', '-q', '-b', 'main');
  commit(work, 'a.txt', 'a');
  git(work, 'remote', 'add', 'origin', remote);
  git(work, 'push', '-q', '-u', 'origin', 'main');
  git(dir, 'clone', '-q', remote, other);
  // An ignored file here that the remote now tracks.
  fs.writeFileSync(path.join(work, '.gitignore'), '.env\n');
  commit(work, '.gitignore', '.env\n');
  fs.writeFileSync(path.join(work, '.env'), 'SECRET=mine');
  commit(other, '.env', 'SECRET=theirs');
  git(other, 'push', '-q');
  const ignored = await pushOne(work);
  assert.equal(ignored.state, 'fail');
  assert.match(ignored.note, /被忽略的 \.env/);
  assert.equal(fs.readFileSync(path.join(work, '.env'), 'utf8'), 'SECRET=mine');
  fs.rmSync(path.join(work, '.env'));
  // GitHub's history rewritten: what it dropped is not brought back.
  git(work, 'fetch', '-q');
  git(other, 'reset', '-q', '--hard', 'HEAD~1');
  commit(other, 'z.txt', 'z');
  git(other, 'push', '-q', '-f');
  const rewritten = await pushOne(work);
  assert.equal(rewritten.state, 'fail');
  assert.match(rewritten.note, /歷史被改寫/);
  // A merge halfway: nothing moved.
  fs.writeFileSync(path.join(work, '.git', 'MERGE_HEAD'), git(work, 'rev-parse', 'HEAD'));
  assert.match((await pushOne(work)).note, /做到一半/);
  fs.rmSync(path.join(work, '.git', 'MERGE_HEAD'));
  // A branch that follows another remote is not pushed anywhere.
  git(work, 'remote', 'add', 'up', remote);
  git(work, 'fetch', '-q', 'up');
  git(work, 'branch', '-q', '--set-upstream-to', 'up/main');
  assert.match((await pushOne(work)).note, /跟的是遠端 up，不是 origin/);
});

test('全收 again: what the last one could not push goes again, also after a restart; with nothing to take', async () => {
  const dataDir = tempDir('flaude-harvest3-');
  let rows = [row('a', 'C:\\code\\bad', 'security', 'review'), row('b', 'C:\\code\\busy', 'speed', 'review'), row('c', 'C:\\code\\busy', 'pack', 'run')];
  let works = false;
  const deps = () => ({ workspace: { jobAct: async () => ({ ok: true }) }, rowsNow: async () => rows, dataDir,
    push: async (cwd) => (works ? { state: 'ok', note: '推了 1 個 commit' } : { state: 'fail', note: 'rejected' }) });
  const first = createHarvest(deps());
  await first.run();
  await first.settled();
  assert.deepEqual(first.state().items.map((one) => [one.name, one.state]), [['bad', 'fail'], ['busy', 'skip']]);
  // Restarted; the reports are taken, the check in busy is done.
  rows = [row('a', 'C:\\code\\bad', 'security', 'taken'), row('b', 'C:\\code\\busy', 'speed', 'taken'), row('c', 'C:\\code\\busy', 'pack', 'taken')];
  works = true;
  const second = createHarvest(deps());
  assert.equal(second.state().items.length, 2, 'how the last one went is read back');
  const done = await second.run();
  assert.equal(done.pushing, 2);
  await second.settled();
  assert.deepEqual(second.state().items.map((one) => [one.name, one.state]), [['bad', 'ok'], ['busy', 'ok']]);
  assert.equal((await second.run()).error, '沒有做完等收的健檢，也沒有上次沒推上去的');
});
