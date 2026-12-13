const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { pageStamp } = require('../lib/stamp');
const { shouldReload, packDrafts, readDrafts, QUIET_MS } = require('../public/reload.js');
const { create } = require('../app');
const md = require('../public/md.js');
const { plain } = require('../public/preview.js');
const { createOthers } = require('../lib/others');
const { createStore } = require('../lib/store');

const tmp = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), `flaude-${tag}-`));

test('the page stamp changes when a file of the page changes, and only then', () => {
  const dir = tmp('stamp');
  fs.mkdirSync(path.join(dir, 'vendor'));
  fs.writeFileSync(path.join(dir, 'a.js'), 'one');
  fs.writeFileSync(path.join(dir, 'vendor', 'k.js'), 'k');
  const first = pageStamp(dir);
  assert.match(first, /^[0-9a-f]{12}$/);
  assert.equal(pageStamp(dir), first);
  fs.writeFileSync(path.join(dir, 'a.js'), 'one, changed');
  const second = pageStamp(dir);
  assert.notEqual(second, first);
  fs.writeFileSync(path.join(dir, 'vendor', 'k.js'), 'k, changed');
  const third = pageStamp(dir);
  assert.notEqual(third, second);
  fs.writeFileSync(path.join(dir, 'new.css'), '');
  assert.notEqual(pageStamp(dir), third);
  assert.equal(pageStamp(path.join(dir, 'not-there')), '');
});

test('a tab that is behind reloads itself, but not in the middle of something', () => {
  const behind = { loaded: 'aaa', current: 'bbb', reloadedFor: '', pics: 0, composing: false, sheetOpen: false, idleMs: QUIET_MS };
  assert.equal(shouldReload(behind), true);
  assert.equal(shouldReload({ ...behind, current: 'aaa' }), false, 'up to date');
  assert.equal(shouldReload({ ...behind, current: '' }), false, 'the server has not said yet');
  assert.equal(shouldReload({ ...behind, loaded: '' }), false, 'a page that does not know its own stamp stays');
  assert.equal(shouldReload({ ...behind, idleMs: QUIET_MS - 1 }), false, 'a key was just pressed');
  assert.equal(shouldReload({ ...behind, composing: true }), false, 'an input method is open');
  assert.equal(shouldReload({ ...behind, pics: 1 }), false, 'a pasted picture would be lost');
  assert.equal(shouldReload({ ...behind, sheetOpen: true }), false, 'the list or the keys are up');
  assert.equal(shouldReload({ ...behind, reloadedFor: 'bbb' }), false, 'already reloaded for this stamp: no loop');
});

test('what is typed goes across the reload and comes back only as what it was', () => {
  const packed = packDrafts([
    { id: 'c-a', text: '打到一半', quote: null },
    { id: 'c-b', text: '', quote: null },
    { id: 'c-c', text: '', quote: { text: '這一句', source: 'agy' } },
  ]);
  assert.deepEqual(readDrafts(packed), [
    { id: 'c-a', text: '打到一半', quote: null },
    { id: 'c-c', text: '', quote: { text: '這一句', source: 'agy' } },
  ]);
  assert.equal(packDrafts([{ id: 'c-b', text: '   ', quote: null }]), '');
  assert.deepEqual(readDrafts(''), []);
  assert.deepEqual(readDrafts('not json'), []);
  assert.deepEqual(readDrafts('{"a":1}'), []);
  assert.deepEqual(readDrafts(JSON.stringify([{ id: 5, text: 'x' }, null, { id: 'c-a', text: 7 }, { id: 'c-d', text: 'ok', quote: 'bad' }])),
    [{ id: 'c-d', text: 'ok', quote: null }]);
});

function ask(server, pathname) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: pathname }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; if (pathname === '/events' && body.includes('\n\n')) { res.destroy(); resolve(body); } });
      res.on('end', () => resolve(body));
    }).on('error', reject);
  });
}

