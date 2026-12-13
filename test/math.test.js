const test = require('node:test');
const assert = require('node:assert/strict');
const md = require('../public/md.js');

/** A stand-in for KaTeX that shows what it was handed. */
const fake = { renderToString: (tex, opts) => `<math data-d="${opts.displayMode ? 1 : 0}">${md.escapeHtml(tex)}</math>` };

function withEngine(engine, run) {
  const before = globalThis.katex;
  globalThis.katex = engine;
  try { return run(); } finally { globalThis.katex = before; }
}

test('inline math: $…$ and \\(…\\) are handed to the engine, the words around them are not', () => {
  const html = withEngine(fake, () => md.inline('常數 $e$、$\\pi$ 和 \\(i^2 = -1\\) 都在裡面'));
  assert.equal(html, '常數 <math data-d="0">e</math>、<math data-d="0">\\pi</math> 和 <math data-d="0">i^2 = -1</math> 都在裡面');
});

test('display math inside a paragraph: $$…$$ and \\[…\\]', () => {
  const html = withEngine(fake, () => md.inline('所以 $$a^2 + b^2 = c^2$$ 還有 \\[x = 1\\]'));
  assert.equal(html, '所以 <math data-d="1">a^2 + b^2 = c^2</math> 還有 <math data-d="1">x = 1</math>');
});

test('money is not math', () => {
  const same = (text) => assert.equal(withEngine(fake, () => md.inline(text)), md.escapeHtml(text));
  same('NT$350/月');
  same('$5 and $10');
  same('花了 $5，又花 $6');
  same('US$5 到 US$10');
  same('\\$5 and \\$10');
  same('一個 $ 而已');
  same('只開不關 $x + 1');
});

test('code is not math, and math is not bold', () => {
  const html = withEngine(fake, () => md.inline('`$HOME` 和 `echo $a $b` 不動，$a**b**c$ 是算式'));
  assert.equal(html, '<code>$HOME</code> 和 <code>echo $a $b</code> 不動，<math data-d="0">a**b**c</math> 是算式');
  const blocks = md.splitBlocks('```\n$$\nx\n$$\n```');
  assert.deepEqual(blocks.map((b) => b.type), ['code']);
});

test('a display block on its own lines is one block, whatever its lines begin with', () => {
  const text = '公式：\n\n$$\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n- c\n$$\n\n後面的話';
  const blocks = md.splitBlocks(text);
  assert.deepEqual(blocks.map((b) => b.type), ['p', 'math', 'p']);
  assert.equal(blocks[1].tex, 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n- c');
  assert.equal(blocks[1].closed, true);
  const one = md.splitBlocks('$$x = 1$$');
  assert.deepEqual([one[0].type, one[0].tex, one[0].closed], ['math', 'x = 1', true]);
  const square = md.splitBlocks('\\[\ny = 2\n\\]');
  assert.deepEqual([square[0].type, square[0].tex, square[0].closed], ['math', 'y = 2', true]);
  const out = withEngine(fake, () => md.render(text));
  assert.match(out.parts[1], /^<div class="blk b-math"[^>]*><div class="math"><math data-d="1">/);
});

test('a formula still streaming in is shown as its source, and does not swallow what follows a blank line', () => {
  const open = md.splitBlocks('先看：\n$$\nx = \\frac{1');
  assert.deepEqual(open.map((b) => [b.type, Boolean(b.closed)]), [['p', false], ['math', false]]);
  const out = withEngine(fake, () => md.render('$$\nx = \\frac{1'));
  assert.doesNotMatch(out.html, /<math/);
  assert.match(out.html, /class="math raw"/);
  assert.match(out.html, /x = \\frac\{1/);
  const stray = md.splitBlocks('$$\n這不是算式\n\n下一段');
  assert.deepEqual(stray.map((b) => b.type), ['math', 'p']);
  // A line that only begins like one is a paragraph.
  assert.deepEqual(md.splitBlocks('$$x$$ 是答案').map((b) => b.type), ['p']);
});

test('without an engine, or when the formula cannot be read, the source is shown plainly and escaped', () => {
  const none = withEngine(undefined, () => md.inline('$a < b$'));
  assert.equal(none, '<span class="math raw">$a &lt; b$</span>');
  const broken = { renderToString: () => { throw new Error('ParseError'); } };
  assert.equal(withEngine(broken, () => md.inline('$\\frac{<$')), '<span class="math raw">$\\frac{&lt;$</span>');
  assert.match(withEngine(broken, () => md.render('$$\n\\frac{\n$$').html), /<div class="math raw">\$\$\n\\frac\{\n\$\$<\/div>/);
});

test('the vendored KaTeX turns a formula into MathML and refuses a broken one', () => {
  const katex = require('../public/vendor/katex.min.js');
  const good = withEngine(katex, () => md.inline('$\\frac{a}{b}$'));
  assert.match(good, /<math/);
  assert.match(good, /<mfrac>/);
  assert.doesNotMatch(good, /katex-html/);
  const bad = withEngine(katex, () => md.inline('$\\frac{a$'));
  assert.equal(bad, '<span class="math raw">$\\frac{a$</span>');
});
