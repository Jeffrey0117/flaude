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
const SIZE_FRESH_MS = 10 * 60 * 1000;
const WORKERS = 3;
const BATCH = 64;
const HEAVY_SHARE = 0.1;
// A part is named only when it is big in itself: in a small project nothing is heavy.
const HEAVY_MIN = 20 * 1024 * 1024;
const HEAVY_MAX = 3;
const CACHE = 'manager-sizes.json';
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

/** The few top folders or files that hold most of a project, biggest first. */
function heavyOf(children, total) {
  return Object.entries(children).filter(([, n]) => n >= HEAVY_MIN && n >= total * HEAVY_SHARE)
    .sort((a, b) => b[1] - a[1]).slice(0, HEAVY_MAX).map(([name, n]) => ({ name, bytes: n }));
}

/** The bytes under a folder: links (and junctions) are not followed, what cannot be read counts as nothing. */
async function sizeUnder(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const here = stack.pop();
    const entries = await fs.promises.readdir(here, { withFileTypes: true }).catch(() => []);
    stack.push(...entries.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink()).map((entry) => path.join(here, entry.name)));
    const files = entries.filter((entry) => entry.isFile()).map((entry) => path.join(here, entry.name));
    for (let at = 0; at < files.length; at += BATCH) {
      const stats = await Promise.all(files.slice(at, at + BATCH).map((file) => fs.promises.lstat(file).catch(() => null)));
      total += stats.reduce((sum, stat) => sum + (stat ? stat.size : 0), 0);
    }
  }
  return total;
}

/**
 * A project's size, its heavy parts, and when anything at its top last changed.
 * @param {(part:{bytes:number, heavy:Array, done:false})=>void} [onPart] told after each top folder, so a big one shows as it goes
 */
async function walkSize(dir, onPart = () => {}) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
  const children = {};
  let total = 0;
  let newest = 0;
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    const stat = await fs.promises.lstat(full).catch(() => null);
    if (!stat) continue;
    newest = Math.max(newest, stat.mtimeMs);
    const n = entry.isDirectory() ? await sizeUnder(full) : entry.isFile() ? stat.size : 0;
    children[entry.name] = n;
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

/**
 * @param {{projects:{list:()=>Promise<object[]>}, walled:boolean, roots:string[], dataDir?:string, now?:()=>number,
 *   git?:(cwd:string)=>Promise<object>, free?:(dir:string)=>Promise<number>}} deps
 */
function createManager({ projects, walled, roots, dataDir = '', now = Date.now, git = runGit, free = freeOf }) {
  const gate = createGate({ walled, roots });
  const cacheFile = dataDir ? path.join(dataDir, CACHE) : '';
  let known = {};
  try { known = cacheFile ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {}; } catch { known = {}; }
  let queue = [];
  let running = 0;
  let waiting = [];
  let saveTimer = null;

  const patch = (cwd, fields) => { known = { ...known, [cwd]: { ...known[cwd], ...fields } }; };
  const keep = () => {
    if (!cacheFile || saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      const sizes = Object.fromEntries(Object.entries(known).filter(([, one]) => one.size && one.size.done).map(([cwd, one]) => [cwd, { size: one.size, sizeAt: one.sizeAt, newest: one.newest, readme: one.readme }]));
      fs.promises.writeFile(cacheFile, JSON.stringify(sizes)).catch(() => {});
    }, 2000);
  };

  async function job({ kind, cwd }) {
    if (kind === 'git') {
      const said = await git(cwd).catch(() => ({ error: true }));
      patch(cwd, { gitAt: now(), git: said.none ? { none: true } : said.error ? { error: true } : parseGit(said.status, said.remotes) });
      return;
    }
    const size = await walkSize(cwd, (part) => patch(cwd, { size: part }));
    const { newest, readme, ...shown } = size;
    patch(cwd, { size: shown, sizeAt: now(), newest, readme });
    keep();
  }

  function pump() {
    while (running < WORKERS && queue.length) {
      const next = queue[0];
      queue = queue.slice(1);
      running += 1;
      job(next).catch(() => {}).finally(() => { running -= 1; pump(); });
    }
    if (!running && !queue.length) { const done = waiting; waiting = []; done.forEach((resolve) => resolve()); }
  }

  function ask(kind, cwd) {
    if (queue.some((one) => one.kind === kind && one.cwd === cwd)) return;
    queue = queue.concat({ kind, cwd });
  }

  /** @returns {Promise<{rows:object[], free:object, pending:number}>} what is known now; the rest is asked for */
  async function list() {
    const rows = (await projects.list().catch(() => [])).filter((row) => !row.home && gate.allows(row.cwd));
    const at = now();
    rows.forEach((row) => {
      const one = known[row.cwd] || {};
      if (!one.gitAt || at - one.gitAt > GIT_FRESH_MS) ask('git', row.cwd);
      if (!one.sizeAt || at - one.sizeAt > SIZE_FRESH_MS) ask('size', row.cwd);
    });
    pump();
    const drives = [...new Set(rows.map((row) => path.parse(row.cwd).root))];
    const space = Object.fromEntries(await Promise.all(drives.map(async (drive) => [drive, await free(drive)])));
    return {
      rows: rows.map((row) => {
        const one = known[row.cwd] || {};
        return { cwd: row.cwd, name: row.name, at: row.at || 0, count: row.count || 0, touched: Math.max(row.at || 0, one.newest || 0),
          git: one.git || null, size: one.size || null, readme: one.readme || '' };
      }),
      free: space,
      pending: queue.length + running,
    };
  }

  /** Resolves when nothing is being measured. */
  const idle = () => (running || queue.length ? new Promise((resolve) => { waiting = waiting.concat(resolve); }) : Promise.resolve());

  return { list, idle };
}

module.exports = { createManager, parseGit, heavyOf, walkSize, runGit };
