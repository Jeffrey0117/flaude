/**
 * The `!` line's runner: one shell command the person typed themselves, in a tile's folder, through the
 * same shell Claude Code's Bash tool uses on this machine (Git Bash on Windows). No stdin, no window, a time
 * limit, and only the end of its output kept. A stop or the time limit ends it and everything it started.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const TIMEOUT_MS = 120000;
const MAX_LINES = 200;
const MAX_CHARS = 20000;

const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };

/**
 * The shell, found the way Claude Code finds it: on Windows the bash named by CLAUDE_CODE_GIT_BASH_PATH, else
 * the bash.exe of the Git for Windows that `git` on PATH belongs to; elsewhere the person's own shell.
 * @returns {string} the shell, or '' when Windows has no Git Bash
 */
function findBash(env, { platform = process.platform, delimiter = path.delimiter } = {}) {
  if (platform !== 'win32') return env.SHELL && /(ba|z)sh$/.test(env.SHELL) ? env.SHELL : '/bin/bash';
  if (env.CLAUDE_CODE_GIT_BASH_PATH && isFile(env.CLAUDE_CODE_GIT_BASH_PATH)) return env.CLAUDE_CODE_GIT_BASH_PATH;
  const dirs = String(env.PATH || env.Path || '').split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    if (!isFile(path.join(dir, 'git.exe'))) continue;
    // git.exe sits in <Git>\cmd or <Git>\mingw64\bin; its bash is <Git>\bin\bash.exe.
    const roots = [path.dirname(dir), path.dirname(path.dirname(dir))];
    const found = roots.map((root) => path.join(root, 'bin', 'bash.exe')).find(isFile);
    if (found) return found;
  }
  const usual = 'C:\\Program Files\\Git\\bin\\bash.exe';
  return isFile(usual) ? usual : '';
}

/**
 * Adds a piece of output, keeping only the last `maxLines` lines (and characters) once there are twice as many.
 * @returns {{text:string, cut:number}} cut: whole lines dropped from the front
 */
function keepTail(kept, chunk, maxLines = MAX_LINES) {
  const all = kept.text + chunk;
  const lines = all.split('\n');
  if (lines.length <= maxLines * 2 && all.length <= MAX_CHARS * 2) return { text: all, cut: kept.cut };
  // The last piece is a line still being written: kept besides the whole ones.
  const extra = Math.max(0, lines.length - 1 - maxLines);
  return { text: lines.slice(extra).join('\n').slice(-MAX_CHARS), cut: kept.cut + extra };
}

/** The final cut: exactly the last `maxLines` lines. */
function settle(kept, maxLines) {
  const lines = kept.text.replace(/\s+$/, '').split('\n');
  const extra = Math.max(0, lines.length - maxLines);
  return { text: lines.slice(extra).join('\n').slice(-MAX_CHARS), cut: kept.cut + extra };
}

/** Ends the process and all it started: on Windows by its process id (`/T` takes the tree), elsewhere its group. */
function endTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
    return;
  }
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
}

/**
 * @param {{bash:string, command:string, cwd:string, timeoutMs?:number, maxLines?:number, env?:object}} job
 * @returns {{done:Promise<{code:number|null, output:string, cut:number, ms:number, stopped:boolean, timedOut:boolean}>,
 *   stop:()=>void, onOutput:(fn:(text:string)=>void)=>void}}
 */
function runShell({ bash, command, cwd, timeoutMs = TIMEOUT_MS, maxLines = MAX_LINES, env = process.env }) {
  const started = Date.now();
  let kept = { text: '', cut: 0 };
  let how = { stopped: false, timedOut: false };
  let listeners = [];
  const child = spawn(bash, ['-c', command], { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  const take = (chunk) => {
    const text = chunk.toString('utf8');
    kept = keepTail(kept, text, maxLines);
    listeners.forEach((fn) => fn(text));
  };
  child.stdout.on('data', take);
  child.stderr.on('data', take);
  const timer = setTimeout(() => { how = { ...how, timedOut: true }; endTree(child); }, timeoutMs);
  const done = new Promise((resolve) => {
    let over = false;
    const finish = (code, failed) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      const last = settle(failed ? keepTail(kept, failed, maxLines) : kept, maxLines);
      resolve({ code, output: last.text, cut: last.cut, ms: Date.now() - started, ...how });
    };
    child.on('error', (err) => finish(null, `開不了 shell：${err.message}`));
    child.on('close', (code) => finish(code));
  });
  return {
    done,
    stop: () => { how = { ...how, stopped: true }; endTree(child); },
    onOutput: (fn) => { listeners = listeners.concat(fn); },
  };
}

module.exports = { findBash, runShell, keepTail, TIMEOUT_MS, MAX_LINES };
