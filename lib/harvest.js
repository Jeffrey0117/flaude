/**
 * 全收: every check report that is done is taken, then each project it was done in is pushed, one after another,
 * each with how it went. A project with a check still at work (or asking) is not pushed: what it has not finished
 * would go with it. The page asks before it starts (public/list.js); this only does it.
 */
const fs = require('fs');
const path = require('path');
// A check row as its project's (one on Flaude works in a copy of it).
const asProject = (row) => (row && row.check && row.check.project ? { ...row, cwd: row.check.project } : row);
const { execFile } = require('child_process');

const PUSH_MS = 180000;
const LOOK_MS = 30000;
const NOTE_MAX = 160;
// How many projects are pushed at once.
const AT_ONCE = 3;
// How many of the files the remote brings are looked at against the ignored ones here.
const IGNORED_LOOK = 200;

const dirKey = (dir) => String(dir || '').replace(/[\\/]+$/, '').toLowerCase();
// At work in a folder: a check going or asking, or any conversation answering there now. A 官網 check holds the site's repo too.
// A check done but not yet passed by the reviewer holds its project too: its commits are on the branch a push sends.
const atWork = (row) => Boolean((row.check && row.job && (row.job.state === 'run' || row.job.state === 'wait' || (row.job.state === 'review' && row.audited === false)))
  || (row.mode && row.mode !== 'idle'));
const heldBy = (row, siteDir) => [row.cwd].concat(row.check && row.check.kind === 'site' && siteDir ? [siteDir] : []);

function git(cwd, args, timeout) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout, windowsHide: true, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, out, errOut) => resolve({ ok: !err, out: String(out || '').trim(), err: String(errOut || (err && err.message) || '').trim() }));
  });
}

// What git said, without an address's password in it, in one short line: the refusal itself, not the hints after it.
const noteOf = (text) => String(text).replace(/\/\/[^/@\s]+@/g, '//').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  .filter((line) => !/^(To |remote: *$|hint:)/.test(line)).slice(-1)[0] || '';

const fail = (note) => ({ state: 'fail', note: String(note).slice(0, NOTE_MAX) });

/** The remote branch everyone sees (origin/HEAD): the line a push to it goes live on. '' when it cannot be told. */
async function defaultOf(cwd, remote) {
  const known = await git(cwd, ['symbolic-ref', '-q', '--short', `refs/remotes/${remote}/HEAD`], LOOK_MS);
  if (known.ok && known.out.startsWith(`${remote}/`)) return known.out.slice(remote.length + 1);
  const asked = await git(cwd, ['ls-remote', '--symref', remote, 'HEAD'], LOOK_MS);
  const hit = asked.ok && asked.out.match(/^ref: refs\/heads\/(\S+)\s+HEAD/m);
  return hit ? hit[1] : '';
}

/**
 * Why what is new here may not be put on top of the remote now: '' when it may. Not over the person's work not yet
 * committed, nor a merge or rebase of theirs halfway, nor a history the remote rewrote (its dropped commits would come
 * back), nor over a file of theirs that git ignores and the remote now has.
 */
async function notToMove(cwd, there, before) {
  const dirty = await git(cwd, ['status', '--porcelain', '--untracked-files=no'], LOOK_MS);
  if (!dirty.ok || dirty.out) return 'GitHub 上有新的 commit，這裡又有還沒 commit 的改動，先不動';
  for (const name of ['rebase-apply', 'rebase-merge', 'MERGE_HEAD', 'CHERRY_PICK_HEAD']) {
    const at = await git(cwd, ['rev-parse', '--git-path', name], LOOK_MS);
    if (at.ok && fs.existsSync(path.resolve(cwd, at.out))) return '這裡有做到一半的 merge 或 rebase，先不動';
  }
  if (before && !(await git(cwd, ['merge-base', '--is-ancestor', before, there], LOOK_MS)).ok) return 'GitHub 上的歷史被改寫過，要手動合';
  const coming = (await git(cwd, ['diff', '--name-only', 'HEAD', there], LOOK_MS)).out.split(/\r?\n/).filter(Boolean).slice(0, IGNORED_LOOK);
  const mine = coming.length ? await git(cwd, ['ls-files', '--others', '--ignored', '--exclude-standard', '--', ...coming], LOOK_MS) : { out: '' };
  return mine.out ? `GitHub 上新加的檔會蓋掉這裡被忽略的 ${mine.out.split(/\r?\n/)[0]}，先不動` : '';
}

