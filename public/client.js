/** Flaude in the browser: listens to the server's event stream and wires the tiles, the list and the keys together. */
(function () {
  const { actionOf } = self.FlaudeKeys;
  const { fleetStep, turnStep } = self.FlaudeInbox;
  const { shouldReload, packDrafts, readDrafts } = self.FlaudeReload;
  const Welcome = self.FlaudeWelcome;
  const WELCOME_KEY = 'flaude.welcome';
  const DRAFTS_KEY = 'flaude.drafts';
  const RELOADED_KEY = 'flaude.reloadedFor';
  const LOOK_MS = 1000;
  const FLEET_STILL_MS = 1500;

  async function call(url, options) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    // busy: it is at work somewhere else, and asking once more is the second yes.
    if (!res.ok) throw Object.assign(new Error(data.error || '沒有成功'), { busy: data.busy === true });
    return data;
  }
  const post = (url, body) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const get = (url) => call(url);

  const help = self.FlaudeHelp.create(document);
  const type = self.FlaudeType.create(document, { onClose: () => tiles.refocus() });
  const look = self.FlaudeLook.create(document, { get, post, onNotice: help.setNotice, type });
  const menu = self.FlaudeThemeMenu.create(document, { look, post, escapeHtml: self.FlaudeMd.escapeHtml,
    onClose: (kept) => { tiles.refocus(); if (kept) did('palette'); } });
  self.FlaudeBar.create(document, { get, onNotice: help.setNotice });
  /** How much of the subscription is used, as Claude Code last said with a turn. */
  function showLimits(limits) {
    const shown = self.FlaudeAsking.limitsText(limits, Date.now());
    const el = document.getElementById('limits');
    el.hidden = !shown.text;
    el.textContent = shown.text;
    el.title = shown.title;
    el.className = `bi${shown.level ? ` ${shown.level}` : ''}`;
  }
  const sides = self.FlaudeSides.create(document, {
    onQuote: (quote) => { const tile = tiles.focused(); if (tile) tile.setQuote(quote); },
  });
  const tiles = self.FlaudeTiles.create(document, { get, post, onNotice: help.setNotice, onFocus: (id) => sides.setConv(id),
    onDid: (step) => did(step), onDismiss: () => setWelcome(Welcome.dismiss(welcome)) });
  const list = self.FlaudeList.create(document, { get, post, onNotice: help.setNotice, onClose: () => tiles.refocus() });
  const pick = self.FlaudePick.create(document, { get, onNotice: help.setNotice, onClose: () => (day.isOpen() ? document.getElementById('day-say').focus() : tiles.refocus()) });
  const day = self.FlaudeToday.create(document, { get, post, onNotice: help.setNotice, onClose: () => tiles.refocus(), pick });

  // The first minute's list of things to try: what has been done is remembered in this browser.
  let welcome = Welcome.read((() => { try { return localStorage.getItem(WELCOME_KEY) || ''; } catch { return ''; } })());
  function setWelcome(next) {
    if (next === welcome) return;
    welcome = next;
    try { localStorage.setItem(WELCOME_KEY, JSON.stringify(welcome)); } catch { /* shown now, not remembered */ }
    tiles.setWelcome(welcome);
    document.body.classList.toggle('first-run', Welcome.showing(welcome));
  }
  function did(step) { setWelcome(Welcome.did(welcome, step)); }
  tiles.setWelcome(welcome);
  // An empty desktop on the first run carries the wordmark over its clock.
  document.getElementById('vacant').insertAdjacentHTML('afterbegin', self.FlaudeMark.html());
  document.body.classList.toggle('first-run', Welcome.showing(welcome));
  /** @returns {Promise<boolean>} whether it went through */
  const run = (url, body) => post(url, body).then(() => { help.setNotice(''); return true; }, (err) => { help.setNotice(err.message); return false; });

  function applyWorkspace(workspace) {
    sides.setModels(workspace.models || []);
    tiles.apply(workspace);
  }

  /**
   * A tab opened before the page's files changed would draw new things with old code. The server says
   * which page it serves now; a tab loaded as another one loads itself again, once the person's hands
   * are off it, and what stands in the lines is carried across in this tab's own storage.
   */
  const stampMeta = document.querySelector('meta[name="flaude-stamp"]');
  const loaded = stampMeta ? stampMeta.content : '';
  let current = '';
  let lastKey = 0;
  let composing = false;
  let looking = 0;
  const stored = (key) => { try { return sessionStorage.getItem(key) || ''; } catch { return ''; } };

  function catchUp() {
    const drafts = tiles.drafts();
    const now = { loaded, current, reloadedFor: stored(RELOADED_KEY), composing, sheetOpen: sheetUp(),
      pics: drafts.reduce((sum, draft) => sum + draft.pics, 0), idleMs: Date.now() - lastKey };
    const behind = Boolean(loaded && current && loaded !== current && now.reloadedFor !== current);
    if (behind && !looking) looking = setInterval(catchUp, LOOK_MS);
    if (!behind && looking) { clearInterval(looking); looking = 0; }
    if (!shouldReload(now)) return;
    try {
      sessionStorage.setItem(RELOADED_KEY, current);
      sessionStorage.setItem(DRAFTS_KEY, packDrafts(drafts));
    } catch { return; } // with nowhere to keep what is typed, the tab stays as it is
    location.reload();
  }

  /** Once, on the first picture of the workspace: what was in the lines before the page loaded itself again. */
  function restoreDrafts() {
    const packed = stored(DRAFTS_KEY);
    if (!packed) return;
    try { sessionStorage.removeItem(DRAFTS_KEY); } catch { /* read once anyway: it is only put back now */ }
    tiles.setDrafts(readDrafts(packed));
  }
  let restored = false;

  /** The bar's lamp and the tab's title: how many answers wait unread, how many conversations are at work, tiles or not. */
  function showInbox(counts) {
    const { unread = 0, busy = 0 } = counts || {};
    const lamp = document.getElementById('inbox-lamp');
    lamp.hidden = !unread && !busy;
    lamp.className = `bi can${unread ? ' unread' : ' busy'}`;
    lamp.textContent = [unread ? `${unread} 封新回覆` : '', busy ? `${busy} 個在跑` : ''].filter(Boolean).join(' · ');
    document.title = unread ? `(${unread}) Flaude` : 'Flaude';
  }
  document.getElementById('inbox-lamp').addEventListener('click', () => perform({ name: 'list' }));

  /** News of work that ended: the page's own quiet line, and the browser's notice where the person already allows it (never asked for here). */
  function announce(words) {
    if (!words) return;
    help.setNotice(words, true);
    try {
      if (document.visibilityState !== 'visible' && self.Notification && Notification.permission === 'granted') new Notification('Flaude', { body: words, silent: true });
    } catch { /* the line on the page is enough */ }
  }
  let fleet = { most: 0 };
  let since = {};
  let settling = 0;
  function watchFleet(counts) {
    const busy = (counts || {}).busy || 0;
    clearTimeout(settling);
    const take = () => { const out = fleetStep(fleet, busy, list.isOpen()); fleet = out.state; announce(out.say); };
    // A conversation with a sentence queued is idle for an instant between the two: nothing is said until it has stayed still.
    if (busy === 0) settling = setTimeout(take, FLEET_STILL_MS); else take();
  }
  function watchTurn(summary) {
    const tile = document.visibilityState === 'visible' ? tiles.focused() : null;
    const out = turnStep(since, summary, Date.now(), tile ? tile.id : '');
    since = out.since;
    announce(out.say);
  }

  const handlers = {
    snapshot(data) {
      showInbox(data.inbox);
      showLimits(data.limits);
      day.setBar(data.day);
      watchFleet(data.inbox);
      Object.values(data.convs).forEach(watchTurn);
      Object.values(data.convs).forEach(tiles.setConv);
      Object.keys(data.items).forEach((conv) => tiles.setItems(conv, data.items[conv]));
      sides.setAll(data.others || {});
      applyWorkspace(data);
      // The server has to be told the page is here and looking before it can count an answer as read.
      tiles.tell();
      if (!restored) { restored = true; restoreDrafts(); }
      current = data.stamp || '';
      catchUp();
    },
    stamp(data) { current = data.stamp || ''; catchUp(); },
    workspace: applyWorkspace,
    conv(summary) { tiles.setConv(summary); list.onConv(summary); day.onConv(); watchTurn(summary); },
    day: day.onDay,
    items(data) { tiles.setItems(data.conv, data.items); },
    item(data) { tiles.onItem(data.conv, data.item); list.onItem(data.conv, data.item); },
    delta(data) { tiles.onDelta(data.conv, data.id, data.text); list.onDelta(data.conv, data.id, data.text); },
    other: sides.onColumn,
    limits: showLimits,
    inbox(counts) { showInbox(counts); watchFleet(counts); },
  };

  function connect() {
    const source = new EventSource('/events');
    Object.keys(handlers).forEach((type) => {
      source.addEventListener(type, (event) => handlers[type](JSON.parse(event.data)));
    });
    source.onopen = () => help.setNotice('');
    source.onerror = () => help.setNotice('連不到 Flaude，它可能被關掉了');
  }

  /** Alt+Shift+Enter: choose a project, and a tile opens to work in its folder. */
  function startWork() {
    pick.open({ title: '到哪個專案做事', onPick: (cwd) => post('/api/new', { cwd }).then(() => { help.setNotice(''); did('work'); }, (err) => help.setNotice(err.message)) });
  }

  /**
   * Alt+G carries a conversation across. A chat's conclusion goes to a project (the work it came from is
   * offered first); a piece of work goes to a chat beside it, to talk the direction over cheaply.
   */
  function carry() {
    const tile = tiles.focused();
    const summary = tile ? tile.summary() : null;
    if (!summary) return;
    const done = () => { help.setNotice(''); did('work'); };
    const failed = (err) => help.setNotice(err.message);
    if (!summary.chat) {
      if (!summary.turns) { help.setNotice('先做幾句，再帶去聊'); return; }
      post('/api/handoff', { id: summary.id }).then(done, failed);
      return;
    }
    if (!summary.turns) { help.setNotice('先聊幾句，再帶去做事'); return; }
    const from = summary.fromWork ? tiles.summaryOf(summary.fromWork) : null;
    pick.open({ title: `把「${summary.name}」的結論帶到哪裡做事`, back: from ? { id: from.id, name: from.name, cwd: from.cwd } : null,
      onPick: (cwd, row) => post('/api/handoff', row.kind === 'back' ? { id: summary.id, back: true } : { id: summary.id, cwd }).then(done, failed) });
  }

  const sheetUp = () => list.isOpen() || help.isOpen() || type.isOpen() || pick.isOpen() || menu.isOpen() || day.isOpen();

  /** What an Alt key asks for. The list closes first when the key is about the tiles. */
  function perform(action) {
    if (pick.isOpen() || menu.isOpen()) return;
    if (action.name === 'day') { if (!list.isOpen()) { help.close(); type.close(); day.toggle(); } return; }
    if (day.isOpen()) return;
    if (action.name === 'list') { help.close(); type.close(); list.toggle(); if (list.isOpen()) did('list'); return; }
    if (action.name === 'keys') { type.close(); help.toggle(); return; }
    if (action.name === 'type') { if (!list.isOpen()) { help.close(); type.toggle(); } return; }
    if (action.name === 'themes') { if (!list.isOpen()) { help.close(); type.close(); menu.toggle(); } return; }
    if (action.name === 'palette') { look.cycle(action.back); did('palette'); return; }
    if (action.name === 'wall') { look.stepWall(action.own); return; }
    if (sheetUp()) return;
    const focused = tiles.focusId();
    if (action.name === 'new') run('/api/new', {}).then((ok) => { if (ok) did('tile'); });
    else if (action.name === 'work') startWork();
    else if (action.name === 'carry') carry();
    else if (action.name === 'fork' && focused) run('/api/fork', { id: focused });
    else if (action.name === 'close' && focused) run('/api/close', { id: focused });
    else if (action.name === 'read' && focused) run('/api/read', { id: focused });
    else if (action.name === 'focus') tiles.move(action.dir);
    else if (action.name === 'swap') tiles.swap(action.dir);
    else if (action.name === 'space') tiles.goSpace(action.n);
    else if (action.name === 'send') tiles.sendTo(action.n);
    else if (action.name === 'step') tiles.stepSpace(action.dir);
    else if (action.name === 'full') tiles.toggleFull();
    else if (action.name === 'layout') tiles.toggleLayout();
    else if (action.name === 'cols') tiles.cycleCols();
    else if (action.name === 'sides') sides.toggle();
  }

  function onKey(event) {
    const inField = /^(TEXTAREA|INPUT)$/.test(document.activeElement ? document.activeElement.tagName : '');
    if (help.isOpen() && event.key === 'Escape') { event.preventDefault(); help.close(); tiles.refocus(); return; }
    if (list.onKey(event) || pick.onKey(event) || menu.onKey(event) || day.onKey(event)) { event.preventDefault(); return; }
    const action = actionOf(event);
    if (!action && type.onKey(event)) { event.preventDefault(); return; }
    if (action) { event.preventDefault(); perform(action); return; }
    if (sheetUp()) return;
    if (event.key === '?' && !inField) { event.preventDefault(); help.toggle(); return; }
    if (event.key === 'F6') { event.preventDefault(); tiles.move(event.shiftKey ? 'left' : 'right'); return; }
    if (event.key === 'Escape') { const tile = tiles.focused(); if (tile) tile.escape(); return; }
    // Typing anywhere on the page lands in the focused tile's line.
    const plain = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (plain && !inField && event.key !== ' ') tiles.refocus();
  }

  // The middle of the bar, where Omarchy keeps its clock: the day and the time.
  const clockFormat = new Intl.DateTimeFormat('zh-TW', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  // An empty workspace is a desktop: the time large, the day under it.
  const timeFormat = new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
  const dayFormat = new Intl.DateTimeFormat('zh-TW', { month: 'long', day: 'numeric', weekday: 'long' });
  const put = (id, shown) => { const el = document.getElementById(id); if (el.textContent !== shown) el.textContent = shown; };
  const tick = () => {
    const now = new Date();
    put('clock', clockFormat.format(now));
    put('desk-clock', timeFormat.format(now));
    put('desk-date', dayFormat.format(now));
  };
  tick();
  setInterval(tick, 5000);

  // A picture pasted or dropped where there is no tile becomes a wallpaper of the theme that is on.
  const pictureIn = (files) => Array.from(files || []).find((file) => file.type.startsWith('image/'));
  const onDesk = () => !tiles.focusId() && !sheetUp();
  document.addEventListener('paste', (event) => {
    const file = onDesk() && event.clipboardData ? pictureIn(event.clipboardData.files) : null;
    if (file) { event.preventDefault(); look.addWall(file); }
  });
  document.addEventListener('dragover', (event) => { if (onDesk()) event.preventDefault(); });
  document.addEventListener('drop', (event) => {
    if (!onDesk()) return;
    event.preventDefault();
    const file = event.dataTransfer ? pictureIn(event.dataTransfer.files) : null;
    if (file) look.addWall(file);
  });

  document.addEventListener('keydown', onKey);
  document.addEventListener('keydown', () => { lastKey = Date.now(); }, true);
  document.addEventListener('input', () => { lastKey = Date.now(); }, true);
  document.addEventListener('compositionstart', () => { composing = true; }, true);
  document.addEventListener('compositionend', () => { composing = false; lastKey = Date.now(); }, true);
  // A bare Alt would otherwise leave the keyboard in the browser's own menu on some systems.
  document.addEventListener('keyup', (event) => { if (event.key === 'Alt') event.preventDefault(); });
  connect();
})();
