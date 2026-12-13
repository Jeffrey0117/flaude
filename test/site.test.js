const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { build, REPO, COMMAND } = require('../site/build');
const { render } = require('../site/page');
const zh = require('../site/text/zh.json');
const en = require('../site/text/en.json');

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'flaude-site-'));
build({ out });
const read = (...parts) => fs.readFileSync(path.join(out, ...parts), 'utf8');

/** The shape of a text file: its keys, and how long each list is. */
function shapeOf(value) {
  if (Array.isArray(value)) return value.map(shapeOf);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, shapeOf(value[key])]));
  return typeof value;
}
const wordsOf = (value) => (typeof value === 'string' ? [value] : Object.values(value).flatMap(wordsOf));

test('site text: both languages are complete, with six reasons, and keep to the house rules', () => {
  assert.deepEqual(shapeOf(en), shapeOf(zh));
  assert.equal(zh.why.items.length, 6);
  wordsOf(zh).concat(wordsOf(en)).forEach((words) => {
    assert.ok(!/／/.test(words), `full-width slash in: ${words}`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(words.replace(/[←↑↓→▶…]/g, '')), `emoji in: ${words}`);
    assert.ok(!/TODO|TBD|lorem/i.test(words), `placeholder in: ${words}`);
  });
});

test('site page: every word is in the document itself, and it says plainly that it is unofficial', () => {
  const html = render(zh, { base: '', otherHref: 'en/', repo: REPO, command: COMMAND, palettes: ['tokyo-night'], demoLang: 'zh' });
  // The language code and the figures' names are for the page's maker, not its reader.
  wordsOf(zh).filter((words) => words !== zh.lang && !(words in zh.why.figNotes)).forEach((words) => {
    const shown = words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    assert.ok(html.includes(shown), `missing from the page: ${words}`);
  });
  assert.ok(html.includes(COMMAND) && html.includes(REPO));
  assert.match(zh.foot.disclaimer, /非官方/);
  assert.match(en.foot.disclaimer, /not affiliated/);
  assert.ok(!/<script(?![^>]*src=)/.test(html), 'no inline script: the words do not depend on one');
  // The wordmark stands at the top, and a section break is the rule with a notch, never a bare line of dashes.
  assert.ok(html.indexOf('class="marks"') > 0 && html.indexOf('class="marks"') < html.indexOf('<h1>'));
  assert.ok(html.includes('┫ relayed ┣') && !/─{8,} relayed/.test(html));
});

test('site build: both languages, the live demo and its files, and nothing that points at the server root', () => {
  ['index.html', 'en/index.html', 'site.css', 'site.js', '.nojekyll', 'demo/index.html', 'demo/core.js', 'demo/server.js', 'demo/seed.js',
    'demo/client.js', 'demo/vendor/katex.min.js', 'demo/vendor/fonts/JetBrainsMono-Regular.woff2', 'demo/vendor/KATEX-LICENSE']
    .forEach((file) => assert.ok(fs.existsSync(path.join(out, file)), `missing ${file}`));
  assert.match(read('index.html'), /lang="zh-Hant"/);
  assert.match(read('en', 'index.html'), /lang="en"/);
  assert.match(read('en', 'index.html'), /href="\.\.\/site\.css"/);
  // Pages serves the site under /<repo>/: an address that starts at the root would miss.
  ['index.html', 'en/index.html', 'demo/index.html', 'demo/fonts.css'].forEach((file) => {
    assert.ok(!/(src|href)="\/|url\(\//.test(read(file)), `${file} points at the server root`);
  });
  const demo = read('demo', 'index.html');
  assert.ok(demo.indexOf('core.js') < demo.indexOf('server.js') && demo.indexOf('server.js') < demo.indexOf('client.js'));
  assert.match(read('site.css'), /prefers-color-scheme: light/);
  assert.match(read('demo', 'themes.css'), /\[data-theme="rose-pine-dawn"\]/);
  assert.equal(JSON.parse(read('demo', 'themes.json')).themes.length, 12);
});

/** The demo's own files run as the page runs them, with a browser's globals stood in. */
function demoPage(search = '') {
  const page = { location: { search }, crypto: require('crypto').webcrypto, setTimeout, clearTimeout, URL, URLSearchParams, console };
  page.self = page;
  vm.createContext(page);
  ['md.js', 'preview.js', 'spaces.js', 'seed.js', 'core.js', 'server.js'].forEach((file) => vm.runInContext(read('demo', file), page, { filename: file }));
  const post = (url, body) => page.fetch(url, { method: 'POST', headers: {}, body: JSON.stringify(body) }).then(async (res) => ({ status: res.status, data: await res.json() }));
  const get = (url) => page.fetch(url).then((res) => res.json());
  return { page, post, get };
}
const until = async (check, ms = 6000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await check()) return true; await new Promise((resolve) => { setTimeout(resolve, 40); }); }
  return false;
};

