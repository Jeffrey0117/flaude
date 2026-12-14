/**
 * Alt+K: what is installed in Flaude, in one sheet. Enter (or its number) opens a thing's page as a window
 * beside Flaude; N adds a site by typing its name and address; X twice removes one. Things that can be sent
 * text are written in <data>/installed.json by hand (README). The list and the bar marks share one view.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeKitSheet = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const NONE = '還沒有裝任何東西。按 N 加一個網站，它會在 Flaude 旁邊開成自己的視窗。'
    + '能收字的（Alt+S 送去）寫在資料夾裡的 installed.json，寫法在 README。';
  const KEY_HINTS = [['↑↓', '選'], ['Enter', '打開'], ['1…9', '直接打開那一個'], ['N', '加一個網站'], ['X', '拿掉（按兩次）'], ['Esc', '關掉']];

  const hostOf = (url) => { try { return new URL(url).host; } catch { return ''; } };

  /** The small line under a name: what the thing does, and its status or why its status cannot be read. */
  function underOf(thing, view) {
    const word = (view.status || {})[thing.name];
    const trouble = (view.trouble || {})[thing.name];
    return [thing.open ? `視窗 · ${hostOf(thing.open)}` : '', thing.sends ? '可以送去' : '',
      word || '', trouble ? `狀態讀不到：${trouble}` : ''].filter(Boolean).join(' · ');
  }

  function markOf(mark) {
    return mark && typeof mark === 'object' ? `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${escapeText(mark.path)}"/></svg>` : escapeText(mark);
  }

  function rowsHtml(view, at, removing) {
    const things = view.things || [];
    if (!things.length) return `<div class="none">${escapeText(NONE)}</div>`;
    return things.map((thing, n) => {
      const sure = removing === thing.name ? '<div class="rr"><span class="ago">再按一次 X 拿掉</span></div>' : `<div class="rr"><span class="ago dim">${n < 9 ? n + 1 : ''}</span></div>`;
      return `<div class="row${n === at ? ' on' : ''}" role="option" data-n="${n}"><span class="face plain kmark">${markOf(thing.mark)}</span>`
        + `<div class="rb"><div class="rn">${escapeText(thing.name)}</div><div class="ru">${escapeText(underOf(thing, view))}</div></div>${sure}</div>`;
    }).join('');
  }

  /**
   * @param {Document} doc
   * @param {{post:Function, onNotice:(message:string)=>void, onClose:()=>void, openThing:(thing:object)=>void}} deps
   */
  function create(doc, { post, onNotice, onClose, openThing }) {
    const $ = (id) => doc.getElementById(id);
    const line = $('kit-line');
    const say = $('kit-say');
    let view = { things: [], problems: [], status: {}, trouble: {}, lit: {} };
    let at = 0;
    let removing = '';
    let adding = null;

    const isOpen = () => !$('kit').hidden;

    function draw() {
      const things = view.things || [];
      at = Math.min(at, Math.max(0, things.length - 1));
      $('kit-rows').innerHTML = rowsHtml(view, at, removing);
      const problems = view.problems || [];
      $('kit-state').textContent = problems.length ? `installed.json 有 ${problems.length} 項沒讀進來：${problems.join('；')}` : '';
      line.hidden = !adding;
      $('kit-prompt').textContent = adding && adding.name ? '網址' : '名字';
    }

    function setView(next) {
      view = next;
      if (isOpen()) draw();
    }

    function close() {
      if (!isOpen()) return;
      $('kit').hidden = true;
      adding = null;
      removing = '';
      onClose();
    }

    function open() {
      $('kit').hidden = false;
      at = 0;
      removing = '';
      adding = null;
      draw();
      $('kit').querySelector('.sheet').focus();
    }

    function openAt(n) {
      const thing = (view.things || [])[n];
      if (!thing) return;
      close();
      openThing(thing);
    }

    function startAdding() {
      adding = { name: '' };
      draw();
      say.value = '';
      say.placeholder = '這個網站叫什麼（會顯示在上面那條列）';
      say.focus();
    }

    async function change(pathname, body) {
      try {
        const next = await post(pathname, { ...body, typed: true });
        setView(next);
        return true;
      } catch (err) {
        onNotice(err.message);
        return false;
      }
    }

    async function stepAdding() {
      const text = say.value.trim();
      if (!text) return;
      if (!adding.name) {
        adding = { name: text };
        draw();
        say.value = '';
        say.placeholder = 'https://…';
        return;
      }
      const name = adding.name;
      if (await change('/api/installed/add', { name, url: text })) {
        adding = null;
        draw();
        at = Math.max(0, (view.things || []).findIndex((one) => one.name === name));
        draw();
        $('kit').querySelector('.sheet').focus();
      }
    }

    async function remove() {
      const thing = (view.things || [])[at];
      if (!thing) return;
      if (removing !== thing.name) { removing = thing.name; draw(); return; }
      removing = '';
      await change('/api/installed/remove', { name: thing.name });
    }

    function onAddingKey(event) {
      if (event.key === 'Escape') { adding = null; draw(); $('kit').querySelector('.sheet').focus(); return true; }
      if (event.key === 'Enter' && !event.isComposing) { stepAdding(); return true; }
      return event.altKey;
    }

    /** @returns {boolean} whether the key was the sheet's: while it is up, every key is */
    function onKey(event) {
      if (!isOpen()) return false;
      if (adding) return onAddingKey(event);
      const count = (view.things || []).length;
      if (event.code !== 'KeyX') removing = '';
      if (event.key === 'Escape') close();
      else if (event.key === 'Enter') openAt(at);
      else if (/^Digit[1-9]$/.test(event.code) && !event.altKey) openAt(Number(event.code.slice(5)) - 1);
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { at = count ? (at + (event.key === 'ArrowDown' ? 1 : -1) + count) % count : 0; draw(); }
      else if (event.code === 'KeyN' && !event.altKey) startAdding();
      else if (event.code === 'KeyX' && !event.altKey) remove();
      else draw();
      return true;
    }

    $('kit-rows').addEventListener('click', (event) => {
      const el = event.target.closest('.row');
      if (el) openAt(Number(el.dataset.n));
    });
    $('kit').addEventListener('mousedown', (event) => { if (event.target === $('kit')) close(); });
    $('kit-keys').innerHTML = KEY_HINTS.map(([keys, does]) => `<span><b>${escapeText(keys)}</b> ${escapeText(does)}</span>`).join('');

    return { open, close, isOpen, onKey, setView, openAt, view: () => view };
  }

  return { create, underOf, rowsHtml, NONE };
});
