/**
 * Alt+S, 送去: the text of an answer goes to an installed thing that takes text. What goes is the selection
 * in an answer, or else the focused tile's latest answer (edited, if it was). The sheet asks which thing (when
 * there is more than one), then each of its choices (fetched from it as the sheet opens them), then shows
 * exactly what will go where, the text editable there too; Enter sends. Only this key press sends: the server
 * takes it only from the page, marked typed (lib/installedsend.js).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeSendSheet = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const NONE = '沒有能收字的東西。能收字的寫在資料夾裡的 installed.json（寫法在 README），Alt+K 看裝了什麼。';

  /** "送去 Poster · 帳號 shop-main · 什麼時候 現在": the destination and every choice, in words. */
  function whereLine(name, options, chosen) {
    const words = options.map((one) => {
      const choice = one.choices.find((c) => c.value === chosen[one.key]);
      return `${one.label} ${choice ? choice.label : chosen[one.key]}`;
    });
    return [`送去 ${name}`].concat(words).join(' · ');
  }

  const firstStep = (receivers) => (receivers.length === 0 ? 'none' : receivers.length === 1 ? 'options' : 'pick');

  /** @returns {null|{text:string, card:string}} the selection in an answer, else the latest answer */
  function sourceOf({ selected, selectedCard, latest }) {
    if (selected && selected.trim()) return { text: selected, card: selectedCard };
    return latest && latest.text && latest.text.trim() ? { text: latest.text, card: latest.card } : null;
  }

  const rowHtml = (n, at, face, name, under) => `<div class="row${n === at ? ' on' : ''}" role="option" data-n="${n}"><span class="face plain kmark">${face}</span>`
    + `<div class="rb"><div class="rn">${escapeText(name)}</div>${under ? `<div class="ru">${escapeText(under)}</div>` : ''}</div></div>`;

  /**
   * @param {Document} doc
   * @param {{post:Function, receivers:()=>object[], onClose:()=>void, onResult:(source:object, text:string, bad:boolean)=>void}} deps
   */
  function create(doc, { post, receivers, onClose, onResult }) {
    const $ = (id) => doc.getElementById(id);
    const area = $('sendto-text');
    let state = null;

    const isOpen = () => !$('sendto').hidden;

    function draw() {
      const { step } = state;
      $('sendto-rows').hidden = step === 'confirm' || step === 'sending';
      $('sendto-confirm').hidden = !(step === 'confirm' || step === 'sending');
      if (step === 'none') $('sendto-rows').innerHTML = `<div class="none">${escapeText(NONE)}</div>`;
      if (step === 'pick') $('sendto-rows').innerHTML = state.things.map((one, n) => rowHtml(n, state.at, escapeText(typeof one.mark === 'string' ? one.mark : '•'), one.name, '')).join('');
      if (step === 'options') {
        const option = state.options[state.asking];
        $('sendto-rows').innerHTML = option ? option.choices.map((c, n) => rowHtml(n, state.at, String(n + 1), c.label, '')).join('') || `<div class="none">${escapeText(option.error || '沒有可以選的')}</div>` : '<div class="none">正在拿選項…</div>';
      }
      if (step === 'confirm' || step === 'sending') $('sendto-where').textContent = whereLine(state.thing.name, state.options, state.chosen);
      $('sendto-cap').textContent = step === 'options' && state.options[state.asking] ? `送去 ${state.thing.name} · ${state.options[state.asking].label}` : '送去';
      $('sendto-state').textContent = step === 'sending' ? '正在送…' : '';
      $('sendto-keys').innerHTML = (step === 'confirm' ? [['Enter', '送出'], ['Shift+Enter', '換行'], ['Esc', '返回']] : [['↑↓', '選'], ['Enter', '就這個'], ['Esc', '返回']])
        .map(([keys, does]) => `<span><b>${escapeText(keys)}</b> ${escapeText(does)}</span>`).join('');
    }

    function close() {
      if (!isOpen()) return;
      $('sendto').hidden = true;
      state = null;
      onClose();
    }

    function confirm() {
      state = { ...state, step: 'confirm' };
      draw();
      area.value = state.source.text;
      area.focus();
      area.setSelectionRange(0, 0);
      area.scrollTop = 0;
    }

    async function choose(thing) {
      state = { ...state, thing, step: 'options', options: [], asking: 0, chosen: {}, at: 0 };
      draw();
      let options = [];
      try { options = (await post('/api/installed/options', { name: thing.name, typed: true })).options; } catch (err) { onResult(state.source, err.message, true); close(); return; }
      if (!state) return;
      state = { ...state, options };
      if (!options.length) confirm(); else draw();
    }

    function open(source) {
      const things = receivers();
      state = { source, things, step: firstStep(things), at: 0, options: [], asking: 0, chosen: {} };
      $('sendto').hidden = false;
      draw();
      $('sendto').querySelector('.sheet').focus();
      if (state.step === 'options') choose(things[0]);
    }

    function pickRow(n) {
      if (state.step === 'pick' && state.things[n]) { choose(state.things[n]); return; }
      if (state.step !== 'options') return;
      const option = state.options[state.asking];
      const choice = option && option.choices[n];
      if (!choice) return;
      const chosen = { ...state.chosen, [option.key]: choice.value };
      state = { ...state, chosen, asking: state.asking + 1, at: 0 };
      if (state.asking >= state.options.length) confirm(); else draw();
    }

    async function send() {
      const text = area.value;
      if (!text.trim()) return;
      state = { ...state, step: 'sending' };
      draw();
      const { source, thing, chosen } = state;
      try {
        const done = await post('/api/installed/send', { name: thing.name, text, options: chosen, typed: true });
        onResult(source, done.said, false);
      } catch (err) {
        onResult(source, err.message, true);
      }
      close();
    }

    const rowsCount = () => (state.step === 'pick' ? state.things.length : state.step === 'options' && state.options[state.asking] ? state.options[state.asking].choices.length : 0);

    /** @returns {boolean} whether the key was the sheet's: while it is up, every key is */
    function onKey(event) {
      if (!isOpen() || !state) return false;
      if (state.step === 'sending') return true;
      if (state.step === 'confirm') {
        if (event.key === 'Escape') { close(); return true; }
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { send(); return true; }
        // Typing and Shift+Enter belong to the text; an Alt key meant for the tiles behind goes nowhere.
        return event.altKey;
      }
      const count = rowsCount();
      if (event.key === 'Escape') close();
      else if (event.key === 'Enter') pickRow(state.at);
      else if (/^Digit[1-9]$/.test(event.code) && !event.altKey) pickRow(Number(event.code.slice(5)) - 1);
      else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) { state = { ...state, at: (state.at + (event.key === 'ArrowDown' ? 1 : -1) + count) % count }; draw(); }
      return true;
    }

    $('sendto-rows').addEventListener('click', (event) => {
      const el = event.target.closest('.row');
      if (el && state) pickRow(Number(el.dataset.n));
    });
    $('sendto').addEventListener('mousedown', (event) => { if (event.target === $('sendto')) close(); });

    return { open, close, isOpen, onKey };
  }

  return { create, whereLine, firstStep, sourceOf, NONE };
});
