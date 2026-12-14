/**
 * The whole of Flaude updating itself, as `flaude` runs it: a clean checkout of a remote made here (never
 * GitHub), started with bin/flaude.js on a free port, finds a newer main, swaps and is started again by its
 * supervisor; a new version that does not come up is put back. A stand-in claude; no turn is ever taken.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SHIPPED = ['package.json'].concat(require('../package.json').files);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const ident = ['-c', 'user.email=t@t', '-c', 'user.name=t'];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Not a port another test's server can be handed at the same time (test/fixtures/port.js).
const { quietPort: freePort } = require('./fixtures/port');

function standInClaude(dir) {
  const script = path.join(dir, 'claude-standin.js');
  fs.writeFileSync(script, "if (process.argv.includes('--version')) { process.stdout.write('2.1.346 (Claude Code)\\n'); process.exit(0); }\nprocess.stdin.resume();\n");
  if (process.platform === 'win32') fs.writeFileSync(path.join(dir, 'claude.cmd'), `@"${process.execPath}" "${script}" %*\r\n`);
  else { fs.writeFileSync(path.join(dir, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`); fs.chmodSync(path.join(dir, 'claude'), 0o755); }
}

/** A remote whose main is this Flaude, a clean checkout of it, and a way to put a new commit on main. */
function makeSetup() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'flaude-selfup-'));
  const bare = path.join(scratch, 'remote.git');
  const work = path.join(scratch, 'work');
  git(scratch, 'init', '-q', '--bare', '-b', 'main', bare);
  git(scratch, 'init', '-q', '-b', 'main', work);
  // Not the editor's Monaco (13 MB, served from disk only when a file tile asks): hashing, pushing and cloning it
  // took two and a half minutes of a full run on a loaded machine, past the test's own time.
  const vendor = path.join(ROOT, 'public', 'vendor');
  SHIPPED.forEach((name) => fs.cpSync(path.join(ROOT, name), path.join(work, name), { recursive: true, filter: (from) => !from.startsWith(vendor) }));
  const commit = (subject, change) => {
    change(work);
    git(work, 'add', '-A');
    git(work, ...ident, 'commit', '-q', '-m', subject);
    git(work, 'push', '-q', bare, 'main');
    return git(work, 'rev-parse', 'HEAD');
  };
  const first = commit('first', () => {});
  const copy = path.join(scratch, 'copy');
  git(scratch, 'clone', '-q', '--branch', 'main', bare, copy);
  ['bin', 'data'].forEach((dir) => fs.mkdirSync(path.join(scratch, dir)));
  standInClaude(path.join(scratch, 'bin'));
  return { scratch, bare, copy, first, commit, dataDir: path.join(scratch, 'data') };
}

async function startFlaude(setup) {
  const port = await freePort();
  const env = { ...process.env, PATH: `${path.join(setup.scratch, 'bin')}${path.delimiter}${process.env.PATH || process.env.Path || ''}`,
    FLAUDE_PORT: String(port), FLAUDE_DATA_DIR: setup.dataDir, FLAUDE_NO_BROWSER: '1', FLAUDE_UPDATE_REMOTE: setup.bare,
    FLAUDE_UPDATE_FIRST_MS: '300', FLAUDE_UPDATE_TICK_MS: '300', FLAUDE_UPDATE_EVERY_MS: '700', FLAUDE_UPDATE_PROBATION_MS: '15000' };
  ['FLAUDE_NO_UPDATE', 'FLAUDE_REAL_SESSIONS', 'FLAUDE_REAL_FILES', 'FLAUDE_TRANSCRIPTS_DIR'].forEach((name) => { delete env[name]; });
  delete env.Path;
  const child = spawn(process.execPath, [path.join(setup.copy, 'bin', 'flaude.js')], { env, cwd: setup.scratch, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  child.stdout.on('data', (chunk) => { said += chunk; });
  child.stderr.on('data', (chunk) => { said += chunk; });
  const ended = new Promise((resolve) => child.on('exit', resolve));
  // One look at a time, never hanging: a look that does not come back within seconds is no answer yet.
  const state = () => fetch(`http://127.0.0.1:${port}/api/state`, { signal: AbortSignal.timeout(5000) }).then((res) => res.json()).catch(() => null);
  const pid = () => { try { return JSON.parse(fs.readFileSync(path.join(setup.dataDir, 'flaude.pid'), 'utf8')).pid; } catch { return 0; } };
  const stop = async () => {
    const server = pid();
    child.kill();
    // The server ends when its supervisor does; by its own id if it has not yet.
    await sleep(1500);
    try { if (server) process.kill(server); } catch { /* already gone */ }
    await ended;
  };
  return { state, pid, stop, said: () => said };
}

/** Until the check says yes, or the time is up. */
async function until(check, ms, what) {
  const end = Date.now() + ms;
  for (;;) {
    const got = await check();
    if (got) return got;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(250);
  }
}

test('flaude: a newer main is fetched, put in place and started, and the page is told once', { timeout: 120000 }, async () => {
  const setup = makeSetup();
  const flaude = await startFlaude(setup);
  try {
    const firstPid = await until(() => flaude.pid(), 20000, 'the first server');
    const second = setup.commit('a new line for the bar', (work) => fs.writeFileSync(path.join(work, 'docs', 'note.md'), 'new\n'));
    const news = await until(async () => {
      const seen = await flaude.state();
      return seen && seen.update && seen.update.news ? seen.update : null;
    }, 60000, `the updated server (${flaude.said()})`);
    assert.equal(git(setup.copy, 'rev-parse', 'HEAD'), second);
    assert.notEqual(flaude.pid(), firstPid, 'a new server');
    assert.deepEqual(news.news.subjects, ['a new line for the bar']);
    assert.match(flaude.said(), /換成新版/);
  } finally { await flaude.stop(); }
});

test('flaude: a new version that does not come up is put back, and the bar says so', { timeout: 120000 }, async () => {
  const setup = makeSetup();
  const flaude = await startFlaude(setup);
  try {
    await until(() => flaude.pid(), 20000, 'the first server');
    // The app loads and the scripts parse, so the check passes; the server itself never listens.
    setup.commit('a server that never starts', (work) => fs.writeFileSync(path.join(work, 'server.js'), 'setTimeout(() => process.exit(3), 200);\n'));
    const back = await until(async () => {
      const seen = await flaude.state();
      return seen && seen.update && seen.update.failed ? seen.update : null;
    }, 90000, `the old server back (${flaude.said()})`);
    assert.equal(git(setup.copy, 'rev-parse', 'HEAD'), setup.first);
    assert.match(back.failed.why, /換回原來的版本/);
    assert.match(flaude.said(), /新版起不來/);
  } finally { await flaude.stop(); }
});
