#!/usr/bin/env node
/**
 * flaude            start in this window (Ctrl+C stops it)
 * flaude start      start in the background; output goes to <data>/flaude.log
 * flaude stop       stop the one started in the background (by its own process id)
 * flaude .          (or any folder) open a tile to work in that folder, starting Flaude in the background if it is not running
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const mark = require(path.join(root, 'public', 'mark.js'));
const dataDir = process.env.FLAUDE_DATA_DIR || process.env.KE_DATA_DIR || path.join(os.homedir(), '.flaude');
const pidFile = path.join(dataDir, 'flaude.pid');
const command = process.argv[2] || 'run';

function readPid() {
  try { return JSON.parse(fs.readFileSync(pidFile, 'utf8')); } catch { return null; }
}

function isAlive(pid) {
  // Signal 0 only asks whether the process exists; it stops nothing.
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function start() {
  const running = readPid();
  if (running && isAlive(running.pid)) {
    process.stdout.write(`flaude is already running: http://127.0.0.1:${running.port}\n`);
    return;
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const log = path.join(dataDir, 'flaude.log');
  const out = fs.openSync(log, 'a');
  const child = spawn(process.execPath, [path.join(root, 'server.js')], { detached: true, windowsHide: true, stdio: ['ignore', out, out] });
  child.unref();
  const port = process.env.FLAUDE_PORT || process.env.KE_PORT || 4497;
  process.stdout.write(`\n${mark.text(true)}\n\nflaude: http://127.0.0.1:${port}\nlog: ${log}\n`);
}

function stop() {
  const running = readPid();
  if (!running || !isAlive(running.pid)) {
    process.stdout.write('flaude is not running\n');
    fs.rmSync(pidFile, { force: true });
    return;
  }
  process.kill(running.pid);
  fs.rmSync(pidFile, { force: true });
  process.stdout.write(`flaude stopped (pid ${running.pid})\n`);
}

const isFolder = (given) => { try { return fs.statSync(given).isDirectory(); } catch { return false; } };

/** `flaude .`: a tile to work in that folder, in the Flaude that is running or one started now. */
function here(folder) {
  const { openHere, browserCommand } = require(path.join(root, 'lib', 'here.js'));
  const running = readPid();
  const port = (running && isAlive(running.pid) && running.port) || process.env.FLAUDE_PORT || process.env.KE_PORT || 4497;
  const url = `http://127.0.0.1:${port}`;
  const json = (res) => (res.ok ? res.json() : res.json().catch(() => ({})).then((body) => { throw new Error(body.error || `flaude answered ${res.status}`); }));
  return openHere({
    dir: path.resolve(folder),
    url,
    quiet: Boolean(process.env.FLAUDE_NO_BROWSER),
    alive: () => fetch(`${url}/api/state`).then((res) => res.ok, () => false),
    start,
    post: (route, body) => fetch(url + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(json),
    show: (address) => { const [program, args] = browserCommand(process.platform, address); const opened = spawn(program, args, { detached: true, stdio: 'ignore', windowsHide: true });
      // No way to bring a page up on this machine: the address is printed anyway.
      opened.on('error', () => undefined);
      opened.unref(); },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }).then((made) => { process.stdout.write(`flaude: a tile to work in ${path.resolve(folder)}\n${made.url}\n`); },
    (err) => { process.stderr.write(`flaude: ${err.message}\n`); process.exitCode = 1; });
}

if (command === 'run') require(path.join(root, 'server.js'));
else if (command === 'start') start();
else if (command === 'stop') stop();
else if (isFolder(command)) here(command);
else {
  process.stdout.write('usage: flaude [start|stop|<folder>]\n');
  process.exitCode = 1;
}
