/**
 * The file manager's facts (public/filesheet.js): for each project on the project list (lib/projects.js), when
 * Claude last worked there and in how many conversations, its git state, and its size with the heavy parts named;
 * free space on its drive. Read-only: nothing here writes, moves or deletes.
 *
 * The list answers at once with what is known. Git and sizes are found after, a few at a time, never on the
 * request's path, and kept (sizes also on disk, so the next open shows them before they are measured again).
 * Only the folders on the project list are walked, and inside them no link is followed. A test copy sees only
 * the projects inside its own area (the same wall as its file tiles).
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { createGate } = require('./filedoc');

const GIT_FRESH_MS = 60 * 1000;
// Sizes change slowly and a first pass over hundreds of projects is long: a known size is measured again after
// six hours, and only after the ones never measured.
const SIZE_FRESH_MS = 6 * 3600 * 1000;
const GIT_WORKERS = 4;
const SIZE_WORKERS = 3;
// Folders read at once inside one walk, and how often a growing size is told.
const DIRS_AT_ONCE = 16;
const TELL_EVERY = 64 * 1024 * 1024;
// At most this many rows he is looking at jump the queue.
const FIRST_MAX = 30;
const BATCH = 64;
const HEAVY_SHARE = 0.1;
// A part is named only when it is big in itself: in a small project nothing is heavy.
const HEAVY_MIN = 20 * 1024 * 1024;
const HEAVY_MAX = 3;
// The second form: a size is a project's own bytes, without the projects inside it (the first counted them).
const CACHE = 'manager-sizes2.json';
// What a row opens in a file tile (Ctrl+Enter in the sheet): the first of these at the project's top.
const READMES = ['README.md', 'readme.md', 'README', 'CLAUDE.md', 'package.json'];

/** `git status --porcelain=v2 --branch` and `git remote`, in words. */
function parseGit(status, remotes) {
  const lines = String(status).split('\n').filter(Boolean);
  const head = lines.find((line) => line.startsWith('# branch.head '));
  const ab = /^# branch\.ab \+(\d+) -(\d+)/m.exec(status);
  return {
    branch: head ? head.slice('# branch.head '.length).trim() : '',
    dirty: lines.filter((line) => !line.startsWith('#')).length,
    ahead: ab ? Number(ab[1]) : 0,
    behind: ab ? Number(ab[2]) : 0,
    remote: String(remotes).trim().length > 0,
  };
}

const keyOf = (dir) => path.resolve(dir).toLowerCase();

/** The few top folders or files that hold most of a project, biggest first. */
function heavyOf(children, total) {
  return Object.entries(children).filter(([, n]) => n >= HEAVY_MIN && n >= total * HEAVY_SHARE)
    .sort((a, b) => b[1] - a[1]).slice(0, HEAVY_MAX).map(([name, n]) => ({ name, bytes: n }));
}

/**
 * The bytes under a folder: links (and junctions) are not followed, what cannot be read counts as nothing.
 * Several folders are read at once (a big node_modules is tens of thousands of them), and the running count is
 * told now and then, so a big folder shows as it grows.
 */
async function sizeUnder(dir, onBytes = () => {}, skip = new Set()) {
  let total = 0;
  let told = 0;
  let stack = [dir];
  while (stack.length) {
    const here = stack.slice(-DIRS_AT_ONCE);
    stack = stack.slice(0, -DIRS_AT_ONCE);
    const read = await Promise.all(here.map((one) => fs.promises.readdir(one, { withFileTypes: true }).then((entries) => ({ one, entries }), () => ({ one, entries: [] }))));
    const files = [];
    read.forEach(({ one, entries }) => entries.forEach((entry) => {
      if (entry.isSymbolicLink()) return;
      if (entry.isDirectory() && !skip.has(keyOf(path.join(one, entry.name)))) stack.push(path.join(one, entry.name));
      else if (entry.isFile()) files.push(path.join(one, entry.name));
    }));
    for (let at = 0; at < files.length; at += BATCH) {
      const stats = await Promise.all(files.slice(at, at + BATCH).map((file) => fs.promises.lstat(file).catch(() => null)));
      total += stats.reduce((sum, stat) => sum + (stat ? stat.size : 0), 0);
    }
    if (total - told > TELL_EVERY) { told = total; onBytes(total); }
  }
  return total;
}

/**
 * A project's size, its heavy parts, and when anything at its top last changed.
 * @param {(part:{bytes:number, heavy:Array, done:false})=>void} [onPart] told as it grows, so a big one shows as it goes
 * @param {string[]} [inner] projects inside this one: measured on their own, not walked again from here
 */
