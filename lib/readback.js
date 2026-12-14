/**
 * What Claude reads back from an Html render: plain text, the picture's nature first, then the layout's
 * problems with their causes (lib/causes.js), then what went wrong while loading, then what is on the screen.
 * The report comes through the person's page from a frame that ran a model's document, so it is held to its
 * shapes and sizes before anything is made of it.
 */
const { explain, outlineText, chainText } = require('./causes');

const MAX_TEXT = 16000;
const KINDS = ['wide', 'tall', 'clipped', 'zero', 'outside'];
const STYLE_KEYS = ['display', 'position', 'float', 'overflowX', 'overflowY', 'flexDirection', 'flexWrap', 'flex', 'minWidth', 'minHeight',
  'maxWidth', 'gap', 'gridTemplateColumns', 'gridTemplateRows', 'boxSizing', 'whiteSpace', 'textOverflow', 'lineHeight', 'fontSize',
  'wordBreak', 'overflowWrap'];
const SET_KEYS = ['width', 'min-width', 'max-width', 'height', 'min-height', 'flex-basis'];

const str = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
const num = (v) => (Number.isFinite(v) ? Math.round(v) : 0);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v, n) => (Array.isArray(v) ? v.slice(0, n).filter((one) => one && typeof one === 'object') : []);
const nums = (v, n) => Array.from({ length: n }, (_, k) => num(Array.isArray(v) ? v[k] : 0));
const size = (v) => ({ width: num(v && v.width), height: num(v && v.height) });

/** One element as the probe describes it. */
function checkInfo(raw) {
  const o = obj(raw);
  const set = obj(o.set);
  const word = obj(o.word);
  const styles = Object.fromEntries(STYLE_KEYS.map((key) => [key, str(o[key], 120)]));
  return { tag: str(o.tag, 20) || 'element', id: str(o.id, 41), cls: (Array.isArray(o.cls) ? o.cls : []).slice(0, 2).map((c) => str(c, 41)),
    box: nums(o.box, 4), ...styles, margin: nums(o.margin, 4), padding: nums(o.padding, 4), border: nums(o.border, 4), scroll: nums(o.scroll, 4),
    set: Object.fromEntries(SET_KEYS.filter((key) => typeof set[key] === 'string').map((key) => [key, str(set[key], 61)])),
    ...(Array.isArray(o.natural) ? { natural: nums(o.natural, 2) } : {}), word: { length: num(word.length), sample: str(word.sample, 41) } };
}

const checkProblem = (p) => ({ kind: p.kind, chain: list(p.chain, 10).map(checkInfo), children: list(p.children, 4).map(checkInfo), also: list(p.also, 3).map(checkInfo) });
const checkOutline = (o) => ({ depth: Math.min(8, Math.max(0, num(o.depth))), tag: str(o.tag, 20), id: str(o.id, 41),
  cls: (Array.isArray(o.cls) ? o.cls : []).slice(0, 2).map((c) => str(c, 41)), box: nums(o.box, 4) });

