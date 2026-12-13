/**
 * The Claude Code sessions that are running on this machine right now, whoever started them: a
 * terminal, another Flaude, this one. Claude Code keeps a small file for each of its processes
 * (<config>/sessions/<pid>.json) with the session it holds, its name, and whether it is at work.
 * Only read; the other process is never touched.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isUuid } = require('./claude');

const NAME_MAX = 80;

function runningDir(env = process.env) {
  return path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'sessions');
}

/** Whether a process is still there (signal 0 asks, and sends nothing). One that may not be asked (EPERM) is there all the same. */
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

function readOne(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/**
 * @param {string} dir  @param {(pid:number)=>boolean} [isAlive]
 * @returns {Array<{pid:number, id:string, cwd:string, name:string, status:'busy'|'idle', at:number}>} by pid
 */
function readRunning(dir, isAlive = pidAlive) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((name) => /^\d+\.json$/.test(name))
    .map((name) => readOne(path.join(dir, name)))
    .filter((one) => one && Number.isInteger(one.pid) && one.pid > 0 && isUuid(one.sessionId))
    .filter((one) => isAlive(one.pid))
    .map((one) => ({ pid: one.pid, id: one.sessionId, cwd: typeof one.cwd === 'string' ? one.cwd : '',
      name: typeof one.name === 'string' ? one.name.slice(0, NAME_MAX) : '',
      // Anything but "busy" is a session waiting for its person (as the U panel reads it).
      status: one.status === 'busy' ? 'busy' : 'idle', at: Number(one.updatedAt) || 0,
      // When its process started: what tells this process from a later one that was given the same id.
      started: Number(one.startedAt) || 0 }))
    .sort((a, b) => a.pid - b.pid);
}

/** @param {{dir?:string, isAlive?:(pid:number)=>boolean}} [opts] */
function createRunning({ dir = runningDir(), isAlive = pidAlive } = {}) {
  return { list: () => readRunning(dir, isAlive) };
}

module.exports = { createRunning, readRunning, runningDir, pidAlive };
