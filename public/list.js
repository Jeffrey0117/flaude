/**
 * Alt+U: every conversation as a chat list. A round face in the conversation's colour, its name, and
 * under it how its answer begins; a dot and how long ago when the answer has not been read. Beside
 * the list, the chosen one's last exchange and a line to say the next thing without opening it.
 */
(function (root) {
  const { escapeHtml } = root.FlaudeMd;
  const { createList, wan, baseName } = root.FlaudeView;
  const { underline, ago, faceOf, sortRows } = root.FlaudePreview;
  const { hueOf } = root.FlaudePalette;
  const { listActionOf, LIST_HINTS } = root.FlaudeKeys;
  const looksLikePath = (text) => /^(~|\.{1,2}[\\/]|[a-zA-Z]:[\\/]|[\\/])/.test(text.trim());
  const FIND_HINT = '找一場對話，或貼上資料夾路徑在那裡做事';
  const NAME_HINT = '新的名字，Enter 確定（空的就用回原本的）';

  function rowHtml(row, n, chosen) {
    if (row.kind === 'new') {
      return `<div class="row${chosen ? ' on' : ''}" role="option" data-n="${n}"><span class="face plain">+</span>`
        + `<div class="rb"><div class="rn">在這個資料夾做事</div><div class="ru">${escapeHtml(row.cwd)}</div></div></div>`;
    }
    const unread = row.unreadAt > 0;
    const busy = row.mode === 'chat' || row.mode === 'relay';
    const side = unread ? `<span class="ago">${ago(row.unreadAt, Date.now())}</span><i class="dot"></i>`
      : `<span class="ago dim">${row.open ? `工作區 ${Number(row.space) || 1}` : ago(row.at, Date.now())}</span>`;
    return `<div class="row${chosen ? ' on' : ''}${unread ? ' unread' : ''}${busy ? ' busy' : ''}" role="option" data-n="${n}">`
      + `<span class="face${row.kind === 'session' ? ' plain' : ''}">${escapeHtml(faceOf(row.name))}</span>`
      + `<div class="rb"><div class="rn">${escapeHtml(row.name)}</div><div class="ru">${escapeHtml(underline(row))}</div></div>`
      + `<div class="rr">${side}</div></div>`;
  }

  function headHtml(row) {
    if (!row || row.kind === 'new') return '';
    const where = row.chat ? '聊天' : baseName(row.cwd);
    const bits = [where, row.turns ? `${row.turns} 回合` : '', row.baggage ? `<span class="bag ${escapeHtml(row.level || 'ok')}">行李 ${wan(row.baggage)}</span>` : '']
      .filter(Boolean).join(' · ');
    return `<span class="pn">${escapeHtml(row.name)}</span><span class="pm">${bits}</span>`;
  }

  /**
   * @param {{get:Function, post:Function, onNotice:(message:string)=>void, onClose:()=>void}} deps
   */
  function create(doc, { get, post, onNotice, onClose }) {
    const $ = (id) => doc.getElementById(id);
    const find = $('find');
    const say = $('say');
    const peekList = createList($('peek'));
    let all = [];
    let rows = [];
    let chosenId = '';
    let naming = false;
    let peeked = { id: '', items: [] };
    let peekFrame = 0;

    const isOpen = () => !$('list').hidden;
    const chosen = () => rows.find((row) => row.id === chosenId) || rows[0] || null;

    function build() {
      const typed = naming ? '' : find.value.trim();
      const needle = typed.toLowerCase();
      const fresh = looksLikePath(typed) ? [{ kind: 'new', id: 'new', cwd: typed }] : [];
      const found = looksLikePath(typed) ? [] : sortRows(all)
        .filter((row) => !needle || row.name.toLowerCase().includes(needle) || String(row.cwd || '').toLowerCase().includes(needle)
          || underline(row).toLowerCase().includes(needle));
      rows = fresh.concat(found);
      if (!rows.some((row) => row.id === chosenId)) chosenId = rows.length ? rows[0].id : '';
    }

    function drawPeek() {
      peekFrame = 0;
      const row = chosen();
      $('peek-head').innerHTML = headHtml(row);
      const mine = row && peeked.id === row.id ? peeked.items : [];
      peekList.drawAll(mine.map((item) => ({ ...item, reply: false })), 0);
      $('peek').scrollTop = 0;
    }

    function draw() {
      build();
      $('rows').innerHTML = rows.length ? rows.map((row, n) => rowHtml(row, n, row.id === chosenId)).join('') : '<div class="none">沒有符合的對話</div>';
      // A face takes its conversation's colour; set through the style object, which the page's policy allows.
      $('rows').querySelectorAll('.row').forEach((el) => {
        const row = rows[Number(el.dataset.n)];
        if (row && row.kind === 'conv') el.style.setProperty('--h', hueOf(row.slot).toFixed(1));
      });
      const on = $('rows').querySelector('.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
      $('peek-head').innerHTML = headHtml(chosen());
    }

    async function loadPeek() {
      const row = chosen();
      if (!row || row.kind === 'new') { peeked = { id: '', items: [] }; drawPeek(); return; }
      if (peeked.id !== row.id) { peeked = { id: row.id, items: [] }; drawPeek(); }
      try {
        const got = await get(`/api/peek?id=${encodeURIComponent(row.id)}`);
        if (chosenId === row.id) { peeked = { id: row.id, items: got.items }; drawPeek(); }
      } catch (err) { onNotice(err.message); }
    }

    function choose(id) {
      if (id === chosenId) return;
      chosenId = id;
      draw();
      loadPeek();
    }

    async function refresh() {
      try {
        all = (await get('/api/list')).rows;
        if (!isOpen()) return;
        draw();
        loadPeek();
      } catch (err) { onNotice(err.message); }
    }

    function close() {
      if (!isOpen()) return;
      $('list').hidden = true;
      naming = false;
      onClose();
    }

    function open() {
      $('list').hidden = false;
      naming = false;
      find.value = '';
      find.placeholder = FIND_HINT;
      say.value = '';
      chosenId = '';
      draw();
      find.focus();
      refresh();
    }

    /** Runs something on the server and shows what went wrong, if anything. @returns {Promise<object|null>} its answer, or null */
    async function run(url, body) {
      try { const done = await post(url, body); onNotice(''); return done; } catch (err) { onNotice(err.message); return null; }
    }

    async function openChosen() {
      const row = chosen();
      if (!row) return;
      const done = row.kind === 'new' ? await run('/api/new', { cwd: row.cwd }) : await run('/api/open', { id: row.id });
      if (done) close();
    }

    async function sayToChosen() {
      const row = chosen();
      const text = say.value.trim();
      if (!row || row.kind === 'new' || !text) return;
      say.value = '';
      const sent = await run('/api/send', { conv: row.id, text });
      if (!sent) { say.value = text; return; }
      // A session said to from here becomes one of Flaude's conversations, under a new id: keep it chosen.
      chosenId = sent.conv;
      peeked = { id: sent.conv, items: peeked.items };
      await refresh();
    }

    function startNaming() {
      const row = chosen();
      if (!row || row.kind !== 'conv') { onNotice('先打開它或對它說一句，才能改名字'); return; }
      naming = true;
      find.value = row.name;
      find.placeholder = NAME_HINT;
      find.focus();
      find.select();
    }

    async function finishNaming(keep) {
      const row = chosen();
      const name = find.value;
      naming = false;
      find.value = '';
      find.placeholder = FIND_HINT;
      if (keep && row) await run('/api/rename', { id: row.id, name });
      await refresh();
    }

    async function act(name) {
      const row = chosen();
      if (!row || row.kind === 'new') return;
      if (name === 'rename') { startNaming(); return; }
      if (name === 'fork') { if (await run('/api/fork', { id: row.id })) close(); return; }
      if (row.kind !== 'conv') return;
      if (name === 'read') await run('/api/read', { id: row.id });
      if (name === 'close' && row.open) await run('/api/close', { id: row.id });
      await refresh();
    }

    function step(by) {
      if (rows.length === 0) return;
      const at = Math.max(0, rows.findIndex((row) => row.id === chosenId));
      choose(rows[(at + by + rows.length) % rows.length].id);
    }

    function onFindKey(event) {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        if (naming) finishNaming(true); else openChosen();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!naming) step(event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Tab' && !naming) {
        event.preventDefault();
        say.focus();
      }
    }

    function onSayKey(event) {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); sayToChosen(); }
      else if (event.key === 'Tab') { event.preventDefault(); find.focus(); }
    }

    /** @returns {boolean} whether the key was the list's to take */
    function onKey(event) {
      if (!isOpen()) return false;
      if (event.key === 'Escape') {
        if (naming) finishNaming(false);
        else if (doc.activeElement === say) find.focus();
        else if (find.value) { find.value = ''; draw(); loadPeek(); }
        else close();
        return true;
      }
      const action = listActionOf(event);
      if (action) act(action.name);
      return Boolean(action);
    }

    /** A conversation changed while the list is up: its row follows. */
    function onConv(summary) {
      if (!isOpen() || naming) return;
      const known = all.some((row) => row.id === summary.id);
      all = known ? all.map((row) => (row.id === summary.id ? { ...summary, kind: 'conv' } : row)) : all.concat({ ...summary, kind: 'conv' });
      draw();
    }

    function patchPeek(conv, change) {
      if (!isOpen() || peeked.id !== conv) return;
      peeked = { id: conv, items: change(peeked.items) };
      if (!peekFrame) peekFrame = requestAnimationFrame(drawPeek);
    }

    find.addEventListener('input', () => { if (!naming) { draw(); loadPeek(); } });
    find.addEventListener('keydown', onFindKey);
    say.addEventListener('keydown', onSayKey);
    $('rows').addEventListener('click', (event) => {
      const el = event.target.closest('.row');
      if (!el) return;
      const row = rows[Number(el.dataset.n)];
      if (row.id === chosenId) openChosen(); else choose(row.id);
    });
    $('list').addEventListener('mousedown', (event) => { if (event.target === $('list')) close(); });
    $('list-keys').innerHTML = LIST_HINTS.map(([keys, does]) => `<b>${escapeHtml(keys)}</b> ${escapeHtml(does)}`).join('');

    return {
      open, close, isOpen, onKey, onConv, toggle: () => (isOpen() ? close() : open()),
      onItem: (conv, item) => patchPeek(conv, (items) => (items.some((it) => it.id === item.id)
        ? items.map((it) => (it.id === item.id ? item : it)) : item.kind === 'user' ? [item] : items.concat(item))),
      onDelta: (conv, id, text) => patchPeek(conv, (items) => items.map((it) => (it.id === id ? { ...it, text: it.text + text } : it))),
    };
  }

  root.FlaudeList = { create, looksLikePath };
})(self);
