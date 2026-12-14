/**
 * Where the values that decide a layout problem were written: for the elements of each problem the Look tool
 * found (lib/layoutprobe.js), the stylesheet rule that wins for each deciding property, with its file and line,
 * as the Styles pane of DevTools shows it (CSS.getMatchedStylesForNode). Only what the page's own styles wrote
 * is said; the browser's defaults are not.
 */
const MAX_LINES = 12;
const PER_PROBLEM = 5;
const MAX_PROBLEMS = 3;
const CHAIN = 4;

// The properties that usually decide each kind of problem, as written (a shorthand counts as itself).
const DECIDING = {
  wide: ['width', 'min-width', 'max-width', 'flex', 'flex-basis', 'flex-shrink', 'flex-wrap', 'flex-flow', 'white-space', 'grid-template-columns',
    'grid-template', 'grid', 'grid-column', 'overflow-wrap', 'word-break', 'padding', 'padding-left', 'padding-right'],
  tall: ['height', 'min-height', 'max-height', 'flex', 'flex-basis', 'grid-template-rows', 'line-height', 'padding', 'padding-top', 'padding-bottom'],
  clipped: ['overflow', 'overflow-x', 'overflow-y', 'white-space', 'text-overflow', 'width', 'max-width', 'height', 'max-height'],
  zero: ['height', 'width', 'display', 'float', 'position', 'flex', 'flex-basis', 'grid-template-rows'],
  outside: ['position', 'left', 'right', 'top', 'bottom', 'transform', 'translate', 'margin-left', 'margin-top'],
};

const nameOf = (o) => `${o.tag}${o.id ? `#${o.id}` : ''}${o.cls && o.cls.length ? `.${o.cls.join('.')}` : ''}`;

/**
 * The winning declaration of each property among the page's own rules and the style attribute.
 * @param {{matchedCSSRules?:Array, inlineStyle?:object}} matched CSS.getMatchedStylesForNode's answer
 * @param {string[]} props
 * @returns {Array<{prop:string, value:string, important:boolean, sheet:string, line:number, selector:string}>}
 */
function winners(matched, props) {
  let won = {};
  const take = (style, sheet, selector) => {
    (style && Array.isArray(style.cssProperties) ? style.cssProperties : []).forEach((p) => {
      if (!p.range || p.disabled || p.parsedOk === false || !props.includes(p.name)) return;
      const important = Boolean(p.important);
      if (won[p.name] && won[p.name].important && !important) return;
      won = { ...won, [p.name]: { prop: p.name, value: String(p.value), important, sheet, line: p.range.startLine, selector } };
    });
  };
  (matched.matchedCSSRules || []).forEach(({ rule }) => {
    if (!rule || rule.origin !== 'regular') return;
    take(rule.style, rule.styleSheetId || rule.style.styleSheetId || '', rule.selectorList ? rule.selectorList.text : '');
  });
  if (matched.inlineStyle) take(matched.inlineStyle, '', '');
  return props.filter((p) => won[p]).map((p) => won[p]);
}

/**
 * Where a stylesheet is, said briefly: a path on the page's own server, the dev server's file name for a style
 * it put in (Vite's data-vite-dev-id), a <style> in the page, or the full address of another.
 * @param {{sourceURL?:string, isInline?:boolean, startLine?:number, devId?:string}|undefined} header
 */
function placeOf(header, line, pageUrl) {
  if (!header) return `the style attribute`;
  const at = (header.startLine || 0) + line + 1;
  if (header.devId) return `${header.devId}:${line + 1}`;
  let page = null;
  try { page = new URL(pageUrl); } catch { page = null; }
  if (header.isInline || !header.sourceURL || header.sourceURL === pageUrl) return `a <style> in the page, line ${at}`;
  try {
    const url = new URL(header.sourceURL);
    return `${page && url.origin === page.origin ? url.pathname : url.href}:${at}`;
  } catch { return `${header.sourceURL}:${at}`; }
}

/** One line for Claude: the element, the declaration, and where it is. */
function sourceLine(el, win, headers, pageUrl) {
  const where = win.sheet ? placeOf(headers[win.sheet], win.line, pageUrl) : 'the style attribute';
  const rule = win.selector ? ` (rule ${win.selector.slice(0, 80)})` : '';
  return `${nameOf(el)}: ${win.prop}: ${win.value.slice(0, 80)}${win.important ? ' !important' : ''} from ${where}${rule}`;
}

/**
 * The elements to ask about for one problem, nearest first: the one found, the others reaching the same edge
 * (often the one whose own width does it), then its ancestors.
 */
const askedOf = (problem) => [{ where: 'chain', j: 0 }]
  .concat((problem.also || []).map((_, j) => ({ where: 'also', j })))
  .concat(problem.chain.slice(1, CHAIN).map((_, j) => ({ where: 'chain', j: j + 1 })));

/**
 * @param {{problems:Array, matchedOf:(problem:number, where:string, element:number)=>Promise<object|null>, headers:object, pageUrl:string}} deps
 *   matchedOf: the matched styles of one element of a problem, or null when it cannot be had
 * @returns {Promise<string[]>} at most MAX_LINES lines, problem by problem, nearest element first
 */
async function sourceLines({ problems, matchedOf, headers, pageUrl }) {
  let lines = [];
  for (let i = 0; i < Math.min(problems.length, MAX_PROBLEMS) && lines.length < MAX_LINES; i += 1) {
    const problem = problems[i];
    const props = DECIDING[problem.kind] || [];
    let mine = [];
    for (const { where, j } of askedOf(problem)) {
      if (mine.length >= PER_PROBLEM) break;
      const matched = await matchedOf(i, where, j).catch(() => null);
      const el = where === 'also' ? problem.also[j] : problem.chain[j];
      if (matched) mine = mine.concat(winners(matched, props).map((win) => sourceLine(el, win, headers, pageUrl)));
    }
    lines = lines.concat(mine.filter((line) => !lines.includes(line)).slice(0, PER_PROBLEM));
  }
  return lines.slice(0, MAX_LINES);
}

module.exports = { winners, placeOf, sourceLines, DECIDING, MAX_LINES };
