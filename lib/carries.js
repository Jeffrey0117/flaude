/**
 * What a tile's Claude starts with, for the sheet that answers "what does Claude know about me": the user's
 * instruction files and rules, the project's CLAUDE.md chain and rules, the memory index and files, the
 * skills, MCP servers and hooks. Each with its size as an estimate of what it adds to every turn, and when it
 * last changed.
 *
 * Where it comes from. The init row of a turn says which skills, MCP servers and plugins were loaded and the
 * memory folder (lib/rows.js loadedOf): those are confirmed. It does not name instruction files, rules or
 * hooks: those are found on disk the way Claude Code reads them (the user's ~/.claude/CLAUDE.md and rules,
 * then CLAUDE.md, CLAUDE.local.md, .claude/CLAUDE.md and .claude/rules in every folder from the root down to
 * the tile's, hooks from the settings files): found, not confirmed by the session.
 *
 * The estimate: about four characters a token for English and code, one for each CJK character. A skill
 * brings only its name and description until it is used; a memory file other than the index is read when
 * asked for; an MCP server's tools are named only (their descriptions are fetched when used).
 */
const fs = require('fs');
const path = require('path');

const READ_MAX = 2 * 1024 * 1024;
const RULES_MAX = 200;

/** @returns {number} roughly how many tokens a text is */
function estimate(text) {
  const all = String(text || '');
  const wide = (all.match(/[^\x00-\x7f]/g) || []).length;
  return Math.ceil((all.length - wide) / 4) + wide;
}

/** The folder Claude Code keeps a project's memory in: as the session said, or as it names it after the folder. */
function memoryDirOf(cwd, claudeDir, loaded) {
  if (loaded && loaded.memory) return loaded.memory;
  return path.join(claudeDir, 'projects', String(cwd).replace(/[^A-Za-z0-9]/g, '-'), 'memory');
}

async function statOf(file) {
  try {
    const st = await fs.promises.stat(file);
    return st.isFile() ? st : null;
  } catch { return null; }
}

async function textOf(file, st) {
  if (st.size > READ_MAX) return '';
  try { return await fs.promises.readFile(file, 'utf8'); } catch { return ''; }
}

/** One row for a file that is there: its size, its estimate, when it changed. */
async function fileRow(kind, file, extra = {}) {
  const st = await statOf(file);
  if (!st) return null;
  const text = await textOf(file, st);
  return { kind, name: path.basename(file), path: file, bytes: st.size, tokens: estimate(text), changed: st.mtimeMs, ...extra };
}

/** Every .md under a rules folder, in name order; a linked folder is followed. */
async function mdUnder(dir, depth = 0) {
  let names = [];
  try { names = (await fs.promises.readdir(dir)).sort(); } catch { return []; }
  const found = await Promise.all(names.map(async (name) => {
    const full = path.join(dir, name);
    let st = null;
    try { st = await fs.promises.stat(full); } catch { return []; }
    if (st.isDirectory()) return depth < 4 ? mdUnder(full, depth + 1) : [];
    return name.toLowerCase().endsWith('.md') ? [full] : [];
  }));
  return found.flat().slice(0, RULES_MAX);
}

/** The folders from the root of the drive down to the tile's own. */
function chainOf(cwd) {
  const dirs = [];
  let here = path.resolve(cwd);
  for (;;) {
    dirs.unshift(here);
    const up = path.dirname(here);
    if (up === here) return dirs;
    here = up;
  }
}

const rowsOf = async (kind, files, extra) => (await Promise.all(files.map((file) => fileRow(kind, file, extra)))).filter(Boolean);

async function instructions(claudeDir) {
  return rowsOf('instructions', [path.join(claudeDir, 'CLAUDE.md')].concat(await mdUnder(path.join(claudeDir, 'rules'))));
}

async function project(cwd) {
  const per = await Promise.all(chainOf(cwd).map(async (dir) => [path.join(dir, 'CLAUDE.md'), path.join(dir, 'CLAUDE.local.md'), path.join(dir, '.claude', 'CLAUDE.md')]
    .concat(await mdUnder(path.join(dir, '.claude', 'rules')))));
  return rowsOf('project', per.flat());
}