/**
 * One project pushed: its branch goes up to the branch it follows, or to one of the same name. Behind the remote,
 * it is put on top of what is there first (a conflict is left for the person, nothing is forced).
 * @returns {Promise<{state:string, note:string}>}
 */
async function pushOne(cwd) {
  const branch = await git(cwd, ['symbolic-ref', '-q', '--short', 'HEAD'], LOOK_MS);
  if (!branch.ok) return fail(noteOf(branch.err) || '不在任何分支上（detached HEAD），沒推');
  const upstream = await git(cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], LOOK_MS);
  const remotes = (await git(cwd, ['remote'], LOOK_MS)).out.split(/\r?\n/).filter(Boolean);
  if (!remotes.includes('origin')) return fail('沒有設定遠端 origin（GitHub），沒推');
  const [named, ...rest] = upstream.ok ? upstream.out.split('/') : [];
  // Only ever to origin: one that follows another remote (a fork's upstream) is someone else's.
  if (named && remotes.includes(named) && named !== 'origin') return fail(`${branch.out} 跟的是遠端 ${named}，不是 origin，沒推`);
  const remote = 'origin';
  const target = named === 'origin' && rest.length ? rest.join('/') : branch.out;
  const there = `refs/remotes/${remote}/${target}`;
  const before = await git(cwd, ['rev-parse', '-q', '--verify', there], LOOK_MS);
  const fetched = await git(cwd, ['fetch', '-q', remote], PUSH_MS);
  if (!fetched.ok) return fail(noteOf(fetched.err) || '抓不到遠端');
  const exists = (await git(cwd, ['rev-parse', '-q', '--verify', there], LOOK_MS)).ok;
  if (exists && !(await git(cwd, ['merge-base', '--is-ancestor', there, 'HEAD'], LOOK_MS)).ok) {
    const why = await notToMove(cwd, there, before.ok ? before.out : '');
    if (why) return fail(`${why}（${target}）`);
    const moved = await git(cwd, ['rebase', there], PUSH_MS);
    if (!moved.ok) { await git(cwd, ['rebase', '--abort'], LOOK_MS); return fail(`跟 GitHub 上新的 commit 衝突，要手動合（${target}）`); }
  }
  const ahead = exists ? await git(cwd, ['rev-list', '--count', `${there}..HEAD`], LOOK_MS) : { ok: true, out: '' };
  const count = Number(ahead.out) || 0;
  if (exists && count === 0) return { state: 'ok', note: '沒有新的 commit，不用推' };
  // Only this branch, whatever push.default says; a new one is followed from now on.
  const pushed = await git(cwd, ['push', ...(upstream.ok ? [] : ['-u']), remote, `HEAD:refs/heads/${target}`], PUSH_MS);
  if (!pushed.ok) return fail(noteOf(pushed.err) || 'push 失敗');
  const live = await defaultOf(cwd, remote);
  const what = exists ? `推了 ${count} 個 commit` : `推上分支 ${target}`;
  return live && live !== target ? { state: 'branch', note: `${what}，在分支 ${target}，還沒進主線 ${live}` } : { state: 'ok', note: what };
}

/** Where 全收 would push, from the conversations as they are: the reports to take, the folders, which wait. */
function planOf(given, siteDir, selfDir = '') {
  const rows = given.map(asProject);
  // Looked over and passed (lib/audit.js); one still being looked over, or not passed, holds its project back.
  const reports = rows.filter((row) => row.check && row.job && row.job.state === 'review' && row.audited !== false);
  const busy = new Set(rows.filter(atWork).flatMap((row) => heldBy(row, siteDir)).map(dirKey));
  const dirs = reports.flatMap((row) => heldBy(row, siteDir));
  const seen = new Set();
  const targets = dirs.filter((dir) => { const key = dirKey(dir); if (!dir || seen.has(key)) return false; seen.add(key); return true; })
    .map((cwd) => ({ cwd, name: path.basename(cwd), busy: busy.has(dirKey(cwd)), own: Boolean(selfDir) && dirKey(cwd) === dirKey(selfDir) }));
  return { reports, targets, busy };
}

