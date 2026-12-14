/**
 * The routes of file tiles (lib/filedoc.js does the reading and saving):
 *
 *   GET  /api/file?path=        what a file is, and its text when it is text
 *   GET  /api/file/image?path=  a picture's bytes
 *   POST /api/file/save         {path, text, version, typed:true}: a person's key, as the `!` line's
 *   POST /api/file/open         {path}: a file tile beside the focused one
 *
 * They answer only Flaude's own page: the Host/Origin check every route has (a sandboxed Html frame is an
 * opaque origin and is refused there), and a header of the page's own on the reads, which a page elsewhere
 * cannot send without asking first (and nothing here answers that asking): so an <img> or a <script> on
 * another site cannot even learn whether a file exists. The door has none of them.
 * The files open in tiles are watched (once a second) and the page told when one changes on disk.
 */
const fs = require('fs');
const { readFileFor, saveFileFor, imageOf, checkPath, createGate, realOf, TEXT_MAX } = require('./filedoc');

const PAGE_HEADER = 'x-flaude';
const WATCH_MS = 1000;
const HIDDEN = '這是 Flaude 自己的密鑰檔，不在頁面上打開（要改就用編輯器直接開）';
const WALLED = '這是測試用的 Flaude，只開得到它自己資料夾裡的檔案。要開別的，啟動時設 FLAUDE_REAL_FILES=1 或 FLAUDE_FILES_ROOT';

/**
 * @param {{walled:boolean, roots:string[], hidden?:string[], emit:(type:string, data:object)=>void, openTile:(file:string)=>{id:string}|{error:string}}} deps
 *   `hidden`: Flaude's own secret files (installed-secrets.json, door.token), which never go to the page
 */
function createFileRoutes({ walled, roots, hidden = [], emit, openTile }) {
  const gate = createGate({ walled, roots });
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const secret = (file) => hidden.some((one) => same(realOf(one), realOf(file)));
  let watched = {};

  /** @returns {{ok:true, value:string}|{ok:false, status:number, error:string}} */
  function where(file) {
    const checked = checkPath(file);
    if (!checked.ok) return { ok: false, status: 400, error: checked.error };
    if (secret(checked.value)) return { ok: false, status: 403, error: HIDDEN };
    if (!gate.allows(checked.value)) return { ok: false, status: 403, error: WALLED };
    return checked;
  }

  /** @param {(status:number, json:object)=>void} reply @returns {boolean} whether the path was one of these */
  function get(req, res, url, reply) {
    if (url.pathname !== '/api/file' && url.pathname !== '/api/file/image') return false;
    if (req.headers[PAGE_HEADER] !== 'page') { reply(403, { error: '只回 Flaude 自己的頁面' }); return true; }
    const file = where(url.searchParams.get('path') || '');
    if (!file.ok) { reply(file.status, { error: file.error }); return true; }
    if (url.pathname === '/api/file') { reply(200, { path: file.value, ...readFileFor(file.value) }); return true; }
    const picture = imageOf(file.value);
    if (!picture) { reply(404, { error: '不是能顯示的圖' }); return true; }
    res.writeHead(200, { 'Content-Type': picture.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
    res.end(picture.bytes);
    return true;
  }

  /** @returns {object|null} the status and answer, or null when the path is not one of these */
  function post(pathname, body) {
    if (pathname === '/api/file/open') {
      const file = where(body.path);
      if (!file.ok) return { status: file.status, json: { error: file.error } };
      const opened = openTile(file.value);
      return opened.error ? { status: 404, json: opened } : { status: 200, json: opened };
    }
    if (pathname !== '/api/file/save') return null;
    if (body.typed !== true) return { status: 403, json: { error: '要自己按 Ctrl+S 才會存' } };
    if (typeof body.text !== 'string' || body.text.length > TEXT_MAX) return { status: 400, json: { error: '內容不對或太大' } };
    if (typeof body.version !== 'string' || !/^[0-9a-f]{40}$/.test(body.version)) return { status: 400, json: { error: '版本不對' } };
    const file = where(body.path);
    if (!file.ok) return { status: file.status, json: { error: file.error } };
    // Saved where the file really is: behind a link that is beside the file itself, never beside the link (which
    // would also turn the link into a plain file).
    const saved = saveFileFor(realOf(file.value), body.text, body.version);
    if (saved.ok) return { status: 200, json: { ok: true, version: saved.version } };
    return { status: saved.changed ? 409 : 400, json: saved };
  }

  function onChange(file) {
    const now = readFileFor(file);
    emit('file', { path: file, kind: now.kind, version: now.version || '' });
  }

  /** The files open in tiles now: watched while open, let go when closed. */
  function sync(files) {
    const wanted = [...new Set(files.filter((file) => checkPath(file).ok && gate.allows(file)))];
    Object.keys(watched).filter((file) => !wanted.includes(file)).forEach((file) => fs.unwatchFile(file, watched[file]));
    const kept = Object.fromEntries(Object.entries(watched).filter(([file]) => wanted.includes(file)));
    const added = wanted.filter((file) => !kept[file]).map((file) => {
      const listener = (now, before) => { if (now.mtimeMs !== before.mtimeMs || now.size !== before.size) onChange(file); };
      fs.watchFile(file, { interval: WATCH_MS, persistent: false }, listener);
      return [file, listener];
    });
    watched = { ...kept, ...Object.fromEntries(added) };
  }

  const close = () => sync([]);

  return { get, post, sync, close, watching: () => Object.keys(watched) };
}

module.exports = { createFileRoutes, PAGE_HEADER, WALLED };