async function memory(dir) {
  let names = [];
  try { names = (await fs.promises.readdir(dir)).filter((name) => name.toLowerCase().endsWith('.md')).sort(); } catch { return []; }
  const index = names.filter((name) => name === 'MEMORY.md');
  const rest = names.filter((name) => name !== 'MEMORY.md');
  return (await rowsOf('memory', index.map((name) => path.join(dir, name)), { when: 'start' }))
    .concat(await rowsOf('memory', rest.map((name) => path.join(dir, name)), { when: 'asked' }));
}

/** A skill's description, which is all of it that comes along until it is used. */
function descriptionOf(text) {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const line = head ? /^description:\s*(.*)$/m.exec(head[1]) : null;
  return line ? line[1].trim().replace(/^["']|["']$/g, '') : '';
}

async function skill(name, { claudeDir, cwd, plugins }) {
  const [plugin, own] = name.includes(':') ? name.split(':') : ['', name];
  const places = plugin
    ? plugins.filter((one) => one.name === plugin).map((one) => path.join(one.path, 'skills', own, 'SKILL.md'))
    : [path.join(cwd, '.claude', 'skills', own, 'SKILL.md'), path.join(claudeDir, 'skills', own, 'SKILL.md')].concat(plugins.map((one) => path.join(one.path, 'skills', own, 'SKILL.md')));
  for (const file of places) {
    const st = await statOf(file);
    if (st) return { kind: 'skill', name, path: file, bytes: st.size, tokens: estimate(descriptionOf(await textOf(file, st))), changed: st.mtimeMs };
  }
  return { kind: 'skill', name, path: '', bytes: 0, tokens: 0, changed: 0 };
}

/** One row for each group of hooks: the event, what it matches, how many commands. */
async function hooksIn(file) {
  const st = await statOf(file);
  if (!st) return [];
  let hooks = null;
  try { hooks = JSON.parse(await textOf(file, st)).hooks; } catch { return []; }
  if (!hooks || typeof hooks !== 'object') return [];
  return Object.entries(hooks).flatMap(([event, groups]) => (Array.isArray(groups) ? groups : []).map((group) => {
    const count = group && Array.isArray(group.hooks) ? group.hooks.length : 0;
    const name = [event, group && typeof group.matcher === 'string' && group.matcher ? group.matcher : '', String(count)].filter(Boolean).join(' · ');
    return { kind: 'hook', name, path: file, bytes: st.size, tokens: 0, changed: st.mtimeMs };
  }));
}

/**
 * @param {{cwd:string, home:string, claudeDir:string, loaded:null|{skills:string[], mcp:object[], plugins:object[], memory:string}}} where
 * @returns {Promise<{rows:object[], confirmed:boolean}>}
 */
async function carriesOf({ cwd, claudeDir, loaded }) {
  const plugins = loaded ? loaded.plugins : [];
  const own = await instructions(claudeDir);
  const seen = new Set(own.map((row) => path.resolve(row.path).toLowerCase()));
  // The user's own folder is also a folder on the way down: what is already counted as the user's is not counted twice.
  const chain = (await project(cwd)).filter((row) => !seen.has(path.resolve(row.path).toLowerCase()));
  const settings = [path.join(claudeDir, 'settings.json'), path.join(claudeDir, 'settings.local.json'),
    path.join(cwd, '.claude', 'settings.json'), path.join(cwd, '.claude', 'settings.local.json')]
    .concat(plugins.map((one) => path.join(one.path, 'hooks', 'hooks.json')));
  const settingsSeen = [...new Set(settings.map((file) => path.resolve(file)))];
  const [mem, skills, hooks] = await Promise.all([
    memory(memoryDirOf(cwd, claudeDir, loaded)),
    loaded ? Promise.all(loaded.skills.map((name) => skill(name, { claudeDir, cwd, plugins }))) : [],
    Promise.all(settingsSeen.map(hooksIn)),
  ]);
  const mcp = loaded ? loaded.mcp.map((one) => ({ kind: 'mcp', name: one.name, path: '', bytes: 0, tokens: 0, changed: 0, note: [one.status, one.source].filter(Boolean).join(' · ') })) : [];
  return { rows: own.concat(chain, mem, skills, mcp, hooks.flat()), confirmed: Boolean(loaded) };
}

module.exports = { carriesOf, estimate, memoryDirOf, descriptionOf };
