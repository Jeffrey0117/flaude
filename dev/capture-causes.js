/**
 * Captures what the harness reports for each fixture document in test/fixtures/causes, laid out in a real browser in a
 * sandboxed frame 600 px wide, into <name>.json; test/causes.test.js reads those. Run it again after changing
 * lib/layoutprobe.js or lib/harness.js. Needs the agent-browser CLI.
 *
 *   node dev/capture-causes.js <scratch folder> <browser session name>
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { wrapDocument } = require('../lib/htmldoc');
const { harnessTag } = require('../lib/harness');

const FIXTURES = path.join(__dirname, '..', 'test', 'fixtures', 'causes');
const [scratch, session] = process.argv.slice(2);
if (!scratch || !session) throw new Error('usage: capture.js <scratch folder> <browser session name>');
const WIDTH = 600;
// Through the shell on Windows (the CLI is a .cmd there): the expressions passed hold no spaces or cmd metacharacters.
const browse = (...args) => execFileSync('agent-browser', ['--session', session, ...args], { encoding: 'utf8', shell: process.platform === 'win32' });
const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

fs.mkdirSync(scratch, { recursive: true });
fs.readdirSync(FIXTURES).filter((name) => name.endsWith('.html')).forEach((name) => {
  const base = name.slice(0, -5);
  const doc = wrapDocument(fs.readFileSync(path.join(FIXTURES, name), 'utf8'), harnessTag({ id: base, waitMs: 300, measure: [] }));
  fs.writeFileSync(path.join(scratch, `${base}.doc.html`), doc);
  fs.writeFileSync(path.join(scratch, `${base}.wrap.html`), '<!DOCTYPE html><script>addEventListener("message",(e)=>{window.__r=e.data.report})</script>'
    + `<iframe sandbox="allow-scripts" width="${WIDTH}" height="400" src="${base}.doc.html"></iframe>`);
  browse('open', `file:///${path.join(scratch, `${base}.wrap.html`).replace(/\\/g, '/')}`);
  wait(3000);
  const out = JSON.parse(JSON.parse(browse('eval', 'JSON.stringify(window.__r?window.__r:null)').trim().split('\n').pop()));
  if (!out) throw new Error(`${name}: no report`);
  const { frame, doc: size, problems, extraProblems, outline, outlineLeft } = out;
  fs.writeFileSync(path.join(FIXTURES, `${base}.json`), `${JSON.stringify({ frame, doc: size, problems, extraProblems, outline, outlineLeft }, null, 1)}\n`);
});
