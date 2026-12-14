// Every script the page loads parses: a page script that throws as it loads leaves the page with no tiles,
// and most of them are only ever run in a browser (2026-12-14: a name declared twice in public/tile.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PAGE_FILES } = require('../lib/http');

test('pagescripts: every script of the page parses', () => {
  const scripts = PAGE_FILES.filter((file) => file.endsWith('.js'));
  assert.ok(scripts.length > 40);
  scripts.forEach((file) => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');
    assert.doesNotThrow(() => new vm.Script(source, { filename: file }), `${file} does not parse`);
  });
});
