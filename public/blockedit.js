/**
 * The controls on a block: 複製 · 編輯 · 送去 at the top right of every code block and quote (drawn by public/md.js),
 * and 存檔 on an answer card. 編輯 turns that block's text into a text area in place; Esc or leaving it keeps the
 * edit, marked on the block, and copy and send take the edited text. An edit never changes the conversation:
 * Claude's words stay as they were. Edits are kept with the conversation on the server (lib/answerkeep.js), by
 * answer and block, so they survive a reload and are the same on every page.
 *
 * Under the newest answer, while it waits on the person, the buttons that answer it (public/nod.js).
 *
 * Under an answer card there is only what happened to it: where it was saved (the name opens a file tile) and what
 * a send said.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeBlockEdit = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  const BLOCK_KINDS = ['code', 'quote'];
  const has = (map, key) => Boolean(map) && Object.prototype.hasOwnProperty.call(map, key);
  const editKey = (msg, i) => `${msg}:${i}`;
  const textFor = (edits, msg, i, original) => (has(edits, editKey(msg, i)) ? edits[editKey(msg, i)] : original);
  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  /** A block's own text, as it is edited and sent: a quote without its > marks. */
  const originalOf = (block) => (block.type === 'quote' ? block.raw.replace(/^\s*>\s?/gm, '') : block.raw);

  /** A block's first line that says something, for choosing among several. */
  function blockLabel(text) {
    const line = String(text).split('\n').map((one) => one.trim()).find(Boolean) || '';
    return line.length > 60 ? `${line.slice(0, 60)}…` : line;
  }

  const SENTENCE_END = /[。！？!?]/;

  /** The sentence around `mark` in one piece of text: from the end of the one before to its own end. */
  function sentenceAround(text, at, length) {
    const before = Math.max(...['。', '！', '？', '!', '?', '\n'].map((p) => text.lastIndexOf(p, at - 1))) + 1;
    const rest = text.slice(at + length);
    const end = rest.search(SENTENCE_END);
    return { from: before, to: end === -1 ? text.length : at + length + end + 1 };
  }

  /**
   * The sentences a card's rows answer, numbered where they stand (①②), so each row is read with what is around
   * its sentence. The closing question is already coloured (public/md.js); a sentence from the middle is coloured here.
   * A sentence not found in one piece of text (bold in the middle of it) is not marked: its row shows the sentence instead.
   * @returns {string[]} the keys marked in the answer
   */
  function markSentences(card, rows) {
    card.querySelectorAll('.nw').forEach((span) => { const parent = span.parentNode; span.replaceWith(...span.childNodes); parent.normalize(); });
    card.querySelectorAll('.blk .ask[data-k]').forEach((ask) => { delete ask.dataset.k; });
    const placed = [];
    rows.filter((row) => row.key).forEach((row) => {
      if (row.close) {
        const blocks = card.querySelectorAll(':scope > .blk');
        const ask = blocks.length ? blocks[blocks.length - 1].querySelector('.ask:not(.nw)') : null;
        if (ask) { ask.dataset.k = row.key; placed.push(row.key); }
        return;
      }
      const walker = card.ownerDocument.createTreeWalker(card, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.data.indexOf(row.mark);
        // Not inside a sentence marked already: the same words twice are two sentences.
        if (at === -1 || !node.parentElement.closest('.blk') || node.parentElement.closest('pre, .nods, .nw')) continue;
        const { from, to } = sentenceAround(node.data, at, row.mark.length);
        const range = card.ownerDocument.createRange();
        range.setStart(node, from);
        range.setEnd(node, to);
        const span = card.ownerDocument.createElement('span');
        span.className = 'ask nw';
        span.dataset.k = row.key;
        range.surroundContents(span);
        placed.push(row.key);
        break;
      }
    });
    return placed;
  }

  /** @param {null|{text:string, bad:boolean}} sent @param {string} savedPath */
  function noteHtml(sent, savedPath) {
    const saved = savedPath
      ? `<span class="asaved">已存檔 · <span class="fl" data-path="${escapeText(savedPath)}">${escapeText(savedPath.split(/[\\/]/).pop())}</span></span>` : '';
    const said = sent ? `<span class="asent${sent.bad ? ' bad' : ''}">${escapeText(sent.text)}</span>` : '';
    return saved + said;
  }

  /**
   * @param {HTMLElement} thread
   * @param {{blocksOf:(msg:string)=>Array, textOf:(msg:string)=>string, quoteHtml:(text:string)=>string, canSend:()=>boolean,
   *   onSend:(text:string, msg:string)=>void, setEdit:(msg:string, i:number, text:string|null)=>Promise, onSave:(msg:string)=>void,
   *   onError:(message:string)=>void, nodsFor?:(msg:string)=>Array, onNod?:(nod:object)=>void}} deps
   */
  function create(thread, deps) {
    let edits = {};
    let saved = {};
    let sent = {};
    let editing = '';
    // The rows drawn under each card, by card, and what is picked in each while there are several.
    let nodded = {};
    // The rows each pick was made among: rows read differently start with nothing picked.
    let picks = {};
    let placed = {};
    // An edit on its way to the server: what the server says meanwhile is from before it.
    let inflight = 0;

    const doc = thread.ownerDocument;
    const blockOf = (msg, i) => deps.blocksOf(msg)[i] || null;
    const currentText = (msg, i) => { const block = blockOf(msg, i); return block ? textFor(edits, msg, i, originalOf(block)) : ''; };
    const contentOf = (blk) => blk.querySelector(':scope > pre > code') || blk.querySelector(':scope > blockquote');

    function showBlock(blk, msg) {
      const i = Number(blk.dataset.i);
      const key = editKey(msg, i);
      if (key === editing) return;
      const edited = has(edits, key);
      const el = contentOf(blk);
      blk.classList.toggle('edited', edited);
      if (!el) return;
      if (edited && el.dataset.shown !== edits[key]) { el.textContent = edits[key]; el.dataset.shown = edits[key]; }
      if (!edited && el.dataset.shown !== undefined) {
        const block = blockOf(msg, i);
        delete el.dataset.shown;
        if (!block) return;
        if (block.type === 'code') el.textContent = block.raw; else el.innerHTML = deps.quoteHtml(block.raw);
      }
    }

    function showCard(card) {
      const msg = card.dataset.id;
      let save = card.querySelector(':scope > .asv');
      if (!save) {
        save = doc.createElement('button');
        save.type = 'button';
        save.className = 'asv';
        save.title = '存成 markdown 檔（Alt+Shift+S）';
        save.textContent = '存檔';
      }
      // After the card's own parts (public/view.js patches those by place, and drops what comes after them).
      const html = noteHtml(sent[msg] || null, saved[msg] || '');
      let note = card.querySelector(':scope > .anote');
      if (!html && note) { note.remove(); note = null; }
      if (html && !note) { note = doc.createElement('div'); note.className = 'anote'; }
      if (note && note.dataset.html !== html) { note.innerHTML = html; note.dataset.html = html; }
      const nods = deps.nodsFor ? deps.nodsFor(msg) : [];
      const was = nodded[msg] || [];
      nodded = { ...nodded, [msg]: nods };
      const sig = JSON.stringify(nods);
      if (nods.length && picks[msg] && picks[msg].sig !== sig) picks = { ...picks, [msg]: null };
      if (sig !== JSON.stringify(was) || (placed[msg] || []).length !== card.querySelectorAll('[data-k]').length) placed = { ...placed, [msg]: markSentences(card, nods) };
      const nodHtml = nods.length && root.FlaudeNod ? root.FlaudeNod.nodsHtml(nods, pickedIn(msg), placed[msg] || []) : '';
      let row = card.querySelector(':scope > .nods');
      if (!nodHtml && row) { row.remove(); row = null; }
      if (nodHtml && !row) { row = doc.createElement('div'); row.className = 'nods'; }
      if (row && row.dataset.html !== nodHtml) { row.innerHTML = nodHtml; row.dataset.html = nodHtml; }
      const tail = [row, save, note].filter(Boolean);
      const end = Array.from(card.children).slice(-tail.length);
      if (end.some((el, n) => el !== tail[n])) tail.forEach((el) => card.appendChild(el));
    }

    function decorate() {
      thread.classList.toggle('cansend', deps.canSend());
      thread.querySelectorAll(':scope > .msg.text').forEach((msgEl) => {
        msgEl.querySelectorAll(':scope > .blk.b-code, :scope > .blk.b-quote').forEach((blk) => showBlock(blk, msgEl.dataset.id));
      });
      thread.querySelectorAll(':scope > .msg.text.answer').forEach(showCard);
      // A card that is no longer the answer (the turn went on) keeps no 存檔 of its own.
      thread.querySelectorAll(':scope > .msg.text:not(.answer) > .asv, :scope > .msg.text:not(.answer) > .nods').forEach((el) => el.remove());
      thread.querySelectorAll(':scope > .msg.text:not(.answer)').forEach((card) => { if (card.querySelector('.nw, .ask[data-k]')) markSentences(card, []); });
    }

    function setEdit(msg, i, text) {
      const key = editKey(msg, i);
      const { [key]: gone, ...rest } = edits;
      edits = text === null ? rest : { ...rest, [key]: text };
      inflight += 1;
      Promise.resolve(deps.setEdit(msg, i, text)).catch((err) => deps.onError(err.message)).finally(() => { inflight -= 1; });
    }

    function leave(msg, i, blk, area) {
      const block = blockOf(msg, i);
      const original = block ? originalOf(block) : '';
      editing = '';
      area.remove();
      blk.classList.remove('editing');
      setEdit(msg, i, area.value === original ? null : area.value);
      decorate();
    }

    function edit(msg, i, blk) {
      if (editing) return;
      editing = editKey(msg, i);
      blk.classList.add('editing');
      const area = doc.createElement('textarea');
      area.className = 'barea';
      area.value = currentText(msg, i);
      area.spellcheck = false;
      area.setAttribute('aria-label', '編輯這個區塊（Esc 離開；改的只用在複製和送去，對話不變）');
      const fit = () => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; };
      area.addEventListener('input', fit);
      area.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        area.blur();
      });
      area.addEventListener('blur', () => { if (editing === editKey(msg, i)) leave(msg, i, blk, area); });
      blk.appendChild(area);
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

    const pickedIn = (msg) => (picks[msg] ? picks[msg].map : {});

    /** One row: a press answers. Several: a press picks, 送出 answers all that is picked in one message. */
    function pressNod(button) {
      const msg = button.closest('.msg.text').dataset.id;
      const rows = nodded[msg] || [];
      const mine = pickedIn(msg);
      if (!deps.onNod || !rows.length) return;
      if (button.dataset.go) {
        const picked = root.FlaudeNod.pickedOf(rows, mine);
        if (picked.length) deps.onNod({ text: root.FlaudeNod.combined(picked) });
        return;
      }
      const row = rows[Number(button.dataset.r)];
      if (!row) return;
      if (button.dataset.c === 'edit') { deps.onNod({ edit: true, quote: row.quote }); return; }
      const c = Number(button.dataset.c);
      if (rows.length === 1) { deps.onNod({ text: row.choices[c].text, quote: row.quote }); return; }
      const r = Number(button.dataset.r);
      const { [r]: had, ...rest } = mine;
      picks = { ...picks, [msg]: { sig: JSON.stringify(rows), map: had === c ? rest : { ...rest, [r]: c } } };
      decorate();
    }

    /** @returns {boolean} whether the click was on a block's or a card's controls */
    function onClick(event) {
      const target = event.target.closest ? event.target : null;
      if (!target) return false;
      const nod = target.closest('.nods .nod');
      if (nod) { pressNod(nod); return true; }
      const save = target.closest('.asv');
      if (save) { deps.onSave(save.closest('.msg.text').dataset.id); return true; }
      const button = target.closest('.btl > .cp');
      if (!button) return false;
      const blk = button.closest('.blk');
      const msg = button.closest('.msg.text').dataset.id;
      const i = Number(button.dataset.i);
      if (button.dataset.act === 'copy') copy(button, currentText(msg, i));
      else if (button.dataset.act === 'edit') edit(msg, i, blk);
      else if (button.dataset.act === 'send') deps.onSend(currentText(msg, i), msg);
      return true;
    }

    /** The newest answer, and its code blocks and quotes as they are to be used (edited, if they were). */
    function latest() {
      const card = Array.from(thread.querySelectorAll(':scope > .msg.text.answer')).pop();
      if (!card) return { text: '', card: '', blocks: [] };
      const msg = card.dataset.id;
      const blocks = deps.blocksOf(msg).map((block, i) => ({ block, i })).filter(({ block }) => BLOCK_KINDS.includes(block.type))
        .map(({ i }) => { const text = currentText(msg, i); return { i, text, label: blockLabel(text) }; });
      return { text: deps.textOf(msg), card: msg, blocks };
    }

    /** The block being chosen for 送去, outlined in the thread; null takes the outline away. */
    function outline(msg, i) {
      thread.querySelectorAll('.blk.chosen').forEach((el) => el.classList.remove('chosen'));
      if (i === null || i === undefined) return;
      const card = Array.from(thread.querySelectorAll(':scope > .msg.text')).find((el) => el.dataset.id === msg);
      const blk = card ? card.querySelector(`:scope > .blk[data-i="${i}"]`) : null;
      if (!blk) return;
      blk.classList.add('chosen');
      blk.scrollIntoView({ block: 'nearest' });
    }

    /** What the server keeps: the edits and the saved answers, said with the conversation. */
    function fromServer(nextEdits, nextSaved) {
      if (!inflight) edits = nextEdits || {};
      saved = nextSaved || {};
      decorate();
    }

    function noteSent(msg, text, bad) {
      sent = { ...sent, [msg]: { text, bad: Boolean(bad) } };
      decorate();
    }

    return { decorate, onClick, textAt: currentText, latest, outline, fromServer, noteSent, isEditing: () => Boolean(editing) };
  }

  return { create, editKey, textFor, noteHtml, sentenceAround, blockLabel, originalOf, BLOCK_KINDS };
});
