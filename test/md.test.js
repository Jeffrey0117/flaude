const test = require('node:test');
const assert = require('node:assert/strict');
const md = require('../public/md.js');

test('splitBlocks: paragraph, list items, table, code, heading', () => {
  const text = [
    '結論在這裡。', '還是同一段。', '',
    '## 細節', '',
    '- 第一點', '  - 子項', '- 第二點', '',
    '1. 步驟一', '2. 步驟二', '',
    '| a | b |', '|---|---|', '| 1 | 2 |', '',
    '```js', 'const x = 1;', '', '- not a list', '```', '',
    '最後一段？',
  ].join('\n');
  const blocks = md.splitBlocks(text);
  assert.deepEqual(blocks.map((b) => b.type), ['p', 'heading', 'li', 'li', 'li', 'li', 'table', 'code', 'p']);
  assert.equal(blocks[0].raw, '結論在這裡。\n還是同一段。');
  assert.equal(blocks[2].raw, '- 第一點\n  - 子項');
  assert.equal(blocks[2].ordered, false);
  assert.equal(blocks[4].ordered, true);
  assert.equal(blocks[7].raw, 'const x = 1;\n\n- not a list');
  assert.equal(blocks[7].lang, 'js');
});

test('splitBlocks: an unclosed code fence (still streaming) stays one code block', () => {
  const blocks = md.splitBlocks('看這個：\n```\nline 1\nline 2');
  assert.deepEqual(blocks.map((b) => b.type), ['p', 'code']);
  assert.equal(blocks[1].raw, 'line 1\nline 2');
});

test('splitBlocks: empty and blank input give no blocks', () => {
  assert.deepEqual(md.splitBlocks(''), []);
  assert.deepEqual(md.splitBlocks('\n\n  \n'), []);
  assert.deepEqual(md.splitBlocks(undefined), []);
});

