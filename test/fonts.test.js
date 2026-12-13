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
