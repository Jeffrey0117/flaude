/**
 * Where a tile's thread stands while Claude writes. The thread does not chase the answer:
 *
 * - When he sends, his sentence goes to the top of the view and stays there ('pin'); the answer is
 *   written below it and runs past the bottom without the view moving. Room under the thread makes
 *   that possible while the answer is still short.
 * - While the end is out of sight a pill says so (`↓ 還在寫`, or `↓ 寫完了`); pressing it goes to
 *   the end and keeps up with it ('end'), as does scrolling down to the end himself.
 * - His own scroll (up, or reading on down) ends following ('free'): from then on nothing that is
 *   drawn, folded or loaded moves the row he is reading.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeFollow = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // How far below the top of the view his sentence stands.
  const MARGIN = 12;
  // Within this of the end counts as at the end.
  const NEAR = 8;

  /** @param {Array<{id:string, top:number, height:number}>} rows @returns {{id:string, offset:number}|null} */
  function anchorOf(rows, top) {
    const row = rows.find((one) => one.top + one.height > top);
    return row ? { id: row.id, offset: row.top - top } : null;
  }

  /** Where the view has to be for the anchored row to stand where it stood; null when it is gone. */
  function topFor(anchor, rows) {
    const row = anchor && rows.find((one) => one.id === anchor.id);
    return row ? row.top - anchor.offset : null;
  }

  const roomFor = ({ view, sentenceTop, contentEnd }) => Math.max(0, Math.round(view - (contentEnd - sentenceTop) - MARGIN));

  /** What is below the view, not counting the empty room: the pill's words, or '' when the end is in sight. */
  function pillOf({ busy, top, view, height, room }) {
    if (height - room - top - view <= NEAR) return '';
    return busy ? '↓ 還在寫' : '↓ 寫完了';
  }

  /** The view went up only because it cannot go as far as before (the view got taller, the thread shorter). */
  const isClamp = ({ top, was, view, height }) => top < was && Math.abs(top - (height - view)) <= 1;

  /** @returns {'end'|'free'} the mode after a scroll that was his, not the page's, whatever it was before */
  function modeAfterScroll(_mode, { top, view, height, room }) {
    if (room === 0 && height - top - view <= NEAR) return 'end';
    return 'free';
  }

  /**
   * @param {HTMLElement} scroller @param {HTMLElement} thread its rows are the children with a data-id
   * @param {{room:HTMLElement, pill:HTMLElement, busy:()=>boolean}} parts
   */
  function create(scroller, thread, { room, pill, busy }) {
    let mode = 'end';
    let pinId = '';
    let waitingAfter = null;
    let anchor = null;
    let ours = -1;

    // Where a row is laid out, in the scroller's own coordinates: offsets, not the box on screen, so a row that is
    // still rising into place (a transform) is measured where it will stand.
    function layoutTop(node) {
      let top = 0;
      let at = node;
      while (at && at !== scroller) { top += at.offsetTop; at = at.offsetParent; }
      return top;
    }

    function rows() {
      // Older rows drawn later sit one level down, in the block they were loaded with (public/view.js).
      return [...thread.querySelectorAll(':scope > [data-id], :scope > :not([data-id]) > [data-id]')].map((node) => {
        return { id: node.dataset.id, top: layoutTop(node), height: node.offsetHeight, user: node.classList.contains('msg') && node.classList.contains('user') };
      }).filter((row) => row.height > 0);
    }

    const roomNow = () => room.offsetHeight;
    const shape = () => ({ top: scroller.scrollTop, view: scroller.clientHeight, height: scroller.scrollHeight, room: roomNow() });

    function setTop(top) {
      scroller.scrollTop = top;
      ours = scroller.scrollTop;
    }

    function drawPill() {
      const words = pillOf({ ...shape(), busy: busy() });
      pill.hidden = !words;
      if (pill.textContent !== words) pill.textContent = words;
    }

    /** A scroll the page did not make is his: it decides the mode before anything is drawn over it. */
    function noticeHim() {
      if (ours < 0 || Math.abs(scroller.scrollTop - ours) <= 1) return;
      if (!isClamp({ ...shape(), was: ours })) mode = modeAfterScroll(mode, shape());
      ours = scroller.scrollTop;
      anchor = anchorOf(rows(), scroller.scrollTop);
    }

    function pinNewSentence(all) {
      if (waitingAfter === null) return;
      const users = all.filter((row) => row.user);
      const last = users[users.length - 1];
      if (!last || last.id === waitingAfter) return;
      waitingAfter = null;
      pinId = last.id;
      mode = 'pin';
    }

    /** After anything was drawn, folded, loaded or resized: put the view where the mode says. */
    function settle() {
      if (!scroller.clientHeight) return;
      noticeHim();
      let all = rows();
      pinNewSentence(all);
      const pinned = all.find((row) => row.id === pinId);
      const end = all.length ? Math.max(...all.map((row) => row.top + row.height)) : 0;
      const roomPx = pinned && mode !== 'end' ? roomFor({ view: scroller.clientHeight, sentenceTop: pinned.top, contentEnd: end }) : 0;
      if (roomNow() !== roomPx) { room.style.height = `${roomPx}px`; all = rows(); }
      if (mode === 'end') setTop(scroller.scrollHeight);
      else if (mode === 'pin' && pinned) setTop(all.find((row) => row.id === pinId).top - MARGIN);
      else { const top = topFor(anchor, all); if (top !== null && Math.abs(top - scroller.scrollTop) > 0.5) setTop(top); }
      ours = scroller.scrollTop;
      anchor = anchorOf(all, scroller.scrollTop);
      drawPill();
    }

    /** He is sending: the sentence that comes after `lastUserId` goes to the top when it is drawn. */
    function sent(lastUserId) { waitingAfter = lastUserId || ''; }

    function toEnd() {
      mode = 'end';
      pinId = '';
      settle();
    }

    scroller.addEventListener('scroll', () => { noticeHim(); drawPill(); }, { passive: true });
    // A wheel turned up leaves the pin at once, before a frame of the answer can put the view back.
    scroller.addEventListener('wheel', (event) => { if (event.deltaY < 0 && mode !== 'free') { mode = 'free'; anchor = anchorOf(rows(), scroller.scrollTop); } }, { passive: true });
    pill.addEventListener('click', toEnd);
    if (typeof ResizeObserver === 'function') {
      const watcher = new ResizeObserver(() => settle());
      watcher.observe(thread);
      watcher.observe(scroller);
    }

    return { settle, sent, toEnd, mode: () => mode };
  }

  return { create, anchorOf, topFor, roomFor, pillOf, modeAfterScroll, isClamp, MARGIN };
});
