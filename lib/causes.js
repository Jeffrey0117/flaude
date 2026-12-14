/**
 * What the layout probe (lib/layoutprobe.js) found, said the way DevTools would show it: the element, how far
 * it is past each ancestor, the usual reason when the computed values tell it, and the chain of ancestors
 * with the values that decide layout. Reasons are facts about the values, never advice.
 */
const px = (v) => parseFloat(v) || 0;
const nameOf = (o) => `${o.tag}${o.id ? `#${o.id}` : ''}${o.cls && o.cls.length ? `.${o.cls.join('.')}` : ''}`;
const boxText = (b) => `[${b[0]},${b[1]} ${b[2]}×${b[3]}]`;
const at = (o) => `${nameOf(o)} ${boxText(o.box)}`;
const contentWidth = (o) => o.box[2] - o.padding[1] - o.padding[3] - o.border[1] - o.border[3];
const sides = (v) => v.join(' ');
const isFlex = (o) => /flex/.test(o.display);
const isGrid = (o) => /grid/.test(o.display);
const BREAKS_WORDS = /break-all|break-word|anywhere/;

/** One element's layout, as DevTools' computed pane would put it, only what is not the default. */
function layoutLine(o, parent) {
  const bits = [`display:${o.display}${isFlex(o) ? ` ${o.flexDirection} ${o.flexWrap}` : ''}`];
  if (o.position !== 'static') bits.push(`position ${o.position}`);
  if (o.float !== 'none') bits.push(`float ${o.float}`);
  if (o.overflowX !== 'visible' || o.overflowY !== 'visible') bits.push(o.overflowX === o.overflowY ? `overflow ${o.overflowX}` : `overflow-x ${o.overflowX}, overflow-y ${o.overflowY}`);
  if ((isFlex(o) || isGrid(o)) && o.gap !== 'normal') bits.push(`gap ${o.gap}`);
  if (isGrid(o)) bits.push(`grid-template-columns ${o.gridTemplateColumns}`, `grid-template-rows ${o.gridTemplateRows}`);
  if (parent && (isFlex(parent) || isGrid(parent))) {
    bits.push(`${isFlex(parent) ? `flex item: flex ${o.flex}` : 'grid item'}, min-width ${o.minWidth}, min-height ${o.minHeight}`);
  } else {
    if (!['auto', '0px'].includes(o.minWidth)) bits.push(`min-width ${o.minWidth}`);
    if (!['auto', '0px'].includes(o.minHeight)) bits.push(`min-height ${o.minHeight}`);
  }
  if (o.maxWidth !== 'none' || o.tag === 'img') bits.push(`max-width ${o.maxWidth}`);
  Object.keys(o.set).forEach((key) => bits.push(`${key} ${o.set[key]} (its styles)`));
  bits.push(`box-sizing ${o.boxSizing}`);
  [['margin', o.margin], ['padding', o.padding], ['border', o.border]].forEach(([key, v]) => { if (v.some(Boolean)) bits.push(`${key} ${sides(v)}`); });
  if (o.whiteSpace !== 'normal') bits.push(`white-space ${o.whiteSpace}`);
  if (o.natural) bits.push(`natural ${o.natural[0]}×${o.natural[1]}`);
  return bits.join('; ');
}

/** @returns {string[]} the element and its ancestors up to the body, nearest first, each with its layout */
function chainText(chain) {
  return chain.map((o, n) => `${at(o)} ${layoutLine(o, chain[n + 1])}`);
}

/** Why something is wider than its container, when the values say. */
function wideReasons(chain) {
  const culprit = chain[0];
  const parentOf = (n) => chain[n + 1];
  const said = [];
  chain.forEach((o, n) => {
    const parent = parentOf(n);
    if (!parent) return;
    const room = contentWidth(parent);
    if (o.box[2] <= room + 1) return;
    if (isFlex(parent) && /row/.test(parent.flexDirection) && o.minWidth === 'auto') {
      said.push(`${nameOf(o)} is a flex item of ${nameOf(parent)} (flex: ${o.flex}) with min-width: auto, so it is not shrunk below its content's minimum width: ${o.box[2]} px wide where ${nameOf(parent)}'s content box is ${room} px.`);
    }
    if (isGrid(parent) && o.minWidth === 'auto') {
      said.push(`${nameOf(o)} is a grid item of ${nameOf(parent)} with min-width: auto, so its track is not made narrower than its content: ${o.box[2]} px wide where ${nameOf(parent)}'s content box is ${room} px.`);
    }
    ['width', 'min-width'].forEach((key) => {
      if (/px$/.test(o.set[key] || '') && px(o.set[key]) > room) said.push(`${nameOf(o)} has ${key}: ${o.set[key]} from its styles, where ${nameOf(parent)}'s content box is ${room} px.`);
    });
  });
  const nowrapFrom = chain.findIndex((o, n) => /nowrap|pre/.test(o.whiteSpace) && !/nowrap|pre/.test((chain[n + 1] || {}).whiteSpace || ''));
  return said.concat(ownFacts(culprit, parentOf(0), nowrapFrom > 0 ? chain[nowrapFrom] : null));
}

