const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { FACES, CJK, stackOf, readChoice, stepFace, stepSize, zoomOf, DEFAULT } = require('../public/fonts.js');

test('fonts: the faces that come with Flaude are there on every machine, and their files are in the repo', () => {
  const own = FACES.filter((face) => face.vendored);
  assert.deepEqual(own.map((face) => face.id), ['jetbrains', 'plex']);
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'fonts.css'), 'utf8');
  const files = Array.from(css.matchAll(/url\(\/vendor\/fonts\/([^)]+)\)/g)).map((found) => found[1]);
  assert.equal(files.length, 8);
  files.forEach((file) => assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'vendor', 'fonts', file)), file));
  own.forEach((face) => assert.ok(css.includes(`font-family: ${face.family};`), face.family));
});

test('fonts: a stack is the chosen face, then Chinese faces from best to merely present, then any monospace', () => {
  const stack = stackOf('jetbrains');
  assert.ok(stack.startsWith('"Flaude JetBrains Mono", '));
  assert.ok(stack.endsWith(', monospace'));
  const order = CJK.map((family) => stack.indexOf(family));
  assert.ok(order.every((found, i) => found > 0 && (i === 0 || found > order[i - 1])));
  assert.ok(stack.indexOf('"Noto Sans TC"') < stack.indexOf('"Microsoft JhengHei UI"'));
  // A face that has its own Chinese letters is asked for them before the chain.
  assert.ok(stackOf('wenkai').startsWith('"LXGW WenKai Mono TC", '));
  assert.equal(stackOf('nope'), stackOf(DEFAULT.face));
});

test('fonts: what was remembered is taken only if it is a face this machine has and a sane size', () => {
  const has = ['jetbrains', 'plex', 'consolas'];
  assert.deepEqual(readChoice('', has), DEFAULT);
  assert.deepEqual(readChoice('{"face":"plex","size":15.5}', has), { face: 'plex', size: 15.5 });
  assert.deepEqual(readChoice('{"face":"sarasa","size":16}', has), { face: DEFAULT.face, size: 16 }, 'a face that is not installed here');
  assert.deepEqual(readChoice('{"face":"plex","size":400}', has), { face: 'plex', size: DEFAULT.size });
  assert.deepEqual(readChoice('not json', has), DEFAULT);
  assert.deepEqual(readChoice('[1]', has), DEFAULT);
});

test('fonts: arrows go round the faces this machine has, and the size stays within reach', () => {
  const has = ['jetbrains', 'plex', 'consolas'];
  assert.equal(stepFace(has, 'jetbrains', 1), 'plex');
  assert.equal(stepFace(has, 'consolas', 1), 'jetbrains');
  assert.equal(stepFace(has, 'jetbrains', -1), 'consolas');
  assert.equal(stepFace(has, 'gone', 1), 'jetbrains');
  assert.equal(stepSize(14, 1), 14.5);
  assert.equal(stepSize(14, -1), 13.5);
  assert.equal(stepSize(20, 1), 20);
  assert.equal(stepSize(11, -1), 11);
  assert.equal(zoomOf(14), 1);
  assert.equal(zoomOf(17.5), 1.25);
});

test('wordmark: every glyph of the mark and of a rule is in the faces Flaude comes with, so none is drawn from a fallback', () => {
  const { codePointsOf } = require('../dev/cmap.js');
  const { MARK, COMPACT, rule, html } = require('../public/mark.js');
  const drawn = Array.from(new Set(MARK.concat(COMPACT, rule('', 40)).join(''))).filter((char) => char !== ' ');
  assert.ok(drawn.every((char) => /[\u2500-\u259f]/.test(char)), 'only box-drawing and block elements');
  const dir = path.join(__dirname, '..', 'public', 'vendor', 'fonts');
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.woff2'));
  assert.equal(files.length, 8);
  files.forEach((name) => {
    const has = codePointsOf(path.join(dir, name));
    assert.ok(has.has(0x41) && !has.has(0x4e2d), `${name}: the table was read (it has A, and no Chinese)`);
    assert.deepEqual(drawn.filter((char) => !has.has(char.codePointAt(0))), [], name);
  });
  assert.deepEqual([new Set(MARK.map((row) => row.length)).size, MARK[0].length, MARK.length], [1, 64, 5]);
  assert.deepEqual([new Set(COMPACT.map((row) => row.length)).size, COMPACT[0].length, COMPACT.length], [1, 41, 3]);
  assert.ok(html().includes('class="mark wide"') && html().includes('class="mark narrow"') && html().includes('aria-label="Flaude"'));
});

test('wordmark: as plain text for a terminal, every row the same width and nothing wider than 80 columns', () => {
  const { text, MARK, COMPACT } = require('../public/mark.js');
  assert.equal(text(), MARK.join('\n'));
  assert.equal(text(true), COMPACT.join('\n'));
  [MARK, COMPACT].forEach((rows) => assert.deepEqual([...new Set(rows.map((row) => row.length))].length === 1 && rows[0].length <= 80, true));
});

test('wordmark: the pictures in assets/ are the mark of public/mark.js, pixel for pixel, and both READMEs open with them', () => {
  const { files, pixels, runs } = require('../dev/wordmark.js');
  const { MARK } = require('../public/mark.js');
  const grid = pixels(MARK);
  assert.deepEqual([grid.length, grid[0].length], [10, 64]);
  const lit = grid.flat().filter(Boolean).length;
  assert.equal(runs(grid).reduce((sum, run) => sum + run.w, 0), lit);
  files().forEach((file) => {
    assert.equal(fs.readFileSync(path.join(__dirname, '..', 'assets', file.name), 'utf8').replace(/\r\n/g, '\n'), file.content, `${file.name} is stale: node dev/wordmark.js`);
  });
  ['README.md', 'README.zh-TW.md'].forEach((name) => {
    const top = fs.readFileSync(path.join(__dirname, '..', name), 'utf8').split('\n').slice(0, 8).join('\n');
    assert.ok(top.includes('assets/wordmark-dark.svg') && top.includes('assets/wordmark-light.svg') && top.includes('alt="Flaude"'), name);
  });
});

test('wordmark: a rule is light at its ends and heavy toward the notch that holds its words, to the width asked', () => {
  const { rule } = require('../public/mark.js');
  assert.equal(rule('relayed', 31), '╶──╼━━━━━━┫ relayed ┣━━━━━━╾──╴');
  assert.equal(Array.from(rule('已接力', 40)).length, 40);
  assert.equal(rule('', 12), '╶──╼━━━━╾──╴');
  assert.equal(rule('a long label here', 20), '┫ a long label here ┣');
});
