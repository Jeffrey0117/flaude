/**
 * Themes. A theme is a folder, as in Omarchy: `colors.toml` (the palette, light or dark, and optionally
 * which wallpaper the page draws and which typeface goes with it) and `backgrounds/` (pictures). The ones
 * Flaude comes with are in the repo's themes/; a person's own are in the data folder's themes/, and are
 * read each time the list is asked for, so a new folder shows without a restart. Pictures a person adds
 * to any theme are kept in the data folder's backgrounds/<theme>/. The format is docs/themes.md.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { parseFlat } = require('./toml');

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const WALL_FILE = /^[A-Za-z0-9][\w.-]{0,79}\.(png|jpe?g|gif|webp)$/i;
const WORD = /^[a-z][a-z0-9-]{0,23}$/;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const FIRST = 'tokyo-night';
const MAX_WALLS = 40;
const REQUIRED = ['background', 'foreground', 'accent'];
const COLOURS = REQUIRED.concat('red', 'yellow', 'green', 'magenta', 'muted', 'dark_background', 'lighter_background', 'dark_foreground',
  'bright_foreground', 'desk', 'soft', 'line', 'faint', 'mid', 'dim', 'ask');
const VARS = ['desk', 'bg', 'soft', 'line', 'faint', 'fg', 'mid', 'dim', 'accent', 'ask', 'red', 'yellow', 'green', 'ts', 'tl'];

/** `#rgb` or `#rrggbb`, as `#rrggbb` in small letters; anything else is not a colour here. */
function hexOf(value) {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  return /^#[0-9a-f]{3}$/.test(text) ? `#${text.slice(1).split('').map((c) => c + c).join('')}` : '';
}

const channels = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
/** @param {number} t how much of `b`: 0 is all `a`, 1 is all `b` */
const mix = (a, b, t) => `#${channels(a).map((from, i) => Math.round(from + (channels(b)[i] - from) * t).toString(16).padStart(2, '0')).join('')}`;
const lightness = (hex) => { const [r, g, b] = channels(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
const percent = (value, fallback) => `${Number.isFinite(value) && value >= 0 && value <= 100 ? Math.round(value) : fallback}%`;
const wordOf = (value) => (typeof value === 'string' && WORD.test(value) ? value : '');

/** What a palette leaves out is worked out from what it has, so a theme with only Omarchy's names is whole. */
function fill(c, dark) {
  const bg = c.background;
  const fg = c.bright_foreground || c.foreground;
  return {
    desk: c.desk || c.dark_background || (dark ? mix(bg, '#000000', 0.28) : mix(bg, fg, 0.07)),
    bg,
    soft: c.soft || c.lighter_background || mix(bg, fg, 0.07),
    line: c.line || mix(bg, fg, 0.16),
    faint: c.faint || c.muted || mix(fg, bg, 0.68),
    fg,
    mid: c.mid || (c.bright_foreground ? c.foreground : mix(fg, bg, 0.14)),
    dim: c.dim || c.dark_foreground || mix(fg, bg, 0.42),
    accent: c.accent,
    ask: c.ask || c.magenta || c.accent,
    red: c.red || (dark ? '#e67e80' : '#c0392b'),
    yellow: c.yellow || (dark ? '#dbbc7f' : '#b07d0a'),
    green: c.green || (dark ? '#a7c080' : '#4f8a10'),
  };
}

/**
 * @param {object} raw a colors.toml, read
 * @returns {{ok:true, value:{dark:boolean, vars:object, wallpaper:string, font:string}}|{ok:false, error:string}}
 */
function paletteOf(raw) {
  const missing = REQUIRED.find((key) => raw[key] === undefined);
  if (missing) return { ok: false, error: `colors.toml 少了 ${missing}` };
  const given = COLOURS.filter((key) => raw[key] !== undefined);
  const wrong = given.find((key) => !hexOf(raw[key]));
  if (wrong) return { ok: false, error: `${wrong} 不是 #rrggbb 這種顏色` };
  const colours = Object.fromEntries(given.map((key) => [key, hexOf(raw[key])]));
  const dark = raw.mode === 'dark' || (raw.mode !== 'light' && lightness(colours.background) < 0.5);
  const vars = { ...fill(colours, dark), ts: percent(raw.tile_saturation, dark ? 60 : 55), tl: percent(raw.tile_lightness, dark ? 70 : 42) };
  return { ok: true, value: { dark, vars, wallpaper: wordOf(raw.wallpaper), font: wordOf(raw.font) } };
}

function block(theme, first) {
  const lines = VARS.map((key) => `--${key}: ${theme.vars[key]};`).join(' ');
  return `${theme.name === first ? ':root, ' : ''}[data-theme="${theme.name}"] { color-scheme: ${theme.dark ? 'dark' : 'light'}; ${lines} }`;
}

/** Every theme as a stylesheet, so the page has its colours before any script has run. */
function cssOf(themes, first) {
  return themes.length ? `/* Made from the theme folders (lib/themes.js). */\n${themes.map((theme) => block(theme, first)).join('\n')}\n` : '';
}

const isDir = (dir) => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } };
const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };
const namesIn = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };
const picturesIn = (dir) => namesIn(dir).filter((file) => WALL_FILE.test(file) && isFile(path.join(dir, file)));
// Dark ones first, each by name, the default leading: the order of the menu and of Alt+Shift+T.
const rank = (theme) => `${theme.name === FIRST ? 0 : 1}${theme.dark ? 0 : 1}${theme.name}`;

