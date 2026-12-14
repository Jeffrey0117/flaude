/**
 * The read-back harness: the first script of every Html document. It notes what goes wrong while the page
 * loads (errors, console, resources that failed, what the frame's rules blocked), and once the page has
 * settled it measures it, redraws it into a picture from its DOM, and posts it all to the tile's page.
 *
 * `harness` runs inside the sandboxed frame, never in Flaude: it is turned into text and put on one line
 * (so the document's own line numbers stay as Claude wrote them). Hence block comments only and a
 * semicolon after every statement.
 */
/* eslint-disable */
function harness(cfg, probe, readPage) {
  var R = { errors: [], console: [], failed: [], blocked: [] };
  var done = false;
  var cut = function (s, n) { s = String(s); return s.length > n ? s.slice(0, n) + '…' : s; };
  var show = function (v) {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return v.stack || String(v);
    try { return JSON.stringify(v); } catch (e) { return String(v); }
  };
  var push = function (list, item, max) { if (list.length < max) list.push(item); };
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== window && t.tagName) { push(R.failed, { tag: t.tagName.toLowerCase(), url: cut(t.currentSrc || t.src || t.href || '', 300) }, 30); return; }
    push(R.errors, { message: cut(e.message, 600), line: e.lineno || 0, col: e.colno || 0 }, 30);
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    push(R.errors, { message: cut('Unhandled rejection: ' + (r && r.stack ? r.stack : show(r)), 600), line: 0, col: 0 }, 30);
  });
  document.addEventListener('securitypolicyviolation', function (e) {
    push(R.blocked, { url: cut(e.blockedURI, 300), directive: e.effectiveDirective || e.violatedDirective, line: e.lineNumber || 0 }, 30);
  });
  /* A form is stopped by the sandbox before its submit event, with no policy event either: the attempt is
     noted where it starts (a submit button's click, which Enter in a field also makes, or a call). */
  var formTried = function (form) { if (form) push(R.blocked, { url: cut(form.action || '', 300), directive: 'form-action', line: 0 }, 30); };
  document.addEventListener('click', function (e) {
    var button = e.target && e.target.closest ? e.target.closest('button, input[type=submit], input[type=image]') : null;
    if (button && button.form && (button.type === 'submit' || button.type === 'image')) formTried(button.form);
  }, true);
  ['submit', 'requestSubmit'].forEach(function (name) {
    var original = HTMLFormElement.prototype[name];
    if (original) HTMLFormElement.prototype[name] = function () { formTried(this); return original.apply(this, arguments); };
  });
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
    var original = console[level];
    console[level] = function () {
      push(R.console, { level: level, text: cut(Array.prototype.map.call(arguments, show).join(' '), 500) }, 80);
      return original.apply(console, arguments);
    };
  });

  /* The picture: the DOM again, every element with its computed style written on it, inside an SVG
     foreignObject, drawn on a canvas. What an SVG image cannot load is counted, never made up. */
  function redraw(w, h) {
    var missing = { images: 0, canvases: 0, videos: 0, fonts: 0 };
    if (document.fonts) document.fonts.forEach(function (f) { if (f.status === 'loaded') missing.fonts++; });
    var asData = function (img) {
      if (/^data:/.test(img.currentSrc || img.src)) return img.currentSrc || img.src;
      if (!img.complete || !img.naturalWidth) return '';
      try {
        var c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0); return c.toDataURL('image/png');
      } catch (e) { return ''; }
    };
    var clone = function (node) {
      if (node.nodeType === 3) return document.createTextNode(node.textContent);
      if (node.nodeType !== 1) return null;
      var tag = node.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'link' || tag === 'noscript' || tag === 'template') return null;
      var cs = getComputedStyle(node);
      var styleText = Array.prototype.map.call(cs, function (p) { return p + ':' + cs.getPropertyValue(p); }).join(';');
      if (/url\((?!["']?data:)/.test(cs.backgroundImage)) missing.images++;
      var copy;
      if (tag === 'canvas') {
        var data = '';
        try { data = node.toDataURL('image/png'); } catch (e) { data = ''; }
        if (!data) missing.canvases++;
        copy = document.createElementNS('http://www.w3.org/1999/xhtml', 'img');
        if (data) copy.setAttribute('src', data);
      } else if (tag === 'img') {
        var src = asData(node);
        if (!src) missing.images++;
        copy = document.createElementNS('http://www.w3.org/1999/xhtml', 'img');
        if (src) copy.setAttribute('src', src);
      } else if (tag === 'video' || tag === 'iframe' || tag === 'object' || tag === 'embed') {
        missing.videos++;
        copy = document.createElementNS('http://www.w3.org/1999/xhtml', 'div');
      } else if (tag === 'svg') {
        copy = node.cloneNode(true);
      } else {
        copy = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
        for (var i = 0; i < node.childNodes.length; i++) { var c = clone(node.childNodes[i]); if (c) copy.appendChild(c); }
      }
      copy.setAttribute('style', styleText);
      return copy;
    };
    return new Promise(function (resolve) {
      try {
        var body = clone(document.body);
        var xml = new XMLSerializer().serializeToString(body);
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject width="100%" height="100%">' + xml + '</foreignObject></svg>';
        var img = new Image();
        img.onload = function () {
          try {
            var c = document.createElement('canvas'); c.width = w; c.height = h;
            var g = c.getContext('2d');
            g.fillStyle = getComputedStyle(document.documentElement).backgroundColor === 'rgba(0, 0, 0, 0)' ? '#fff' : getComputedStyle(document.documentElement).backgroundColor;
            g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0);
            var png = c.toDataURL('image/png');
            var url = png.length <= cfg.maxPicture ? png : c.toDataURL('image/jpeg', 0.85);
            if (url.length > cfg.maxPicture) resolve({ info: { ok: false, why: 'the picture came out larger than the cap', missing: missing }, url: '' });
            else resolve({ info: { ok: true, missing: missing }, url: url });
          } catch (e) { resolve({ info: { ok: false, why: e.name, missing: missing }, url: '' }); }
        };
        img.onerror = function () { resolve({ info: { ok: false, why: 'the redrawn page did not load as an image', missing: missing }, url: '' }); };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      } catch (e) { resolve({ info: { ok: false, why: e.name + ': ' + e.message, missing: missing }, url: '' }); }
    });
  }

  function settle() {
    if (done) return;
    done = true;
    var root = document.documentElement;
    var read = readPage(cfg, probe).report;
    Object.keys(read).forEach(function (key) { R[key] = read[key]; });
    var w = Math.max(1, Math.min(root.scrollWidth, cfg.maxWidth));
    var h = Math.max(1, Math.min(root.scrollHeight, cfg.maxHeight));
    redraw(w, h).then(function (shot) {
      R.picture = shot.info;
      parent.postMessage({ flaude: 'html-report', id: cfg.id, report: R, picture: shot.url }, '*');
    });
  }

  var later = function () { setTimeout(settle, cfg.waitMs); };
  if (document.readyState === 'complete') later(); else window.addEventListener('load', later);
  setTimeout(settle, cfg.waitMs + 8000);
}
/* eslint-enable */

