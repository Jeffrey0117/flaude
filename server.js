/** Reads the settings, builds the app, listens on this machine only. Nothing else lives here. */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { create } = require('./app');
const { lookupHooks } = require('./lib/chat');
const { projectsDir } = require('./lib/sessions');
const { copyOf } = require('./lib/copy');
const { startLines, shouldOpen, pageSeen } = require('./lib/startup');
const { browserCommand } = require('./lib/here');

/** FLAUDE_X, or the older KE_X name. */
function setting(name) {
  const value = process.env[`FLAUDE_${name}`];
  return value === undefined || value === '' ? process.env[`KE_${name}`] : value;
}

function readNumber(name, fallback) {
  const raw = setting(name);
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`FLAUDE_${name} must be a number, got "${raw}"`);
  return value;
}

const port = readNumber('PORT', 4497);
const dataDir = setting('DATA_DIR') || path.join(os.homedir(), '.flaude');
const pidFile = path.join(dataDir, 'flaude.pid');
// Read before the server starts: a page connecting right away must not make this a later run.
const firstRun = !pageSeen(dataDir);
// Not on ~/.flaude: a test or development copy, walled off from the sessions outside Flaude (lib/copy.js).
const copy = copyOf({ dataDir, env: process.env });
const app = create({
  dataDir,
  // Where a claude process's Html tool calls back to (lib/htmlmcp.js).
  port,
  walled: !copy.outside,
  // File tiles: a copy reads and writes only in its data folder and FLAUDE_FILES_ROOT, unless FLAUDE_REAL_FILES=1 (lib/filedoc.js).
  fileWall: { walled: !copy.main && setting('REAL_FILES') !== '1', roots: [dataDir, setting('FILES_ROOT')].filter(Boolean) },
  // 開新的: a copy makes a project folder only in its data folder or FLAUDE_NEW_ROOT, which then stands in for the derived parent.
  newProjects: { walled: !copy.main, roots: [dataDir, setting('NEW_ROOT')].filter(Boolean), parent: setting('NEW_ROOT') || '' },
  relayAt: readNumber('RELAY_AT', undefined),
  batonTimeoutMs: readNumber('BATON_TIMEOUT_MS', undefined),
  askTimeoutMs: readNumber('ASK_TIMEOUT_MS', undefined),
  // Where Claude Code keeps its transcripts: the time record is read from them. A copy reads none unless given a folder.
  transcriptsDir: copy.main ? projectsDir() : setting('TRANSCRIPTS_DIR') || undefined,
  // Optional lookup hooks of the person's own; with none, a chat sentence goes as it was typed.
  chatHooks: lookupHooks({ dataDir, setting: setting('LOOKUP_HOOKS') }),
});

const server = http.createServer(app.handler);
server.on('error', (err) => {
  process.stderr.write(`flaude: cannot listen on 127.0.0.1:${port} — ${err.message}\n`);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(pidFile, JSON.stringify({ pid: process.pid, port }));
  process.stdout.write(`${startLines({ port, pid: process.pid })}\n`);
  if (shouldOpen({ argv: process.argv, env: process.env, seen: !firstRun })) openBrowser(`http://127.0.0.1:${port}`);
});

/** The first run only: the page opens in his browser; with no way to open one, the address above is enough. */
function openBrowser(url) {
  const [program, args] = browserCommand(process.platform, url);
  const opened = require('child_process').spawn(program, args, { detached: true, stdio: 'ignore', windowsHide: true });
  opened.on('error', () => undefined);
  opened.unref();
}

function stop() {
  app.close();
  fs.rmSync(pidFile, { force: true });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