test('the page is served with its stamp, and the server says when the stamp has changed', async () => {
  const publicDir = tmp('public');
  fs.cpSync(path.join(__dirname, '..', 'public'), publicDir, { recursive: true });
  const app = create({ dataDir: tmp('data'), publicDir, stampMs: 20, checkClaude: async () => 'ok',
    detectModels: async () => ({ names: [], ask: async () => '' }), sessions: { list: async () => [], load: async () => null },
    spawnClaude: () => ({ pid: 0, send: () => {}, interrupt: () => {}, close: () => {} }) });
  const server = http.createServer(app.handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const stamp = pageStamp(publicDir);
    const html = await ask(server, '/');
    assert.ok(html.includes(`<meta name="flaude-stamp" content="${stamp}">`));
    assert.equal(JSON.parse(await ask(server, '/api/state')).stamp, stamp);

    const seen = [];
    const req = http.get({ host: '127.0.0.1', port: server.address().port, path: '/events' }, (res) => res.on('data', (chunk) => seen.push(String(chunk))));
    await new Promise((resolve) => setTimeout(resolve, 60));
    fs.writeFileSync(path.join(publicDir, 'style.css'), '/* changed */');
    await new Promise((resolve) => setTimeout(resolve, 120));
    req.destroy();
    const next = pageStamp(publicDir);
    assert.notEqual(next, stamp);
    assert.ok(seen.join('').includes(`event: stamp\ndata: ${JSON.stringify({ stamp: next })}`));
    assert.equal(seen.join('').split('event: stamp').length, 2, 'said once, not on every look');
  } finally {
    app.close();
    server.close();
  }
});

test('a formula with a bar in it stays in its table cell', () => {
  const html = md.render('| 式子 | 意思 |\n|---|---|\n| $|x| \\le 1$ | 絕對值 |\n| `a | b` | 管線 |').html;
  assert.equal((html.match(/<td>/g) || []).length, 4);
  assert.match(html, /<td><span class="math raw">\$\|x\| \\le 1\$<\/span><\/td><td>絕對值<\/td>/);
  assert.match(html, /<td><code>a \| b<\/code><\/td><td>管線<\/td>/);
});

test('the list\'s one line shows a formula as something a person can read', () => {
  assert.equal(plain('公式解是 $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$。'), '公式解是 x = (-b ± √(b^2 - 4ac))/(2a)。');
  assert.equal(plain('$$\ne^{i\\pi} + 1 = 0\n$$'), 'e^(iπ) + 1 = 0');
  assert.equal(plain('歐拉：\\(e^{i\\pi}\\)、$\\alpha \\leq \\beta$、$a \\neq 0$、$x_{1} \\cdot x_2$'), '歐拉：e^(iπ)、α ≤ β、a ≠ 0、x_1 · x_2');
  assert.equal(plain('NT$350 和 $5 and $10 不動'), 'NT$350 和 $5 and $10 不動');
  assert.equal(plain('`$HOME` 不動'), '$HOME 不動');
});

test('a model resting until an hour is still resting after a restart', async () => {
  const dataDir = tmp('rest');
  const at = (h, m) => new Date(2026, 11, 13, h, m).getTime();
  let now = at(11, 0);
  const asked = [];
  const make = () => {
    const store = createStore(dataDir);
    const others = createOthers({ emit: () => {}, now: () => now, resting: store.loadRest(), onRest: store.saveRest });
    others.setModels({ names: ['codex'], ask: async () => { asked.push(now); throw new Error('You\'ve hit your usage limit. Try again at 1:06 PM.'); } });
    return others;
  };
  const first = make();
  first.ask({ forId: 'u1', sentence: '一' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(asked.length, 1);

  now = at(12, 0);
  const second = make();
  second.ask({ forId: 'u2', sentence: '二' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(asked.length, 1, 'not asked again before 13:06, though the server was restarted');
  assert.equal(second.snapshot().codex.note, 'codex 額度用完，13:06 恢復前先不問它');

  now = at(13, 7);
  const third = make();
  third.ask({ forId: 'u3', sentence: '三' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(asked.length, 2);
  // A file that is not what it should be is no rest at all.
  fs.writeFileSync(path.join(dataDir, 'rest.json'), '{"codex":"soon","agy":{"until":"x"}}');
  assert.deepEqual(createStore(dataDir).loadRest(), {});
});
