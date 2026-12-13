/**
 * The time sheet: the card behind the bar's time item (click it, or Alt+H), and from the card the record
 * of every day. What is shown is made by public/timeface.js from what the server read out of Claude Code's
 * own transcripts (lib/worklog.js). Nothing here changes anything: it is a look.
 *
 *   card  → D: every day · J: today's results · Esc: close
 *   days  → ↑ ↓ choose · Enter: open the day · Esc: back to the card
 *   a day → ← →: the day before, the day after · Esc: back to the days
 */
(function (root) {
  const Face = root.FlaudeTimeFace;
  const { escapeHtml } = root.FlaudeMd;
  const KEYS = {
    card: [['D', '每一天的紀錄'], ['J', '今天的結果'], ['Esc', '關']],
    days: [['↑↓', '選'], ['Enter', '打開那一天'], ['Esc', '回卡片']],
    day: [['←→', '前一天、後一天'], ['Esc', '回每一天']],
  };
  const REFRESH_MS = 30000;

  /** @param {{get:Function, onNotice:(message:string)=>void, onClose:()=>void, openBoard:()=>void}} deps openBoard: today's results */
  function create(doc, { get, onNotice, onClose, openBoard }) {
    const $ = (id) => doc.getElementById(id);
    const veil = $('time');
    const body = $('time-body');
    let mode = 'card';
    let days = [];
    let at = 0;
    let date = '';
    let timer = 0;
    const isOpen = () => !veil.hidden;
    const chosen = () => days[days.length - 1 - at] || null;

    function show(html, title) {
      body.innerHTML = html;
      $('time-cap').textContent = title;
      $('time-keys').innerHTML = KEYS[mode].map(([keys, does]) => `<span><b>${escapeHtml(keys)}</b> ${escapeHtml(does)}</span>`).join('');
    }
    const failed = (err) => { onNotice(err.message); };

    function card() {
      mode = 'card';
      return get('/api/time').then((summary) => { if (isOpen() && mode === 'card') show(Face.cardHtml(summary, summary.counts || { done: 0, total: 0 }), `時間 · ${Face.dayName(summary.today.date)}`); }, failed);
    }
    function list() {
      mode = 'days';
      return get('/api/time/days').then((got) => {
        if (!isOpen() || mode !== 'days') return;
        days = got.days;
        at = Math.max(0, Math.min(at, days.length - 1));
        show(Face.daysHtml(days, at), '時間 · 每一天');
        const on = body.querySelector('.tr.on');
        if (on) on.scrollIntoView({ block: 'nearest' });
      }, failed);
    }
    function open(which) {
      mode = 'day';
      date = which;
      return get(`/api/time/day?date=${encodeURIComponent(which)}`).then((got) => {
        if (!isOpen() || mode !== 'day' || date !== which) return;
        show(Face.recordHtml(got.record), `時間 · ${got.record ? got.record.title : Face.dayName(which)}`);
        body.scrollTop = 0;
      }, failed);
    }
    /** From an open day to the recorded day before or after it. */
    function stepDay(dir) {
      const index = days.findIndex((one) => one.date === date);
      const next = days[index + dir];
      if (index === -1 || !next) return;
      at = days.length - 1 - (index + dir);
      open(next.date);
    }

    function close() {
      if (!isOpen()) return;
      veil.hidden = true;
      clearInterval(timer);
      onClose();
    }
    function start() {
      veil.hidden = false;
      at = 0;
      show('<p class="tq">…</p>', '時間');
      card();
      clearInterval(timer);
      // The card is a look at something that moves: it is read again while it stands open.
      timer = setInterval(() => { if (mode === 'card') card(); }, REFRESH_MS);
      $('time-sheet').focus();
    }

    function onKey(event) {
      if (!isOpen()) return false;
      if (event.altKey && event.code === 'KeyH') { close(); return true; }
      // The browser's own keys (reload, copy, the tools) stay the browser's.
      if (event.ctrlKey || event.metaKey || event.altKey) return false;
      const key = event.key;
      if (key === 'Escape') { if (mode === 'card') close(); else if (mode === 'days') card(); else list(); return true; }
      if (mode === 'card' && (key === 'd' || key === 'D' || key === 'Enter')) { at = 0; list(); return true; }
      if (mode === 'card' && (key === 'j' || key === 'J')) { close(); openBoard(); return true; }
      if (mode === 'days' && (key === 'ArrowDown' || key === 'ArrowUp')) {
        at = Math.max(0, Math.min(at + (key === 'ArrowDown' ? 1 : -1), days.length - 1));
        show(Face.daysHtml(days, at), '時間 · 每一天');
        const on = body.querySelector('.tr.on');
        if (on) on.scrollIntoView({ block: 'nearest' });
        return true;
      }
      if (mode === 'days' && key === 'Enter') { if (chosen()) open(chosen().date); return true; }
      if (mode === 'day' && (key === 'ArrowLeft' || key === 'ArrowRight')) { stepDay(key === 'ArrowLeft' ? -1 : 1); return true; }
      if (mode === 'day' && (key === 'ArrowDown' || key === 'ArrowUp')) { body.scrollBy({ top: key === 'ArrowDown' ? 80 : -80 }); return true; }
      return key.length === 1 || key === 'Enter' || key === 'Tab';
    }

    body.addEventListener('click', (event) => {
      const row = event.target.closest('.tr[data-date]');
      if (row && mode === 'days') { at = days.length - 1 - days.findIndex((one) => one.date === row.dataset.date); open(row.dataset.date); }
    });
    veil.addEventListener('mousedown', (event) => { if (event.target === veil) close(); });

    return { isOpen, close, onKey, toggle: () => (isOpen() ? close() : start()) };
  }

  root.FlaudeTime = { create };
})(self);
