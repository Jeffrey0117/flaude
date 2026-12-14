const test = require('node:test');
const assert = require('node:assert/strict');
const { groupsOf, startTokens, tokensWords, shortPath, NOT_YET } = require('../public/carriessheet.js');
const { actionOf, KEYS } = require('../public/keys.js');

const ROWS = [
  { kind: 'instructions', name: 'CLAUDE.md', path: 'C:\\home\\.claude\\CLAUDE.md', tokens: 300 },
  { kind: 'project', name: 'CLAUDE.md', path: 'C:\\code\\webshop\\CLAUDE.md', tokens: 1200 },
  { kind: 'memory', name: 'MEMORY.md', path: 'C:\\m\\MEMORY.md', tokens: 500, when: 'start' },
  { kind: 'memory', name: 'one.md', path: 'C:\\m\\one.md', tokens: 90, when: 'asked' },
  { kind: 'skill', name: 'tidy', path: 'C:\\s\\SKILL.md', tokens: 20 },
  { kind: 'mcp', name: 'notes', path: '', tokens: 0, note: 'connected · user' },
  { kind: 'hook', name: 'Stop · 2', path: 'C:\\home\\.claude\\settings.json', tokens: 0 },
];

test('carriessheet: rows are grouped by where they come from, in the order Claude meets them', () => {
  assert.deepEqual(groupsOf(ROWS).map((group) => [group.title, group.rows.length]),
    [['你的指示和規則', 1], ['這個專案的 CLAUDE.md 和規則', 1], ['記憶', 2], ['技能（只帶名字和說明，用到才讀全文）', 1], ['MCP 伺服器', 1], ['Hooks', 1]]);
});

test('carriessheet: the start total counts only what comes along before anything is asked', () => {
  assert.equal(startTokens(ROWS), 300 + 1200 + 500 + 20);
  assert.equal(tokensWords(1234), '約 1.2k tokens');
  assert.equal(tokensWords(80), '約 80 tokens');
  assert.equal(tokensWords(0), '');
});

test('carriessheet: a path under the home folder is shown from ~', () => {
  assert.equal(shortPath('C:\\Users\\a\\.claude\\CLAUDE.md', 'C:\\Users\\a'), '~\\.claude\\CLAUDE.md');
  assert.equal(shortPath('D:\\x\\y.md', 'C:\\Users\\a'), 'D:\\x\\y.md');
  assert.match(NOT_YET, /第一個回合/);
});

test('carriessheet: Alt+V shows what the focused tile\'s Claude carries; the help sheet says so', () => {
  assert.deepEqual(actionOf({ altKey: true, code: 'KeyV' }), { name: 'carries' });
  assert.ok(KEYS.some((row) => row.keys === 'Alt+V' && row.does.includes('/memory')));
});
