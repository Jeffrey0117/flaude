/**
 * A stamp for the page as it is served right now: the names, sizes and change times of the files under
 * public/. A tab remembers the stamp it was loaded with; when the server's stamp is no longer that one
 * (a merge changed the files, or a newer Flaude was started), the tab loads itself again.
 * Only looks at the files' entries, never reads them.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** Every file under `dir` as "relative/path size mtime", in a fixed order. */
function entries(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return entries(full, `${prefix}${entry.name}/`);
      const stat = fs.statSync(full);
      return [`${prefix}${entry.name} ${stat.size} ${Math.round(stat.mtimeMs)}`];
    });
}

/** @returns {string} twelve hex digits, or '' when the folder cannot be read */
function pageStamp(publicDir) {
  try {
    return crypto.createHash('sha1').update(entries(publicDir).join('\n')).digest('hex').slice(0, 12);
  } catch {
    return '';
  }
}

module.exports = { pageStamp };
