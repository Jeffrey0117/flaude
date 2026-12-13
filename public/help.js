/**
 * The quiet key line at the foot of the page, the key sheet, and the palette: the parts of the page
 * that are about the page itself.
 */
(function (root) {
  const { escapeHtml } = root.FlaudeMd;
  const { KEY_GROUPS, LIST_KEYS, HINTS } = root.FlaudeKeys;
  const { pick, next } = root.FlaudePalette;
  const THEME_KEY = 'flaude.theme';

  const table = (rows) => rows.map((row) => `<dt>${escapeHtml(row.keys)}</dt><dd>${escapeHtml(row.does)}</dd>`).join('');

  function create(doc) {
    const $ = (id) => doc.getElementById(id);
    const prefersDark = () => root.matchMedia('(prefers-color-scheme: dark)').matches;
    let saved = '';
    try { saved = localStorage.getItem(THEME_KEY) || ''; } catch { /* no storage: follow the OS every time */ }
    let theme = pick(saved, prefersDark());

    function paint() {
      doc.documentElement.dataset.theme = theme;
      $('theme').textContent = theme;
    }

    /** Alt+T: the next palette, remembered. Until one is chosen the page follows the OS. */
    function cycle(back) {
      theme = next(theme, back);
      saved = theme;
      try { localStorage.setItem(THEME_KEY, theme); } catch { /* shown now, not remembered */ }
      paint();
    }

    const isOpen = () => !$('help').hidden;
    const close = () => { $('help').hidden = true; };
    const toggle = () => { $('help').hidden = !$('help').hidden; };

    $('hints').innerHTML = HINTS.map(([keys, does]) => `<span class="hint"><b>${escapeHtml(keys)}</b> ${escapeHtml(does)}</span>`).join('');
    // By what one wants to do; Alt stands where Omarchy has Super.
    $('help-body').innerHTML = KEY_GROUPS.concat({ title: '清單裡（Alt+U）', rows: LIST_KEYS })
      .map((group) => `<section><h3>${escapeHtml(group.title)}</h3><dl>${table(group.rows)}</dl></section>`).join('');
    $('help').addEventListener('mousedown', (event) => { if (event.target === $('help')) close(); });
    root.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!saved) { theme = pick('', prefersDark()); paint(); } });
    // A palette chosen in another Flaude tab (or on the page this one is shown in) is followed here.
    root.addEventListener('storage', (event) => {
      if (event.key !== THEME_KEY || !event.newValue || pick(event.newValue, true) !== event.newValue) return;
      theme = event.newValue;
      saved = theme;
      paint();
    });
    paint();

    return { cycle, toggle, close, isOpen, setNotice: (message) => { $('note').textContent = message; } };
  }

  root.FlaudeHelp = { create };
})(self);
