/**
 * Workspaces, as Hyprland has them: nine numbered desks, each with its own tiles, its own focus and
 * its own fill-the-page state. Only the ones that hold a tile exist in `spaces`; an empty one is just a
 * number to be on. Everything here is pure: the server keeps the truth with it and the page draws from it.
 *
 * spaces: { [n]: { tiles: string[], focus: string, full: boolean } }
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeSpaces = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const COUNT = 9;
  const NONE = { tiles: [], focus: '', full: false };
  const isSpace = (n) => Number.isInteger(n) && n >= 1 && n <= COUNT;
  const numbers = (spaces) => Object.keys(spaces).map(Number).filter(isSpace).sort((a, b) => a - b);

  /** One workspace, empty if it holds nothing. */
  const at = (spaces, n) => spaces[n] || NONE;
  /** Every open tile, workspace by workspace. */
  const allTiles = (spaces) => numbers(spaces).flatMap((n) => spaces[n].tiles);
  /** The workspace a tile is on, or 0. */
  const spaceOf = (spaces, id) => numbers(spaces).find((n) => spaces[n].tiles.includes(id)) || 0;

  const without = (spaces, n) => Object.fromEntries(Object.entries(spaces).filter(([key]) => Number(key) !== n));
  const withSpace = (spaces, n, space) => (space.tiles.length === 0 ? without(spaces, n) : { ...spaces, [n]: space });

  /** A tile put on workspace n after its focused tile, and focused; one already there is only focused. */
  function put(spaces, n, id) {
    const space = at(spaces, n);
    if (space.tiles.includes(id)) return { ...spaces, [n]: { ...space, focus: id } };
    const after = space.tiles.indexOf(space.focus);
    return { ...spaces, [n]: { ...space, tiles: space.tiles.slice(0, after + 1).concat(id, space.tiles.slice(after + 1)), focus: id } };
  }

  /** A tile taken off whichever workspace it is on; the focus goes to the tile before it. */
  function drop(spaces, id) {
    const n = spaceOf(spaces, id);
    if (!n) return spaces;
    const space = spaces[n];
    const was = space.tiles.indexOf(id);
    const tiles = space.tiles.filter((other) => other !== id);
    const focus = space.focus === id ? tiles[Math.max(0, was - 1)] || '' : space.focus;
    return withSpace(spaces, n, { tiles, focus, full: space.full && tiles.length > 0 });
  }

  /** A tile sent to workspace n. */
  const send = (spaces, id, n) => (spaceOf(spaces, id) === n || !spaceOf(spaces, id) ? spaces : put(drop(spaces, id), n, id));

  /**
   * The page moved things on workspace n: the same tiles in another order, another focus, filled or not.
   * @returns {object|null} the new spaces, or null when what the page says is not that workspace's tiles
   */
  function relaid(spaces, n, { tiles, focus, full }) {
    const space = at(spaces, n);
    const same = Array.isArray(tiles) && tiles.length === space.tiles.length && new Set(tiles).size === tiles.length
      && tiles.every((id) => space.tiles.includes(id));
    if (!same || (tiles.length > 0 && !tiles.includes(focus))) return null;
    return withSpace(spaces, n, { tiles: tiles.slice(), focus: tiles.length ? focus : '', full: Boolean(full) && tiles.length > 0 });
  }

  /**
   * Which tile a page focuses on a workspace when the server's word about it arrives. Focus is each page's
   * own: two windows on one workspace each keep theirs, and the focus the server keeps (the last one a page
   * told it) is only where a page with none of its own begins. The server's focus is taken when this page
   * has none there, when the one it had is gone from the workspace, when the server focused a tile this page
   * has not seen there before (another window opened it), or when this page itself asked for something that
   * moves the focus (a new tile, opening one from the list, a hand-over).
   * @param {{tiles:string[], focus:string}} server the workspace as the server has it now
   * @param {{known:string[], mine:string, asked:boolean}} page the tiles it had there, its focus there
   */
  function focusFor(server, { known, mine, asked }) {
    if (asked || !mine || !server.tiles.includes(mine)) return server.focus;
    if (server.focus && !known.includes(server.focus)) return server.focus;
    return mine;
  }

  /** The next (dir 1) or previous (dir -1) workspace that holds something, going round; the current one counts as a stop. */
  function step(spaces, current, dir) {
    const stops = Array.from(new Set(numbers(spaces).concat(current))).sort((a, b) => a - b);
    return stops[(stops.indexOf(current) + dir + stops.length) % stops.length];
  }

  /**
   * The workspaces that hold something and the one being looked at, each with what waits on it.
   * @param {Object<string, {unreadAt?:number, mode?:string}>} convs summaries by id
   * @returns {Array<{n:number, current:boolean, dot:''|'unread'|'busy'}>} a dot for an answer not yet read, or a conversation at work
   */
  function marks(spaces, current, convs) {
    return Array.from(new Set(numbers(spaces).concat(current))).sort((a, b) => a - b).map((n) => {
      const here = at(spaces, n).tiles.map((id) => convs[id]).filter(Boolean);
      const unread = here.some((conv) => conv.unreadAt > 0);
      const busy = here.some((conv) => conv.mode && conv.mode !== 'idle');
      return { n, current: n === current, dot: unread ? 'unread' : busy ? 'busy' : '' };
    });
  }

  // How a workspace lays its tiles out. Kept apart from `spaces`, so an empty workspace remembers too;
  // only what differs from the usual is kept.  modes: { [n]: { layout: 'tiling'|'scroll', cols: 1|2|3 } }
  const LAYOUTS = ['tiling', 'scroll'];
  const MODE = { layout: 'tiling', cols: 2 };
  const isLayout = (layout) => LAYOUTS.includes(layout);
  const isCols = (cols) => cols === 1 || cols === 2 || cols === 3;
  const modeOf = (modes, n) => (modes && modes[n]) || MODE;
  const nextLayout = (layout) => LAYOUTS[(LAYOUTS.indexOf(layout) + 1) % LAYOUTS.length];
  /** Alt+D: 1, 2, 3 columns to a screen, each press the next. */
  const nextCols = (cols) => (cols % 3) + 1;

  /** @returns the modes with workspace n changed, or the same object when what is asked for is not a mode */
  function withMode(modes, n, patch) {
    const next = { ...modeOf(modes, n), ...(patch.layout === undefined ? {} : { layout: patch.layout }), ...(patch.cols === undefined ? {} : { cols: patch.cols }) };
    if (!isSpace(n) || !isLayout(next.layout) || !isCols(next.cols)) return modes;
    const usual = next.layout === MODE.layout && next.cols === MODE.cols;
    return usual ? without(modes, n) : { ...modes, [n]: next };
  }

  function tidyModes(saved) {
    return Object.fromEntries(Object.entries(saved && typeof saved === 'object' ? saved : {})
      .filter(([key, mode]) => isSpace(Number(key)) && mode && isLayout(mode.layout) && isCols(mode.cols))
      .map(([key, mode]) => [Number(key), { layout: mode.layout, cols: mode.cols }]));
  }

  // How big each tile is, as he made it: per workspace and layout, by tile. In tiling the share of the split
  // that gives a tile its part (a half is the usual), in a row a column's width against an even one (1).
  // Kept by tile, so a closed tile's size goes with it and a new one takes the usual.
  //   sizes: { [n]: { tiling?: { [id]: share }, scroll?: { [id]: factor } } }
  const SHARE_RANGE = { tiling: [0.05, 0.95, 0.5], scroll: [0.2, 4, 1] };
  const TILE_ID = /^(c-[0-9a-z]{1,24}|f-[0-9a-f]{12})$/;
  const sharesOf = (sizes, n, layout) => (sizes && sizes[n] && sizes[n][layout]) || {};

  /** The shares of one workspace's layout, replaced: usual ones are not kept; anything else refuses the lot. */
  function withShares(sizes, n, layout, shares) {
    const range = SHARE_RANGE[layout];
    if (!isSpace(n) || !range || !shares || typeof shares !== 'object' || Array.isArray(shares)) return sizes;
    const entries = Object.entries(shares);
    const fine = entries.every(([id, value]) => TILE_ID.test(id) && Number.isFinite(value) && value >= range[0] && value <= range[1]);
    if (!fine) return sizes;
    const kept = Object.fromEntries(entries.filter(([, value]) => Math.abs(value - range[2]) > 1e-3).map(([id, value]) => [id, Math.round(value * 1000) / 1000]));
    const { [layout]: old, ...others } = (sizes && sizes[n]) || {};
    const space = Object.keys(kept).length ? { ...others, [layout]: kept } : others;
    const rest = without(sizes || {}, n);
    return Object.keys(space).length ? { ...rest, [n]: space } : rest;
  }

  /** The sizes as saved, kept only for tiles still on that workspace. */
  function tidySizes(saved, spaces) {
    const out = {};
    Object.entries(saved && typeof saved === 'object' ? saved : {}).forEach(([key, space]) => {
      const n = Number(key);
      const on = spaces && spaces[n] && Array.isArray(spaces[n].tiles) ? spaces[n].tiles : [];
      if (!isSpace(n) || !space || typeof space !== 'object') return;
      Object.keys(SHARE_RANGE).forEach((layout) => {
        const mine = space[layout] && typeof space[layout] === 'object' ? space[layout] : {};
        const kept = Object.fromEntries(Object.entries(mine).filter(([id]) => on.includes(id)));
        const next = withShares(out, n, layout, kept);
        Object.assign(out, next);
      });
    });
    return out;
  }

  // A workspace's own name: one line, a few words; empty means none.
  const NAME_MAX = 40;
  const cleanName = (text) => String(text).replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

  /** @returns the names with workspace n's set, or taken away when the new one is empty */
  function withName(names, n, text) {
    if (!isSpace(n) || typeof text !== 'string') return names || {};
    const name = cleanName(text);
    const rest = Object.fromEntries(Object.entries(names || {}).filter(([key]) => Number(key) !== n));
    return name ? { ...rest, [n]: name } : rest;
  }

  function tidyNames(saved) {
    return Object.fromEntries(Object.entries(saved && typeof saved === 'object' ? saved : {})
      .filter(([key, name]) => isSpace(Number(key)) && typeof name === 'string' && cleanName(name))
      .map(([key, name]) => [Number(key), cleanName(name)]));
  }

  const folderName = (cwd) => String(cwd || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '';

  /**
   * What a workspace is called: the name given to it, or else, when its work tiles are all in one project, that
   * project's folder name (said more quietly: given is false). Chats do not count either way.
   * @returns {{name:string, given:boolean}}
   */
  function nameOf(spaces, convs, names, n) {
    if (names && names[n]) return { name: names[n], given: true };
    const folders = at(spaces, n).tiles.map((id) => (convs && convs[id]) || null)
      .filter((conv) => conv && !conv.chat && conv.cwd).map((conv) => folderName(conv.cwd)).filter(Boolean);
    const one = folders.length && folders.every((name) => name.toLowerCase() === folders[0].toLowerCase()) ? folders[0] : '';
    return { name: one, given: false };
  }

  /** "工作區 2 webshop", or "工作區 2" for one without a name: for the list, notices and labels. */
  const label = (spaces, convs, names, n) => {
    const { name } = nameOf(spaces, convs, names, n);
    return name ? `工作區 ${n} ${name}` : `工作區 ${n}`;
  };

  // Omarchy's bar always shows the first five workspaces, and any further one that exists.
  const ALWAYS = [1, 2, 3, 4, 5];

  /**
   * What the bar at the top shows. The workspace being looked at carries its layout, as on Omarchy's bar.
   * @returns {Array<{n:number, current:boolean, occupied:boolean, dot:''|'unread'|'busy', layout:string, cols:number, name:string, given:boolean}>}
   */
  function bar(spaces, current, convs, modes, names) {
    const dots = Object.fromEntries(marks(spaces, current, convs).map((mark) => [mark.n, mark.dot]));
    return Array.from(new Set(ALWAYS.concat(numbers(spaces), current))).sort((a, b) => a - b).map((n) => {
      const mode = modeOf(modes, n);
      return { n, current: n === current, occupied: at(spaces, n).tiles.length > 0, dot: dots[n] || '',
        layout: n === current ? mode.layout : '', cols: n === current ? mode.cols : 0, ...nameOf(spaces, convs, names, n) };
    });
  }

  /**
   * What was saved, with anything that does not hold together left out. The workspace file of the
   * Flaude before workspaces ({tiles, focus, full}) becomes workspace 1.
   * @param {(id:string)=>boolean} known is this a conversation that still exists
   */
  function tidy(saved, known) {
    const from = saved && saved.spaces && typeof saved.spaces === 'object' ? saved.spaces
      : saved && Array.isArray(saved.tiles) ? { 1: saved } : {};
    const seen = new Set();
    const spaces = Object.fromEntries(Object.entries(from).map(([key, space]) => {
      const tiles = (space && Array.isArray(space.tiles) ? space.tiles : []).filter((id) => {
        const fresh = typeof id === 'string' && known(id) && !seen.has(id);
        if (fresh) seen.add(id);
        return fresh;
      });
      return [Number(key), { tiles, focus: tiles.includes(space && space.focus) ? space.focus : tiles[0] || '', full: Boolean(space && space.full) && tiles.length > 0 }];
    }).filter(([n, space]) => isSpace(n) && space.tiles.length > 0));
    const wanted = saved ? Number(saved.space) : 0;
    return { spaces, space: isSpace(wanted) ? wanted : numbers(spaces)[0] || 1 };
  }

  return { COUNT, isSpace, at, allTiles, spaceOf, put, drop, send, relaid, focusFor, step, marks, tidy,
    LAYOUTS, isLayout, isCols, modeOf, withMode, sharesOf, withShares, tidySizes, nextLayout, nextCols, tidyModes, bar, NAME_MAX, withName, tidyNames, nameOf, label };
});
