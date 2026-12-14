/**
 * Alt+N: the actions kept on this machine (lib/actions.js): what a person would say for each, its blanks, and
 * how many times it was used. Enter puts a ready sentence into the focused tile's line, for Claude to act on.
 * Tab fills the blanks here and runs the action on the focused tile's project directly: no turn is taken, and it
 * goes only on the person's own Enter (lib/actionroutes.js).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeActions = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const KINDS = { text: '字', color: '顏色', number: '數字', choice: '選一個', path: '路徑', element: '元素' };
  const EMPTY = '還沒有動作。Claude 動手做完一個之後還會再用到的改動，會把它記成動作；記下來的時候那一格會寫「記成動作」。';
  const HEAD = '做過一次的改動，留下來重複用：Enter 把它變成一句話放進這一格，Tab 在這裡填空、直接套在這一格的專案上（不經過 Claude）。';
  const FOOT = {
    list: [['↑↓', '選'], ['Enter', '放進輸入列'], ['Tab', '填空直接套'], ['Esc', '關掉']],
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

  function rowHtml(action, n, at) {
    return `<div class="row${n === at ? ' on' : ''}" role="option" data-n="${n}">`
      + `<div class="rb"><div class="rn">${escapeText(action.says)}</div><div class="ru">${escapeText(`${action.name} · ${blanksOf(action)}`)}</div></div>`
      + `<div class="rr"><span class="ago dim">${escapeText(usedOf(action))}</span></div></div>`;
  }

  function formHtml(action, project) {
    const fields = (action.params || []).map((one, n) => {
      const hint = one.kind === 'choice' ? (one.options || []).join(' / ') : one.hint || KINDS[one.kind] || '';
      return `<div class="line newp-field"><span class="prompt">&gt;</span><label class="ablank" for="actions-b${n}">${escapeText(one.name)}</label>`
        + `<input id="actions-b${n}" data-blank="${escapeText(one.name)}" type="text" spellcheck="false" autocomplete="off" maxlength="2000" value="${escapeText(one.default === undefined ? '' : one.default)}" placeholder="${escapeText(hint)}"></div>`;
    }).join('');
    return `<p class="awhat">${escapeText(action.says)}</p><p class="dim">套在 <b>${escapeText(project)}</b> 上。不經過 Claude，不花回合；套完會列出改了哪些檔案。</p>${fields}<p id="actions-note" class="anote" role="status"></p>`;
  }

  function doneHtml(made) {
    const changed = made.changed || [];
    const list = changed.length ? `<ul class="achanged">${changed.map((one) => `<li>${escapeText(changeWords(one))}</li>`).join('')}</ul>` : '<p class="dim">這次沒有檔案被改到。</p>';
    return `<p class="awhat">套好了：${escapeText(made.says || made.name)}</p><p class="dim">${escapeText(made.project || '')} · 改了 ${changed.length} 個檔案${made.note ? ` · ${escapeText(made.note)}` : ''}</p>${list}`;
  }

  /**
   * @param {Document} doc
   * @param {{get:Function, post:Function, onNotice:(message:string)=>void, onClose:()=>void, focused:()=>{id:string, chat:boolean, project:string}|null, say:(id:string, text:string)=>void}} deps
   *   focused: the tile that has the focus; say: puts a sentence into that tile's line
   */
  function create(doc, { get, post, onNotice, onClose, focused, say }) {
    const $ = (id) => doc.getElementById(id);
    let actions = [];
    let at = 0;
    let state = 'list';

    const isOpen = () => !$('actions').hidden;
    const foot = () => { $('actions-keys').innerHTML = FOOT[state].map(([keys, does]) => `<span><b>${escapeText(keys)}</b> ${escapeText(does)}</span>`).join(''); };

    function drawList() {
      state = 'list';
      $('actions-head').textContent = HEAD;
      $('actions-rows').innerHTML = actions.length ? actions.map((action, n) => rowHtml(action, n, at)).join('') : `<div class="none">${escapeText(EMPTY)}</div>`;
      foot();
      $('actions').querySelector('.sheet').focus();
      const on = $('actions-rows').querySelector('.row.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
    }

    async function open() {
      $('actions').hidden = false;
      $('actions-rows').innerHTML = '<div class="none">正在看…</div>';
      try {
        actions = (await get('/api/actions')).actions || [];
        at = Math.min(at, Math.max(0, actions.length - 1));
        drawList();
      } catch (err) { onNotice(err.message); close(); }
    }

    function close() {
      if (!isOpen()) return;
      $('actions').hidden = true;
      onClose();
    }

    /** Enter in the list: the sentence goes into the focused tile's line; nothing is sent. */
    function choose(n) {
      const action = actions[n];
      const tile = focused();
      if (!action) return;
      if (!tile) { onNotice('先選一格'); return; }
      close();
      say(tile.id, sentenceOf(action));
    }

    /** Tab in the list: the blanks, to run it here on the focused tile's project. */
    function fill(n) {
      const action = actions[n];
      const tile = focused();
      if (!action) return;
      if (!tile || tile.chat) { onNotice('動作套在做事的格子上：先到一格做事的格子（Alt+Shift+Enter）'); return; }
      at = n;
      state = 'form';
      $('actions-head').textContent = '';
      $('actions-rows').innerHTML = formHtml(action, tile.project);
      foot();
      const first = $('actions-rows').querySelector('input');
      if (first) { first.focus(); first.select(); } else $('actions').querySelector('.sheet').focus();
    }

    /** Enter in the form: the person's own key runs it. */
    function run() {
      const action = actions[at];
      const tile = focused();
      if (!action || !tile) return;
      const params = {};
      $('actions-rows').querySelectorAll('input[data-blank]').forEach((input) => { params[input.dataset.blank] = input.value; });
      state = 'running';
      foot();
      $('actions-note').textContent = '在套…';
      $('actions-note').classList.remove('bad');
      post('/api/actions/run', { id: tile.id, name: action.name, params, typed: true }).then((made) => {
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
      const count = actions.length;
      if (event.key === 'Enter') choose(at);
      else if (event.key === 'Tab') fill(at);
      else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) { at = (at + (event.key === 'ArrowDown' ? 1 : -1) + count) % count; drawList(); }
      return true;
    }

    $('actions-rows').addEventListener('click', (event) => {
      const el = event.target.closest('.row');
      if (el && state === 'list') { at = Number(el.dataset.n); choose(at); }
    });
    $('actions').addEventListener('mousedown', (event) => { if (event.target === $('actions')) close(); });

    return { open, close, isOpen, onKey, toggle: () => (isOpen() ? close() : open()) };
  }

  return { create, sentenceOf, blanksOf, usedOf, changeWords, EMPTY };
});
