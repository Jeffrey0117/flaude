/**
 * What makes a tile workable as a terminal is, beside its line: the answer to what claude asks, the
 * small menu over the line (/ commands, @ files), the tile's permission mode, and taking over a
 * conversation that is open in a terminal. The rules are in public/asking.js; this is their DOM.
 */
(function (root) {
  const A = root.FlaudeAsking;
  const { escapeHtml } = root.FlaudeMd;
  const MENU_ROWS = 8;
  const FILES_AFTER_MS = 90;
  const OWN_COMMANDS = ['memory'];
  const TAKE = '終端機那份會停，對話在這裡繼續。Enter 確定　Esc 取消';
  const TAKE_FIRST = '終端機那份會停，對話在這裡繼續；有圖或引用的這句，接過來後再按 Enter 送。Enter 確定　Esc 取消';
  const TAKE_BUSY = '它在終端機那邊還在跑，接過來會中斷那一輪。再按一次 Enter 才接　Esc 取消';

  /**
   * @param {object} deps
   * @param {HTMLElement} deps.box where the menu and the confirm line go (above the line)
   * @param {HTMLTextAreaElement} deps.input  @param {string} deps.id the conversation
   * @param {Function} deps.get  @param {Function} deps.post  @param {(message:string)=>void} deps.onNotice
   * @param {()=>object|null} deps.summary  @param {()=>Array} deps.items  @param {(item:object)=>void} deps.redraw
   * @param {()=>void} deps.fit the line's height follows its text
   * @param {()=>boolean} deps.plain whether the line holds words only (no picture, no quote)
   */
  function create(doc, { box, input, id, get, post, onNotice, summary, items, redraw, fit, plain }) {
    const menu = doc.createElement('div');
    menu.className = 'menu';
    menu.hidden = true;
    const confirm = doc.createElement('div');
    confirm.className = 'confirm';
    confirm.hidden = true;
    box.prepend(menu, confirm);
    let rows = [];
    let at = 0;
    let token = null;
    let commands = [];
    let asked = 0;
    let filesTimer = 0;
    let taking = null;
    let answering = { askId: '', state: null };
    let posting = false;

    // ----- the menu over the line -----

    function drawMenu() {
      menu.hidden = rows.length === 0;
      menu.innerHTML = rows.map((row, i) => `<div class="mi${i === at ? ' sel' : ''}" data-i="${i}"><b>${escapeHtml(row.show)}</b>`
        + `<span>${escapeHtml(row.note)}</span></div>`).join('');
    }

    function setRows(next) {
      rows = next;
      at = 0;
      drawMenu();
    }

    const closeMenu = () => { token = null; clearTimeout(filesTimer); setRows([]); };

    function showCommands(query) {
      setRows(A.commandsFor(commands, query, MENU_ROWS).map((one) => ({ pick: one.name, show: `/${one.name}`, note: [one.hint, one.description].filter(Boolean).join('　') })));
    }

    function slash(query) {
      if (commands.length > 0) { showCommands(query); return; }
      const mine = asked += 1;
      get(`/api/commands?id=${id}`).then((data) => {
        commands = data.commands || [];
        if (mine === asked && token && token.kind === 'slash') showCommands(token.query);
      }).catch(() => undefined);
    }

    function files(query) {
      clearTimeout(filesTimer);
      const mine = asked += 1;
      filesTimer = setTimeout(() => {
        get(`/api/files?id=${id}&q=${encodeURIComponent(query)}`).then((data) => {
          if (mine === asked && token && token.kind === 'file') setRows((data.files || []).slice(0, MENU_ROWS).map((file) => ({ pick: file, show: file, note: '' })));
        }).catch(() => undefined);
      }, FILES_AFTER_MS);
    }

    /** After every change of the line: is a command or a file being typed at the caret? */
    function onInput() {
      const work = summary();
      token = work && !work.chat && input.selectionStart === input.selectionEnd ? A.tokenAt(input.value, input.selectionStart) : null;
      if (!token) { closeMenu(); return; }
      if (token.kind === 'slash') slash(token.query); else files(token.query);
    }

    function accept(i) {
      const row = rows[i];
      if (!row || !token) return;
      const next = A.insertPick(input.value, token, row.pick);
      input.value = next.value;
      input.selectionStart = next.caret;
      input.selectionEnd = next.caret;
      fit();
      // A folder is gone into: the menu goes on from inside it.
      if (row.pick.endsWith('/')) onInput(); else closeMenu();
    }

    function menuKey(event) {
      if (rows.length === 0) return false;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { at = (at + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length; drawMenu(); return true; }
      if (event.key === 'Tab') { accept(at); return true; }
      if (event.key !== 'Enter' || event.shiftKey) return false;
      // A command typed whole is sent by Enter, as in a terminal; anything shorter is completed first.
      if (token.kind === 'slash' && rows[at].pick === token.query) { closeMenu(); return false; }
      // Flaude's own: /memory opens what the tile carries (public/carriessheet.js), not a longer command that has the word in it.
      if (token.kind === 'slash' && OWN_COMMANDS.includes(token.query)) { closeMenu(); return false; }
      accept(at);
      return true;
    }

    // ----- what claude asks -----

    function stateFor(ask) {
      if (answering.askId !== ask.askId) answering = { askId: ask.askId, state: A.startState(ask) };
      return answering.state;
    }

    /** @param {string} typed what the line held, if the answer used it up: put back when the answer does not go through */
    async function answer(ask, send, typed) {
      if (posting) return;
      posting = true;
      try { await post('/api/answer', { conv: id, ask: ask.askId, ...send }); onNotice(''); } catch (err) {
        onNotice(err.message);
        if (typed && !input.value) { input.value = typed; fit(); }
        // The question is asked again from its beginning.
        answering = { askId: '', state: null };
        redraw(ask);
      }
      posting = false;
    }

    function press(ask, pressed) {
      const step = A.askStep(ask, stateFor(ask), pressed);
      if (!step.handled) return false;
      answering = { askId: ask.askId, state: step.state };
      const typed = step.clear ? input.value : '';
      if (step.clear) { input.value = ''; fit(); }
      if (step.send) answer(ask, step.send, typed); else redraw(ask);
      return true;
    }

    function askKey(event) {
      const ask = A.openAsk(items());
      if (!ask || event.shiftKey || event.key === 'Escape') return false;
      return press(ask, { key: event.key, typed: input.value });
    }

    // ----- a conversation that is open in a terminal -----

    function drawTaking() {
      confirm.hidden = !taking;
      confirm.textContent = taking ? (taking.force ? TAKE_BUSY : plain() ? TAKE : TAKE_FIRST) : '';
    }

    async function take() {
      const text = taking.text;
      const force = taking.force;
      taking = { ...taking, sent: true };
      try {
        await post('/api/takeover', { id, ...(text ? { text } : {}), ...(force ? { force: true } : {}) });
        if (text && input.value.trim() === text) { input.value = ''; fit(); }
        taking = null;
        onNotice('');
      } catch (err) {
        // At work over there: the same Enter, once more, is the second yes.
        taking = err.busy ? { text, force: true } : null;
        if (!err.busy) onNotice(err.message);
      }
      drawTaking();
    }

    function takeKey(event) {
      const work = summary();
      if (event.key !== 'Enter' || event.shiftKey || !work || !work.outside) return false;
      if (taking && taking.sent) return true;
      // A sentence with a picture or a quote is sent the usual way once the conversation is here; only plain words go along.
      if (!taking) { taking = { text: plain() ? input.value.trim() : '', force: false }; drawTaking(); return true; }
      take();
      return true;
    }

    // ----- the permission mode -----

    function cycleMode() {
      const work = summary();
      if (!work || work.chat) return false;
      post('/api/permission', { id, mode: A.nextMode(work.permMode) }).then(() => onNotice(''), (err) => onNotice(err.message));
      return true;
    }

    /** @returns {boolean} whether the key was this helper's */
    function onKey(event) {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return false;
      if (event.key === 'Tab' && event.shiftKey) return cycleMode();
      if (taking && event.key !== 'Enter') { taking = null; drawTaking(); }
      return menuKey(event) || takeKey(event) || askKey(event);
    }

    /** Esc, innermost first. @returns {boolean} whether there was something of this helper's to leave */
    function escape() {
      if (rows.length > 0) { closeMenu(); return true; }
      if (taking) { taking = null; drawTaking(); return true; }
      const ask = A.openAsk(items());
      return ask ? press(ask, { key: 'Escape', typed: '' }) : false;
    }

    function onClick(event) {
      const row = event.target.closest('.mi');
      if (row) { accept(Number(row.dataset.i)); input.focus(); return true; }
      const pick = event.target.closest('[data-pick]');
      const ask = pick ? A.openAsk(items()) : null;
      if (ask && pick.closest('[data-id]') && pick.closest('[data-id]').dataset.id === ask.id) { press(ask, { key: pick.dataset.pick, typed: '' }); input.focus(); return true; }
      if (event.target.closest('.pm')) { cycleMode(); input.focus(); return true; }
      return false;
    }

    /** What the empty line says: how to answer, how to take over, or nothing special. */
    function placeholder() {
      const work = summary();
      if (work && work.outside) return A.heldHint();
      const ask = A.openAsk(items());
      return ask ? A.askHint(ask) : '';
    }

    return { onKey, onInput, onClick, escape, placeholder, stateFor, remove: () => clearTimeout(filesTimer) };
  }

  root.FlaudeTileWork = { create };
})(self);
