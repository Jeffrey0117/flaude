/**
 * The routes for how the page looks: the themes (as a list and as a stylesheet), their wallpapers, and
 * the bar's items. Everything a person adds is read from and written to the data folder only; what comes
 * in is checked here, at the boundary.
 */
const fs = require('fs');
const { createThemes, NAME } = require('./themes');
const { createBarFile } = require('./barfile');
const { checkImages } = require('./images');
const { sendJson } = require('./http');

const MAX_WALLPAPER = 10 * 1024 * 1024;
const BAR_SCRIPT = /^\/bar\/([a-z0-9-]+)\.js$/;

/** @returns {{ok:true, value:{theme:string, image:{type:string, data:string}}}|{ok:false, error:string}} */
function checkWallpaper(body) {
  if (typeof body.theme !== 'string' || !NAME.test(body.theme)) return { ok: false, error: '配色的名字不對' };
  const image = checkImages([{ type: body.type, data: body.data }], { maxBytes: MAX_WALLPAPER });
  return image.ok ? { ok: true, value: { theme: body.theme, image: image.value[0] } } : image;
}

function sendFile(res, file, type) {
  fs.readFile(file, (err, data) => {
    if (err) { sendJson(res, 404, { error: '這個檔案不在了' }); return; }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}

/** @param {{builtinDir:string, dataDir:string}} opts */
function createLookRoutes({ builtinDir, dataDir }) {
  const themes = createThemes({ builtinDir, dataDir });
  const bar = createBarFile({ dataDir });

  function wallpaper(res, params) {
    const found = themes.wallFile(params.get('theme') || '', params.get('file') || '');
    if (found) sendFile(res, found.file, found.type);
    else sendJson(res, 404, { error: '這張桌布不在了' });
  }

  /** @returns {boolean} whether the request was one of these */
  function get(res, { pathname, searchParams }) {
    const script = BAR_SCRIPT.exec(pathname);
    if (pathname === '/themes.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(themes.css());
    } else if (pathname === '/api/themes') sendJson(res, 200, themes.list());
    else if (pathname === '/api/bar') sendJson(res, 200, bar.read());
    else if (pathname === '/api/wallpaper') wallpaper(res, searchParams);
    else if (script && bar.scriptFile(script[1])) sendFile(res, bar.scriptFile(script[1]), 'text/javascript; charset=utf-8');
    else return false;
    return true;
  }

  /** @returns {boolean} whether the request was one of these */
  function post(res, pathname, body) {
    if (pathname === '/api/wallpaper') {
      const checked = checkWallpaper(body);
      const added = checked.ok ? themes.addWall(checked.value.theme, checked.value.image) : checked;
      sendJson(res, added.ok ? 200 : 400, added.ok ? { file: added.value } : { error: added.error });
    } else if (pathname === '/api/theme/copy') {
      const made = typeof body.name === 'string' && NAME.test(body.name) ? themes.copy(body.name) : { ok: false, error: '配色的名字不對' };
      sendJson(res, made.ok ? 200 : 400, made.ok ? made.value : { error: made.error });
    } else return false;
    return true;
  }

  return { get, post };
}

module.exports = { createLookRoutes, checkWallpaper, MAX_WALLPAPER };
