/**
 * The documents the Html tool rendered, kept so a tile shows them again after a reload: one file each in
 * <data>/html, named by a long random id that says nothing about the conversation. Dropped with the tool
 * line they belong to, and the oldest beyond the cap.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ID = /^[0-9a-f]{48}$/;
const MAX_COUNT = 300;

/**
 * @param {{dir:string, ext?:string, maxCount?:number, now?:()=>number}} opts
 *   ext: the files' extension (the Look tool keeps its screenshots the same way, as `shot`)
 */
function createRenders({ dir, ext = 'html', maxCount = MAX_COUNT, now = Date.now }) {
  const tail = `.${ext}`;
  const fileOf = (id) => path.join(dir, `${id}${tail}`);
  let order = [];
  try {
    order = fs.readdirSync(dir).filter((name) => name.endsWith(tail) && ID.test(name.slice(0, -tail.length)))
      .map((name) => ({ id: name.slice(0, -tail.length), at: fs.statSync(path.join(dir, name)).mtimeMs })).sort((a, b) => a.at - b.at);
  } catch { order = []; }

  function drop(ids) {
    const gone = ids.filter((id) => ID.test(id));
    gone.forEach((id) => { try { fs.rmSync(fileOf(id), { force: true }); } catch { /* already gone */ } });
    order = order.filter((one) => !gone.includes(one.id));
  }

  /**
   * @param {string|Buffer|((id:string)=>string)} doc the document, or what makes it from its id
   * @returns {string} the new document's id
   */
  function put(doc) {
    const id = crypto.randomBytes(24).toString('hex');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(fileOf(id), typeof doc === 'function' ? doc(id) : doc);
    order = order.concat({ id, at: now() });
    if (order.length > maxCount) drop(order.slice(0, order.length - maxCount).map((one) => one.id));
    return id;
  }

  /** @returns {string|Buffer|null} the document (bytes with `binary`), for an id that is one of these and nothing else */
  function read(id, { binary = false } = {}) {
    if (!ID.test(String(id)) || !order.some((one) => one.id === id)) return null;
    try { return binary ? fs.readFileSync(fileOf(id)) : fs.readFileSync(fileOf(id), 'utf8'); } catch { return null; }
  }

  return { put, read, drop, has: (id) => order.some((one) => one.id === id) };
}

module.exports = { createRenders, RENDER_ID: ID, MAX_COUNT };
