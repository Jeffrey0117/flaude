/**
 * The page as this server serves it: its files are read once, when the server starts, and kept. A merge
 * that changes them on disk under a running server changes nothing a tab sees: an old server never
 * hands out a newer front end. The stamp is of what the files hold, so a tab loads itself again only
 * after a restart that really brought another page.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * @param {string} publicDir  @param {string[]} files paths under it
 * @returns {{stamp:string, file:(name:string)=>Buffer|null}} stamp: twelve hex digits
 */
function loadPage(publicDir, files) {
  const names = Array.from(new Set(files)).sort();
  const held = Object.fromEntries(names.map((name) => {
    try { return [name, fs.readFileSync(path.join(publicDir, name))]; } catch { return [name, null]; }
  }));
  const hash = crypto.createHash('sha1');
  names.forEach((name) => { hash.update(`${name}\n`); hash.update(held[name] || ''); hash.update('\n'); });
  return { stamp: hash.digest('hex').slice(0, 12), file: (name) => held[name] || null };
}

module.exports = { loadPage };
