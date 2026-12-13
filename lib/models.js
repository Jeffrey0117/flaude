/**
 * The other models that answer beside Claude: OpenAI's codex CLI and Google's Antigravity CLI (agy).
 * Both are optional. Each is found on this machine at start; a model that is not installed (or, for
 * codex, not logged in) simply has no column. Every call is read-only by construction:
 *   codex → `-s read-only` sandbox, approval never;  agy → plan mode with only read_file allowed.
 * Never pass a flag that lets either of them write or run commands.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findOnPath } = require('./claude');

const ASK_TIMEOUT_MS = 150000;
const AGY_PROMPT_CHARS = 20000;
// Reading a named file is all agy gets. When it reaches for a denied tool it prints nothing at all,
// so it is told up front what it has.
const AGY_READ_TOOLS = ['read_file'];
const AGY_TOOLS_NOTE = 'You may only read files by their path inside the current folder; listing a folder is denied. '
  + 'Shell commands and writing are denied, and trying a denied tool ends the run with no answer. '
  + 'If you cannot find something by reading, say so and answer from what you are given.\n\n';

const isWin = process.platform === 'win32';

/** How to start codex without a shell: its JS entry run by node, or the binary itself. */
function findCodex(env = process.env) {
  const shim = findOnPath(env, isWin ? ['codex.exe', 'codex.cmd'] : ['codex']);
  if (!shim) return null;
  if (/\.cmd$/i.test(shim)) {
    const dir = path.join(path.dirname(shim), 'node_modules', '@openai', 'codex');
    try {
      const bin = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).bin;
      const rel = typeof bin === 'string' ? bin : bin.codex;
      return { exe: process.execPath, pre: [path.join(dir, rel)] };
    } catch { return null; }
  }
  const real = fs.realpathSync(shim);
  return /\.[cm]?js$/i.test(real) ? { exe: process.execPath, pre: [real] } : { exe: real, pre: [] };
}

function findAgy(env = process.env) {
  const onPath = findOnPath(env, isWin ? ['agy.exe'] : ['agy']);
  if (onPath) return onPath;
  const home = os.homedir();
  const winget = path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet');
  const packages = path.join(winget, 'Packages');
  const wingetDirs = isWin && fs.existsSync(packages)
    ? fs.readdirSync(packages).filter((d) => d.startsWith('Google.AntigravityCLI')).map((d) => path.join(packages, d)) : [];
  const dirs = [path.join(winget, 'Links')].concat(wingetDirs, path.join(home, '.local', 'bin'));
  const name = isWin ? 'agy.exe' : 'agy';
  return dirs.map((dir) => path.join(dir, name)).find((file) => fs.existsSync(file)) || null;
}

/**
 * The environment agy is started in. Every `agy -p` starts a background updater of its own, detached, and what that
 * starts opens a console window on Windows now and then: a black window out of nowhere while a model is asked.
 * A hidden window on our side cannot reach it; agy's own switch turns the updater off for this run. Updating
 * agy stays what it was everywhere else (`agy update`, or any run in a terminal).
 */
const agyEnv = (env) => ({ ...env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' });

/**
 * Runs one command to the end. Our own child, at low priority; on timeout it is stopped through its own handle.
 * @returns {Promise<{code:number|null, stdout:string, stderr:string}>}
 */
function runQuiet(exe, args, { cwd, input = '', timeoutMs, env }) {
  return new Promise((resolve) => {
    const child = spawn(exe, args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...(env ? { env } : {}) });
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW); } catch { /* priority is a courtesy */ }
    const out = [];
    const err = [];
    const timer = setTimeout(() => child.kill(), timeoutMs);
    const done = (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    };
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.stdin.on('error', () => { /* reported by close */ });
    child.on('error', () => done(null));
    child.on('close', done);
    child.stdin.end(input);
  });
}

function codexArgs(cwd, outFile) {
  // approval_policy=never: with the default a read-only command can hang waiting for an approval nobody sees.
  return ['exec', '-s', 'read-only', '-c', 'approval_policy="never"', '--skip-git-repo-check', '--ephemeral', '-C', cwd, '-o', outFile, '-'];
}

function agyArgs(prompt, timeoutMs) {
  // The prompt travels as an argument and Windows caps a command line at 32,767 characters.
  return ['-p', AGY_TOOLS_NOTE + prompt.slice(-AGY_PROMPT_CHARS), '--mode', 'plan', '--print-timeout', `${Math.round(timeoutMs / 1000)}s`,
    '--settings', JSON.stringify({ permissions: { allow: AGY_READ_TOOLS } })];
}

async function askCodex(found, { prompt, cwd, timeoutMs }) {
  const outFile = path.join(os.tmpdir(), `flaude-codex-${process.pid}-${Date.now()}.txt`);
  const result = await runQuiet(found.exe, found.pre.concat(codexArgs(cwd, outFile)), { cwd, input: prompt, timeoutMs });
  const text = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8').trim() : '';
  fs.rmSync(outFile, { force: true });
  if (!text) throw new Error(lastError(result.stderr));
  return text;
}

async function askAgy(exe, { prompt, cwd, timeoutMs }) {
  const result = await runQuiet(exe, agyArgs(prompt, timeoutMs), { cwd, timeoutMs: timeoutMs + 10000, env: agyEnv(process.env) });
  const text = result.code === 0 ? result.stdout.trim() : '';
  if (!text) throw new Error(lastError(result.stderr));
  return text;
}

/** The last line a CLI printed that says what went wrong ("ERROR: You've hit your usage limit…"), or ''. */
function lastError(stderr) {
  const lines = String(stderr || '').split('\n').map((line) => line.trim()).filter((line) => /^(ERROR|Error|error)\b/.test(line));
  return lines.length ? lines[lines.length - 1].replace(/^(ERROR|Error|error):?\s*/, '').slice(0, 240) : '';
}

/**
 * Looks at this machine once.
 * @returns {Promise<{names:string[], ask:(job:{name:string, prompt:string, cwd:string, timeoutMs?:number})=>Promise<string>}>}
 *   ask resolves with the answer; it rejects when the model gave none, with the CLI's own reason if it printed one.
 */
async function detectModels(env = process.env) {
  const codex = findCodex(env);
  const agy = findAgy(env);
  const status = codex ? await runQuiet(codex.exe, codex.pre.concat(['login', 'status']), { cwd: os.homedir(), timeoutMs: 20000 }) : null;
  const codexReady = Boolean(status) && /Logged in/i.test(status.stdout + status.stderr);
  const names = [].concat(codexReady ? ['codex'] : [], agy ? ['agy'] : []);
  const ask = ({ name, prompt, cwd, timeoutMs = ASK_TIMEOUT_MS }) => {
    if (name === 'codex' && codexReady) return askCodex(codex, { prompt, cwd, timeoutMs });
    if (name === 'agy' && agy) return askAgy(agy, { prompt, cwd, timeoutMs });
    return Promise.reject(new Error(''));
  };
  return { names, ask };
}

module.exports = { detectModels, findCodex, findAgy, codexArgs, agyArgs, agyEnv, lastError, AGY_READ_TOOLS, ASK_TIMEOUT_MS };
