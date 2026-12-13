/**
 * What was typed into each line (a tile's, the list's, the day sheet's), kept in the data folder so the
 * up arrow brings it back in any tab and after any restart: <data>/typed.json. The page writes an entry
 * at Enter, before the sentence goes anywhere (public/recall.js has the rules both sides share).
 */
const fs = require('fs');
const path = require('path');
const Recall = require('../public/recall.js');

/**
 * @param {string} dataDir
 * @returns {{all:()=>object, add:(line:string, text:string)=>boolean, handle:(method:string, pathname:string, body:object)=>null|{status:number, json:object}}}
 */
function createTyped(dataDir) {
  const file = path.join(dataDir, 'typed.json');
  let held;
  try { held = Recall.clean(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { held = Recall.clean({}); }

  function add(line, text) {
    if (!Recall.LINES.includes(line)) return false;
    const next = Recall.add(held[line], text);
    if (next === held[line]) return true;
    held = { ...held, [line]: next };
    // Remembering is a convenience: a folder that cannot be written never stops a sentence.
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(held)); } catch { /* kept for this run only */ }
    return true;
  }

  /** The two routes, checked here at the boundary; null when the request is not about this. */
  function handle(method, pathname, body) {
    if (pathname !== '/api/typed') return null;
    if (method === 'GET') return { status: 200, json: held };
    const fine = Recall.LINES.includes(body.line) && typeof body.text === 'string' && body.text.trim() && body.text.length <= Recall.TEXT_MAX;
    if (!fine) return { status: 400, json: { error: '這一行記不下來' } };
    add(body.line, body.text);
    return { status: 200, json: { ok: true } };
  }

  return { all: () => held, add, handle };
}

module.exports = { createTyped };