/**
 * What the page is once it has settled: its sizes, the layout's problems (lib/layoutprobe.js), the selectors
 * asked about, the text and the counts. Shared by the Html harness above and the Look tool, which runs it in a
 * page of the project's own through the DevTools protocol (lib/lookpage.js). Returns the report, and the
 * elements of each problem's chain (for the stylesheet rules that set them), which never leave the page.
 */
/* eslint-disable */
function readPage(cfg, probe) {
  var cut = function (s, n) { s = String(s); return s.length > n ? s.slice(0, n) + '…' : s; };
  var boxOf = function (el) { var b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
  var root = document.documentElement;
  var R = {};
  /* Each selector's first boxes; the first match of the first few also with its chain of ancestors. */
  var measure = function (chainOf) {
    return (cfg.measure || []).map(function (selector, n) {
      var list;
      try { list = document.querySelectorAll(selector); } catch (e) { return { selector: selector, count: 0, error: 'not a valid selector', items: [] }; }
      var items = Array.prototype.slice.call(list, 0, 3).map(function (el) {
        var cs = getComputedStyle(el);
        return { box: boxOf(el), font: cs.fontSize + ' ' + cs.fontWeight + ' ' + cs.fontFamily.split(',')[0], color: cs.color, background: cs.backgroundColor };
      });
      var chain = chainOf && n < 6 && list.length ? chainOf(list[0]) : [];
      return { selector: selector, count: list.length, items: items, chain: chain };
    });
  };
  var imgs = document.images;
  var loaded = 0, broken = 0;
  for (var i = 0; i < imgs.length; i++) { if (imgs[i].complete && imgs[i].naturalWidth) loaded++; else if (imgs[i].complete) broken++; }
  R.frame = { width: window.innerWidth, height: window.innerHeight };
  R.doc = { width: root.scrollWidth, height: root.scrollHeight };
  /* What is wrong with the layout and the values that decide it; if it breaks, the rest still goes. */
  var layout = null;
  try { layout = probe(window, document); } catch (e) { R.layoutError = cut(e.name + ': ' + e.message, 200); }
  R.problems = layout ? layout.problems : [];
  R.extraProblems = layout ? layout.extraProblems : 0;
  R.outline = layout ? layout.outline : [];
  R.outlineLeft = layout ? layout.outlineLeft : 0;
  R.measured = measure(layout ? layout.chainOf : null);
  R.text = cut((document.body ? document.body.innerText : '').replace(/\s+/g, ' ').trim(), 3000);
  R.counts = { elements: document.getElementsByTagName('*').length, images: imgs.length, imagesLoaded: loaded, imagesBroken: broken };
  return { report: R, elements: layout ? layout.elements : [] };
}
/* eslint-enable */

const { layoutProbe } = require('./layoutprobe');

const MAX_PICTURE = 700000;
const oneLine = (fn) => fn.toString().replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, ' ');
const PICTURE_WIDTH = 1000;
const PICTURE_HEIGHT = 1500;

/** The harness as the first script of a document: its settings in JSON that cannot close the tag. */
function harnessTag({ id, waitMs, measure }) {
  const cfg = JSON.stringify({ id, waitMs, measure, maxPicture: MAX_PICTURE, maxWidth: PICTURE_WIDTH, maxHeight: PICTURE_HEIGHT }).replace(/</g, '\\u003c');
  return `<script>(${oneLine(harness)})(${cfg}, ${oneLine(layoutProbe)}, ${oneLine(readPage)});</script>`;
}

/**
 * The same reading as an expression for the DevTools protocol (the Look tool): it keeps the problems' elements
 * in the world it runs in, under `name`, and gives back the report.
 */
function readPageExpression({ measure, name }) {
  const cfg = JSON.stringify({ measure });
  return `(function () { var got = (${oneLine(readPage)})(${cfg}, ${oneLine(layoutProbe)}); window[${JSON.stringify(name)}] = got.elements; return got.report; })()`;
}

module.exports = { harnessTag, readPageExpression, MAX_PICTURE, PICTURE_WIDTH, PICTURE_HEIGHT };
