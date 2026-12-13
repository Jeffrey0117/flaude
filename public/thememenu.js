/**
 * The theme menu (Alt+T), after Omarchy's: a short list in the middle of the screen. Up and down pass
 * over the themes and the whole page changes as they go; left and right step through the wallpapers of
 * the theme shown; typing narrows the list. Enter keeps what is shown, Esc puts back what was there.
 * Under the themes: copy the one shown into the data folder to change it, and add a picture of one's own
 * as its wallpaper.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeThemeMenu = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  const need = (name, file) => (typeof require === 'function' ? require(file) : root[name]);
  const { filterThemes, wallsOf, swatchOf } = need('FlaudePalette', './palette.js');
  const HINTS = [['↑↓', '看'], ['←→', '桌布'], ['Enter', '就用這個'], ['打字', '找'], ['Esc', '還原']];

  /** The rows of the menu: the themes that match, and under them (when nothing is typed) what can be done. */
  function rowsOf(themes, query) {
    const found = filterThemes(themes, query).map((theme) => ({ kind: 'theme', theme }));
    return String(query || '').trim() ? found : found.concat({ kind: 'copy' }, { kind: 'wall' });
  }

  /** @returns {number} the row `dir` away from `at`, going round */
  const moved = (rows, at, dir) => (rows.length ? (at + dir + rows.length) % rows.length : 0);

  /** @param {{look:object, escapeHtml:Function, post:Function, onClose:(kept:boolean)=>void}} deps */
  function create(doc, { look, escapeHtml, post, onClose }) {
    const $ = (id) => doc.getElementById(id);
    const find = $('look-find');
    let rows = [];
    let at = 0;
    let said = '';

    const isOpen = () => !$('look').hidden;
    const themeRow = (theme) => `<span class="tk">${theme.name === look.kept() ? '✓' : ''}</span><span class="rn">${escapeHtml(theme.name)}</span>`
      + `<span class="md">${theme.own ? '自己的 · ' : ''}${theme.dark ? '暗' : '亮'}</span>`
      + `<span class="sw">${swatchOf(theme).map((colour) => `<i data-c="${escapeHtml(colour)}"></i>`).join('')}</span>`;
    const doRow = (row) => (row.kind === 'copy' ? `<span class="tk">+</span><span class="rn">複製「${escapeHtml(look.shown())}」成自己的配色來改</span>`
      : `<span class="tk">+</span><span class="rn">放一張自己的圖當「${escapeHtml(look.shown())}」的桌布</span>`);

    function note() {
      const theme = look.themes().find((one) => one.name === look.shown());
      const walls = wallsOf(theme);
      const where = walls.length > 1 ? `桌布 ${walls.indexOf(look.wallOf(look.shown())) + 1}/${walls.length}` : '';
      const skipped = look.skipped();
      const left = skipped.length ? `跳過 ${skipped.length} 個資料夾：${skipped.slice(0, 3).map((one) => `${one.name}（${one.why}）`).join('、')}` : '';
      $('look-note').textContent = [said, where, left].filter(Boolean).join('　');
      $('look-note').hidden = !$('look-note').textContent;
    }

    function draw() {
      rows = rowsOf(look.themes(), find.value);
      at = Math.min(at, Math.max(0, rows.length - 1));
      $('look-rows').innerHTML = rows.length
        ? rows.map((row, n) => `<div class="lk${n === at ? ' on' : ''}${row.kind === 'theme' ? '' : ' do'}" role="option" data-n="${n}">${row.kind === 'theme' ? themeRow(row.theme) : doRow(row)}</div>`).join('')
        : '<div class="none">沒有這個名字的配色。</div>';
      // The page allows no style written into its markup: each swatch is given its colour here.
      $('look-rows').querySelectorAll('.sw i').forEach((el) => { el.style.background = el.dataset.c; });
      const on = $('look-rows').querySelector('.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
      note();
    }

    /** The row the cursor is on is shown at once when it is a theme. */
    function go(to) {
      at = to;
      if (rows[at] && rows[at].kind === 'theme') look.preview({ theme: rows[at].theme.name });
      draw();
    }

    /** Where the theme shown is in the whole list. */
    const place = (name = look.shown()) => Math.max(0, rowsOf(look.themes(), '').findIndex((row) => row.kind === 'theme' && row.theme.name === name));

    function close(kept) {
      if (!isOpen()) return;
      $('look').hidden = true;
      if (kept) look.keep();
      else look.revert();
      onClose(kept);
    }

    function open() {
      $('look').hidden = false;
      find.value = '';
      said = '';
      at = place();
      draw();
      find.focus();
      // A folder added since the page loaded shows now.
      look.refresh().then(() => { if (isOpen() && !find.value) { at = place(); draw(); } }, () => undefined);
    }

    async function copy() {
      try {
        const made = await post('/api/theme/copy', { name: look.shown() });
        await look.refresh();
        // Esc may have been pressed meanwhile: what it put back stays.
        if (!isOpen()) return;
        said = `已複製到 ${made.dir}。改裡面的 colors.toml，再開這張選單就看得到。`;
        rows = rowsOf(look.themes(), find.value);
        go(place(made.name));
      } catch (err) { if (isOpen()) { said = err.message; draw(); } }
    }

    function choose() {
      const row = rows[at];
      if (!row) return;
      if (row.kind === 'theme') close(true);
      else if (row.kind === 'copy') copy();
      else $('look-file').click();
    }

    function stepWall(dir) {
      const theme = look.themes().find((one) => one.name === look.shown());
      const walls = wallsOf(theme);
      if (walls.length < 2) { said = '這個配色只有它自己畫的桌布。最下面那一列可以放一張自己的圖。'; draw(); return; }
      look.preview({ wall: walls[moved(walls, walls.indexOf(look.wallOf(theme.name)), dir)] });
      draw();
    }

    /** @returns {boolean} whether the key was the menu's: while it is up, every key but typing is */
    function onKey(event) {
      if (!isOpen()) return false;
      if (event.altKey && event.code === 'KeyT') { close(false); return true; }
      if (event.key === 'Escape') { if (find.value) { find.value = ''; at = place(); draw(); } else close(false); return true; }
      if (event.key === 'Enter' && !event.isComposing) { choose(); return true; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { go(moved(rows, at, event.key === 'ArrowDown' ? 1 : -1)); return true; }
      if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !find.value) { stepWall(event.key === 'ArrowRight' ? 1 : -1); return true; }
      return event.altKey;
    }

    find.addEventListener('input', () => { rows = rowsOf(look.themes(), find.value); go(0); });
    $('look-rows').addEventListener('click', (event) => {
      const el = event.target.closest('.lk');
      if (!el) return;
      go(Number(el.dataset.n));
      choose();
    });
    $('look-file').addEventListener('change', async () => {
      const [file] = $('look-file').files;
      $('look-file').value = '';
      if (!file) return;
      said = (await look.addWall(file)) ? '放上去了，已經換成這張。←→ 可以換回別張。' : '這張圖放不上去：只收 10 MB 以內的 png、jpg、gif、webp。';
      if (isOpen()) { draw(); find.focus(); }
    });
    $('look').addEventListener('mousedown', (event) => { if (event.target === $('look')) close(false); });
    $('look-keys').innerHTML = HINTS.map(([keys, does]) => `<span><b>${escapeHtml(keys)}</b> ${escapeHtml(does)}</span>`).join('');

    return { isOpen, onKey, toggle: () => (isOpen() ? close(false) : open()), close: () => close(false) };
  }

  return { rowsOf, moved, create };
});
