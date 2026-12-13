/** Reads the settings, builds the app, listens on this machine only. Nothing else lives here. */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { create } = require('./app');
const { lookupHooks } = require('./lib/chat');
const { projectsDir } = require('./lib/sessions');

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
const app = create({
  dataDir,
  relayAt: readNumber('RELAY_AT', undefined),
  batonTimeoutMs: readNumber('BATON_TIMEOUT_MS', undefined),
  askTimeoutMs: readNumber('ASK_TIMEOUT_MS', undefined),
  // Where Claude Code keeps its transcripts: the time record is read from them.
  transcriptsDir: projectsDir(),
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
  process.stdout.write(`flaude: http://127.0.0.1:${port} (pid ${process.pid})\n`);
});

function stop() {
  app.close();
  fs.rmSync(pidFile, { force: true });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
