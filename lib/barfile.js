/**
 * The bar's own file in the data folder: `bar.json` says which items stand at the left, in the middle and
 * at the right; `bar/<name>.js` is an item a person made. Both are read when asked for, so a change shows
 * on the next load of the page. With neither there, the bar is the one Flaude comes with. docs/themes.md.
 */
const fs = require('fs');
const path = require('path');
const { PRESET, ITEM, normalise } = require('../public/bar.js');

/** @param {{dataDir:string}} opts */
function createBarFile({ dataDir }) {
  const file = path.join(dataDir, 'bar.json');
  const scriptDir = path.join(dataDir, 'bar');

  function scripts() {
    try {
      return fs.readdirSync(scriptDir).filter((name) => name.endsWith('.js') && ITEM.test(name.slice(0, -3))).map((name) => name.slice(0, -3)).sort();
    } catch { return []; }
  }

  /** @returns {{left:string[], center:string[], right:string[], scripts:string[], note:string}} */
  function read() {
    let text = null;
    try { text = fs.readFileSync(file, 'utf8'); } catch { return { ...PRESET, scripts: scripts(), note: '' }; }
    try {
      return { ...normalise(JSON.parse(text)), scripts: scripts(), note: '' };
    } catch { return { ...PRESET, scripts: scripts(), note: 'bar.json 讀不懂，先用原本的排法' }; }
  }

  /** @returns {string} the file of a person's item, or '' when there is none by that name */
  function scriptFile(name) {
    return typeof name === 'string' && ITEM.test(name) && scripts().includes(name) ? path.join(scriptDir, `${name}.js`) : '';
  }

  return { read, scriptFile };
}

module.exports = { createBarFile };