test('inline: escapes first, then bold / code / links', () => {
  assert.equal(md.inline('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(md.inline('這是 **重點** 喔'), '這是 <strong>重點</strong> 喔');
  assert.equal(md.inline('用 `a < b` 比'), '用 <code>a &lt; b</code> 比');
  assert.equal(md.inline('`**不是粗體**`'), '<code>**不是粗體**</code>');
  assert.match(md.inline('[站](https://example.com/a?b=1)'), /^<a href="https:\/\/example\.com\/a\?b=1" target="_blank" rel="noopener noreferrer">站<\/a>$/);
});

test('inline: no javascript: links, no attribute break-out', () => {
  assert.doesNotMatch(md.inline('[x](javascript:alert(1))'), /<a /);
  const html = md.inline('[x](https://a.com/"onmouseover="alert(1))');
  assert.doesNotMatch(html, /"onmouseover="/);
  assert.doesNotMatch(md.inline('**<img src=x onerror=alert(1)>**'), /<img/);
});

test('render: code block content is escaped', () => {
  const { html } = md.render('```\n<b>hi</b>\n```');
  assert.match(html, /<pre><code>&lt;b&gt;hi&lt;\/b&gt;<\/code><\/pre>/);
});

test('render: first paragraph is the lead, closing question is coloured, bold is strong', () => {
  const { html, blocks } = md.render('**做完了**，一切正常。\n\n- 細節\n\n測過了。要不要部署？', { lead: true, ask: true });
  assert.equal(blocks.length, 3);
  assert.match(html, /<p class="lead"><strong>做完了<\/strong>/);
  assert.match(html, /<p>測過了。<span class="ask">要不要部署？<\/span><\/p>/);
  assert.equal((html.match(/class="lead"/g) || []).length, 1);
});

test('render: one element per block and no button on a paragraph; list items keep their marker', () => {
  const { parts, blocks } = md.render('- a\n  - 子 **項**\n- b\n\n3) c');
  assert.equal(parts.length, blocks.length);
  assert.equal(parts[0], '<div class="blk b-li" data-i="0"><span class="mk">•</span><div class="lb">a<div class="sub dot">子 <strong>項</strong></div></div>'
    + '</div>');
  assert.match(parts[2], /<span class="mk">3\.<\/span><div class="lb">c<\/div>/);
  parts.forEach((part) => assert.match(part, /^<div class="blk b-\w+" data-i="\d+">.*<\/div>$/s));
  // Asking about a passage is done by selecting it (public/askabout.js), not by a button that follows the pointer.
  assert.doesNotMatch(md.render('- a\n\n一段話').html, /button/);
});

test('render: a code block carries a copy action; while streaming only the last part changes', () => {
  assert.match(md.render('```js\nlet a;\n```').html, /<pre><code>let a;<\/code><\/pre><span class="btl"><button class="cp" type="button" data-act="copy" data-i="0">複製<\/button>/);
  const before = md.render('第一段。\n\n第二段還在').parts;
  const after = md.render('第一段。\n\n第二段還在寫').parts;
  assert.equal(before[0], after[0]);
  assert.notEqual(before[1], after[1]);
});

test('render: table header and cells, separator row dropped', () => {
  const { html } = md.render('| 名稱 | 值 |\n|---|---|\n| **a** | <1> |');
  assert.match(html, /<table><tr><th>名稱<\/th><th>值<\/th><\/tr><tr><td><strong>a<\/strong><\/td><td>&lt;1&gt;<\/td><\/tr><\/table>/);
});

test('splitTrailingQuestion', () => {
  assert.deepEqual(md.splitTrailingQuestion('好了。要嗎？'), ['好了。', '要嗎？']);
  // A bold conclusion that ends on the full stop: its closing mark stays with it.
  assert.deepEqual(md.splitTrailingQuestion('**做完了。**要部署嗎？'), ['**做完了。**', '要部署嗎？']);
  assert.deepEqual(md.splitTrailingQuestion('**甲**。**乙。**要嗎？'), ['**甲**。**乙。**', '要嗎？']);
  // The last full stop is inside the bold: the bold is not cut in two.
  assert.deepEqual(md.splitTrailingQuestion('**Got it. I will add it.** One thing: keep them?'), ['**Got it. I will add it.**', ' One thing: keep them?']);
  assert.deepEqual(md.splitTrailingQuestion('要嗎?  '), ['', '要嗎?']);
  assert.deepEqual(md.splitTrailingQuestion('沒有問題。'), ['沒有問題。', '']);
});

test('buildQuoted: quote goes first with "> " on every line', () => {
  assert.equal(md.buildQuoted('第一行\n第二行', '  我不同意  '), '> 第一行\n> 第二行\n\n我不同意');
  assert.equal(md.buildQuoted('', '直接講'), '直接講');
  assert.equal(md.buildQuoted('它的話', '你怎麼看', 'codex'), '> [codex] 它的話\n\n你怎麼看');
});

test('buildQuoted: a very long quote is clipped', () => {
  const out = md.buildQuoted('x'.repeat(5000), 'ok');
  assert.ok(out.length < md.QUOTE_MAX + 20);
  assert.match(out, /…\n\nok$/);
});

test('splitBlocks: twenty thousand blank lines do not overflow the stack', () => {
  const blocks = md.splitBlocks(`A${'\n'.repeat(20000)}B`);
  assert.deepEqual(blocks.map((b) => b.raw), ['A', 'B']);
});

test('a link to a file on this machine is its name, with the path to copy; it is never a link that goes anywhere', () => {
  const md = require('../public/md.js');
  const said = '改在 [page.tsx](file:///C:/Users/me/app/[slug]/courses/[id]/page.tsx) 第 12 行，另見 [app/[slug]/layout.tsx](file:///C:/Users/me/app/%5Bslug%5D/layout.tsx)。';
  const html = md.render(said).html;
  assert.equal(html.includes('file://'), false, 'the raw address is not shown');
  assert.equal(html.includes('<a '), false, 'and nothing navigates');
  assert.match(html, /<span class="fl" title="C:\/Users\/me\/app\/\[slug\]\/courses\/\[id\]\/page\.tsx" data-path="C:\/Users\/me\/app\/\[slug\]\/courses\/\[id\]\/page\.tsx">page\.tsx<\/span> 第 12 行/);
  assert.match(html, /data-path="C:\/Users\/me\/app\/\[slug\]\/layout\.tsx">app\/\[slug\]\/layout\.tsx<\/span>/);
  const unix = md.render('[notes](file:///home/me/a%20b/notes.md)').html;
  assert.match(unix, /data-path="\/home\/me\/a b\/notes\.md">notes<\/span>/);
  const sly = md.render('[x](file:///C:/a%22%20onmouseover=%22alert(1)/b.txt)').html;
  assert.equal(/onmouseover="/.test(sly), false, 'a path cannot close its own attribute');
  assert.match(md.render('[站](https://example.com/a)').html, /<a href="https:\/\/example\.com\/a" target="_blank" rel="noopener noreferrer">站<\/a>/);
  assert.equal(md.render('[壞](javascript:alert(1))').html.includes('<a '), false);
});
