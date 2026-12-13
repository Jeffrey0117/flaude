/**
 * The site's only script: the palette (the OS's light or dark to begin with, Alt+T to step through, as in
 * Flaude itself; the Flaude in the frame hears of a change through storage, and this page hears of its), and the copy button. The words of the
 * page do not need it.
 */
(function () {
  const { pick, next, PALETTES } = self.FlaudePalette;
  const KEY = 'flaude.theme';
  const names = PALETTES.map((palette) => palette.name);
  const read = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  const prefersDark = () => self.matchMedia('(prefers-color-scheme: dark)').matches;
  const button = document.getElementById('palette');
  const label = button.textContent;
  let theme = pick(read(), prefersDark());

  function paint() {
    document.documentElement.dataset.theme = theme;
    button.textContent = `${theme} · ${label}`;
    document.querySelectorAll('.swatch').forEach((swatch) => swatch.classList.toggle('on', swatch.dataset.palette === theme));
  }

  function choose(name) {
    if (!names.includes(name)) return;
    theme = name;
    try { localStorage.setItem(KEY, theme); } catch { /* shown now, not remembered */ }
    paint();
  }

  button.addEventListener('click', () => choose(next(theme, false)));
  document.addEventListener('keydown', (event) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyT') { event.preventDefault(); choose(next(theme, event.shiftKey)); }
  });
  document.addEventListener('click', (event) => {
    const swatch = event.target.closest('.swatch');
    if (swatch) choose(swatch.dataset.palette);
    const copy = event.target.closest('.copy');
    if (copy && navigator.clipboard) {
      // The button's own word is kept the first time, so a second click while it says "copied" does not keep that.
      if (!copy.dataset.words) copy.dataset.words = copy.textContent;
      navigator.clipboard.writeText(copy.dataset.copy).then(() => {
        copy.textContent = copy.dataset.done;
        setTimeout(() => { copy.textContent = copy.dataset.words; }, 1600);
      }, () => { /* the command is on the page to be selected by hand */ });
    }
  });
  // A palette changed inside the frame (Alt+T there) is followed out here.
  self.addEventListener('storage', (event) => { if (event.key === KEY && names.includes(event.newValue)) { theme = event.newValue; paint(); } });
  self.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!read()) { theme = pick('', prefersDark()); paint(); } });
  paint();
})();
