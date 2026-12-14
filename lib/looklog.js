/**
 * What a page did while Look watched it, from the DevTools protocol's events: console messages and uncaught
 * errors with the file and line they came from, the browser's own warnings, requests that failed or answered
 * with an error status, what Look stopped, and the stylesheets (to say where a rule is). Each list is capped
 * and said once, however many widths the page was loaded at.
 */
const CAPS = { console: 50, errors: 30, failed: 30, stopped: 10 };

const cut = (s, n) => { const t = String(s); return t.length > n ? `${t.slice(0, n)}…` : t; };
const placeOf = (url, line, col) => (url ? `${url}:${(line || 0) + 1}${col !== undefined ? `:${col + 1}` : ''}` : '');

/** A console argument as the console would print it. */
function argText(a) {
  if (!a) return '';
  if (a.type === 'string') return String(a.value);
  if (a.value !== undefined) return JSON.stringify(a.value);
  return a.description || a.type;
}

function createLookLog(page) {
  let lists = { console: [], errors: [], failed: [], stopped: [] };
  let seen = {};
  let requests = {};
  let headers = {};

  const add = (list, item, key) => {
    if (seen[`${list}:${key}`] || lists[list].length >= CAPS[list]) return;
    seen = { ...seen, [`${list}:${key}`]: true };
    lists = { ...lists, [list]: lists[list].concat(item) };
  };

  // Vite and others put a module's CSS in a <style> of their own, with the file's path on it.
  const devIdOf = (id, backendNodeId) => page.send('DOM.describeNode', { backendNodeId }).then(({ node }) => {
    const attrs = node && Array.isArray(node.attributes) ? node.attributes : [];
    const at = attrs.indexOf('data-vite-dev-id');
    if (at >= 0 && headers[id]) headers = { ...headers, [id]: { ...headers[id], devId: String(attrs[at + 1]) } };
  }).catch(() => {});

  const on = {
    'Runtime.consoleAPICalled': (p) => {
      const frame = p.stackTrace && p.stackTrace.callFrames && p.stackTrace.callFrames[0];
      const text = cut((p.args || []).map(argText).join(' '), 500);
      const where = frame ? placeOf(frame.url, frame.lineNumber, frame.columnNumber) : '';
      add('console', { level: p.type, text, where }, `${p.type}${text}${where}`);
    },
    'Runtime.exceptionThrown': ({ exceptionDetails: d }) => {
      const message = cut(d.exception && d.exception.description ? d.exception.description : d.text, 600);
      const where = placeOf(d.url, d.lineNumber, d.columnNumber);
      add('errors', { message, where }, `${message}${where}`);
    },
    'Log.entryAdded': ({ entry }) => {
      // The network's own lines repeat what the failed requests already say.
      if (entry.source === 'network' || (entry.level !== 'error' && entry.level !== 'warning')) return;
      const where = placeOf(entry.url, entry.lineNumber);
      add('console', { level: `browser ${entry.level}`, text: cut(entry.text, 500), where }, `${entry.text}${where}`);
    },
    'Network.requestWillBeSent': (p) => { requests = { ...requests, [p.requestId]: { url: p.request.url, method: p.request.method, type: p.type || '' } }; },
    'Network.responseReceived': (p) => {
      // The browser asks every site for its icon by itself: a missing one is not the page's doing.
      if (p.response.status < 400 || (p.type === 'Other' && /\/favicon\.ico$/.test(p.response.url))) return;
      const r = requests[p.requestId] || { url: p.response.url, method: 'GET', type: p.type || '' };
      add('failed', { url: cut(r.url, 300), method: r.method, type: r.type, why: `${p.response.status} ${p.response.statusText || ''}`.trim() }, `${r.url}${p.response.status}`);
    },
    'Network.loadingFailed': (p) => {
      if (p.canceled || p.errorText === 'net::ERR_BLOCKED_BY_CLIENT') return;
      const r = requests[p.requestId] || { url: '', method: 'GET', type: p.type || '' };
      add('failed', { url: cut(r.url, 300), method: r.method, type: r.type, why: p.blockedReason ? `blocked: ${p.blockedReason}` : p.errorText }, `${r.url}${p.errorText}`);
    },
    'CSS.styleSheetAdded': ({ header }) => {
      headers = { ...headers, [header.styleSheetId]: { sourceURL: header.sourceURL || '', isInline: Boolean(header.isInline), startLine: header.startLine || 0 } };
      if (header.ownerNode) devIdOf(header.styleSheetId, header.ownerNode);
    },
  };
  page.on((e) => { if (on[e.method]) on[e.method](e.params); });

  return {
    /** A request Look did not let go, and why. */
    stop: (url, why) => add('stopped', { url: cut(url, 300), why }, url),
    sheets: () => headers,
    done: () => lists,
  };
}

module.exports = { createLookLog, CAPS };