async function walkSize(dir, onPart = () => {}, inner = []) {
  const skip = new Set(inner.map(keyOf));
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
  let children = {};
  let total = 0;
  let newest = 0;
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink() || skip.has(keyOf(full))) continue;
    const stat = await fs.promises.lstat(full).catch(() => null);
    if (!stat) continue;
    newest = Math.max(newest, stat.mtimeMs);
    const growing = (n) => { const now = { ...children, [entry.name]: n }; onPart({ bytes: total + n, heavy: heavyOf(now, total + n), done: false }); };
    const n = entry.isDirectory() ? await sizeUnder(full, growing, skip) : entry.isFile() ? stat.size : 0;
    children = { ...children, [entry.name]: n };
    total += n;
    onPart({ bytes: total, heavy: heavyOf(children, total), done: false });
  }
  const readme = READMES.find((name) => Object.prototype.hasOwnProperty.call(children, name)) || '';
  return { bytes: total, heavy: heavyOf(children, total), done: true, newest, readme: readme ? path.join(dir, readme) : '' };
}

/** git, as it is on this machine; a folder without .git is not asked. No window is shown. */
async function runGit(cwd) {
  const there = await fs.promises.stat(path.join(cwd, '.git')).catch(() => null);
  if (!there) return { none: true };
  const run = (args) => new Promise((resolve, reject) => {
    execFile('git', ['-C', cwd, ...args], { timeout: 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out)));
  });
  try {
    const [status, remotes] = await Promise.all([run(['status', '--porcelain=v2', '--branch']), run(['remote'])]);
    return { status, remotes };
  } catch { return { error: true }; }
}

async function freeOf(dir) {
  const stat = await fs.promises.statfs(dir).catch(() => null);
  return stat ? stat.bavail * stat.bsize : 0;
}

/** For each folder, the others inside it. */
function innersOf(cwds) {
  const keys = cwds.map((cwd) => [cwd, keyOf(cwd)]);
  return Object.fromEntries(cwds.map((cwd) => {
    const mine = keyOf(cwd);
    const inside = keys.filter(([, key]) => key.length > mine.length && key.startsWith(mine) && (key[mine.length] === path.sep || mine.endsWith(path.sep))).map(([one]) => one);
    return [cwd, inside];
  }).filter(([, inside]) => inside.length));
}

/** A project's own size with the projects inside it added: done when all of them are. */
function withInner(own, inner) {
  if (!own || !inner.length) return own || null;
  const parts = inner.filter(([, size]) => size);
  const bytes = own.bytes + parts.reduce((sum, [, size]) => sum + size.bytes, 0);
  const children = Object.fromEntries(own.heavy.map((one) => [one.name, one.bytes]).concat(parts.map(([name, size]) => [name, size.bytes])));
  return { bytes, heavy: heavyOf(children, bytes), done: own.done && parts.length === inner.length && parts.every(([, size]) => size.done) };
}

/** A list of jobs done a few at a time; one may be pulled to the front. */
function createLane(workers, run, onIdle) {
  let queue = [];
  // The ones being done now: asked again meanwhile, they are not queued a second time.
  let running = [];
  const pump = () => {
    while (running.length < workers && queue.length) {
      const next = queue[0];
      queue = queue.slice(1);
      running = running.concat(next);
      run(next).catch(() => {}).finally(() => { running = running.filter((one) => one !== next); pump(); });
    }
    if (!running.length && !queue.length) onIdle();
  };
  return {
    add: (cwd) => { if (!queue.includes(cwd) && !running.includes(cwd)) queue = queue.concat(cwd); },
    // The rows he is looking at go next, in the order given.
    front: (cwds) => { const wanted = cwds.filter((cwd) => queue.includes(cwd)); queue = wanted.concat(queue.filter((cwd) => !wanted.includes(cwd))); },
    // Taken out to be done elsewhere; those already being done stay.
    take: (cwds) => { const taken = cwds.filter((cwd) => queue.includes(cwd)); queue = queue.filter((cwd) => !taken.includes(cwd)); return taken; },
    busy: (cwd) => queue.includes(cwd) || running.includes(cwd),
    pump,
    count: () => queue.length + running.length,
  };
}

/**
 * @param {{projects:{list:()=>Promise<object[]>}, walled:boolean, roots:string[], dataDir?:string, now?:()=>number,
 *   git?:(cwd:string)=>Promise<object>, free?:(dir:string)=>Promise<number>, measure?:(cwd:string, onPart:Function)=>Promise<object>,
 *   sizeWorkers?:number}} deps
 */
