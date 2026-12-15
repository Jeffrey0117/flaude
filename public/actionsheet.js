/**
 * Alt+N: the actions kept on this machine (lib/actions.js): what a person would say for each, its blanks, and
 * how many times it was used. The line at the top is for saying what is wanted: the actions are ranked against
 * it and their blanks filled from it by plain matching in the page (public/actionsay.js), with no model; Enter
 * shows the one chosen with its blanks filled, and Enter there runs it on the focused tile's project. No turn is
 * taken, and it goes only on the person's own Enter (lib/actionroutes.js). A sentence no action fits can go to
 * the tile as a normal turn. With nothing typed, Enter puts a ready sentence into the tile's line and Tab opens
 * the blanks. The sheet says at its top, all the time, which project it would change.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeActions = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const saying = typeof module === 'object' && module.exports ? require('./actionsay.js') : self.FlaudeActionSay;
  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const KINDS = { text: '字', color: '顏色', number: '數字', choice: '選一個', path: '路徑', element: '元素' };
  const EMPTY = '還沒有動作。Claude 動手做完一個之後還會再用到的改動，會把它記成動作；記下來的時候那一格會寫「記成動作」。';
  const HEAD = '做過一次的改動，留下來重複用。在上面說一句要做什麼，Enter 就把最像的那個填好給你看（不經過 Claude）；什麼都不打，Enter 把選的動作變成一句話放進這一格，Tab 在這裡填空。';
  const NO_MATCH = '沒有合用的動作。';
  const UNDONE = '做過、還沒記成動作';
  const TOO_OLD = '留不住了：太久以前，或不是在這一格做的';
  const FOOT = {
    list: [['↑↓', '選'], ['Enter', '放進輸入列'], ['Tab', '填空直接套'], ['Esc', '關掉']],
    said: [['↑↓', '選'], ['Enter', '填好給我看'], ['Esc', '關掉']],
    none: [['Enter', '交給這一格的 Claude（花一個回合）'], ['Esc', '關掉']],
    form: [['Enter', '套在這個專案上'], ['Tab', '下一個空格'], ['Esc', '回清單']],
    running: [],
    done: [['Enter', '關掉'], ['Esc', '關掉']],
  };

  /** The sentence Enter leaves in a tile's line: the action by name, and each blank ready to be filled. */
  function sentenceOf(action) {
    const blanks = (action.params || []).map((one) => `${one.name} = ${one.default === undefined ? '' : one.default}`);
    return `用 ${action.name} 這個動作（${action.says}）${blanks.length ? `：${blanks.join('、')}` : ''}`;
  }

  /** Under an action's line: its blanks by name and kind. */
  const blanksOf = (action) => (action.params || []).map((one) => `${one.name}（${KINDS[one.kind] || one.kind}${one.optional ? '，可不填' : ''}）`).join(' · ') || '沒有空格';
  const usedOf = (action) => (action.used > 0 ? `用過 ${action.used} 次` : '還沒用過');

  /** One changed file as the sheet says it: its path, whether it is new or gone, and its lines. */
  function changeWords(one) {
    const kind = one.status === 'A' ? '（新的）' : one.status === 'D' ? '（拿掉）' : '';
    const lines = one.added || one.removed ? ` +${one.added} −${one.removed}` : '';
    return `${one.path}${kind}${lines}`;
  }

  /** Under a matched action's line: each blank with the value the sentence gave it, or what is still to fill. */
  function filledOf(action, values = {}, from = {}) {
    return (action.params || []).map((one) => (values[one.name] === undefined ? `${one.name}（${one.optional ? '可不填' : '要填'}）`
      : `${one.name} = ${values[one.name]}${from[one.name] === 'before' ? '（照上次）' : ''}`)).join(' · ') || '沒有空格';
  }

  /** The sentence that asks the tile's Claude to keep a change it made by hand some turns ago. */
  const keepSentence = (one) => `把「${one.said}」那一次的改動記成動作：寫成有空格的 run.js，用 Keep 存起來。`;

  /** A change made by hand that is not an action yet: what was said, how much it changed, and whether it can still be kept. */
  function undoneHtml(one, n, at) {
    const size = `${one.files} 個檔案 +${one.added} −${one.removed}`;
    return `<div class="row${n === at ? ' on' : ''}${one.keepable ? '' : ' gone'}" role="option" data-n="${n}">`
      + `<div class="rb"><div class="rn">${escapeText(one.said)}</div><div class="ru">${escapeText(one.keepable ? `${size} · Enter：請這一格的 Claude 把它記成動作` : `${size} · ${TOO_OLD}`)}</div></div></div>`;
  }

  /** Which project the sheet would change, said at its top the whole time: the focused tile's, or why there is none. */
  function targetHtml(tile) {
    if (!tile) return '<span class="dim">沒有選到格子：先選一格做事的格子。</span>';
    if (tile.chat) return '<span class="dim">現在這一格是聊天，沒有專案可以套；說的話可以交給它。</span>';
    return `<span class="dim">套在</span><b class="aproject">${escapeText(tile.project)}</b>`;
  }

  function rowHtml(action, n, at, match) {
    const under = match ? filledOf(action, match.values, match.from) : blanksOf(action);
    return `<div class="row${n === at ? ' on' : ''}" role="option" data-n="${n}">`
      + `<div class="rb"><div class="rn">${escapeText(action.says)}</div><div class="ru">${escapeText(`${action.name} · ${under}`)}</div></div>`
      + `<div class="rr"><span class="ago dim">${escapeText(usedOf(action))}</span></div></div>`;
  }

  /** @param {object} action  @param {string} project  @param {Object<string,string>} [values] what the typed sentence gave the blanks */
  function formHtml(action, project, values = {}) {
    const fields = (action.params || []).map((one, n) => {
      const hint = one.kind === 'choice' ? (one.options || []).join(' / ') : one.hint || KINDS[one.kind] || '';
      const value = values[one.name] !== undefined ? values[one.name] : one.default === undefined ? '' : one.default;
      return `<div class="line newp-field"><span class="prompt">&gt;</span><label class="ablank" for="actions-b${n}">${escapeText(one.name)}</label>`
        + `<input id="actions-b${n}" data-blank="${escapeText(one.name)}"${one.optional ? ' data-optional="1"' : ''} type="text" spellcheck="false" autocomplete="off" maxlength="2000" value="${escapeText(value)}" placeholder="${escapeText(hint)}"></div>`;
    }).join('');
    return `<p class="awhat">${escapeText(action.says)}</p><p class="dim">套在 <b>${escapeText(project)}</b> 上。不經過 Claude，不花回合；套完會列出改了哪些檔案。</p>${fields}<p id="actions-note" class="anote" role="status"></p>`;
  }

  function doneHtml(made) {
    const changed = made.changed || [];
    const list = changed.length ? `<ul class="achanged">${changed.map((one) => `<li>${escapeText(changeWords(one))}</li>`).join('')}</ul>` : '<p class="dim">這次沒有檔案被改到。</p>';
    return `<p class="awhat">套在 ${escapeText(made.project || '')} 上了：${escapeText(made.says || made.name)}</p><p class="dim">改了 ${changed.length} 個檔案${made.note ? ` · ${escapeText(made.note)}` : ''}</p>${list}`;
  }

  /**
   * @param {Document} doc
   * @param {{get:Function, post:Function, onNotice:(message:string)=>void, onClose:()=>void, focused:()=>{id:string, chat:boolean, project:string}|null, say:(id:string, text:string)=>void}} deps
   *   focused: the tile that has the focus; say: puts a sentence into that tile's line; send: sends one to it as a turn
   */
  function create(doc, { get, post, onNotice, onClose, focused, say, send }) {
    const $ = (id) => doc.getElementById(id);
    let actions = [];
    // What was done by hand on this project and is not an action yet; listed under the actions while nothing is typed.
    let undone = [];
    // What the list shows: every action, or with a sentence typed the ones it could be, each with its blanks filled.
    let shown = [];
    let at = 0;
    let state = 'list';

    const isOpen = () => !$('actions').hidden;
    const typed = () => String($('actions-say').value || '').trim();
    const footOf = () => (state !== 'list' ? state : !typed() ? 'list' : shown.length ? 'said' : 'none');
    const foot = () => { $('actions-keys').innerHTML = FOOT[footOf()].map(([keys, does]) => `<span><b>${escapeText(keys)}</b> ${escapeText(does)}</span>`).join(''); };
    const target = () => { $('actions-target').innerHTML = targetHtml(focused()); };

    const offered = () => (typed() ? [] : undone);
    const undoneRows = () => (offered().length ? `<div class="asection">${escapeText(UNDONE)}</div>${offered().map((one, n) => undoneHtml(one, shown.length + n, at)).join('')}` : '');

    function rowsHtml() {
      if (shown.length) return shown.map((one, n) => rowHtml(one.action, n, at, typed() ? one : null)).join('') + undoneRows();
      if (offered().length) return undoneRows();
      if (typed()) return `<div class="none">${escapeText(NO_MATCH)}<b>Enter</b> 把這句話交給這一格的 Claude，照平常那樣做（花一個回合）。</div>`;
      return `<div class="none">${escapeText(EMPTY)}</div>`;
    }

    function drawList() {
      state = 'list';
      shown = typed() ? saying.rank(typed(), actions) : actions.map((action) => ({ action, values: {}, from: {} }));
      at = Math.min(at, Math.max(0, shown.length + offered().length - 1));
      $('actions-sayline').hidden = false;
      $('actions-head').textContent = typed() ? '' : HEAD;
      $('actions-rows').innerHTML = rowsHtml();
      target();
      foot();
      $('actions-say').focus();
      const on = $('actions-rows').querySelector('.row.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
    }

    async function open() {
      $('actions').hidden = false;
      $('actions-say').value = '';
      $('actions-rows').innerHTML = '<div class="none">正在看…</div>';
      target();
      try {
        const tile = focused();
        const got = await get(`/api/actions${tile && !tile.chat ? `?id=${encodeURIComponent(tile.id)}` : ''}`);
        actions = got.actions || [];
        undone = got.undone || [];
        drawList();
      } catch (err) { onNotice(err.message); close(); }
    }

    function close() {
      if (!isOpen()) return;
      $('actions').hidden = true;
      onClose();
    }

    /** Enter on a sentence no action fits: it goes to the focused tile as a turn like any other, so the sheet is never a dead end. */
    function handOver() {
      const tile = focused();
      if (!tile) { onNotice('先選一格'); return; }
      const sentence = typed();
      close();
      send(tile.id, sentence);
    }

    /** Enter in the list with nothing typed: the sentence goes into the focused tile's line; nothing is sent. */
    function choose(n) {
      const action = shown[n] && shown[n].action;
      const tile = focused();
      const made = offered()[n - shown.length];
      if (made) {
        // A change made by hand: the request to keep it goes into the tile's line, for the person to send.
        if (!made.keepable) { onNotice(TOO_OLD); return; }
        if (!tile) { onNotice('先選一格'); return; }
        close();
        say(tile.id, keepSentence(made));
        return;
      }
      if (!action) return;
      if (!tile) { onNotice('先選一格'); return; }
      close();
      say(tile.id, sentenceOf(action));
    }

    /** The blanks of one, with what the sentence gave them, to run it here on the focused tile's project. */
    function fill(n) {
      const one = shown[n];
      const tile = focused();
      if (!one) return;
      if (!tile || tile.chat) { onNotice('動作套在做事的格子上：先到一格做事的格子（Alt+Shift+Enter）'); return; }
      at = n;
      state = 'form';
      $('actions-sayline').hidden = true;
      $('actions-head').textContent = '';
      $('actions-rows').innerHTML = formHtml(one.action, tile.project, one.values);
      target();
      foot();
      // The first blank still empty is where the person goes on; with all filled, Enter is all that is left.
      const inputs = Array.from($('actions-rows').querySelectorAll('input[data-blank]'));
      const first = inputs.find((input) => !input.value && !input.dataset.optional) || inputs[0];
      if (first && typeof first.focus === 'function') { first.focus(); first.select(); } else $('actions').querySelector('.sheet').focus();
    }

    /** Enter in the form: the person's own key runs it. */
    function run() {
      const action = shown[at] && shown[at].action;
      const tile = focused();
      if (!action || !tile) return;
      const params = {};
      $('actions-rows').querySelectorAll('input[data-blank]').forEach((input) => { params[input.dataset.blank] = input.value; });
      state = 'running';
      foot();
      $('actions-note').textContent = '在套…';
      $('actions-note').classList.remove('bad');
      post('/api/actions/run', { id: tile.id, name: action.name, params, typed: true, ...(typed() ? { said: typed() } : {}) }).then((made) => {
        if (!isOpen()) return;
        state = 'done';
        $('actions-rows').innerHTML = doneHtml(made);
        foot();
        $('actions').querySelector('.sheet').focus();
      }, (err) => {
        if (!isOpen()) return;
        state = 'form';
        foot();
        $('actions-note').textContent = err.message;
        $('actions-note').classList.add('bad');
      });
    }

    function onKey(event) {
      if (!isOpen()) return false;
      if (state === 'running') return true;
      if (event.key === 'Escape') { if (state === 'form') drawList(); else close(); return true; }
      if (state === 'done') { if (event.key === 'Enter') close(); return true; }
      if (state === 'form') {
        if (event.key === 'Enter' && !event.isComposing) { run(); return true; }
        // Typing and Tab belong to the blanks.
        return false;
      }
      const count = shown.length + offered().length;
      if (event.key === 'Enter') {
        // An input method's Enter finishes a word; it is not the person's.
        if (event.isComposing) return false;
        if (!typed()) choose(at); else if (count) fill(at); else handOver();
      } else if (event.key === 'Tab') { if (at < shown.length) fill(at); }
      else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) { at = (at + (event.key === 'ArrowDown' ? 1 : -1) + count) % count; drawList(); }
      // Everything else is typing in the line.
      else return false;
      return true;
    }

    $('actions-say').addEventListener('input', () => { if (state === 'list') { at = 0; drawList(); } });

    $('actions-rows').addEventListener('click', (event) => {
      const el = event.target.closest('.row');
      if (el && state === 'list') { at = Number(el.dataset.n); if (typed()) fill(at); else choose(at); }
    });
    $('actions').addEventListener('mousedown', (event) => { if (event.target === $('actions')) close(); });

    return { open, close, isOpen, onKey, toggle: () => (isOpen() ? close() : open()) };
  }

  return { create, sentenceOf, keepSentence, blanksOf, filledOf, targetHtml, usedOf, changeWords, EMPTY };
});