/** What an element's own values say about its width: nowrap text, an image at its natural size, an unbroken string. */
function ownFacts(o, parent, nowrapOwner) {
  const said = [];
  const where = parent ? ` where ${nameOf(parent)}'s content box is ${contentWidth(parent)} px` : '';
  if (/nowrap|pre/.test(o.whiteSpace) && o.word.length > 0) {
    said.push(`${nameOf(o)} has white-space: ${o.whiteSpace}${nowrapOwner ? ` (from ${nameOf(nowrapOwner)})` : ''}, which keeps its text on one line: ${o.box[2]} px${where}.`);
  }
  if (o.tag === 'img' && o.maxWidth === 'none' && o.natural && (!parent || o.natural[0] > contentWidth(parent))) {
    said.push(`${nameOf(o)} has max-width: none and its natural size is ${o.natural[0]}×${o.natural[1]}${where.replace(' where', ', where')}.`);
  }
  if (o.word.length >= 20 && !BREAKS_WORDS.test(o.overflowWrap) && !BREAKS_WORDS.test(o.wordBreak)) {
    said.push(`${nameOf(o)} holds an unbroken string of ${o.word.length} characters ("${o.word.sample}"); overflow-wrap: ${o.overflowWrap} and word-break: ${o.wordBreak} do not break it.`);
  }
  return said;
}

/** The other elements reaching the same edge, each with what its own values say. */
function alsoLines(problem) {
  const end = problem.chain[0].box[0] + problem.chain[0].box[2];
  // Only those whose own values say why: a block that merely fills its parent to that edge is no cause.
  return (problem.also || []).flatMap((o) => {
    const facts = ownFacts(o, null, null).concat(['width', 'min-width'].filter((key) => /px$/.test(o.set[key] || '')).map((key) => `${nameOf(o)} has ${key}: ${o.set[key]} from its styles.`));
    return facts.length ? [`Also reaching x=${end}: ${at(o)}.`, ...facts] : [];
  });
}

/** How far the furthest-reaching element is past each ancestor and past the frame. */
function pastText(chain, frame, edge) {
  const reach = (o) => (edge === 'right' ? o.box[0] + o.box[2] : o.box[1] + o.box[3]);
  const end = reach(chain[0]);
  const past = chain.slice(1).filter((o) => end - reach(o) > 0.5).map((o) => `${nameOf(o)} by ${end - reach(o)} px`);
  const limit = edge === 'right' ? frame.width : frame.height;
  if (edge === 'right' && end > limit) past.push(`the frame (${limit} px) by ${end - limit} px`);
  return `${edge === 'right' ? 'x' : 'y'}=${end}; past ${past.join(', ') || 'nothing'}.`;
}

/** A zero-sized box with visible children: what its children are. */
function zeroText(o, children) {
  const shown = children.filter((c) => c.box[2] >= 1 && c.box[3] >= 1);
  const which = o.box[3] < 1 ? 'height' : 'width';
  const head = `Zero ${which}: ${at(o)} holds visible children`;
  if (shown.length && shown.every((c) => c.float !== 'none')) {
    return `${head}, and all ${shown.length} shown are floated (float: ${shown[0].float}); floats do not give their container height.`;
  }
  if (shown.length && shown.every((c) => /absolute|fixed/.test(c.position))) {
    return `${head}, and all ${shown.length} shown are position: ${shown[0].position}; absolutely positioned boxes are out of the flow and give their container no ${which}.`;
  }
  return `${head}; the first: ${shown.map(at).join(', ')}.`;
}

/**
 * @param {{kind:string, chain:object[], children?:object[]}} problem  @param {{width:number, height:number}} frame
 * @returns {string[]} the problem's lines: what, why, then the chain indented
 */
function explain(problem, frame) {
  const [el] = problem.chain;
  let head = [];
  if (problem.kind === 'wide') head = [`Wider than its container: ${at(el)} reaches ${pastText(problem.chain, frame, 'right')}`, ...wideReasons(problem.chain), ...alsoLines(problem)];
  if (problem.kind === 'tall') {
    const parent = problem.chain[1];
    const set = parent && /px$/.test(parent.set.height || '') ? [`${nameOf(parent)} has height: ${parent.set.height} from its styles.`] : [];
    head = [`Taller than its container: ${at(el)} reaches ${pastText(problem.chain, frame, 'bottom')}`, ...set];
  }
  if (problem.kind === 'clipped') {
    const [sw, cw, sh, ch] = el.scroll;
    head = [`Text clipped: ${at(el)}: scrollWidth ${sw} > clientWidth ${cw} (scrollHeight ${sh}, clientHeight ${ch}); overflow-x ${el.overflowX}; text-overflow ${el.textOverflow}; white-space ${el.whiteSpace}; font-size ${el.fontSize}; line-height ${el.lineHeight}.`];
  }
  if (problem.kind === 'zero') head = [zeroText(el, problem.children || [])];
  if (problem.kind === 'outside') {
    const where = el.box[0] + el.box[2] <= 0 ? 'left of' : el.box[0] >= frame.width ? 'right of' : 'above';
    head = [`Outside the frame: ${at(el)} is entirely ${where} it.`];
  }
  return [...head, ...chainText(problem.chain).map((line) => `  ${line}`)];
}

/** The tree as laid out, indented by depth, and what the cap left out. */
function outlineText(outline, left) {
  const lines = outline.map((o) => `${'  '.repeat(o.depth)}${nameOf(o)} ${boxText(o.box)}`);
  return left ? lines.concat(`(${left} more elements not listed)`) : lines;
}

module.exports = { explain, outlineText, chainText, nameOf, boxText };
