const test = require('node:test');
const assert = require('node:assert/strict');
const { placement, windowName, createWebWin } = require('../public/webwin.js');

const SCREEN = { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 };

test('webwin: in a tab the site opens at the right third, full height; in the app window Flaude takes the other two thirds', () => {
  assert.deepEqual(placement(SCREEN, false), { site: { left: 1280, top: 0, width: 640, height: 1040 }, self: null });
  assert.deepEqual(placement(SCREEN, true), { site: { left: 1280, top: 0, width: 640, height: 1040 }, self: { left: 0, top: 0, width: 1280, height: 1040 } });
  assert.deepEqual(placement({ ...SCREEN, availLeft: -1920 }, false).site.left, -640, 'a screen to the left is measured from its own edge');
  assert.equal(placement({ availLeft: 0, availTop: 0, availWidth: 1200, availHeight: 800 }, false).site.width, 420, 'never narrower than a phone-sized window');
});

test('webwin: a window name is the same for the same thing, and only plain characters', () => {
  assert.equal(windowName('Docs'), windowName('Docs'));
  assert.notEqual(windowName('Docs'), windowName('Doc'));
  assert.match(windowName('筆記 本'), /^flaude-web-[a-z0-9-]+$/);
});

function fakeWin({ standalone = false } = {}) {
  const opened = [];
  const windows = {};
  const win = {
    screen: SCREEN, outerWidth: 1920, outerHeight: 1040, screenX: 0, screenY: 0,
    matchMedia: (query) => ({ matches: standalone && /standalone|window-controls-overlay/.test(query) }),
    resizeTo(w, h) { win.outerWidth = w; win.outerHeight = h; },
    moveTo(x, y) { win.screenX = x; win.screenY = y; },
    open(url, name, features) {
      opened.push({ url, name, features });
      if (!windows[name]) {
        const fresh = { closed: false, focused: 0, href: 'about:blank', focus() { fresh.focused += 1; }, close() { fresh.closed = true; } };
        fresh.location = { get href() { if (fresh.href !== 'about:blank') throw new Error('SecurityError'); return fresh.href; }, replace(to) { fresh.href = to; } };
        windows[name] = fresh;
      }
      return windows[name];
    },
  };
  return { win, opened, windows };
}

test('webwin: the first press opens the site; the next one brings the same window forward without loading it again', () => {
  const { win, opened, windows } = fakeWin();
  const web = createWebWin(win, { every: () => 0 });
  assert.deepEqual(web.open({ name: 'Docs', open: 'https://example.com/' }), { ok: true, fresh: true });
  const one = windows[windowName('Docs')];
  assert.equal(one.href, 'https://example.com/');
  assert.match(opened[0].features, /popup/);
  assert.match(opened[0].features, /left=1280/);
  assert.deepEqual(web.open({ name: 'Docs', open: 'https://example.com/' }), { ok: true, fresh: false });
  assert.equal(one.href, 'https://example.com/', 'not navigated again: what is in it stays');
  assert.equal(one.focused, 2);
  assert.equal(opened[1].url, '', 'found again by its name, also after Flaude reloads');
});

test('webwin: in the app window Flaude makes room, and takes the whole screen back when the last site window closes', () => {
  const { win, windows } = fakeWin({ standalone: true });
  let watcher = null;
  const web = createWebWin(win, { every: (fn) => { watcher = fn; return 1; }, stopEvery: () => { watcher = null; } });
  web.open({ name: 'Docs', open: 'https://example.com/' });
  assert.deepEqual([win.outerWidth, win.screenX], [1280, 0]);
  windows[windowName('Docs')].closed = true;
  watcher();
  assert.deepEqual([win.outerWidth, win.outerHeight, win.screenX], [1920, 1040, 0]);
  assert.equal(watcher, null);
});

test('webwin: a blocked popup or a thing with no page says so', () => {
  const web = createWebWin({ ...fakeWin().win, open: () => null }, { every: () => 0 });
  assert.equal(web.open({ name: 'Docs', open: 'https://example.com/' }).ok, false);
  assert.equal(createWebWin(fakeWin().win, { every: () => 0 }).open({ name: 'Poster', open: '' }).ok, false);
});
