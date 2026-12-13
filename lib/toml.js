/**
 * The little of TOML a theme's colors.toml uses: `key = value` lines, where a value is a quoted string,
 * a number or true/false. Comments and blank lines are skipped; so is anything else (tables, arrays).
 */
const LINE = /^([A-Za-z0-9_-]+)\s*=\s*(.*)$/;

function valueOf(raw) {
  const quoted = /^"([^"]*)"|^'([^']*)'/.exec(raw);
  if (quoted) return quoted[1] === undefined ? quoted[2] : quoted[1];
  const bare = raw.replace(/\s+#.*$/, '').trim();
  if (bare === 'true' || bare === 'false') return bare === 'true';
  return /^-?\d+(\.\d+)?$/.test(bare) ? Number(bare) : undefined;
}

/** @param {string} text  @returns {Record<string, string|number|boolean>} */
function parseFlat(text) {
  return String(text).split(/\r?\n/).reduce((all, line) => {
    const found = LINE.exec(line.trim());
    if (!found) return all;
    const value = valueOf(found[2].trim());
    return value === undefined ? all : { ...all, [found[1]]: value };
  }, {});
}

module.exports = { parseFlat };
