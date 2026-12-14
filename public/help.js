/**
 * The quiet key line at the foot of the page, the key sheet and the note beside it: the parts of the
 * page that are about the page itself. (The theme and the wallpaper are public/look.js.)
 */
(function (root) {
  const { escapeHtml } = root.FlaudeMd;
  const { KEY_GROUPS, LIST_KEYS, hintsFor } = root.FlaudeKeys;

  const QUIET_MS = 12000;
  const table = (rows) => rows.map((row) => `<dt>${escapeHtml(row.keys)}</dt><dd>${escapeHtml(row.does)}</dd>`).join('');

  function create(doc) {
    const $ = (id) => doc.getElementById(id);
    const isOpen = () => !$('help').hidden;
    const close = () => { $('help').hidden = true; };
    const toggle = () => { $('help').hidden = !$('help').hidden; };

    const drawHints = (models) => { $('hints').innerHTML = hintsFor(models).map(([keys, does]) => `<span class="hint"><b>${escapeHtml(keys)}</b> ${escapeHtml(does)}</span>`).join(''); };
    drawHints([]);
    // By what one wants to do; Alt stands where Omarchy has Super. Last, how to have Flaude as a window of its own.
    const APP = { title: '自己的視窗', rows: [
      { keys: '網址列的「安裝」', does: '在 Chrome 或 Edge 把 Flaude 裝成 App：自己的視窗、工作列有圖示、沒有網址列，按鍵都先給 Flaude' },
      { keys: 'flaude open', does: '在終端機打這行，打開那個視窗（還沒裝的話，用 Chrome 或 Edge 開成 App 視窗）' },
    ] };
    $('help-body').innerHTML = KEY_GROUPS.concat({ title: '清單裡（Alt+U）', rows: LIST_KEYS }, APP)
      .map((group) => `<section><h3>${escapeHtml(group.title)}</h3><dl>${table(group.rows)}</dl></section>`).join('');
    $('help').addEventListener('mousedown', (event) => { if (event.target === $('help')) close(); });

    let fading = 0;
    /** The one line at the foot's end. quiet: news, not trouble; it goes by itself. */
    function setNotice(message, quiet) {
      clearTimeout(fading);
      $('note').textContent = message;
      $('note').classList.toggle('quiet', Boolean(quiet));
      if (quiet && message) fading = setTimeout(() => { if ($('note').textContent === message) $('note').textContent = ''; }, QUIET_MS);
    }

    return { toggle, close, isOpen, setNotice, setModels: drawHints };
  }

  root.FlaudeHelp = { create };
})(self);
