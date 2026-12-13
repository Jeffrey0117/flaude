/**
 * Pictures pasted into a line. They arrive as base64 in the send request, are checked here (kind,
 * size, and that the bytes are what the kind says), and go to claude as they are. For the thread's
 * small previews they sit on a shelf in memory. One thing is written to disk: the pictures of a sentence
 * that is not answered yet, held in the data folder until it is, so that after a restart the sentence can
 * be said again with them.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const SHELF_BYTES = 80 * 1024 * 1024;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const HELD_DAYS = 7;
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const SHELF_ID = /^[0-9a-f]{18}$/;
const SHELF_FILE = /^[0-9a-f]{18}\.(png|jpg|gif|webp)$/;
// The first bytes each kind must start with.
const MAGIC = {
  'image/png': [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  'image/jpeg': [[0xff, 0xd8, 0xff]],
  'image/gif': [[0x47, 0x49, 0x46, 0x38]],
  'image/webp': [[0x52, 0x49, 0x46, 0x46]],
};

function startsWith(buffer, bytes) {
  return bytes.every((byte, i) => buffer[i] === byte);
}

function checkOne(image, maxBytes) {
  if (!image || typeof image !== 'object') return '圖片不對';
  const { type, data } = image;
  if (!MAGIC[type]) return '只收 png、jpg、gif、webp';
  if (typeof data !== 'string' || !data || data.length % 4 !== 0 || !BASE64.test(data)) return '圖片不對';
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  if (data.length * 0.75 - padding > maxBytes) return `圖片太大（一張最多 ${Math.round(maxBytes / 1048576)} MB）`;
  const head = Buffer.from(data.slice(0, 24), 'base64');
  if (!MAGIC[type].some((bytes) => startsWith(head, bytes))) return '圖片的內容和它的種類對不上';
  if (type === 'image/webp' && head.slice(8, 12).toString('latin1') !== 'WEBP') return '圖片的內容和它的種類對不上';
  return '';
}

/**
 * @param {unknown} list `images` of a send request
 * @returns {{ok:true, value:Array<{type:string, data:string}>}|{ok:false, error:string}}
 */
function checkImages(list, { maxBytes = MAX_IMAGE_BYTES, maxCount = MAX_IMAGES } = {}) {
  if (list === undefined || list === null) return { ok: true, value: [] };
  if (!Array.isArray(list)) return { ok: false, error: '圖片不對' };
  if (list.length > maxCount) return { ok: false, error: `一句最多 ${maxCount} 張圖` };
  const error = list.map((image) => checkOne(image, maxBytes)).find(Boolean);
  if (error) return { ok: false, error };
  return { ok: true, value: list.map(({ type, data }) => ({ type, data })) };
}

/**
 * Pictures kept in memory for the page to show again; the oldest go when it is full.
 * @param {{maxBytes?:number, dir?:string}} [opts] dir: where the pictures of unanswered sentences are held; without it nothing is written
 */
function createShelf({ maxBytes = SHELF_BYTES, dir = '' } = {}) {
  let kept = [];
  const files = (id) => Object.entries(EXT).map(([type, ext]) => ({ type, file: path.join(dir, `${id}.${ext}`) }));
  // One held and never answered (its conversation was closed, say) does not lie there for ever.
  if (dir) {
    try {
      // Only what the shelf wrote itself: anything else in that folder is not its to remove.
      fs.readdirSync(dir).filter((name) => SHELF_FILE.test(name)).map((name) => path.join(dir, name))
        .filter((file) => Date.now() - fs.statSync(file).mtimeMs > HELD_DAYS * 24 * 3600000).forEach((file) => fs.rmSync(file, { force: true }));
    } catch { /* no folder yet: nothing is held */ }
  }

  function put({ type, data }) {
    const entry = { id: crypto.randomBytes(9).toString('hex'), type, buffer: Buffer.from(data, 'base64') };
    const all = kept.concat(entry);
    const sizes = all.map((one) => one.buffer.length);
    // Drop from the front until what is left fits; the newest always stays.
    const from = all.findIndex((_, i) => i === all.length - 1 || sizes.slice(i).reduce((sum, n) => sum + n, 0) <= maxBytes);
    kept = all.slice(from);
    return entry.id;
  }

  function get(id) {
    const found = kept.find((entry) => entry.id === id);
    if (found) return { type: found.type, buffer: found.buffer };
    if (!dir || !SHELF_ID.test(String(id))) return null;
    const held = files(id).find((one) => fs.existsSync(one.file));
    try { return held ? { type: held.type, buffer: fs.readFileSync(held.file) } : null; } catch { return null; }
  }

  /** Writes a picture down: its sentence is on its way and not answered yet. */
  function hold(id) {
    const found = dir ? kept.find((entry) => entry.id === id) : null;
    if (!found) return;
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${id}.${EXT[found.type]}`), found.buffer); } catch { /* it is still on the shelf for now */ }
  }

  /** The sentence is answered: its picture is not held any longer. */
  function free(id) {
    if (!dir || !SHELF_ID.test(String(id))) return;
    // One that cannot be removed now (locked) is left for the sweep at the next start.
    files(id).forEach((one) => { try { fs.rmSync(one.file, { force: true }); } catch { /* swept later */ } });
  }

  /** A picture as it goes to claude, or null when it is gone. */
  const load = (id) => { const found = get(id); return found ? { type: found.type, data: found.buffer.toString('base64') } : null; };

  return { put, get, hold, free, load };
}

module.exports = { checkImages, createShelf, MAX_IMAGES, MAX_IMAGE_BYTES };
