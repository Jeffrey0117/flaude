/**
 * The page's side of the actions: the sheet's words (public/actionsheet.js), its key, and the tool line of an
 * action run or kept, which says it in the person's words and opens its run.js like any file on a tool line.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { sentenceOf, blanksOf, usedOf, changeWords, create, EMPTY } = require('../public/actionsheet.js');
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
    onNotice: (message) => notices.push(message), onClose: () => {}, focused: () => tile, say: (id, text) => said.push({ id, text }) });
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
  assert.match(doc.nodes['actions-rows'].innerHTML, /套好了：把一個 CSS 顏色變數改成另一個顏色.*改了 1 個檔案.*<li>style\.css \+1 −1<\/li>/);
  sheet.onKey({ key: 'Enter' });
  assert.equal(sheet.isOpen(), false);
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
