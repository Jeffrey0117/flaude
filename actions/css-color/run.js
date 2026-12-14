/**
 * Changes one colour in the project's stylesheets. Blanks: from, color.
 * `from` is either the name of a CSS custom property (its definition gets the new value, wherever it is
 * defined) or the colour as it is written now (#b45309, rgb(...)): then every place that colour stands.
 */
module.exports = async ({ params, tools }) => {
  const built = /(^|\/)(dist|build|out|vendor|coverage|\.next|\.cache)\//;
  const sheets = tools.list().filter((file) => /\.(css|scss|less|html|htm|vue|svelte)$/i.test(file) && !/\.min\.css$/i.test(file) && !built.test(file));
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const from = params.from.trim();

  /** #abc and #aabbcc are one colour: both spellings of the one asked for. */
  function spellings(hex) {
    const digits = hex.slice(1).toLowerCase();
    const long = digits.length === 3 || digits.length === 4 ? digits.split('').map((one) => one + one).join('') : digits;
    const short = /^(?:(.)\1)+$/.test(long) ? long.replace(/(.)\1/g, '$1') : null;
    return [long].concat(short ? [short] : []);
  }

  function matcher() {
    if (/^#[0-9a-fA-F]{3,8}$/.test(from)) {
      const pattern = new RegExp(`#(?:${spellings(from).join('|')})(?![0-9a-fA-F])`, 'gi');
      return { pattern, put: () => params.color, what: from };
    }
    if (/^[a-zA-Z]+\(.*\)$/.test(from)) {
      const loose = escape(from).replace(/\s+/g, '\\s*').replace(/,/g, '\\s*,\\s*');
      return { pattern: new RegExp(loose, 'gi'), put: () => params.color, what: from };
    }
    const name = from.startsWith('--') ? from : `--${from}`;
    if (!/^--[A-Za-z0-9_-]+$/.test(name)) throw new Error(`${from} is neither the name of a CSS variable nor a colour written as #hex or rgb()/hsl()`);
    // The definition only (`--accent: value`), never a use (`var(--accent)`); the space before `;` or `}` stays.
    const pattern = new RegExp(`(^|[{;\\s])(${name}\\s*:\\s*)([^;}]*?)(\\s*)(?=[;}])`, 'g');
    return { pattern, put: (all, lead, key, old, tail) => `${lead}${key}${params.color}${tail}`, what: name, variable: true };
  }

  const how = matcher();
  let places = 0;
  let files = 0;
  sheets.forEach((file) => {
    let count = 0;
    try { count = tools.replace(file, how.pattern, how.put); } catch { count = 0; }
    places += count;
    files += count > 0 ? 1 : 0;
  });
  if (places === 0) throw new Error(how.variable ? `no stylesheet here defines ${how.what}` : `no stylesheet here has the colour ${how.what}`);
  return { note: `${how.what} → ${params.color}：${places} 處，${files} 個檔` };
};
