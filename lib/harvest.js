/**
 * 全收: every check report that is done is taken, then each project it was done in is pushed, one after another,
 * each with how it went. A project with a check still at work (or asking) is not pushed: what it has not finished
 * would go with it. The page asks before it starts (public/list.js); this only does it.
 */
const path = require('path');
const { execFile } = require('child_process');

const PUSH_MS = 180000;
const LOOK_MS = 30000;
const NOTE_MAX = 160;

const dirKey = (dir) => String(dir || '').replace(/[\\/]+$/, '').toLowerCase();
// At work in a folder: a check going or asking, or any conversation answering there now. A 官網 check holds the site's repo too.
const atWork = (row) => Boolean((row.check && row.job && (row.job.state === 'run' || row.job.state === 'wait')) || (row.mode && row.mode !== 'idle'));
const heldBy = (row, siteDir) => [row.cwd].concat(row.check && row.check.kind === 'site' && siteDir ? [siteDir] : []);

function git(cwd, args, timeout) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout, windowsHide: true, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, out, errOut) => resolve({ ok: !err, out: String(out || '').trim(), err: String(errOut || (err && err.message) || '').trim() }));
  });
}

// What git said, without an address's password in it, in one short line.
const noteOf = (text) => String(text).replace(/\/\/[^/@\s]+@/g, '//').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  .filter((line) => !/^(To |remote: *$)/.test(line)).slice(-1)[0] || '';

/** One project pushed: what it had ahead of its remote branch goes up. @returns {Promise<{state:string, note:string}>} */
async function pushOne(cwd) {
  const branch = await git(cwd, ['symbolic-ref', '-q', '--short', 'HEAD'], LOOK_MS);
  if (!branch.ok) return { state: 'fail', note: (noteOf(branch.err) || '不在任何分支上（detached HEAD），沒推').slice(0, NOTE_MAX) };
  const upstream = await git(cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], LOOK_MS);
  const [remote, ...rest] = upstream.out.split('/');
  if (!upstream.ok || !remote || !rest.length) return { state: 'fail', note: `${branch.out} 沒有對應的遠端分支，沒推` };
  const ahead = await git(cwd, ['rev-list', '--count', '@{u}..HEAD'], LOOK_MS);
  if (!ahead.ok) return { state: 'fail', note: noteOf(ahead.err).slice(0, NOTE_MAX) || '算不出要推幾個 commit' };
  const count = Number(ahead.out) || 0;
  if (count === 0) return { state: 'ok', note: '沒有新的 commit，不用推' };
  // Only this branch, to the branch it follows, whatever push.default says.
  const pushed = await git(cwd, ['push', remote, `HEAD:refs/heads/${rest.join('/')}`], PUSH_MS);
  return pushed.ok ? { state: 'ok', note: `推了 ${count} 個 commit` } : { state: 'fail', note: noteOf(pushed.err).slice(0, NOTE_MAX) || 'push 失敗' };
}

/** Where 全收 would push, from the conversations as they are: the reports to take, the folders, which wait. */
function planOf(rows, siteDir) {
  const reports = rows.filter((row) => row.check && row.job && row.job.state === 'review');
  const busy = new Set(rows.filter(atWork).flatMap((row) => heldBy(row, siteDir)).map(dirKey));
  const dirs = reports.flatMap((row) => heldBy(row, siteDir));
  const seen = new Set();
  const targets = dirs.filter((dir) => { const key = dirKey(dir); if (!dir || seen.has(key)) return false; seen.add(key); return true; })
    .map((cwd) => ({ cwd, name: path.basename(cwd), busy: busy.has(dirKey(cwd)) }));
  return { reports, targets, busy };
}

function createHarvest({ workspace, rowsNow, siteDir = '', push = pushOne, now = Date.now }) {
  let state = { at: 0, going: false, taken: 0, items: [] };
  let finishing = Promise.resolve();
  let starting = false;
  const set = (cwd, change) => { state = { ...state, items: state.items.map((one) => (one.cwd === cwd ? { ...one, ...change } : one)) }; };

  /** What 全收 would do now, to be said before it is done. */
  async function preview() {
    const { reports, targets } = planOf(await rowsNow(), siteDir);
    return { ids: reports.map((row) => row.id), take: reports.length, push: targets.filter((one) => !one.busy).map((one) => one.name), wait: targets.filter((one) => one.busy).map((one) => one.name) };
  }

  async function pushAll() {
    for (const one of state.items.filter((item) => item.state === 'queued')) {
      // Looked at again just before: a check may have begun there since (taking a report frees its project).
      let now_;
      try { now_ = planOf(await rowsNow(), siteDir).busy; } catch { now_ = new Set(); }
      if (now_.has(dirKey(one.cwd))) { set(one.cwd, { state: 'skip', note: '又有事在這裡做，先不推' }); continue; }
      set(one.cwd, { state: 'run' });
      let done;
      try { done = await push(one.cwd); } catch (err) { done = { state: 'fail', note: noteOf(err.message) }; }
      set(one.cwd, done);
    }
    state = { ...state, going: false };
  }

  /** Takes every report done, then pushes their projects one by one. @returns {Promise<object>} at once, the pushes go on */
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
    const { targets: all } = planOf(rows, siteDir);
    const reports = planOf(rows, siteDir).reports.filter((row) => !asked || asked.has(row.id));
    if (!reports.length) return { error: '沒有做完等收的健檢' };
    const mine = new Set(reports.flatMap((row) => heldBy(row, siteDir)).map(dirKey));
    const targets = all.filter((one) => mine.has(dirKey(one.cwd)));
    let taken = 0;
    for (const row of reports) {
      const done = await workspace.jobAct(row.id, 'take');
      if (done && !done.error) taken += 1;
    }
    state = { at: now(), going: true, taken,
      items: targets.map((one) => ({ cwd: one.cwd, name: one.name, state: one.busy ? 'skip' : 'queued', note: one.busy ? '還有健檢在做，先不推' : '' })) };
    const pushing = state.items.filter((one) => one.state === 'queued').length;
    finishing = pushAll();
    return { ok: true, taken, pushing };
  }

  return { preview, run, state: () => state, settled: () => finishing };
}

module.exports = { createHarvest, planOf, pushOne, noteOf };
