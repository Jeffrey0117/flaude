/**
 * The page's side of the actions: the sheet's words (public/actionsheet.js), its key, and the tool line of an
 * action run or kept, which says it in the person's words and opens its run.js like any file on a tool line.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { sentenceOf, keepSentence, blanksOf, filledOf, targetHtml, usedOf, changeWords, create, EMPTY } = require('../public/actionsheet.js');
const { actionOf, KEYS } = require('../public/keys.js');
const { interpretRow } = require('../lib/rows');
const md = require('../public/md.js');

const ACTION = { name: 'css-color', says: '把一個 CSS 顏色變數改成另一個顏色', used: 3,
  params: [{ name: 'variable', kind: 'text', hint: '變數名' }, { name: 'color', kind: 'color', default: '#2563eb' }] };

function loadView() {
  global.self = { FlaudeMd: md, FlaudeAsking: require('../public/asking.js'), FlaudeDiff: require('../public/diff.js'), FlaudeAgents: require('../public/agents.js'), FlaudeOffer: require('../public/offer.js'), FlaudeHtml: require('../public/htmlframe.js'), FlaudeTestBar: require('../public/testbar.js'), FlaudeLive: require('../public/live.js') };
  delete require.cache[require.resolve('../public/view.js')];
  require('../public/view.js');
  const view = global.self.FlaudeView;
  delete global.self;
  return view;
}

test('action sheet: Alt+N opens it, and the key sheet says what it is', () => {
  assert.deepEqual(actionOf({ altKey: true, code: 'KeyN' }), { name: 'actions' });
  assert.deepEqual(actionOf({ altKey: true, shiftKey: true, code: 'KeyN' }), { name: 'notify' }, 'with Shift it is still the notifications');
  assert.ok(KEYS.some((row) => row.keys === 'Alt+N' && row.does.includes('不經過 Claude')));
});

test('action sheet: a row says what a person would say, the blanks and how often it was used; Enter\'s sentence names the action and its blanks', () => {
  assert.equal(blanksOf(ACTION), 'variable（字） · color（顏色）');
  assert.equal(blanksOf({ params: [] }), '沒有空格');
  assert.equal(blanksOf({ params: [{ name: 'element', kind: 'element', optional: true }] }), 'element（元素，可不填）');
  assert.equal(usedOf(ACTION), '用過 3 次');
  assert.equal(usedOf({ used: 0 }), '還沒用過');
  assert.equal(sentenceOf(ACTION), '用 css-color 這個動作（把一個 CSS 顏色變數改成另一個顏色）：variable = 、color = #2563eb');
  assert.equal(sentenceOf({ name: 'tidy', says: '整理一下', params: [] }), '用 tidy 這個動作（整理一下）');
  assert.equal(changeWords({ path: 'style.css', status: 'M', added: 1, removed: 1 }), 'style.css +1 −1');
  assert.equal(changeWords({ path: 'visit.html', status: 'A', added: 17, removed: 0 }), 'visit.html（新的） +17 −0');
  assert.equal(changeWords({ path: 'old.png', status: 'D', added: 0, removed: 0 }), 'old.png（拿掉）');
  assert.match(EMPTY, /記成動作/);
});

/** The few nodes the sheet touches, enough to drive it without a browser. */
function fakeDoc() {
  const nodes = {};
  const node = (id) => {
    if (!nodes[id]) {
      const inputs = [];
      nodes[id] = { id, hidden: id === 'actions', innerHTML: '', textContent: '', listeners: {}, classList: { add() {}, remove() {} }, focus() {},
        addEventListener(type, fn) { this.listeners[type] = fn; },
        value: '',
        querySelector(selector) { return selector === 'input' ? inputs[0] || null : selector === '.sheet' ? { focus() {} } : null; },
        querySelectorAll() { return (this.innerHTML.match(/data-blank="[^"]+"[^>]*value="[^"]*"/g) || []).map((one) => ({ dataset: { blank: /data-blank="([^"]+)"/.exec(one)[1] }, value: /value="([^"]*)"/.exec(one)[1] })); } };
    }
    return nodes[id];
  };
  return { getElementById: node, nodes };
}

test('action sheet: Enter leaves the sentence in the focused tile and sends nothing; Tab then Enter runs it, typed, on a work tile only', async () => {
  const doc = fakeDoc();
  const posts = [];
  const said = [];
  const notices = [];
  let tile = { id: 'c-1', chat: false, project: 'webshop' };
  const sheet = create(doc, { get: async () => ({ actions: [ACTION] }), post: async (url, body) => { posts.push({ url, body }); return { name: 'css-color', says: ACTION.says, project: 'webshop', changed: [{ path: 'style.css', status: 'M', added: 1, removed: 1 }], note: '' }; },
    onNotice: (message) => notices.push(message), onClose: () => {}, focused: () => tile, say: (id, text) => said.push({ id, text }), send: () => { throw new Error('nothing is sent here'); } });
  await sheet.open();
  assert.match(doc.nodes['actions-rows'].innerHTML, /把一個 CSS 顏色變數改成另一個顏色.*css-color · variable（字） · color（顏色）.*用過 3 次/);
  assert.equal(sheet.onKey({ key: 'Enter' }), true);
  assert.deepEqual(said, [{ id: 'c-1', text: sentenceOf(ACTION) }]);
  assert.equal(sheet.isOpen(), false);
  assert.deepEqual(posts, [], 'a sentence in the line is not a sentence sent');

  tile = { id: 'c-2', chat: true, project: '' };
  await sheet.open();
  sheet.onKey({ key: 'Tab' });
  assert.match(notices.at(-1), /做事的格子/, 'a chat has no project to run it on');
  tile = { id: 'c-1', chat: false, project: 'webshop' };
  sheet.onKey({ key: 'Tab' });
  assert.match(doc.nodes['actions-rows'].innerHTML, /套在 <b>webshop<\/b> 上。不經過 Claude/);
  assert.equal(sheet.onKey({ key: 'a' }), false, 'typing belongs to the blank');
  assert.equal(sheet.onKey({ key: 'Enter', isComposing: true }), false, 'an input method\'s Enter is not the person\'s');
  assert.equal(sheet.onKey({ key: 'Enter' }), true);
  assert.deepEqual(posts, [{ url: '/api/actions/run', body: { id: 'c-1', name: 'css-color', params: { variable: '', color: '#2563eb' }, typed: true } }]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(doc.nodes['actions-rows'].innerHTML, /套在 webshop 上了：把一個 CSS 顏色變數改成另一個顏色.*改了 1 個檔案.*<li>style\.css \+1 −1<\/li>/, 'the result names the project it changed');
  sheet.onKey({ key: 'Enter' });
  assert.equal(sheet.isOpen(), false);
});

const COLOR = { name: 'css-color', says: '換一個顏色：指定 CSS 變數（--accent），或指定現在的顏色，換成新的顏色', used: 2,
  params: [{ name: 'from', kind: 'text', hint: '變數名' }, { name: 'color', kind: 'color' }, { name: 'element', kind: 'element', optional: true }],
  said: [{ text: '把主色換成 #7c3aed。', params: { from: '--accent', color: '#7c3aed' }, project: 'p1', here: true }] };
const SIZE = { name: 'css-size', says: '放大或縮小：字級、間距、圓角', used: 0, params: [{ name: 'which', kind: 'text' }, { name: 'times', kind: 'number' }], said: [] };

/** A sheet over the fake page with two actions, and what it asked of the server and of the tile. */
function saySheet(tile, undone = []) {
  const doc = fakeDoc();
  const seen = { gets: [], posts: [], sent: [], put: [], notices: [] };
  const sheet = create(doc, { get: async (url) => { seen.gets.push(url); return { actions: [COLOR, SIZE], undone }; },
    post: async (url, body) => { seen.posts.push({ url, body }); return { name: body.name, says: COLOR.says, project: tile().project, changed: [], note: '' }; },
    onNotice: (message) => seen.notices.push(message), onClose: () => {}, focused: tile, say: (id, text) => seen.put.push({ id, text }), send: (id, text) => seen.sent.push({ id, text }) });
  const type = (text) => { doc.nodes['actions-say'].value = text; doc.nodes['actions-say'].listeners.input(); };
  return { doc, sheet, seen, type, rows: () => doc.nodes['actions-rows'].innerHTML };
}

test('action sheet: a typed sentence ranks the actions and fills the blanks; Enter shows them filled, Enter again runs it with what was said', async () => {
  const at = saySheet(() => ({ id: 'c-1', chat: false, project: 'bike-shop' }));
  await at.sheet.open();
  assert.deepEqual(at.seen.gets, ['/api/actions?id=c-1'], 'the sentences said before are asked for as this tile\'s project sees them');
  assert.equal(at.sheet.onKey({ key: '把' }), false, 'typing belongs to the line');
  at.type('把主色換成 #0f766e');
  assert.match(at.rows(), /^<div class="row on"[^>]*>.*css-color · from = --accent（照上次） · color = #0f766e · element（可不填）/, 'the likeliest first, with what the sentence gave and what was there last time');
  assert.doesNotMatch(at.rows(), /css-size/, 'what it could not be is not listed');
  assert.match(at.doc.nodes['actions-keys'].innerHTML, /<b>Enter<\/b> 填好給我看/);
  assert.equal(at.sheet.onKey({ key: 'Enter', isComposing: true }), false, 'an input method\'s Enter is not the person\'s');
  assert.equal(at.sheet.onKey({ key: 'Enter' }), true);
  assert.deepEqual(at.seen.posts, [], 'the first Enter only shows it');
  assert.match(at.rows(), /套在 <b>bike-shop<\/b> 上。.*data-blank="from"[^>]*value="--accent".*data-blank="color"[^>]*value="#0f766e".*data-blank="element"[^>]*value=""/);
  assert.equal(at.sheet.onKey({ key: 'Enter' }), true);
  assert.deepEqual(at.seen.posts, [{ url: '/api/actions/run', body: { id: 'c-1', name: 'css-color', params: { from: '--accent', color: '#0f766e', element: '' }, typed: true, said: '把主色換成 #0f766e' } }]);
  assert.deepEqual(at.seen.sent, []);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(at.rows(), /套在 bike-shop 上了：/);
});

test('action sheet: a sentence no action fits goes to the tile as a turn on Enter; the sheet is never a dead end', async () => {
  const at = saySheet(() => ({ id: 'c-1', chat: false, project: 'bike-shop' }));
  await at.sheet.open();
  at.type('幫我修登入的 bug');
  assert.match(at.rows(), /沒有合用的動作。<b>Enter<\/b> 把這句話交給這一格的 Claude/);
  assert.match(at.doc.nodes['actions-keys'].innerHTML, /交給這一格的 Claude（花一個回合）/);
  assert.equal(at.sheet.onKey({ key: 'Tab' }), true);
  assert.deepEqual(at.seen.posts, [], 'Tab has nothing to fill');
  at.sheet.onKey({ key: 'Enter' });
  assert.deepEqual(at.seen.sent, [{ id: 'c-1', text: '幫我修登入的 bug' }]);
  assert.deepEqual([at.seen.posts, at.seen.put], [[], []]);
  assert.equal(at.sheet.isOpen(), false);
  await at.sheet.open();
  assert.equal(at.doc.nodes['actions-say'].value, '', 'opened again, the line is empty');
  assert.match(at.rows(), /css-color.*css-size/, 'and every action is listed');
});

test('action sheet: which project it would change is at the top all the time, and it follows the focused tile', async () => {
  let tile = { id: 'c-1', chat: false, project: 'bike-shop' };
  const at = saySheet(() => tile);
  await at.sheet.open();
  const target = () => at.doc.nodes['actions-target'].innerHTML;
  assert.equal(target(), '<span class="dim">套在</span><b class="aproject">bike-shop</b>');
  at.type('把主色換成 #0f766e');
  assert.match(target(), /<b class="aproject">bike-shop<\/b>/, 'while typing');
  tile = { id: 'c-2', chat: false, project: 'book-shop' };
  at.sheet.onKey({ key: 'Enter' });
  assert.match(target(), /<b class="aproject">book-shop<\/b>/, 'in the blanks, the tile that has the focus now');
  assert.match(at.rows(), /套在 <b>book-shop<\/b> 上/);
  at.sheet.onKey({ key: 'Enter' });
  assert.equal(at.seen.posts[0].body.id, 'c-2', 'and that is the one it runs on');
  assert.equal(targetHtml({ id: 'c-3', chat: false, project: '<b>x' }), '<span class="dim">套在</span><b class="aproject">&lt;b&gt;x</b>');
  assert.match(targetHtml({ id: 'c-3', chat: true, project: '' }), /這一格是聊天，沒有專案可以套/);
  assert.match(targetHtml(null), /沒有選到格子/);
  tile = { id: 'c-4', chat: true, project: '' };
  const chat = saySheet(() => tile);
  await chat.sheet.open();
  assert.deepEqual(chat.seen.gets, ['/api/actions']);
  chat.type('把主色換成 #0f766e');
  chat.sheet.onKey({ key: 'Enter' });
  assert.match(chat.seen.notices.at(-1), /做事的格子/, 'a chat has no project: nothing is run');
  assert.deepEqual(chat.seen.posts, []);
  assert.equal(filledOf(COLOR, { color: 'red' }, { color: 'said' }), 'from（要填） · color = red · element（可不填）');
});

test('action sheet: under the actions, what was done by hand and is not an action yet; Enter puts the request to keep it into the tile\'s line', async () => {
  const made = [{ when: 'x', said: '把頁尾的字改小<一點>', files: 2, added: 3, removed: 1, keepable: true }, { when: 'x', said: '加一行字', files: 1, added: 1, removed: 0, keepable: false }];
  const at = saySheet(() => ({ id: 'c-1', chat: false, project: 'bike-shop' }), made);
  await at.sheet.open();
  assert.match(at.rows(), /css-size.*<div class="asection">做過、還沒記成動作<\/div><div class="row" role="option" data-n="2">.*把頁尾的字改小&lt;一點&gt;.*2 個檔案 \+3 −1 · Enter：請這一格的 Claude 把它記成動作.*<div class="row gone" role="option" data-n="3">.*加一行字.*1 個檔案 \+1 −0 · 留不住了：太久以前，或不是在這一格做的/);
  ['ArrowDown', 'ArrowDown', 'ArrowDown'].forEach((key) => at.sheet.onKey({ key }));
  assert.match(at.rows(), /<div class="row on gone" role="option" data-n="3">/, 'the arrows go on from the actions into them');
  at.sheet.onKey({ key: 'Tab' });
  at.sheet.onKey({ key: 'Enter' });
  assert.match(at.seen.notices.at(-1), /留不住了/, 'one that can no longer be kept says so and does nothing');
  assert.equal(at.sheet.isOpen(), true);
  at.sheet.onKey({ key: 'ArrowUp' });
  at.sheet.onKey({ key: 'Enter' });
  assert.deepEqual(at.seen.put, [{ id: 'c-1', text: '把「把頁尾的字改小<一點>」那一次的改動記成動作：寫成有空格的 run.js，用 Keep 存起來。' }]);
  assert.deepEqual([at.seen.posts, at.seen.sent], [[], []], 'nothing is run and nothing is sent: the sentence waits in the line');
  assert.equal(at.sheet.isOpen(), false);
  assert.equal(keepSentence({ said: 'x' }), '把「x」那一次的改動記成動作：寫成有空格的 run.js，用 Keep 存起來。');
  await at.sheet.open();
  at.type('字大一點');
  assert.doesNotMatch(at.rows(), /asection/, 'while a sentence is typed the list is only what it could be');
  const none = saySheet(() => ({ id: 'c-1', chat: false, project: 'bike-shop' }));
  await none.sheet.open();
  assert.doesNotMatch(none.rows(), /asection/, 'with nothing done by hand there is no such section');
});

test('action tool line: it says 套了 or 記成動作 with the person\'s line, and its words open run.js', () => {
  const view = loadView();
  const run = 'C:\\data\\actions\\accent\\run.js';
  const acted = view.describe({ id: 't1', kind: 'tool', name: 'mcp__flaude__Act', summary: 'accent', detail: '{}', result: 'Applied', html: { act: { name: 'accent', says: '把主色換成<另一個>顏色', file: run } } }).html;
  assert.match(acted, /<span class="tn">動作<\/span><span class="ts fl" data-path="C:\\data\\actions\\accent\\run\.js"[^>]*>套了 把主色換成&lt;另一個&gt;顏色<\/span>/);
  const kept = view.describe({ id: 't2', kind: 'tool', name: 'mcp__flaude__Keep', summary: 'x', detail: '{}', result: 'Kept', html: { act: { name: 'accent', says: '把主色換成另一個顏色', file: run, kept: true } } }).html;
  assert.match(kept, />記成動作：把主色換成另一個顏色<\/span>/);
  assert.doesNotMatch(kept, /hbox|hframe/, 'no frame under it: it is not an Html render');
  const refused = view.describe({ id: 't3', kind: 'tool', name: 'mcp__flaude__Keep', summary: '把主色換成另一個顏色', detail: '{}', result: 'Not kept.', isError: true }).html;
  assert.doesNotMatch(refused, /記成動作/, 'a keep that was turned away does not read as kept');
  assert.match(refused, /class="tool bad"/);
  assert.match(refused, /<span class="tn">動作<\/span>/, 'named as the page names it, not by its MCP name');
  assert.match(view.describe({ id: 't4', kind: 'tool', name: 'mcp__flaude__Html', summary: 'HTML', detail: '{}' }).html, /<span class="tn">mcp__flaude__Html<\/span>/, 'the other tools keep their names');
});

test('action tool line: before Flaude has answered, the line already says which action', () => {
  const row = (name, input) => ({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name, input }] } });
  const summary = (name, input) => interpretRow(row(name, input)).find((one) => one.op === 'tool').summary;
  assert.equal(summary('mcp__flaude__Act', { name: 'css-color', params: { color: 'red' } }), 'css-color');
  assert.equal(summary('mcp__flaude__Keep', { name: 'accent', says: '把主色換成另一個顏色', run: 'module.exports = 1' }), '把主色換成另一個顏色');
  assert.equal(summary('mcp__flaude__Actions', {}), '找動作');
  assert.equal(summary('mcp__flaude__Actions', { query: 'colour' }), '找動作：colour');
});
