/**
 * How the page looks: which theme is on, and which of its wallpapers. What is shown can run ahead of what
 * is kept (the theme menu shows each theme as it is passed over); keeping writes it to this browser,
 * reverting puts back what was kept. The wallpaper is behind everything: the theme's own drawing on a
 * canvas (public/wall.js), or one of its pictures laid over that.
 */
(function (root) {
  const { PALETTES, pick, startWith, next, wallsOf, stepWall } = root.FlaudePalette;
  const { styleFor, paint } = root.FlaudeWall;
  const THEME_KEY = 'flaude.theme';
  const WALLS_KEY = 'flaude.walls';
  const VARS = ['desk', 'bg', 'soft', 'line', 'faint', 'fg', 'mid', 'dim', 'accent', 'ask', 'red', 'yellow', 'green', 'ts', 'tl'];
  const MAX_PICTURE = 10 * 1024 * 1024;
  const KINDS = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

  const stored = (key) => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
  const store = (key, value) => { try { localStorage.setItem(key, value); } catch { /* shown now, not remembered */ } };
  function readWalls() {
    try {
      const kept = JSON.parse(stored(WALLS_KEY) || '{}');
      return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {};
    } catch { return {}; }
  }

  /** A picture as the base64 the server takes. */
  const base64Of = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error('讀不到這張圖'));
    reader.readAsDataURL(file);
  });

  /** @param {{get:Function, post:Function, onNotice:(message:string)=>void, type:{peekFace:Function, keepFace:Function}}} deps */
  function create(doc, { get, post, onNotice, type }) {
    const $ = (id) => doc.getElementById(id);
    const html = doc.documentElement;
    const prefersDark = () => root.matchMedia('(prefers-color-scheme: dark)').matches;
    // Until the server has said which themes there are, the ones Flaude comes with.
    let themes = PALETTES.map((palette) => ({ ...palette, walls: [] }));
    let loaded = false;
    let skipped = [];
    let kept = { theme: stored(THEME_KEY), walls: readWalls() };
    const names = () => themes.map((theme) => theme.name);
    // The remembered theme may be one of the person's own, which the page learns of only when the list comes:
    // until then it is taken at its word (the stylesheet has its colours already).
    const settle = (saved) => (loaded ? pick(saved, prefersDark(), names()) : startWith(saved, prefersDark()));
    let shown = { theme: settle(kept.theme), walls: kept.walls };
    const themeOf = (name) => themes.find((theme) => theme.name === name) || (loaded ? themes[0] : { name, walls: [] });
    const wallOf = (name) => { const wall = shown.walls[name] || ''; return wallsOf(themeOf(name)).includes(wall) ? wall : ''; };

    function drawWall() {
      const theme = themeOf(shown.theme);
      const canvas = $('wall');
      const seen = getComputedStyle(html);
      const vars = Object.fromEntries(VARS.map((key) => [key, seen.getPropertyValue(`--${key}`).trim()]));
      const scale = Math.min(2, root.devicePixelRatio || 1);
      canvas.width = Math.round(root.innerWidth * scale);
      canvas.height = Math.round(root.innerHeight * scale);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      paint(ctx, styleFor(theme), vars, theme.dark === undefined ? seen.colorScheme !== 'light' : theme.dark, root.innerWidth, root.innerHeight);
      const wall = wallOf(theme.name);
      const src = wall ? `/api/wallpaper?theme=${encodeURIComponent(theme.name)}&file=${encodeURIComponent(wall)}` : '';
      if ($('wall-pic').dataset.src !== src) { $('wall-pic').dataset.src = src; if (src) $('wall-pic').src = src; }
      $('wall-pic').hidden = !src;
      doc.body.classList.toggle('pictured', Boolean(src));
      // An installed Flaude's title bar takes the colour the top of the page shows under it: the wallpaper's top
      // corner, or the desk where a picture lies over it (the bar has a little of the desk behind it then).
      const [r, g, b] = ctx.getImageData(canvas.width - 1, 0, 1, 1).data;
      $('theme-color').content = src ? vars.desk : `rgb(${r}, ${g}, ${b})`;
    }

    function draw() {
      const theme = themeOf(shown.theme);
      html.dataset.theme = theme.name;
      VARS.forEach((key) => (theme.vars ? html.style.setProperty(`--${key}`, theme.vars[key]) : html.style.removeProperty(`--${key}`)));
      html.style.colorScheme = theme.vars ? (theme.dark ? 'dark' : 'light') : '';
      $('theme').textContent = theme.name;
      drawWall();
    }

    /** Shown, not yet kept. @param {{theme?:string, wall?:string}} change `wall` is of the theme shown */
    function preview(change) {
      const theme = change.theme && names().includes(change.theme) ? change.theme : shown.theme;
      shown = { theme, walls: change.wall === undefined ? shown.walls : { ...shown.walls, [theme]: change.wall } };
      // A theme may bring a typeface: it is seen with the theme, and kept only when the theme is.
      if (change.theme) type.peekFace(themeOf(theme).font || '');
      draw();
    }

    function keep() {
      kept = shown;
      store(THEME_KEY, kept.theme);
      store(WALLS_KEY, JSON.stringify(kept.walls));
      const { font } = themeOf(kept.theme);
      if (font) type.keepFace(font);
      else type.peekFace('');
    }

    function revert() {
      shown = { theme: settle(kept.theme), walls: kept.walls };
      type.peekFace('');
      draw();
    }

    /** Asks which themes there are now: a folder added since the page loaded is among them. */
    async function refresh() {
      const told = await get('/api/themes');
      themes = told.themes.length ? told.themes : themes;
      skipped = told.skipped || [];
      loaded = true;
      if (!names().includes(shown.theme)) shown = { ...shown, theme: settle(kept.theme) };
      draw();
    }

    /** Alt+P: the next wallpaper of this theme; `own` goes back to the one the theme draws. */
    function stepThrough(own) {
      const theme = themeOf(shown.theme);
      if (wallsOf(theme).length < 2) { onNotice('這個配色只有它自己畫的桌布。把一張圖貼到空的工作區，就多一張。'); return; }
      preview({ wall: own ? '' : stepWall(theme, wallOf(theme.name), 1) });
      keep();
      onNotice('');
    }

    /**
     * A picture of the person's own becomes a wallpaper of the theme shown, and that theme's wallpaper from
     * now on. Only that: a theme chosen while the picture was on its way stays chosen.
     */
    async function addWall(file) {
      if (!file || !KINDS.includes(file.type)) { onNotice('桌布只收 png、jpg、gif、webp'); return false; }
      if (file.size > MAX_PICTURE) { onNotice('這張圖太大（最多 10 MB）'); return false; }
      const theme = shown.theme;
      try {
        const added = await post('/api/wallpaper', { theme, type: file.type, data: await base64Of(file) });
        await refresh();
        const withIt = (state) => ({ ...state, walls: { ...state.walls, [theme]: added.file } });
        shown = withIt(shown);
        kept = withIt(kept);
        store(WALLS_KEY, JSON.stringify(kept.walls));
        draw();
        onNotice('');
        return true;
      } catch (err) { onNotice(err.message); return false; }
    }

    let waiting = 0;
    root.addEventListener('resize', () => { cancelAnimationFrame(waiting); waiting = requestAnimationFrame(drawWall); });
    $('wall-pic').addEventListener('error', () => { $('wall-pic').hidden = true; doc.body.classList.remove('pictured'); });
    root.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!kept.theme) revert(); });
    // A theme or a wallpaper chosen in another Flaude tab (or on the page this one is shown in) is followed here.
    root.addEventListener('storage', (event) => {
      if (event.key === WALLS_KEY) kept = { ...kept, walls: readWalls() };
      else if (event.key === THEME_KEY && event.newValue && names().includes(event.newValue)) kept = { ...kept, theme: event.newValue };
      else return;
      revert();
    });
    draw();
    refresh().catch(() => undefined);

    return {
      preview, keep, revert, refresh, addWall, stepWall: stepThrough,
      cycle: (back) => { preview({ theme: next(shown.theme, back, names()) }); keep(); },
      themes: () => themes,
      skipped: () => skipped,
      shown: () => shown.theme,
      kept: () => settle(kept.theme),
      wallOf,
    };
  }

  root.FlaudeLook = { create };
})(self);
