/**
 * The main Flaude and its copies. The one on the default data folder (~/.flaude) is the person's own, and it
 * sees the Claude Code sessions they run outside Flaude: lists them, reads them, takes them over. Any other
 * data folder is a test or development copy, and it is walled off from those: it lists none, reads none
 * and ends no process, the refusal made here on the server, not by hiding things in the page.
 * FLAUDE_REAL_SESSIONS=1 opens a copy to them, for someone who tests that on purpose.
 */
const os = require('os');
const path = require('path');

const REAL_SESSIONS = 'FLAUDE_REAL_SESSIONS';
const WALLED = '這是測試用的 Flaude（資料夾不是 ~/.flaude），碰不到 Flaude 以外的對話。要試接手，啟動時設 FLAUDE_REAL_SESSIONS=1';

const keyOf = (dir) => {
  const plain = path.resolve(String(dir)).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? plain.toLowerCase() : plain;
};

/**
 * @param {{dataDir:string, env:object, home?:string}} where
 * @returns {{main:boolean, outside:boolean}} main: the default folder; outside: may touch sessions outside Flaude
 */
function copyOf({ dataDir, env, home = os.homedir() }) {
  const main = keyOf(dataDir) === keyOf(path.join(home, '.flaude'));
  return { main, outside: main || env[REAL_SESSIONS] === '1' };
}

/**
 * Claude Code's records, as a walled copy sees them: its own conversations' only (`owns`), and nothing to list.
 * @param {{list:Function, load:Function}} real  @param {(sessionId:string)=>boolean} owns
 */
function walledSessions(real, owns) {
  return {
    list: async () => [],
    load: async (sessionId) => (owns(sessionId) ? real.load(sessionId) : null),
  };
}

/** No session is seen running outside, so none is ever ended. */
const NOTHING_RUNNING = { list: () => [] };
const NO_TAKEOVER = { take: async () => ({ error: WALLED }) };

module.exports = { copyOf, walledSessions, NOTHING_RUNNING, NO_TAKEOVER, REAL_SESSIONS, WALLED };