/** One folder, read: a theme, or why it is not one. */
function readTheme(dir, name, own) {
  if (!NAME.test(name)) return { skip: { name, why: '資料夾的名字只能用小寫英文、數字和 -' } };
  let text = '';
  try { text = fs.readFileSync(path.join(dir, 'colors.toml'), 'utf8'); } catch { return { skip: { name, why: '裡面沒有 colors.toml' } }; }
  const made = paletteOf(parseFlat(text));
  return made.ok ? { theme: { name, own, dir, ...made.value } } : { skip: { name, why: made.error } };
}

/** @param {{builtinDir:string, dataDir:string}} opts */
function createThemes({ builtinDir, dataDir }) {
  const ownDir = path.join(dataDir, 'themes');
  const wallDir = (name) => path.join(dataDir, 'backgrounds', name);
  const foldersIn = (dir) => namesIn(dir).filter((name) => isDir(path.join(dir, name)));

  /** Every theme with its folder, the person's own in place of a built-in of the same name. */
  function read() {
    const built = foldersIn(builtinDir).map((name) => readTheme(path.join(builtinDir, name), name, false));
    const own = foldersIn(ownDir).map((name) => readTheme(path.join(ownDir, name), name, true));
    const mine = own.filter((one) => one.theme).map((one) => one.theme);
    const kept = built.filter((one) => one.theme && !mine.some((theme) => theme.name === one.theme.name)).map((one) => one.theme);
    const themes = kept.concat(mine).sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
    return { themes, skipped: built.concat(own).filter((one) => one.skip).map((one) => one.skip) };
  }

  const wallsOf = (theme) => [...new Set(picturesIn(wallDir(theme.name)).concat(picturesIn(path.join(theme.dir, 'backgrounds'))))].sort();
  const find = (name) => (typeof name === 'string' && NAME.test(name) ? read().themes.find((theme) => theme.name === name) : undefined);

  /** @returns {{themes:object[], skipped:Array<{name:string, why:string}>}} what the page is told */
  function list() {
    const { themes, skipped } = read();
    const shown = (theme) => { const { dir, ...rest } = theme; return { ...rest, walls: wallsOf(theme) }; };
    return { themes: themes.map(shown), skipped };
  }

  /** @returns {null|{file:string, type:string}} a wallpaper of a theme, from the person's pictures first */
  function wallFile(name, file) {
    const theme = find(name);
    if (!theme || typeof file !== 'string' || !WALL_FILE.test(file)) return null;
    const found = [wallDir(name), path.join(theme.dir, 'backgrounds')].map((dir) => path.join(dir, file)).find(isFile);
    return found ? { file: found, type: TYPES[path.extname(file).slice(1).toLowerCase()] } : null;
  }

  /** @param {{type:string, data:string}} image already checked at the boundary  @returns the file's name */
  function addWall(name, image) {
    if (!find(name) || !EXT[image.type]) return { ok: false, error: '沒有這個配色' };
    const dir = wallDir(name);
    if (picturesIn(dir).length >= MAX_WALLS) return { ok: false, error: '這個配色的桌布已經很多了，先到資料夾裡刪掉幾張' };
    const file = `own-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}.${EXT[image.type]}`;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, file), Buffer.from(image.data, 'base64'));
    return { ok: true, value: file };
  }

  /** A theme copied into the data folder under a new name, there to be changed. */
  function copy(name) {
    const from = find(name);
    if (!from) return { ok: false, error: '沒有這個配色' };
    const base = `${name.slice(0, 30)}-mine`;
    // Compared without capitals: on Windows and macOS `Nord-Mine` and `nord-mine` are one folder.
    const taken = namesIn(ownDir).map((one) => one.toLowerCase());
    const fresh = [base].concat([2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${base}-${n}`)).find((one) => !taken.includes(one));
    if (!fresh) return { ok: false, error: '已經複製很多份了，先改其中一份' };
    const dir = path.join(ownDir, fresh);
    fs.mkdirSync(path.join(dir, 'backgrounds'), { recursive: true });
    fs.copyFileSync(path.join(from.dir, 'colors.toml'), path.join(dir, 'colors.toml'));
    picturesIn(path.join(from.dir, 'backgrounds')).forEach((file) => fs.copyFileSync(path.join(from.dir, 'backgrounds', file), path.join(dir, 'backgrounds', file)));
    return { ok: true, value: { name: fresh, dir } };
  }

  return { list, css: () => cssOf(read().themes, FIRST), wallFile, addWall, copy };
}

module.exports = { paletteOf, cssOf, createThemes, hexOf, mix, NAME };
