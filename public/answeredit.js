/**
 * Under an answer card (public/answer.js): 複製, 編輯 and, when something installed can receive text, 送去.
 * 編輯 turns the answer into its markdown in a text area, in place; Esc leaves. The edited text stays with
 * the card for this page's life, marked as edited, and is what copy copies and what is sent. It never
 * changes the conversation: Claude's words are kept as they were, only hidden behind the edit.
 *
 * The card's own children are drawn by public/view.js and may be redrawn; the tools and the edit are added
 * after every draw and hidden by CSS whenever the text is no longer the answer.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeAnswerEdit = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const textFor = (edits, id, original) => (Object.prototype.hasOwnProperty.call(edits, id) ? edits[id] : original);

  /** The edits with this one set; put back exactly as it was, it is no edit at all. */
  function withEdit(edits, id, text, original) {
    const { [id]: gone, ...rest } = edits;
    return text === original ? rest : { ...rest, [id]: text };
  }

  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** @param {boolean} edited @param {boolean} canSend @param {null|{text:string, bad:boolean}} [sent] what came of the last send */
  function toolsHtml(edited, canSend, sent = null) {
    const said = sent ? `<span class="asent${sent.bad ? ' bad' : ''}">${escapeText(sent.text)}</span>` : '';
    return `${said}${edited ? '<span class="aed">已編輯</span>' : ''}<button type="button" class="atl" data-act="copy">複製</button>`
      + '<button type="button" class="atl" data-act="edit">編輯</button>'
      + `${canSend ? '<button type="button" class="atl" data-act="send" title="送去裝好的東西（Alt+S）">送去</button>' : ''}`;
  }

  /**
   * @param {HTMLElement} thread
   * @param {{textOf:(id:string)=>string, mdHtml:(text:string)=>string, canSend:()=>boolean, onSend:(text:string)=>void}} deps
   */
  function create(thread, { textOf, mdHtml, canSend, onSend }) {
    let edits = {};
    let editing = '';
    // What came of sending a card's text: the receiver's word, or why it did not go. For this page's life.
    let sent = {};

    const cards = () => Array.from(thread.querySelectorAll(':scope > .msg.text.answer'));
    const cardOf = (id) => cards().find((card) => card.dataset.id === id) || null;
    const textOfId = (id) => textFor(edits, id, textOf(id));

    function own(card, cls) {
      let found = card.querySelector(`:scope > .${cls}`);
      if (!found) {
        found = card.ownerDocument.createElement('div');
        found.className = cls;
        // The tools stay below the words: an edit goes in above them.
        card.insertBefore(found, card.querySelector(':scope > .atools'));
      }
      return found;
    }

    function decorateOne(card) {
      const id = card.dataset.id;
      const edited = Object.prototype.hasOwnProperty.call(edits, id);
      const shown = edited || editing === id;
      card.classList.toggle('edited', shown);
      card.classList.toggle('sent', Boolean(sent[id]));
      if (shown && editing !== id) {
        const html = mdHtml(edits[id]);
        const box = own(card, 'aedit');
        if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
      } else if (!shown) {
        const box = card.querySelector(':scope > .aedit');
        if (box) box.remove();
      }
      const tools = own(card, 'atools');
      const html = toolsHtml(edited, canSend(), sent[id] || null);
      if (tools.dataset.html !== html) { tools.innerHTML = html; tools.dataset.html = html; }
      // Always last, below the words, also after the card's own parts were drawn again.
      if (card.lastElementChild !== tools) card.appendChild(tools);
    }

    function decorate() { cards().forEach(decorateOne); }

    function leave(id, area) {
      edits = withEdit(edits, id, area.value, textOf(id));
      editing = '';
      const box = cardOf(id) && cardOf(id).querySelector(':scope > .aedit');
      if (box) box.dataset.html = '';
      decorate();
    }

    function edit(id) {
      const card = cardOf(id);
      if (!card || editing) return;
      editing = id;
      decorate();
      const box = own(card, 'aedit');
      box.innerHTML = '';
      box.dataset.html = '';
      const area = card.ownerDocument.createElement('textarea');
      area.className = 'aarea';
      area.value = textOfId(id);
      area.spellcheck = false;
      area.setAttribute('aria-label', '編輯這則回答（Esc 離開，改的只留在這一頁）');
      const fit = () => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; };
      area.addEventListener('input', () => { edits = withEdit(edits, id, area.value, textOf(id)); fit(); });
      area.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        leave(id, area);
      });
      area.addEventListener('blur', () => { if (editing === id) leave(id, area); });
      box.appendChild(area);
      fit();
      area.focus();
    }

    async function copy(button, text) {
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = '已複製';
      } catch { button.textContent = '複製不了'; }
      setTimeout(() => { button.textContent = '複製'; }, 1400);
    }

    /** @returns {boolean} whether the click was on a card's tools */
    function onClick(event) {
      const button = event.target.closest ? event.target.closest('.atl') : null;
      if (!button) return false;
      const id = button.closest('.msg.text').dataset.id;
      if (button.dataset.act === 'copy') copy(button, textOfId(id));
      else if (button.dataset.act === 'edit') edit(id);
      else if (button.dataset.act === 'send') onSend(textOfId(id), id);
      return true;
    }

    /** The newest answer of the thread, as it is to be used: edited if it was. */
    function latest() {
      const last = cards().pop();
      return last ? { text: textOfId(last.dataset.id), card: last.dataset.id } : { text: '', card: '' };
    }

    function noteSent(id, text, bad) {
      sent = { ...sent, [id]: { text, bad: Boolean(bad) } };
      decorate();
    }

    return { decorate, onClick, latest, edit, noteSent, textOf: textOfId, isEditing: () => Boolean(editing) };
  }

  return { create, toolsHtml, textFor, withEdit };
});
