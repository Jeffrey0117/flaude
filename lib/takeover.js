/**
 * Taking a conversation over from a terminal: the one claude process that holds it there is ended, so
 * the conversation can go on here. Nothing is ended by name and nothing is ended on trust: the process
 * id comes from Claude Code's own session file, and right before the end the operating system is asked
 * what that id is now. It must be a claude process that started when the file says its session's
 * process started; a process id handed to something else since then is left alone.
 */
const { execFile } = require('child_process');
const { pidAlive } = require('./running');

const WAIT_MS = 4000;
const STEP_MS = 100;
const PROBE_MS = 8000;
// A session file is written moments after its process starts; anything outside this is another process.
const STARTED_BEFORE_MS = 120000;
const CLOCK_SLACK_MS = 2000;

function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: PROBE_MS, encoding: 'utf8' }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

/** @returns {null|{name:string, startedMs:number, command:string}} */
function readProbe(text) {
  const [name, started, ...rest] = String(text).trim().split('|');
  const startedMs = Number(started);
  return name && Number.isFinite(startedMs) && startedMs > 0 ? { name: name.trim(), startedMs, command: rest.join('|').trim() } : null;
}

/**
 * What a process id is right now: its image name, when it started, and its command line. Only asks.
 * @param {number} pid  @returns {Promise<null|{name:string, startedMs:number, command:string}>} null when there is no such process
 */
async function processInfo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (process.platform === 'win32') {
    const script = `$p = Get-Process -Id ${pid} -ErrorAction Stop; $c = (Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine; `
      + 'Write-Output ($p.ProcessName + "|" + ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() + "|" + $c)';
    return readProbe(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]));
  }
  const out = (await run('ps', ['-o', 'lstart=', '-o', 'comm=', '-o', 'args=', '-p', String(pid)])).trim();
  // "Sun Dec 13 10:00:00 2026 claude claude --resume …": the date is five words.
  const words = out.split(/\s+/);
  const startedMs = Date.parse(words.slice(0, 5).join(' '));
  return words.length > 5 && startedMs > 0 ? { name: words[5].split('/').pop(), startedMs, command: words.slice(6).join(' ') } : null;
}

/** Whether what the operating system says about a process is the claude process a session file describes. */
function isThatClaude(info, entry) {
  if (!info || !entry) return false;
  const named = /^claude(\.exe)?$/i.test(info.name) || (/^node(\.exe)?$/i.test(info.name) && /claude/i.test(info.command));
  const gap = Number(entry.started) - info.startedMs;
  return named && Number(entry.started) > 0 && gap > -CLOCK_SLACK_MS && gap < STARTED_BEFORE_MS;
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * @param {{running:{list:()=>Array}, probe?:Function, end?:(pid:number)=>void, isAlive?:(pid:number)=>boolean, waitMs?:number, stepMs?:number}} deps
 */
function createTakeover({ running, probe = processInfo, end = (pid) => process.kill(pid), isAlive = pidAlive, waitMs = WAIT_MS, stepMs = STEP_MS }) {
  /**
   * Ends the process that holds a session somewhere else. Only that one process; its children are its own to end.
   * @param {{pid:number, id:string}} held as lib/fleet.js names it
   * @param {{force?:boolean}} [how] force: it is at work there, and that was asked about
   * @returns {Promise<{ok:true}|{busy:true}|{error:string}>} busy or an error means nothing was changed
   */
  async function take(held, { force = false } = {}) {
    const listed = () => running.list().find((one) => one.pid === held.pid && one.id === held.id);
    const entry = listed();
    // Gone since it was listed: there is nothing left to end.
    if (!entry) return { ok: true };
    const info = await probe(entry.pid);
    if (!info) return { ok: true };
    if (!isThatClaude(info, entry)) return { error: `PID ${entry.pid} 現在不是這場對話的 Claude 程序，沒有動它。到終端機那邊關掉，或按 Alt+B 分一場出來。` };
    // Asking the system took a moment: a sentence typed there meanwhile is work that wants the second yes.
    const now = listed();
    if (!now) return { ok: true };
    if (now.status === 'busy' && !force) return { busy: true };
    try { end(entry.pid); } catch (err) { return { error: `停不了終端機那份（PID ${entry.pid}）：${err.message}。什麼都沒改。` }; }
    const until = Date.now() + waitMs;
    while (isAlive(entry.pid) && Date.now() < until) await sleep(stepMs);
    return isAlive(entry.pid) ? { error: `終端機那份（PID ${entry.pid}）沒有停下來，什麼都沒改。` } : { ok: true };
  }

  return { take };
}

module.exports = { createTakeover, processInfo, readProbe, isThatClaude };