function createHarvest({ workspace, rowsNow, siteDir = '', selfDir = '', dataDir = '', push = pushOne, now = Date.now }) {
  // How the last 全收 went is kept: one that did not go up is tried again by the next, after a restart too.
  const file = dataDir ? path.join(dataDir, 'harvest.json') : '';
  const read = () => { try { const got = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(got.items) ? { ...got, going: false } : null; } catch { return null; } };
  let state = (file && read()) || { at: 0, going: false, taken: 0, items: [] };
  const keep = () => { if (file) try { fs.writeFileSync(file, JSON.stringify(state)); } catch { /* kept for this run */ } };
  let finishing = Promise.resolve();
  let starting = false;
  const set = (cwd, change) => { state = { ...state, items: state.items.map((one) => (one.cwd === cwd ? { ...one, ...change } : one)) }; keep(); };

  /** What 全收 would do now, to be said before it is done. */
  async function preview() {
    const { reports, targets } = planOf(await rowsNow(), siteDir, selfDir);
    return { ids: reports.map((row) => row.id), take: reports.length, push: targets.filter((one) => !one.busy && !one.own).map((one) => one.name), wait: targets.filter((one) => one.busy && !one.own).map((one) => one.name) };
  }

  // Pushed a few at once: each its own repo, so they do not meet; the bars go up side by side.
  async function pushOneOf(one) {
    // Looked at again just before: a check may have begun there since (taking a report frees its project).
    let now_;
    try { now_ = planOf(await rowsNow(), siteDir, selfDir).busy; } catch { now_ = new Set(); }
    if (now_.has(dirKey(one.cwd))) { set(one.cwd, { state: 'skip', note: '又有事在這裡做，先不推' }); return; }
    set(one.cwd, { state: 'run' });
    let done;
    try { done = await push(one.cwd); } catch (err) { done = { state: 'fail', note: noteOf(err.message) }; }
    set(one.cwd, done);
  }

  async function pushAll() {
    let waiting = state.items.filter((item) => item.state === 'queued');
    const lane = async () => {
      while (waiting.length) {
        const [one, ...rest] = waiting;
        waiting = rest;
        await pushOneOf(one);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, lane));
    state = { ...state, going: false };
    keep();
  }

  /** @param {string[]} [ids] the reports the person was shown: only those are taken and pushed */
  async function run(ids) {
    if (starting || state.going) return { error: '全收還在推' };
    starting = true;
    try {
      return await begin(ids);
    } finally {
      starting = false;
    }
  }

  async function begin(ids) {
    const asked = Array.isArray(ids) ? new Set(ids) : null;
    const rows = await rowsNow();
    const { targets: all, busy } = planOf(rows, siteDir, selfDir);
    const reports = planOf(rows, siteDir, selfDir).reports.filter((row) => !asked || asked.has(row.id));
    // What the last 全收 could not push goes again.
    const again = state.items.filter((one) => one.state === 'fail' || (one.state === 'skip' && !one.own));
    if (!reports.length && !again.length) return { error: '沒有做完等收的健檢，也沒有上次沒推上去的' };
    const mine = new Set(reports.flatMap((row) => heldBy(row, siteDir)).map(dirKey));
    const fresh = all.filter((one) => mine.has(dirKey(one.cwd)));
    const targets = fresh.concat(again.filter((one) => !fresh.some((other) => dirKey(other.cwd) === dirKey(one.cwd)))
      .map((one) => ({ cwd: one.cwd, name: one.name, busy: busy.has(dirKey(one.cwd)), own: Boolean(selfDir) && dirKey(one.cwd) === dirKey(selfDir) })));
    let taken = 0;
    for (const row of reports) {
      const done = await workspace.jobAct(row.id, 'take');
      if (done && !done.error) taken += 1;
    }
    state = { at: now(), going: true, taken,
      items: targets.map((one) => ({ cwd: one.cwd, name: one.name, state: one.busy || one.own ? 'skip' : 'queued',
        // Flaude itself is published from its release branch, never by pushing what it runs from.
        own: one.own, note: one.own ? 'Flaude 自己走 release 發版，這裡不推' : one.busy ? '還有健檢在做或還沒審過，先不推' : '' })) };
    keep();
    const pushing = state.items.filter((one) => one.state === 'queued').length;
    finishing = pushAll();
    return { ok: true, taken, pushing };
  }

  return { preview, run, state: () => state, settled: () => finishing };
}

module.exports = { createHarvest, planOf, pushOne, noteOf };
