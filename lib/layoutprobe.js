/**
 * The layout probe: the part of the harness (lib/harness.js) that looks for what is wrong with a page's layout
 * and collects the values that decide it, the way DevTools shows them. It only collects: which element
 * sticks out, the chain of its ancestors with their computed layout values, and the like. What those values
 * mean is worked out on the server (lib/causes.js), where it can be tested.
 *
 * `layoutProbe` runs inside the sandboxed frame: it is turned into text with the harness, so block comments
 * only and a semicolon after every statement.
 */
/* eslint-disable */
function layoutProbe(win, doc) {
  var MAX_ELEMENTS = 3000, MAX_PROBLEMS = 8, MAX_CHAIN = 10, MAX_OUTLINE = 80, MAX_DEPTH = 8;
  var KEEP = ['display', 'position', 'float', 'overflowX', 'overflowY', 'flexDirection', 'flexWrap', 'flex', 'minWidth', 'minHeight',
    'maxWidth', 'gap', 'gridTemplateColumns', 'gridTemplateRows', 'boxSizing', 'whiteSpace', 'textOverflow', 'lineHeight', 'fontSize',
    'wordBreak', 'overflowWrap'];
  var SET = ['width', 'min-width', 'max-width', 'height', 'min-height', 'flex-basis'];
  var SKIP = /^(script|style|link|meta|template|noscript|head|title)$/;
  var cut = function (s, n) { s = String(s); return s.length > n ? s.slice(0, n) + '…' : s; };
  var round = function (n) { return Math.round(n); };
  var boxOf = function (r) { return [round(r.left), round(r.top), round(r.width), round(r.height)]; };
  var nameOf = function (el) {
    var cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
    return { tag: el.tagName.toLowerCase(), id: cut(el.id || '', 40), cls: cls.map(function (c) { return cut(c, 40); }) };
  };
  var sides = function (cs, pre, post) {
    return [cs[pre + 'Top' + post], cs[pre + 'Right' + post], cs[pre + 'Bottom' + post], cs[pre + 'Left' + post]].map(function (v) { return round(parseFloat(v) || 0); });
  };

  /* The sizes the page's own styles set (inline last; the last matching rule otherwise; specificity is not weighed). */
  var rules = [];
  var gather = function (list, depth) {
    for (var i = 0; i < list.length && rules.length < 3000; i++) {
      var rule = list[i];
      if (rule.selectorText) rules.push(rule);
      else if (rule.cssRules && depth < 2 && (!rule.media || win.matchMedia(rule.media.mediaText).matches)) gather(rule.cssRules, depth + 1);
    }
  };
  for (var s = 0; s < doc.styleSheets.length; s++) { try { gather(doc.styleSheets[s].cssRules, 0); } catch (e) { /* a sheet from another origin cannot be read */ } }
  var setOf = function (el) {
    var out = {};
    var take = function (style) { SET.forEach(function (p) { var v = style.getPropertyValue(p); if (v) out[p] = cut(v, 60); }); };
    rules.forEach(function (rule) { try { if (el.matches(rule.selectorText)) take(rule.style); } catch (e) { /* a selector this browser does not know */ } });
    take(el.style);
    return out;
  };
  var wordOf = function (el) {
    var best = '';
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 3) continue;
      n.textContent.split(/\s+/).forEach(function (w) { if (w.length > best.length) best = w; });
    }
    return { length: best.length, sample: cut(best, 40) };
  };

  var info = function (el) {
    var cs = win.getComputedStyle(el);
    var o = nameOf(el);
    o.box = boxOf(el.getBoundingClientRect());
    KEEP.forEach(function (k) { o[k] = cut(cs[k], 120); });
    o.margin = sides(cs, 'margin', '');
    o.padding = sides(cs, 'padding', '');
    o.border = sides(cs, 'border', 'Width');
    o.scroll = [el.scrollWidth, el.clientWidth, el.scrollHeight, el.clientHeight];
    o.set = setOf(el);
    if (el.tagName === 'IMG') o.natural = [el.naturalWidth, el.naturalHeight];
    o.word = wordOf(el);
    return o;
  };
  var chainOf = function (el) {
    var chain = [];
    for (var n = el; n && n.nodeType === 1 && chain.length < MAX_CHAIN; n = n.parentElement) {
      chain.push(info(n));
      if (n === doc.body) break;
    }
    return chain;
  };

  /* Every element once, with its box, its parent, its depth and its computed style. */
  var els = doc.body ? doc.body.getElementsByTagName('*') : [];
  var list = [], at = new Map();
  for (var i = 0; i < els.length && list.length < MAX_ELEMENTS; i++) {
    var el = els[i];
    if (SKIP.test(el.tagName.toLowerCase())) continue;
    var p = at.has(el.parentElement) ? at.get(el.parentElement) : -1;
    at.set(el, list.length);
    list.push({ el: el, r: el.getBoundingClientRect(), cs: win.getComputedStyle(el), p: p, depth: p >= 0 ? list[p].depth + 1 : 0 });
  }
  var bodyRect = doc.body ? doc.body.getBoundingClientRect() : { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight, width: 0, height: 0 };
  var parentRect = function (one) { return one.p >= 0 ? list[one.p].r : bodyRect; };
  var parentStyle = function (one) { return one.p >= 0 ? list[one.p].cs : win.getComputedStyle(doc.body); };
  var scrolls = function (v) { return v === 'auto' || v === 'scroll'; };

  /* For each element, the deepest element of its subtree that reaches furthest right (and down). */
  var furthest = function (edge) {
    var best = list.map(function (one, k) { return k; });
    for (var k = list.length - 1; k >= 0; k--) {
      var p = list[k].p;
      if (p < 0) continue;
      var mine = list[best[k]], theirs = list[best[p]];
      if (mine.r[edge] > theirs.r[edge] + 0.5 || (Math.abs(mine.r[edge] - theirs.r[edge]) <= 0.5 && mine.depth > theirs.depth && mine.r.width > 0)) best[p] = best[k];
    }
    return best;
  };
  var right = furthest('right'), bottom = furthest('bottom');

  var problems = [], seen = {};
  var add = function (kind, k, extra) {
    var key = kind + ':' + k;
    if (seen[key]) return;
    seen[key] = true;
    problems.push({ kind: kind, k: k, extra: extra || {} });
  };
  list.forEach(function (one, k) {
    var r = one.r, pr = parentRect(one), pcs = parentStyle(one), cs = one.cs;
    if (r.width === 0 && r.height === 0 && cs.display === 'none') return;
    var positioned = cs.position === 'absolute' || cs.position === 'fixed';
    if (r.width > 0 && r.right > pr.right + 1 && !scrolls(pcs.overflowX) && !positioned) add('wide', right[k]);
    /* A float below its container is the container's zero height, said once as that. */
    if (r.height > 0 && r.bottom > pr.bottom + 1 && !positioned && cs.float === 'none' && pcs.overflowY === 'visible') add('tall', bottom[k]);
    var clips = cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflowY === 'hidden' || cs.overflowY === 'clip' || cs.textOverflow === 'ellipsis';
    var over = one.el.scrollWidth > one.el.clientWidth + 1 || one.el.scrollHeight > one.el.clientHeight + 1;
    if (clips && over && !scrolls(cs.overflowX) && !scrolls(cs.overflowY) && one.el.textContent.trim()) add('clipped', k);
    var shown = function (c) { var b = c.getBoundingClientRect(); return b.width >= 1 && b.height >= 1; };
    if ((r.width < 1 || r.height < 1) && cs.display !== 'inline' && cs.display !== 'contents' && Array.prototype.some.call(one.el.children, shown)) add('zero', k);
    var outside = r.width > 2 && r.height > 2 && (r.right <= 0 || r.left >= win.innerWidth || r.bottom <= 0);
    var parentOut = one.p >= 0 && (list[one.p].r.right <= 0 || list[one.p].r.left >= win.innerWidth || list[one.p].r.bottom <= 0);
    if (outside && !parentOut) add('outside', k);
  });

  /* Other elements reaching the same right edge, not around or inside the one found: often a second cause. */
  var alsoAt = function (c) {
    var edge = list[c].r.right, mine = list[c].el;
    var near = [];
    list.forEach(function (one, j) {
      if (j === c || one.r.width === 0 || Math.abs(one.r.right - edge) > 1) return;
      if (one.el.contains(mine) || mine.contains(one.el)) return;
      near.push(j);
    });
    return near.filter(function (j) { return !near.some(function (k) { return k !== j && list[j].el.contains(list[k].el); }); }).slice(0, 3);
  };

  var order = { wide: 0, tall: 1, clipped: 2, zero: 3, outside: 4 };
  var reach = function (pr) { var r = list[pr.k].r; return pr.kind === 'wide' ? r.right : pr.kind === 'tall' ? r.bottom : 0; };
  problems.sort(function (a, b) { return order[a.kind] - order[b.kind] || reach(b) - reach(a); });
  /* Each problem's element and its ancestors as elements too, then the others at the same edge: for the Look tool
     to ask where their values were set. They never leave the page. */
  var elements = [];
  var found = problems.slice(0, MAX_PROBLEMS).map(function (pr) {
    var el = list[pr.k].el;
    var out = { kind: pr.kind, chain: chainOf(el) };
    var near = pr.kind === 'wide' ? alsoAt(pr.k) : [];
    var mine = [];
    for (var n = el; n && n.nodeType === 1 && mine.length < MAX_CHAIN; n = n.parentElement) { mine.push(n); if (n === doc.body) break; }
    elements.push({ chain: mine, also: near.map(function (j) { return list[j].el; }) });
    if (pr.kind === 'zero') out.children = Array.prototype.slice.call(el.children, 0, 4).map(info);
    if (pr.kind === 'wide') out.also = near.map(function (j) { return info(list[j].el); });
    return out;
  });

  /* The tree it actually produced: tag, id, classes and box, depth-first, capped. */
  var outline = [], left = 0;
  var walk = function (el, depth) {
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
      if (SKIP.test(c.tagName.toLowerCase())) continue;
      if (outline.length >= MAX_OUTLINE || depth > MAX_DEPTH) { left++; continue; }
      var o = nameOf(c);
      o.depth = depth;
      o.box = boxOf(c.getBoundingClientRect());
      outline.push(o);
      walk(c, depth + 1);
    }
  };
  if (doc.body) walk(doc.body, 0);

  return { problems: found, elements: elements, extraProblems: Math.max(0, problems.length - MAX_PROBLEMS), outline: outline, outlineLeft: left, chainOf: chainOf };
}
/* eslint-enable */

module.exports = { layoutProbe };
