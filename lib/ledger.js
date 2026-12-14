/**
 * The ledger: what was done to each project through actions, one line a time in <data>/ledger/<project>.jsonl:
 * when, what the person said in that turn, which action, with which blanks, which files changed, and `kept` when
 * the line is an action being kept rather than run. git records which lines changed; this records what was done.
 */
const fs = require('fs');
const path = require('path');
const { folderId } = require('./gitsnap');

const MAX_SAID = 400;
const MAX_CHANGED = 200;
const READ_LINES = 500;

/** The ledger's name for a folder: the folder's real place, so two ways of writing one folder are one ledger. */
function projectId(dir) {
  let real = dir;
  try { real = fs.realpathSync(dir); } catch { real = path.resolve(dir); }
  return folderId(real);
}

/** @param {{dataDir:string, now?:()=>number}} opts */
function createLedger({ dataDir, now = Date.now }) {
  const dir = path.join(dataDir, 'ledger');
  const fileOf = (project) => path.join(dir, `${projectId(project)}.jsonl`);

  /** @param {string} project its folder  @param {{said?:string, action:string, params?:object, changed?:string[], kept?:boolean}} what */
  function append(project, { said = '', action, params = {}, changed = [], kept = false }) {
    const line = { when: new Date(now()).toISOString(), said: String(said).slice(0, MAX_SAID), action, params: { ...params },
      changed: changed.slice(0, MAX_CHANGED), ...(kept ? { kept: true } : {}) };
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(fileOf(project), `${JSON.stringify(line)}\n`);
    return line;
  }

  const parse = (text) => text.split('\n').filter(Boolean).map((row) => { try { return JSON.parse(row); } catch { return null; } }).filter(Boolean);

  /** @returns {Array<object>} a project's lines, oldest first (the latest few hundred) */
  function read(project) {
    try { return parse(fs.readFileSync(fileOf(project), 'utf8')).slice(-READ_LINES); } catch { return []; }
  }

  /** @returns {Object<string, number>} how many times each action was run, over every project */
  function uses() {
    let files = [];
    try { files = fs.readdirSync(dir).filter((name) => name.endsWith('.jsonl')); } catch { files = []; }
    const counts = {};
    files.forEach((name) => {
      let lines = [];
      try { lines = parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch { lines = []; }
      lines.filter((line) => !line.kept && typeof line.action === 'string').forEach((line) => { counts[line.action] = (counts[line.action] || 0) + 1; });
    });
    return counts;
  }

  return { append, read, uses };
}

module.exports = { createLedger, projectId };
