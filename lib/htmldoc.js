/**
 * A document for the Html tool, as it is served: what Claude sent, with the read-back harness put in first
 * without moving any of its lines, and the frame's own headers. The headers sandbox the document whoever
 * opens it (the iframe in a tile, or its address typed into a tab): an opaque origin with scripts only,
 * nothing to call out to, no forms, no frames, no plugins, nothing over plain http.
 */
const MAX_HTML = 256 * 1024;
const MAX_WAIT_MS = 10000;
const MAX_MEASURE = 20;
const MAX_VIEWPORTS = 4;

const FRAME_CSP = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src https: data: blob: 'unsafe-inline' 'unsafe-eval'",
  "style-src https: data: blob: 'unsafe-inline'",
  'font-src https: data: blob:',
  'img-src https: data: blob:',
  'media-src https: data: blob:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "object-src 'none'",
].join('; ');

const FRAME_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': FRAME_CSP,
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/**
 * The page as it is served. A whole document gets the harness right after its <head> (or <html>, or doctype)
 * on the same line; a fragment is put into a page whose whole wrapping stands on its first line.
 */
function wrapDocument(html, tag) {
  const after = (re, extra) => {
    const found = re.exec(html);
    if (!found) return null;
    const at = found.index + found[0].length;
    return html.slice(0, at) + extra + html.slice(at);
  };
  return after(/<head\b[^>]*>/i, tag)
    || after(/<html\b[^>]*>/i, `<head>${tag}</head>`)
    || after(/<!doctype[^>]*>/i, tag)
    || `<!DOCTYPE html><html><head><meta charset="utf-8">${tag}</head><body>${html}</body></html>`;
}

const clampInt = (value, low, high, fallback) => (Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : fallback);

/**
 * The arguments of one call, held to their shapes and limits.
 * @returns {{ok:true, value:{html:string, width:number, height:number, waitMs:number, measure:string[], title:string}}|{ok:false, error:string}}
 *   width 0: as wide as the tile
 */
function checkCall(args) {
  const input = args && typeof args === 'object' ? args : {};
  if (typeof input.html !== 'string' || !input.html.trim()) return { ok: false, error: 'Html needs `html`: a whole document or a fragment.' };
  if (Buffer.byteLength(input.html) > MAX_HTML) return { ok: false, error: 'The document is larger than 256 KB. Inline less, or load libraries from a CDN.' };
  const measure = (Array.isArray(input.measure) ? input.measure : []).filter((one) => typeof one === 'string' && one.trim() && one.length <= 200).slice(0, MAX_MEASURE);
  // The other widths to lay the document out at (a phone, a desktop), each once.
  const width = input.width === undefined ? 0 : clampInt(input.width, 200, 2000, 0);
  const viewports = (Array.isArray(input.viewports) ? input.viewports : []).filter((one) => typeof one === 'number' && Number.isFinite(one))
    .map((one) => clampInt(one, 200, 2000, 200)).filter((one, n, all) => all.indexOf(one) === n && one !== width).slice(0, MAX_VIEWPORTS);
  return {
    ok: true,
    value: {
      html: input.html,
      width,
      height: clampInt(input.height, 100, 4000, 480),
      waitMs: clampInt(input.wait_ms, 0, MAX_WAIT_MS, 1000),
      measure,
      viewports,
      title: typeof input.title === 'string' ? input.title.slice(0, 200) : '',
    },
  };
}

module.exports = { wrapDocument, checkCall, FRAME_HEADERS, FRAME_CSP, MAX_HTML, MAX_WAIT_MS };
