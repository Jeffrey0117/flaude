const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createManager, parseGit, heavyOf, walkSize } = require('../lib/manager');
const face = require('../public/fmface.js');

const DAY = 24 * 3600 * 1000;
const NOW = new Date(2026, 11, 14, 12, 0).getTime();

test('manager face: sizes, ages, git and the top line in words', () => {
  assert.equal(face.bytes(0), '0 B');
  assert.equal(face.bytes(1536), '1.5 KB');
  assert.equal(face.bytes(5 * 1024 ** 3), '5.0 GB');
  assert.equal(face.ago(NOW - 3 * 60000, NOW), '3 分鐘前');
  assert.equal(face.ago(NOW - 5 * DAY, NOW), '5 天前');
  assert.equal(face.ago(0, NOW), '');
  assert.equal(face.gitWords({ branch: 'main', dirty: 3, ahead: 1, behind: 2, remote: true }), 'main · 3 改 · ↑1 ↓2');
  assert.equal(face.gitWords({ branch: 'main', dirty: 0, ahead: 0, behind: 0, remote: false }), 'main · 沒有遠端');
  assert.equal(face.gitWords({ none: true }), '不是 git');
  assert.equal(face.gitWords(null), '…');
  assert.equal(face.sizeWords({ bytes: 3 * 1024 ** 3, heavy: [{ name: 'node_modules', bytes: 2 * 1024 ** 3 }], done: true }), '3.0 GB · node_modules 2.0 GB');
  assert.equal(face.sizeWords({ bytes: 10, heavy: [], done: false }), '10 B…');
  assert.equal(face.sizeWords(null), '…');
  const rows = [
    { cwd: 'C:\\code\\webshop', name: 'webshop', at: NOW - DAY, touched: NOW - DAY, size: { bytes: 2048, done: true } },
    { cwd: 'C:\\code\\old', name: 'old', at: 0, touched: NOW - 200 * DAY, size: { bytes: 1024, done: true } },
    { cwd: 'C:\\code\\big', name: 'big', at: 0, touched: NOW - 10 * DAY, size: null },
  ];
  assert.equal(face.topLine(rows, { 'C:\\': 10 * 1024 ** 3 }, NOW), '3 個專案 · 1 個 90 天沒動 · 共 3.0 KB 以上 · 剩 10.0 GB');
  assert.equal(face.topLine([{ cwd: 'C:\\a', name: 'a', at: NOW, touched: NOW, size: null }], {}, NOW), '1 個專案 · 0 個 90 天沒動 · 大小量測中');
  assert.deepEqual(face.filterRows(rows, 'we').map((row) => row.name), ['webshop']);
  assert.deepEqual(face.filterRows(rows, 'code\\b').map((row) => row.name), ['big']);
});

test('manager: git status in words: branch, changed files, ahead and behind', () => {
  assert.deepEqual(parseGit('# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n1 .M N... 100644 100644 100644 a b src/cart.js\n? notes.md\n', 'origin\n'),
    { branch: 'main', dirty: 2, ahead: 2, behind: 1, remote: true });
  assert.deepEqual(parseGit('# branch.oid abc\n# branch.head feature\n', ''), { branch: 'feature', dirty: 0, ahead: 0, behind: 0, remote: false });
  assert.deepEqual(parseGit('# branch.head (detached)\n', 'origin\n'), { branch: '(detached)', dirty: 0, ahead: 0, behind: 0, remote: true });
});

test('manager: the heavy parts are the few top folders that hold most of it', () => {
  const mb = 1024 ** 2;
  assert.deepEqual(heavyOf({ node_modules: 900 * mb, '.git': 200 * mb, src: 5 * mb, 'a.txt': mb }, 1106 * mb), [{ name: 'node_modules', bytes: 900 * mb }, { name: '.git', bytes: 200 * mb }]);
  assert.deepEqual(heavyOf({ src: 5 * mb }, 5 * mb), [], 'small: nothing is heavy');
});

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flaude-fm-'));
  const shop = path.join(root, 'webshop');
  fs.mkdirSync(path.join(shop, 'node_modules', 'pkg'), { recursive: true });
  fs.writeFileSync(path.join(shop, 'node_modules', 'pkg', 'index.js'), 'x'.repeat(30000));
  fs.writeFileSync(path.join(shop, 'README.md'), '# shop');
  const away = path.join(root, 'outside');
  fs.mkdirSync(away);
  fs.writeFileSync(path.join(away, 'huge.bin'), Buffer.alloc(500000));
  // A link out of the project: never followed.
  fs.symlinkSync(away, path.join(shop, 'linked'), 'junction');
  return { root, shop, away };
}

