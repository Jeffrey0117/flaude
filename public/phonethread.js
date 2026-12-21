/**
 * One conversation on the phone: its thread (drawn as the desk draws it, public/view.js), the line to say
 * something, a stop button while it works, and the question it asks, answered with a tap. A permission is
 * allowed once or not at all: "always" is for the desk. A long press on a block copies it or quotes it.
 */
(function (root) {
  const Face = root.FlaudePhoneFace;
  const A = root.FlaudeAsking;
  const { createList } = root.FlaudeView;
  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const BLOCK = 'p, pre, li, blockquote, table, h1, h2, h3, h4, .msg.user';
  const LINE_PX = 26;
  const LINE_PAD = 28;
  // How often a conversation running in a terminal is read again while it is open here.
  const TERM_LOOK_MS = 4000;

  /**
   * @param {Document} doc
   * @param {{get:Function, post:Function, card:object, onNotice:(text:string)=>void, rowOf:(id:string)=>object|null}} deps
   */
  function create(doc, { get, post, card, onNotice, rowOf, carry = () => {} }) {
    const $ = (id) => doc.getElementById(id);
    const thread = $('thread');
    const line = $('say');
    let id = '';
    let items = [];
    let partial = false;
    let quote = '';
    let answering = { askId: '', state: null };
    let sending = false;
    const list = createList(thread, { scroller: $('thread-scroll'), onMore: () => foldAgain(), askState: (ask) => (ask.askId === answering.askId ? answering.state : null) });

    const pics = root.FlaudePhonePics.create(doc, { card, onNotice, line });

    const row = () => rowOf(id);
    const nearEnd = () => { const el = $('thread-scroll'); return el.scrollHeight - el.scrollTop - el.clientHeight < 80; };

    /** The item at the top of the screen and where it stands, so a thread drawn again can be put back under the reader's eyes. */
    function placeRead() {
      const top = $('thread-scroll').getBoundingClientRect().top;
      const node = Array.from(thread.children).find((one) => one.getBoundingClientRect().bottom > top);
      return node ? { id: node.dataset.id, at: node.getBoundingClientRect().top } : null;
    }
    function backTo(place) {
      const node = place && Array.from(thread.children).find((one) => one.dataset.id === place.id);
      if (node) $('thread-scroll').scrollTop += node.getBoundingClientRect().top - place.at;
    }

    const toolsOf = (node) => Array.from(node.querySelectorAll('details'));
    /** What he opened or folded himself (a tool's result, a helper's steps), by item and by its place in it. */
    let folds = [];
    function onFold(summary) {
      const one = summary.parentElement;
      const holder = summary.closest('[data-id]');
      if (!holder || one.tagName !== 'DETAILS') return;
      const mine = { id: holder.dataset.id, n: toolsOf(holder).indexOf(one), open: !one.open };
      folds = folds.filter((other) => other.id !== mine.id || other.n !== mine.n).concat(mine);
    }
    function foldAgain() {
      if (!folds.length) return;
      const byId = new Map(Array.from(thread.children).map((node) => [node.dataset.id, node]));
      folds.forEach(({ id: item, n, open: was }) => { const one = byId.has(item) ? toolsOf(byId.get(item))[n] : null; if (one) one.open = was; });
    }
    const toEnd = () => { $('thread-scroll').scrollTop = $('thread-scroll').scrollHeight; };
    // The chat's button to carry it to work is not for the phone; one already answered stays.
    const dropOffers = () => thread.querySelectorAll('.offerp').forEach((one) => { if (!one.querySelector('.rep')) one.remove(); });

    function draw(follow) {
      const place = follow ? null : placeRead();
      list.drawAll(items, 0, { keep: !follow });
      foldAgain();
      // The desk's "always" choice is not offered here (the server refuses it from a phone anyway).
      const open = A.openAsk(items);
      if (open && open.form === 'permit' && open.always) thread.querySelectorAll('.ask.open button[data-pick="2"]').forEach((button) => button.closest('li').remove());
      $('thread-cut').hidden = !partial;
      // 帶去做事 is no button here: the chat asks, and a 要 typed back carries it over by itself.
      const live = root.FlaudeOffer.liveOffer(items, row());
      dropOffers();
      if (live) {
        const holder = thread.querySelector(`[data-id="${CSS.escape(String(live.id))}"]`);
        const where = live.name ? ` ${escapeText(live.name)} ` : '專案';
        if (holder) holder.insertAdjacentHTML('beforeend', `<p class="carry-ask">要帶去${where}做事嗎？回「要」就自動開好，直接跳過去。</p>`);
      }
      drawBar();
      // Again after the frame: the view finishes some blocks (code, diffs) only once they are on the page.
      if (follow) { toEnd(); root.requestAnimationFrame(toEnd); }
      else backTo(place);
    }

    /** Over the thread, as in the list: work's project first, what it is about under it. Work has a ground of its own above and below. */
    function drawHead(r) {
      const kind = Face.kindOf(r);
      const about = r ? Face.subjectOf(r) : '';
      $('thread-name').textContent = kind.work ? kind.place : about;
      $('thread-kind').innerHTML = kind.work ? `<b>${kind.word}</b> ${escapeText(about)}` : kind.word;
      $('view-thread').classList.toggle('work', kind.work);
    }

    /** Under the thread: the open question's buttons, the quote going along, stop while it works. */
    function drawBar() {
      const open = A.openAsk(items);
      const choices = Face.phoneChoices(open);
      $('ask-bar').innerHTML = choices.map((one) => `<button type="button" class="ask-act ${one.choice}" data-choice="${one.choice}">${escapeText(one.says)}</button>`).join('');
      $('ask-bar').hidden = choices.length === 0;
      $('quote-chip').hidden = !quote;
      $('quote-text').textContent = quote;
      const busy = Boolean(row() && row().mode && row().mode !== 'idle');
      const can = Face.canSay(row());
      $('composer').hidden = !can;
      // The stop button takes width from the line: what is typed there wraps anew.
      if ($('stop').hidden === busy) { $('stop').hidden = !busy; fit(); }
      $('read-only').hidden = can || !id;
      const app = row() && row().app;
      $('read-only').innerHTML = app
        ? `這一場是 Claude App 開的，在那邊回。 <a class="to-app" href="${escapeText(app)}">到 Claude App 回覆 →</a>`
        : '這一場現在開在電腦的終端機裡。那邊關掉後，這裡就能回。';
      const live = !open && root.FlaudeOffer.liveOffer(items, row());
      line.placeholder = open ? A.askHint(open).replace(/Enter/g, '送出') : live ? '回「要」就帶去做事' : Face.kindOf(row()).hint;
    }

    /** A conversation in a terminal sends nothing here as it goes: its record is read again, now and then. */
    async function refresh() {
      const at = id;
      if (!at || !Face.inTerminal(row()) || root.document.hidden) return;
      try {
        const got = await get(`/api/peek?id=${encodeURIComponent(at)}`);
        if (at !== id || !got.items) return;
        if (JSON.stringify(got.items) === JSON.stringify(items)) return;
        const follow = nearEnd();
        items = got.items;
        draw(follow);
      } catch { /* the next look tries again */ }
    }
    setInterval(refresh, TERM_LOOK_MS);

    async function open(next) {
      id = next;
      pics.show(id);
      quote = '';
      answering = { askId: '', state: null };
      items = [];
      folds = [];
      partial = false;
      draw(true);
      const r = row();
      drawHead(r);
      const kept = root.FlaudePhone && root.FlaudePhone.itemsOf(id);
      if (kept) { items = kept; draw(true); } else {
        try {
          const got = await get(`/api/peek?id=${encodeURIComponent(id)}`);
          if (id !== next) return;
          items = got.items || [];
          partial = true;
          draw(true);
        } catch (err) { onNotice(err.message); }
      }
      if (Face.canSay(r)) post('/api/read', { id }).catch(() => undefined);
    }

    function fit() {
      line.style.setProperty('height', 'auto');
      const size = Face.lineHeightFor(line.scrollHeight, LINE_PX, LINE_PAD);
      line.style.setProperty('height', `${size.px}px`);
      line.classList.toggle('scrolls', size.scrolls);
    }

    /** @returns {Promise<boolean>} whether the answer went */
    async function answer(send) {
      const open = A.openAsk(items);
      if (!open || sending) return false;
      sending = true;
      let went = true;
      try { await post('/api/answer', { conv: id, ask: open.askId, ...send }); onNotice(''); } catch (err) { went = false; onNotice(err.message); }
      sending = false;
      return went;
    }

    /** The send button, or Enter on a keyboard that has one. With a question open, the words answer it. */
    async function say() {
      const text = line.value.trim();
      const open = A.openAsk(items);
      if (open && text) {
        const step = A.askStep(open, answering.askId === open.askId ? answering.state : A.startState(open), { key: 'Enter', typed: text });
        if (step.send) {
          const typed = line.value;
          line.value = '';
          fit();
          const went = await answer(step.send);
          // Not sent: the words are put back, and why stays on the screen.
          if (!went && !line.value) { line.value = typed; fit(); }
          // An answer is words only: the pictures wait for the next sentence, and that is said.
          if (went && pics.count()) onNotice('回答只帶字，圖還留著，下一句再送');
          return;
        }
      }
      if (!text && !quote && !pics.count()) return;
      if (sending) return;
      if (pics.reading()) { onNotice('圖片還在處理，等一下再送'); return; }
      const live = !open && !quote && !pics.count() && Face.saysYes(text) && root.FlaudeOffer.liveOffer(items, row());
      if (live) { line.value = ''; fit(); carry(id, live.name); return; }
      sending = true;
      const going = { typed: line.value, quote, pics: pics.all() };
      const count = going.pics.length;
      $('composer').classList.toggle('sending', count > 0);
      try {
        await post('/api/send', { conv: id, text: Face.withMarks(text, count), typed: true, ...(quote ? { quote } : {}), ...Face.picsBody(going.pics) });
        // Pictures take a while to go: only what went is taken off the line, not what was added meanwhile.
        if (line.value === going.typed) line.value = '';
        if (quote === going.quote) quote = '';
        pics.sent(going.pics);
        fit();
        drawBar();
      } catch (err) { onNotice(count ? `${err.message}（圖還在，可以再送一次）` : err.message); }
      $('composer').classList.remove('sending');
      sending = false;
    }

    function pick(n) {
      const open = A.openAsk(items);
      if (!open) return;
      const state = answering.askId === open.askId ? answering.state : A.startState(open);
      const step = A.askStep(open, state, { key: String(n), typed: '' });
      if (!step.handled) return;
      if (step.send && step.send.choice === 'always') { onNotice('手機上只能允許這一次'); return; }
      answering = { askId: open.askId, state: step.state };
      if (step.send) answer(step.send); else draw(false);
    }

    /** A long press on a block: copy it, or say something about it. */
    function onHold(target) {
      const block = target.closest ? target.closest(BLOCK) : null;
      if (!block || !thread.contains(block)) return;
      const text = block.innerText.trim();
      if (!text) return;
      const copy = { label: '複製', run: () => navigator.clipboard.writeText(text).then(() => onNotice('複製了'), () => onNotice('這個瀏覽器不讓網頁複製')) };
      const ask = { label: '問這一段', run: () => { quote = text.slice(0, 20000); drawBar(); line.focus(); } };
      card.open({ title: '這一段', note: text.length > 140 ? `${text.slice(0, 140)}…` : text, actions: Face.canSay(row()) ? [ask, copy] : [copy] });
    }

    // ----- what comes from the server -----
    function onItems(conv, next) { if (conv === id) { const follow = partial || items.length === 0 || nearEnd(); items = next; partial = false; draw(follow); } }
    function onItem(conv, item) { if (conv === id) { const follow = nearEnd(); items = Face.withItem(items, item); draw(follow); } }
    /** Words arriving touch their own item only: a long thread is not drawn again for each of them. */
    function onDelta(conv, itemId, text) {
      if (conv !== id) return;
      const follow = nearEnd();
      items = Face.withDelta(items, itemId, text);
      const item = items.find((one) => one.id === itemId);
      if (!item) return;
      list.draw(item, 0);
      dropOffers();
      if (follow) toEnd();
    }
    function onConv(summary) { if (summary && summary.id === id) { drawHead(summary); drawBar(); } }

    line.addEventListener('input', fit);
    line.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && root.matchMedia('(hover: hover)').matches) { event.preventDefault(); say(); } });
    $('send').addEventListener('click', say);
    $('stop').addEventListener('click', () => post('/api/stop', { id }).catch((err) => onNotice(err.message)));
    $('quote-drop').addEventListener('click', () => { quote = ''; drawBar(); });
    $('ask-bar').addEventListener('click', (event) => { const button = event.target.closest('[data-choice]'); if (button) answer({ choice: button.dataset.choice }); });
    thread.addEventListener('click', (event) => { const summary = event.target.closest('summary'); if (summary) onFold(summary); });
    thread.addEventListener('click', (event) => { const button = event.target.closest('button[data-pick]'); if (button) pick(Number(button.dataset.pick)); });
    root.FlaudePhoneCard.onLongPress(thread, onHold);

    return { open, onItems, onItem, onDelta, onConv, current: () => id,
      atEnd: nearEnd, toEnd };
  }

  root.FlaudePhoneThread = { create };
})(self);