test('site demo: the real workspace runs in the page, answers from the seed, and takes a chat to work', async () => {
  const { page, post, get } = demoPage('?lang=en');
  const heard = [];
  const events = new page.EventSource('/events');
  ['snapshot', 'item', 'delta', 'conv', 'workspace'].forEach((type) => events.addEventListener(type, (event) => heard.push([type, JSON.parse(event.data)])));
  assert.ok(await until(() => heard.some(([type]) => type === 'snapshot')));
  const first = heard.find(([type]) => type === 'snapshot')[1];
  assert.deepEqual(first.tiles, ['c-web', 'c-sse', 'c-sql']);
  assert.equal(first.convs['c-sse'].name, 'SSE or WebSocket');
  assert.deepEqual(first.models, ['codex', 'agy']);

  const made = await post('/api/new', {});
  assert.equal(made.status, 200);
  assert.equal((await post('/api/send', { conv: made.data.id, text: 'hello' })).status, 202);
  assert.ok(await until(async () => (await get('/api/state')).convs[made.data.id].turns === 1), 'the canned answer arrives');
  assert.ok(heard.some(([type, data]) => type === 'delta' && data.conv === made.data.id), 'and it was streamed');

  assert.equal((await get('/api/projects')).projects[0].name, 'webshop');
  const carried = await post('/api/handoff', { id: 'c-sse', cwd: '/home/you/code/webshop' });
  assert.equal(carried.status, 200);
  const state = await get('/api/state');
  assert.equal(state.convs[carried.data.id].chat, false);
  assert.match(state.items[carried.data.id][1].text, /Decided:/);
  assert.equal((await post('/api/nope', {})).status, 404);
  // A conversation from the list that was not open can be opened.
  const opened = await post('/api/open', { id: '33333333-3333-4333-8333-333333333333' });
  assert.equal(opened.status, 200);
  assert.equal((await get('/api/state')).convs[opened.data.id].name, 'Weekly report draft');
  // The list's own ways: a conversation begun with no tile, a fork asked its first thing, the chosen row, the inbox.
  const begun = await post('/api/start', { text: 'from the list' });
  assert.equal(begun.status, 200);
  assert.ok(!(await get('/api/state')).tiles.includes(begun.data.conv), 'no tile is opened for it');
  assert.ok(await until(async () => (await get('/api/list')).rows.some((row) => row.id === begun.data.conv && row.unreadAt > 0)), 'its answer ends unread');
  assert.equal((await post('/api/fork', { id: 'c-sse', text: 'and then?' })).status, 200);
  assert.equal((await post('/api/watch', { id: 'c-sse' })).status, 200);
  assert.equal((await post('/api/watch', { id: '' })).status, 200);
  assert.equal((await post('/api/start', {})).status, 400);
  assert.ok((await get('/api/list')).inbox.unread >= 2);
  events.close();
});