test('manager: a size is walked inside the project only, links not followed', async () => {
  const { shop } = tree();
  const size = await walkSize(shop);
  assert.equal(size.bytes, 30000 + 6);
  assert.deepEqual(size.heavy, [], 'thirty kilobytes are not heavy');
  assert.equal(size.done, true);
});

test('manager: the list answers at once with what is known; sizes and git come after, off the request', async () => {
  const { root, shop } = tree();
  let gitCalls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const manager = createManager({
    projects: { list: async () => [{ cwd: shop, name: 'webshop', at: NOW - DAY, count: 4 }, { cwd: path.join(root, 'outside'), name: 'outside', at: 0, count: 0 }, { cwd: os.homedir(), name: 'home', at: 0, count: 0, home: true }] },
    walled: true, roots: [shop], now: () => NOW,
    git: async () => { gitCalls += 1; await gate; return { status: '# branch.head main\n', remotes: '' }; },
    free: async () => 1024 ** 3,
  });
  const first = await manager.list();
  assert.deepEqual(first.rows.map((row) => row.name), ['webshop'], 'walled: only inside its area; the home folder is not a project');
  assert.equal(first.rows[0].count, 4);
  assert.equal(first.rows[0].git, null, 'not known yet');
  assert.ok(first.pending > 0);
  release();
  await manager.idle();
  const later = await manager.list();
  assert.deepEqual(later.rows[0].git, { branch: 'main', dirty: 0, ahead: 0, behind: 0, remote: false });
  assert.equal(later.rows[0].size.bytes, 30006);
  assert.equal(later.rows[0].readme, path.join(shop, 'README.md'), 'what Ctrl+Enter opens');
  assert.equal(later.pending, 0);
  assert.deepEqual(Object.values(later.free), [1024 ** 3]);
  const calls = gitCalls;
  await manager.list();
  await manager.idle();
  assert.equal(gitCalls, calls, 'known and fresh: not asked again');
});

test('manager: Alt+X opens the file manager, and the help sheet says so', () => {
  const { actionOf, KEYS } = require('../public/keys.js');
  assert.deepEqual(actionOf({ code: 'KeyX', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false }), { name: 'files' });
  assert.ok(KEYS.some((row) => row.keys === 'Alt+X' && row.does.includes('檔案')));
});

test('manager: a test copy given transcripts of its own lists their folders, though they live in the temp folder', async () => {
  const { createProjects } = require('../lib/projects');
  const crypto = require('crypto');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'flaude-fmlist-'));
  const shop = path.join(base, 'webshop');
  fs.mkdirSync(shop);
  const slug = path.join(base, 'transcripts', 'fake-webshop');
  fs.mkdirSync(slug, { recursive: true });
  fs.writeFileSync(path.join(slug, `${crypto.randomUUID()}.jsonl`), `${JSON.stringify({ cwd: shop })}\n`);
  const plain = await createProjects({ dir: path.join(base, 'transcripts') }).list();
  assert.ok(!plain.some((row) => row.cwd === shop), 'normally the temp folder is scratch');
  const copy = await createProjects({ dir: path.join(base, 'transcripts'), scratchOk: true }).list();
  assert.ok(copy.some((row) => row.cwd === shop && row.count === 1));
});

test('manager sheet: rooted where most projects stand; under a name only a folder elsewhere', () => {
  global.self = { FlaudeMd: require('../public/md.js'), FlaudePreview: { faceOf: (name) => name[0] }, FlaudeFmFace: face };
  require('../public/filesheet.js');
  const { rootsOf, whereOf } = global.self.FlaudeFileSheet;
  assert.deepEqual(rootsOf([{ cwd: 'C:\\code\\a' }, { cwd: 'C:\\code\\b' }, { cwd: 'D:\\work\\c' }]), ['C:\\code', 'D:\\work']);
  assert.equal(whereOf({ cwd: 'C:\\code\\a' }, 'C:\\code'), '');
  assert.equal(whereOf({ cwd: 'C:\\codes\\a' }, 'C:\\code'), 'C:\\codes\\a');
  assert.equal(whereOf({ cwd: 'D:\\work\\c' }, 'C:\\code'), 'D:\\work\\c');
});
