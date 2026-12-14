/**
 * Where a deciding value was written (lib/looksources.js), from answers shaped like
 * CSS.getMatchedStylesForNode's: the last author rule wins, !important beats a later plain one, the style
 * attribute beats rules, the browser's own rules are never named, and lines are counted from 1.
 */
const test = require('node:test');
const assert = require('node:assert');
const { winners, placeOf, sourceLines } = require('../lib/looksources');

const prop = (name, value, line, extra = {}) => ({ name, value, range: { startLine: line, startColumn: 2, endLine: line, endColumn: 9 }, ...extra });
const rule = (selector, sheet, props, origin = 'regular') => ({ rule: { selectorList: { text: selector }, origin, styleSheetId: sheet, style: { cssProperties: props } } });

test('looksources: the last author rule wins, !important holds, the style attribute beats rules, defaults are not named', () => {
  const matched = {
    matchedCSSRules: [
      rule('div', 'ua', [prop('display', 'block', 0)], 'user-agent'),
      rule('.card', 's1', [prop('width', '300px', 10), prop('min-width', '0', 11, { important: true })]),
      rule('.wide', 's2', [prop('width', '520px', 40), prop('min-width', '400px', 41), prop('flex-shrink', '0', 42, { disabled: true })]),
      // Longhands Chrome expands from a shorthand have no range: only what was written counts.
      rule('.row', 's2', [prop('flex', '0 0 auto', 50), { name: 'flex-basis', value: 'auto' }]),
    ],
    inlineStyle: { cssProperties: [prop('max-width', '90%', 0)] },
  };
  assert.deepStrictEqual(winners(matched, ['width', 'min-width', 'max-width', 'flex', 'flex-basis', 'flex-shrink', 'display']), [
    { prop: 'width', value: '520px', important: false, sheet: 's2', line: 40, selector: '.wide' },
    { prop: 'min-width', value: '0', important: true, sheet: 's1', line: 11, selector: '.card' },
    { prop: 'max-width', value: '90%', important: false, sheet: '', line: 0, selector: '' },
    { prop: 'flex', value: '0 0 auto', important: false, sheet: 's2', line: 50, selector: '.row' },
  ]);
});

test('looksources: a sheet is named by its path on the page\'s server, the dev server\'s file, a <style> line, or its address', () => {
  const page = 'http://localhost:5173/article';
  assert.strictEqual(placeOf({ sourceURL: 'http://localhost:5173/src/styles/article.css', startLine: 0 }, 40, page), '/src/styles/article.css:41');
  assert.strictEqual(placeOf({ sourceURL: 'https://cdn.example.com/x.css', startLine: 0 }, 2, page), 'https://cdn.example.com/x.css:3');
  assert.strictEqual(placeOf({ sourceURL: page, isInline: true, startLine: 12 }, 3, page), 'a <style> in the page, line 16');
  assert.strictEqual(placeOf({ sourceURL: '', devId: '/home/a/webshop/src/App.css', startLine: 0 }, 7, page), '/home/a/webshop/src/App.css:8');
});

test('looksources: lines go problem by problem, nearest element first, each problem and the whole capped', async () => {
  const el = (cls) => ({ tag: 'div', id: '', cls: [cls] });
  const problems = [{ kind: 'wide', chain: [el('caption'), el('hero'), el('page')], also: [el('media')] }, { kind: 'clipped', chain: [el('title')] }];
  const headers = { s: { sourceURL: 'http://localhost:4496/styles/article.css', startLine: 0 } };
  const answers = {
    '0:chain:0': { matchedCSSRules: [rule('*', 's', [prop('box-sizing', 'border-box', 0)])] },
    '0:also:0': { matchedCSSRules: [rule('.media', 's', [prop('width', '520px', 40)])] },
    '0:chain:1': { matchedCSSRules: [rule('.hero', 's', [prop('display', 'flex', 20), prop('flex-wrap', 'nowrap', 21)])] },
    '1:chain:0': { matchedCSSRules: [rule('.title', 's', [prop('white-space', 'nowrap', 60), prop('overflow', 'hidden', 61)])] },
  };
  const lines = await sourceLines({ problems, headers, pageUrl: 'http://localhost:4496/', matchedOf: async (i, where, j) => answers[`${i}:${where}:${j}`] || null });
  assert.deepStrictEqual(lines, [
    'div.media: width: 520px from /styles/article.css:41 (rule .media)',
    'div.hero: flex-wrap: nowrap from /styles/article.css:22 (rule .hero)',
    'div.title: overflow: hidden from /styles/article.css:62 (rule .title)',
    'div.title: white-space: nowrap from /styles/article.css:61 (rule .title)',
  ]);
});