function createManager({ projects, walled, roots, dataDir = '', now = Date.now, git = runGit, free = freeOf, measure = walkSize, sizeWorkers = SIZE_WORKERS }) {
  const gate = createGate({ walled, roots });
  const cacheFile = dataDir ? path.join(dataDir, CACHE) : '';
  let known = {};
  try { known = cacheFile ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {}; } catch { known = {}; }
  let waiting = [];
  let written = Promise.resolve();

  const patch = (cwd, fields) => { known = { ...known, [cwd]: { ...known[cwd], ...fields } }; };

  // Every finished size is written at once (to a side file, then moved over), so a restart mid-pass keeps it.
  // One write at a time, in order; a size's job ends only once it is on disk.
  function keep() {
    if (!cacheFile) return Promise.resolve();
    written = written.then(() => {
      const kept = Object.fromEntries(Object.entries(known).filter(([, one]) => one.sizeAt).map(([cwd, one]) => [cwd, { size: one.size, sizeAt: one.sizeAt, newest: one.newest, readme: one.readme }]));
      return fs.promises.writeFile(`${cacheFile}.new`, JSON.stringify(kept)).then(() => fs.promises.rename(`${cacheFile}.new`, cacheFile)).catch(() => {});
    });
    return written;
  }

  const settled = () => {
    if (gits.count() || sizes.count() || looked.count()) return;
    const done = waiting;
    waiting = [];
    done.forEach((resolve) => resolve());
  };
  // Git is quick and has its own workers, so every row has its git state within seconds, whatever the sizes do.
  const gits = createLane(GIT_WORKERS, async (cwd) => {
    const said = await git(cwd).catch(() => ({ error: true }));
    patch(cwd, { gitAt: now(), git: said.none ? { none: true } : said.error ? { error: true } : parseGit(said.status, said.remotes) });
  }, () => settled());
  // The projects inside each project, as the last list had them.
  let innerOf = {};
  const measureOne = async (cwd) => {
    const was = known[cwd] || {};
    // A size already known stays on screen while it is measured again.
    const size = await measure(cwd, (part) => { if (!was.sizeAt) patch(cwd, { size: part }); }, innerOf[cwd] || []);
    const { newest, readme, ...shown } = size;
    patch(cwd, { size: shown, sizeAt: now(), newest, readme });
    await keep();
  };
  const sizes = createLane(sizeWorkers, measureOne, () => settled());
  // The rows he is looking at have a worker of their own, so they never wait behind a big folder.
  const looked = createLane(1, measureOne, () => settled());

  /**
   * @param {{first?:string[]}} [opts] first: the rows he is looking at (under the cursor, matching what he typed)
   * @returns {Promise<{rows:object[], free:object, pending:number, measured:number, total:number}>} what is known
   *   now; the rest is asked for
   */
  async function list({ first = [] } = {}) {
    const rows = (await projects.list().catch(() => [])).filter((row) => !row.home && gate.allows(row.cwd));
    innerOf = innersOf(rows.map((row) => row.cwd));
    const at = now();
    const stale = (when, fresh) => !when || at - when > fresh;
    rows.forEach((row) => { if (stale((known[row.cwd] || {}).gitAt, GIT_FRESH_MS)) gits.add(row.cwd); });
    // Never measured first, most recently worked first (the order of the list); then the ones gone stale.
    const toSize = (row) => { if (!looked.busy(row.cwd)) sizes.add(row.cwd); };
    rows.filter((row) => !(known[row.cwd] || {}).sizeAt).forEach(toSize);
    rows.filter((row) => { const when = (known[row.cwd] || {}).sizeAt; return when && stale(when, SIZE_FRESH_MS); }).forEach(toSize);
    const wanted = first.slice(0, FIRST_MAX);
    sizes.take(wanted).concat(looked.take(wanted)).forEach((cwd) => looked.add(cwd));
    looked.front(wanted);
    gits.pump();
    sizes.pump();
    looked.pump();
    const drives = [...new Set(rows.map((row) => path.parse(row.cwd).root))];
    const space = Object.fromEntries(await Promise.all(drives.map(async (drive) => [drive, await free(drive)])));
    const shown = rows.map((row) => {
      const one = known[row.cwd] || {};
      return { cwd: row.cwd, name: row.name, at: row.at || 0, count: row.count || 0, touched: Math.max(row.at || 0, one.newest || 0),
        git: one.git || null, size: withInner(one.size, (innerOf[row.cwd] || []).map((cwd) => [path.basename(cwd), (known[cwd] || {}).size])), readme: one.readme || '' };
    });
    return { rows: shown, free: space, pending: gits.count() + sizes.count() + looked.count(), measured: shown.filter((row) => row.size && row.size.done).length, total: shown.length };
  }

  /** Resolves when nothing is being measured. */
  const idle = () => (gits.count() || sizes.count() || looked.count() ? new Promise((resolve) => { waiting = waiting.concat(resolve); }) : Promise.resolve());

  return { list, idle };
}

module.exports = { createManager, parseGit, heavyOf, walkSize, runGit };
