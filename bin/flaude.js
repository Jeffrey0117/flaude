#!/usr/bin/env node
/**
 * flaude            start in this window (Ctrl+C stops it)
 * flaude start      start in the background; output goes to <data>/flaude.log
 * flaude stop       stop the one started in the background (by its own process id)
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

if (command === 'run') require(path.join(root, 'server.js'));
else if (command === 'start') start();
else if (command === 'stop') stop();
else {
  process.stdout.write('usage: flaude [start|stop]\n');
  process.exitCode = 1;
}
