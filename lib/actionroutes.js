/**
 * The action system's routes (lib/actiontool.js does the work): the tool calls of a claude process's MCP server
 * (/tool/act, by its key), the library (with the sentences said for each before) and a project's ledger for the page to show, and the page's own run of an
 * action on the focused tile's project, which no Claude turn is part of and which only the person's own Enter
 * starts (typed, as a save is). No route takes an action's code: an action is kept by Claude's Keep tool, through
 * its gate, or written by hand into the data folder.
 */
const fs = require('fs');
const path = require('path');
const { createActions, isName } = require('./actions');
const { createLedger } = require('./ledger');
const { createSnaps } = require('./gitsnap');
const { createRunner } = require('./actionrun');
const { createActionTool } = require('./actiontool');
const { isConvId } = require('./http');

const realOf = (dir) => { try { return fs.realpathSync(dir); } catch { return ''; } };
// How many hand-made changes the sheet offers to keep.
const UNDONE_SHOWN = 5;
const sameDir = (a, b) => Boolean(a) && Boolean(b) && (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/**
 * @param {object} deps
 * @param {string} deps.dataDir  @param {(key:string)=>string|undefined} deps.convOf  @param {Function} deps.attach
 * @param {(conv:string)=>string} deps.folderOf a work conversation's folder, '' for a chat
 * @param {()=>string[]} deps.folders the folders of the work conversations Flaude holds
 * @param {{list:()=>Promise<Array<{cwd:string, home?:boolean}>>}} deps.projects the machine's list of projects
 * @param {string} [deps.starters] [deps.runner] replaced in tests
 */
function createActionRoutes({ dataDir, convOf, attach, folderOf, folders, projects, starters, runner = createRunner() }) {
  const library = createActions({ dataDir, ...(starters ? { starters } : {}) });
  const ledger = createLedger({ dataDir });
  const snaps = createSnaps({ dataDir });

  /** A project Flaude already knows: a folder one of its work conversations is in, or one on the list of projects. */
  async function known(dir) {
    if (folders().some((one) => sameDir(realOf(one), dir))) return true;
    const rows = await projects.list().catch(() => []);
    return rows.some((row) => !row.home && sameDir(realOf(row.cwd), dir));
  }

  const tool = createActionTool({ library, ledger, snaps, runner, convOf, attach, folderOf, known });

  /** The library as the page lists it; with a work tile's folder, the sentences said before are marked as this project's. */
  function listed(here = '') {
    const uses = ledger.uses();
    const said = ledger.sayings(here);
    return library.list().map(({ runFile, ...meta }) => ({ ...meta, file: runFile, used: uses[meta.name] || 0, said: said[meta.name] || [] }));
  }

  /**
   * What was done by hand on a tile's project and is not an action yet: the latest few such turns, the newest
   * first, each with whether Keep could still replay it (its state before is one of that tile's last turn starts).
   */
  async function undone(conv) {
    const dir = folderOf(conv);
    const lines = dir ? ledger.read(dir) : [];
    const keptFrom = new Set(lines.filter((line) => line.kept && line.tree).map((line) => line.tree));
    const rows = lines.filter((line) => line.action === null && line.said && !keptFrom.has(line.tree)).slice(-UNDONE_SHOWN).reverse();
    return Promise.all(rows.map(async (line) => ({ when: line.when, said: String(line.said).slice(0, 200), files: line.files || (line.changed || []).length,
      added: line.added || 0, removed: line.removed || 0, keepable: line.conv === conv && await tool.canKeep(conv, line.tree) })));
  }

  /** The page's own run: the focused tile's project, the blanks typed in the sheet, no turn. */
  async function runTyped(body) {
    if (body.typed !== true) return { status: 403, json: { error: '要自己按 Enter 才會套' } };
    if (!isConvId(body.id) || !isName(body.name)) return { status: 400, json: { error: '要套哪個動作、套在哪一格不對' } };
    if (!folderOf(body.id)) return { status: 409, json: { error: '動作套在做事的格子上：先到一格做事的格子' } };
    const target = await tool.targetOf(body.id, '');
    if (target.error) return { status: 409, json: { error: '這一格的資料夾不是 Flaude 認得的專案' } };
    // What was typed in the sheet's line goes into the ledger with the run: the next time it is said, it is known.
    const done = await tool.apply({ name: body.name, values: body.params, dir: target.dir, said: typeof body.said === 'string' ? body.said.trim().slice(0, 400) : '' });
    if (!done.ok) return { status: 409, json: { error: done.error } };
    return { status: 200, json: { ok: true, name: done.action.name, says: done.action.says, project: path.basename(target.dir), changed: done.changed, note: done.note } };
  }

  function get(pathname, searchParams) {
    const id = searchParams.get('id') || '';
    if (pathname === '/api/actions') {
      const here = isConvId(id) ? folderOf(id) : '';
      return undone(here ? id : '').then((rows) => ({ status: 200, json: { actions: listed(here), undone: rows } }));
    }
    if (pathname !== '/api/ledger') return null;
    const dir = isConvId(id) ? folderOf(id) : '';
    if (!dir) return Promise.resolve({ status: 404, json: { error: '沒有這一格，或它不是做事的格子' } });
    return Promise.resolve({ status: 200, json: { project: path.basename(dir), lines: ledger.read(dir) } });
  }

  function post(pathname, body) {
    if (pathname === '/api/actions/run') return runTyped(body);
    if (pathname !== '/tool/act') return null;
    return tool.call({ key: body.key, toolUseId: body.toolUseId, tool: body.tool, args: body.args })
      .then((done) => (done.status === 403 ? { status: 403, json: { error: 'unknown key' } } : { status: 200, json: done.result }));
  }

  return { get, post, onEvent: tool.onEvent, idle: tool.idle, library, ledger };
}

module.exports = { createActionRoutes };