/** @returns {object} the report with only the fields and sizes Flaude reads */
function checkReport(raw) {
  const r = obj(raw);
  const pic = obj(r.picture);
  const missing = obj(pic.missing);
  const counts = obj(r.counts);
  return {
    frame: size(r.frame),
    doc: size(r.doc),
    problems: list(r.problems, 8).filter((p) => KINDS.includes(p.kind) && Array.isArray(p.chain) && p.chain.length).map(checkProblem),
    extraProblems: num(r.extraProblems),
    layoutError: str(r.layoutError, 200),
    outline: list(r.outline, 80).map(checkOutline),
    outlineLeft: num(r.outlineLeft),
    errors: list(r.errors, 30).map((e) => ({ message: str(e.message, 600), line: num(e.line), col: num(e.col) })),
    console: list(r.console, 50).map((c) => ({ level: str(c.level, 10), text: str(c.text, 500) })),
    failed: list(r.failed, 30).map((f) => ({ tag: str(f.tag, 20), url: str(f.url, 300) })),
    blocked: list(r.blocked, 30).map((b) => ({ url: str(b.url, 300), directive: str(b.directive, 40) })),
    measured: list(r.measured, 20).map((m) => ({ selector: str(m.selector, 200), count: num(m.count), error: str(m.error, 60),
      items: list(m.items, 3).map((i) => ({ box: nums(i.box, 4), font: str(i.font, 120), color: str(i.color, 60), background: str(i.background, 60) })),
      chain: list(m.chain, 10).map(checkInfo) })),
    text: str(r.text, 3000),
    counts: { elements: num(counts.elements), images: num(counts.images), imagesLoaded: num(counts.imagesLoaded), imagesBroken: num(counts.imagesBroken) },
    picture: { ok: pic.ok === true, why: str(pic.why, 200),
      missing: { images: num(missing.images), canvases: num(missing.canvases), videos: num(missing.videos), fonts: num(missing.fonts) } },
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;

/** The first line: what the picture is, and what it could not show. */
function pictureLine(p) {
  const m = p.missing;
  const gaps = [m.images && `${plural(m.images, 'image')} not drawn`, m.canvases && `${plural(m.canvases, 'canvas', 'canvases')} blank`,
    m.videos && `${plural(m.videos, 'video or embedded frame', 'videos or embedded frames')} left empty`,
    m.fonts && `${plural(m.fonts, 'web font')} not applied (system fonts instead)`].filter(Boolean);
  if (!p.ok) return `No picture: the redraw failed (${p.why || 'unknown'}). The rest of this read-back is from the live page.`;
  return `Picture: redrawn from the page's DOM, not a screenshot; ${gaps.length ? `missing: ${gaps.join(', ')}` : 'nothing known to be missing'}. The user sees the live page.`;
}

const section = (title, rows) => (rows.length ? [`${title}:`, ...rows.map((row) => `  ${row}`)] : []);

/** The layout's problems at one width, each with its causes and chain; or that none were found. */
function problemLines(r, max) {
  if (r.layoutError) return [`Layout problems: not looked for (the probe failed: ${r.layoutError}).`];
  if (!r.problems.length) return ['Layout problems: none found (nothing wider or taller than its container, no clipped text, no zero-sized container of visible children, nothing outside the frame).'];
  const shown = r.problems.slice(0, max);
  const more = r.problems.length - shown.length + r.extraProblems;
  return [`Layout problems (${shown.length}${more ? `; ${more} more not listed` : ''}):`, ...shown.flatMap((p) => explain(p, r.frame).map((line, n) => `${n ? '  ' : '- '}${line}`))];
}

/** The same document at the other widths asked for: its size there, and what is wrong there. */
function widthLines(others, missing, main) {
  // The main frame's width is already said above (its width was the tile's, not known when the call came).
  return [
    ...others.filter((one) => one.width !== main).flatMap(({ width, report }) => [`At ${width} px wide (the document is ${report.doc.width}×${report.doc.height}):`, ...problemLines(report, 4).map((line) => `  ${line}`)]),
    ...missing.map((width) => `At ${width} px wide: that frame did not report back.`),
  ];
}

function measuredLines(measured) {
  return section('Measured', measured.flatMap((m) => {
    if (m.error) return [`${m.selector}: ${m.error}`];
    const boxes = m.items.map((i) => `[${i.box.join(', ')}] ${i.font}, color ${i.color}, background ${i.background}`).join('; ');
    return [`${m.selector} (${m.count} found): ${boxes}`, ...(m.chain.length ? ['  the first, up to the body:', ...chainText(m.chain).map((line) => `    ${line}`)] : [])];
  }));
}

/**
 * @param {{title:string, report:object, others?:Array<{width:number, report:object}>, missing?:number[]}} done
 * @returns {string} the tool result's text
 */
function readBack({ title, report: r, others = [], missing = [] }) {
  const lines = [
    pictureLine(r.picture),
    `Rendered${title ? ` "${title}"` : ''} in the user's browser at ${r.frame.width}×${r.frame.height}; the document is ${r.doc.width}×${r.doc.height}.`,
    ...problemLines(r, 8),
    ...widthLines(others, missing, r.frame.width),
    ...(r.errors.length ? [] : ['No errors.']),
    ...section(`Errors (${r.errors.length})`, r.errors.map((e) => `${e.line ? `line ${e.line}:${e.col} ` : ''}${e.message}`)),
    ...section('Blocked by the frame\'s rules (scripts, styles, fonts and images from https: or data: only; no network requests: no fetch, XHR or WebSocket; inline the data instead)',
      r.blocked.map((b) => `${b.directive}: ${b.url}`)),
    ...section('Failed to load', r.failed.map((f) => `<${f.tag}> ${f.url}`)),
    ...section('Console', r.console.map((c) => `[${c.level}] ${c.text}`)),
    ...measuredLines(r.measured),
    ...section('Structure as laid out (tag, id, classes, [x,y w×h]; up to 80 elements and 8 levels)', outlineText(r.outline, r.outlineLeft)),
    `Text on screen: ${r.text ? `"${r.text}"` : '(none)'}`,
    `Counts: ${r.counts.elements} elements; images: ${r.counts.imagesLoaded} loaded, ${r.counts.imagesBroken} broken.`,
  ];
  const text = lines.join('\n');
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 20)}\n…(read-back cut)` : text;
}

module.exports = { readBack, checkReport, problemLines, measuredLines, section, MAX_TEXT };
