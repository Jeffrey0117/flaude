/**
 * The files of a project, for the @ in a tile's line: typing @ and a few letters offers the paths
 * that fit. In a git repository the list is git's own (so what is ignored there is not offered);
 * anywhere else the folder is walked, within bounds. A folder's list is kept for a short while, so
 * each key typed does not read the disk again.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { findOnPath } = require('./claude');

const TTL_MS = 15000;
const MAX_PATHS = 20000;
const MAX_DEPTH = 6;
const GIT_MS = 6000;
const SKIP = ['node_modules', '.git', '.hg', '.svn'];
// -z: names as they are, one after another. Without it git quotes and escapes a name that is not ASCII.
const GIT_ARGS = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];

/** @returns {string[]} the paths in what `git ls-files -z` printed */
const readGitList = (stdout) => String(stdout).split('\0').filter(Boolean).slice(0, MAX_PATHS);

/** @returns {Promise<string[]|null>} the paths git knows under a folder, or null when it is not a repository (or there is no git) */
function gitFiles(cwd) {
  const git = findOnPath(process.env, process.platform === 'win32' ? ['git.exe'] : ['git']);
  if (!git) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(git, ['-C', cwd].concat(GIT_ARGS),
      { windowsHide: true, timeout: GIT_MS, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout) => resolve(err ? null : readGitList(stdout)));
  });
}

async function walk(root) {
  const found = [];
  let level = [''];
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0 && found.length < MAX_PATHS; depth += 1) {
    const next = [];
    for (const rel of level) {
      const entries = await fs.promises.readdir(path.join(root, rel), { withFileTypes: true }).catch(() => []);
      entries.forEach((entry) => {
        const at = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) { if (!SKIP.includes(entry.name)) next.push(at); } else if (entry.isFile() && found.length < MAX_PATHS) found.push(at);
      });
    }
    level = next;
  }
  return found;
}

/** The paths, and after them every folder that holds one of them (with a slash at its end). */
function withFolders(paths) {
  const folders = paths.flatMap((file) => { const parts = file.split('/').slice(0, -1); return parts.map((_, i) => `${parts.slice(0, i + 1).join('/')}/`); });
  return paths.concat(folders.filter((folder, i) => folders.indexOf(folder) === i));
}

const baseOf = (file) => file.replace(/\/$/, '').split('/').pop().toLowerCase();
const depthOf = (file) => file.replace(/\/$/, '').split('/').length;
const inOrder = (text, letters) => { let at = 0; for (const ch of text) { if (ch === letters[at]) at += 1; } return at === letters.length; };

/** How well a path fits what was typed: lower is nearer; -1 does not fit. */
function fit(file, query) {
  const lower = file.toLowerCase();
  const base = baseOf(file);
  if (base.startsWith(query)) return 0;
  if (lower.startsWith(query)) return 1;
  if (base.includes(query)) return 2;
  if (lower.includes(query)) return 3;
  return inOrder(lower, query) ? 4 : -1;
}

/**
 * @param {string[]} paths  @param {string} query what was typed after @  @param {number} limit
 * @returns {string[]} the nearest first
 */
function rank(paths, query, limit) {
  const typed = String(query || '').toLowerCase().replace(/\\/g, '/');
  const scored = paths.map((file) => ({ file, score: typed ? fit(file, typed) : 0 })).filter((one) => one.score >= 0);
  return scored.sort((a, b) => (a.score - b.score) || (depthOf(a.file) - depthOf(b.file)) || (a.file.length - b.file.length) || a.file.localeCompare(b.file))
    .slice(0, limit).map((one) => one.file);
}

/** @param {{git?:(cwd:string)=>Promise<string[]|null>, ttlMs?:number, now?:()=>number}} [deps] */
function createFiles({ git = gitFiles, ttlMs = TTL_MS, now = Date.now } = {}) {
  let cache = {};

  async function list(cwd) {
    const known = cache[cwd];
    if (known && now() - known.at < ttlMs) return known.paths;
    const tracked = await git(cwd);
    const paths = withFolders(tracked || await walk(cwd));
    cache = { ...Object.fromEntries(Object.entries(cache).filter(([, one]) => now() - one.at < ttlMs)), [cwd]: { at: now(), paths } };
    return paths;
  }

  /** @returns {Promise<string[]>} paths under `cwd`, with forward slashes, that fit `query` */
  const find = async (cwd, query, limit = 30) => rank(await list(cwd), query, limit);

  return { find };
}

module.exports = { createFiles, rank, withFolders, readGitList, GIT_ARGS };
