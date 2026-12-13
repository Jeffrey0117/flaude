/**
 * The wordmark as a picture, for places that show pictures but not Flaude's page (a README):
 * the same pixels as public/mark.js, one rectangle to a run, on nothing, in a palette's own sweep.
 *
 *   node dev/wordmark.js   → assets/wordmark-dark.svg (tokyo-night), assets/wordmark-light.svg (catppuccin-latte)
 */
const fs = require('fs');
const path = require('path');
const { MARK } = require('../public/mark.js');

const ROOT = path.join(__dirname, '..');
const OUT = { dark: 'tokyo-night', light: 'catppuccin-latte' };
const UPPER = { '█': true, '▀': true };
const LOWER = { '█': true, '▄': true };
const DEPTH = 0.5;

/** The mark as rows of pixels: every character row is two pixel rows. */
function pixels(rows) {
  return rows.flatMap((row) => [Array.from(row).map((ch) => Boolean(UPPER[ch])), Array.from(row).map((ch) => Boolean(LOWER[ch]))]);
}

/** One rectangle for every run of lit pixels in a row. */
function runs(grid) {
  return grid.flatMap((row, y) => {
    const starts = row.map((on, x) => (on && !row[x - 1] ? x : -1)).filter((x) => x !== -1);
    return starts.map((x) => ({ x, y, w: row.slice(x).findIndex((on) => !on) === -1 ? row.length - x : row.slice(x).findIndex((on) => !on) }));
  });
}

/** A theme's colours, read from its colors.toml. */
function coloursOf(theme) {
  const toml = fs.readFileSync(path.join(ROOT, 'themes', theme, 'colors.toml'), 'utf8');
  const one = (name) => { const found = new RegExp(`^${name}\\s*=\\s*"(#[0-9a-fA-F]{6})"`, 'm').exec(toml); if (!found) throw new Error(`${theme} has no ${name}`); return found[1]; };
  return { accent: one('accent'), ask: one('ask'), yellow: one('yellow') };
}

/**
 * @param {{accent:string, ask:string, yellow:string}} colours
 * @returns {string} the SVG document
 */
function svg(colours) {
  const grid = pixels(MARK);
  const width = grid[0].length + DEPTH;
  const height = grid.length + DEPTH;
  const rects = runs(grid).map((run) => `<rect x="${run.x}" y="${run.y}" width="${run.w}" height="1.02"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * 10}" height="${height * 10}" role="img" aria-label="Flaude">
<defs><linearGradient id="sweep" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${grid[0].length}" y2="${grid.length}"><stop offset="0" stop-color="${colours.accent}"/><stop offset="0.55" stop-color="${colours.ask}"/><stop offset="1" stop-color="${colours.yellow}"/></linearGradient>
<g id="letters">${rects}</g></defs>
<use href="#letters" x="${DEPTH}" y="${DEPTH}" fill="${colours.accent}" opacity="0.3"/>
<use href="#letters" fill="url(#sweep)"/>
</svg>
`;
}

/** The pictures the repository keeps: name and content. */
function files() {
  return Object.entries(OUT).map(([tone, theme]) => ({ name: `wordmark-${tone}.svg`, content: svg(coloursOf(theme)) }));
}

if (require.main === module) {
  files().forEach((file) => fs.writeFileSync(path.join(ROOT, 'assets', file.name), file.content));
  process.stdout.write(`${files().map((file) => file.name).join(', ')}\n`);
}

module.exports = { svg, files, pixels, runs };
