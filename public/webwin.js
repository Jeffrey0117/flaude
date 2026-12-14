/**
 * An installed thing's page, opened as a window of its own beside Flaude, as Omarchy opens web apps. It is a
 * popup of the person's own browser, so his own logins are there. Sites like these refuse to be framed, which
 * is why this is a window and not a tile.
 *
 * What the browser allows (seen in Chrome): a page can open a popup where it wants it, find it again by its
 * name after a reload (window.open('', name) gives back the same window, left as it is), and bring it forward.
 * It cannot move or resize that window once it shows another site, and a tab cannot resize itself; a window
 * that is not a tab (the installed app window) can. So in the app window Flaude moves over to make room and
 * takes the whole screen back when the last site window closes; in a tab the site opens at the right edge.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeWebWin = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const SITE_SHARE = 1 / 3;
  const SITE_MIN = 420;
  const WATCH_MS = 1000;

  /** Where the site's window goes, and where Flaude goes when it can move itself. */
  function placement(screen, appWindow) {
    const left = screen.availLeft || 0;
    const top = screen.availTop || 0;
    const width = Math.max(SITE_MIN, Math.round(screen.availWidth * SITE_SHARE));
    const site = { left: left + screen.availWidth - width, top, width, height: screen.availHeight };
    return { site, self: appWindow ? { left, top, width: screen.availWidth - width, height: screen.availHeight } : null };
  }

  /** One window per thing, named so it can be found again: only plain characters. */
  const windowName = (name) => `flaude-web-${Array.from(name).map((ch) => ch.codePointAt(0).toString(36)).join('-')}`;

  const featuresOf = ({ left, top, width, height }) => `popup,left=${left},top=${top},width=${width},height=${height}`;

  /**
   * @param {Window} win
   * @param {{every?:(fn:()=>void, ms:number)=>*, stopEvery?:(handle:*)=>void}} [timers]
   */
  function createWebWin(win, { every = (fn, ms) => setInterval(fn, ms), stopEvery = (handle) => clearInterval(handle) } = {}) {
    let open = {};
    let before = null;
    let watching = null;

    const appWindow = () => win.matchMedia('(display-mode: standalone)').matches || win.matchMedia('(display-mode: window-controls-overlay)').matches;

    /** The last site window closed: Flaude goes back to where it was. */
    function watch() {
      open = Object.fromEntries(Object.entries(open).filter(([, handle]) => handle && !handle.closed));
      if (Object.keys(open).length) return;
      stopEvery(watching);
      watching = null;
      if (!before) return;
      win.moveTo(before.left, before.top);
      win.resizeTo(before.width, before.height);
      before = null;
    }

    function makeRoom(self) {
      if (!self) return;
      if (!before) before = { left: win.screenX, top: win.screenY, width: win.outerWidth, height: win.outerHeight };
      win.moveTo(self.left, self.top);
      win.resizeTo(self.width, self.height);
    }

    /** @param {{name:string, open:string}} thing @returns {{ok:true, fresh:boolean}|{ok:false, error:string}} */
    function openThing(thing) {
      if (!thing.open) return { ok: false, error: `${thing.name} 沒有網頁可以開` };
      const where = placement(win.screen, appWindow());
      const name = windowName(thing.name);
      // An empty address finds the window by its name when it is there, and leaves what is in it alone.
      const handle = win.open('', name, featuresOf(where.site));
      if (!handle) return { ok: false, error: '瀏覽器擋下了新視窗：在網址列右邊允許這個網站開彈出式視窗' };
      let fresh = false;
      try { fresh = handle.location.href === 'about:blank'; } catch { fresh = false; }
      // The site is cut off from Flaude's window first: it could otherwise send this page elsewhere (window.opener).
      if (fresh) { try { handle.opener = null; } catch { /* already its own */ } handle.location.replace(thing.open); }
      open = { ...open, [name]: handle };
      makeRoom(where.self);
      if (where.self && !watching) watching = every(watch, WATCH_MS);
      handle.focus();
      return { ok: true, fresh };
    }

    return { open: openThing };
  }

  return { placement, windowName, createWebWin };
});
