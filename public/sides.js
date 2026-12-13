/**
 * The columns beside the tiles: what codex and agy answered to the focused tile's last sentence.
 * One set of columns for the whole page; they follow the focus. Alt+O folds them away, and the foot
 * of the page still says how each one is doing.
 *
 * A column with no answer to show says in one line what the model is doing: in line, answering (with
 * the seconds), out of quota until when, or that it did not answer this time. That is the model's
 * own state, not an error of the conversation, so it is never red.
 */
(function (root) {
  const { createList } = root.FlaudeView;
  const { escapeHtml } = root.FlaudeMd;
  const STATUS = { waiting: '排隊', running: '回答中', none: '沒回答', resting: '休息中' };
  const SHUT_KEY = 'flaude.sides.shut';
  const TICK_MS = 1000;
  const blank = (name) => ({ name, status: 'idle', text: '', why: '', note: '', since: 0 });
  const isBusy = (col) => col.status === 'running' || col.status === 'waiting';
  const seconds = (col) => (col.since > 0 ? `${Math.max(0, Math.round((Date.now() - col.since) / 1000))} 秒` : '');

  /** @param {{onQuote:(quote:{text:string, source:string})=>void}} deps */
  function create(doc, { onQuote }) {
    const holder = doc.getElementById('sides');
    const badge = doc.getElementById('models');
    let names = [];
    let panels = {};
    let columns = {};
    let conv = '';
    let shut = false;
    let timer = 0;
    try { shut = localStorage.getItem(SHUT_KEY) === '1'; } catch { /* a page without storage just starts open */ }

    const column = (name) => (columns[conv] && columns[conv][name]) || blank(name);

    function drawBadge() {
      badge.innerHTML = names.map((name) => {
        const { status } = column(name);
        const sign = status === 'running' || status === 'waiting' ? '<span class="spin"></span>' : status === 'done' ? '●' : status === 'none' || status === 'resting' ? '–' : '';
        return `<span class="mb ${escapeHtml(status)}">${escapeHtml(name)} ${sign}</span>`;
      }).join('');
    }

    /** The line that stands where the answer will be. Everything in it is escaped: `why` is the CLI's own words. */
    function stateHtml(name, col) {
      if (col.status === 'running') return `<span class="spin"></span> ${escapeHtml(name)} 正在回答… <span class="secs">${seconds(col)}</span>`;
      if (col.status === 'waiting') return `<span class="spin"></span> ${escapeHtml(name)} 排隊中，一次只跑一個 <span class="secs">${seconds(col)}</span>`;
      const note = escapeHtml(col.note || `${name} 這次沒回答`);
      return col.why ? `<details title="${escapeHtml(col.why)}"><summary>${note}</summary><pre>${escapeHtml(col.why)}</pre></details>` : note;
    }

    function drawOne(name) {
      const panel = panels[name];
      if (!panel) return;
      const col = column(name);
      const state = panel.el.querySelector('.state');
      const quiet = col.status === 'none' || col.status === 'resting';
      panel.el.querySelector('.st').textContent = STATUS[col.status] || '';
      panel.el.classList.toggle('busy', isBusy(col));
      state.hidden = !isBusy(col) && !quiet;
      state.className = `state${isBusy(col) ? ' busy' : ''}`;
      // The same line is left alone, so one the person has opened stays open.
      const html = state.hidden ? '' : stateHtml(name, { ...col, since: 0 });
      if (state.dataset.html !== html) { state.innerHTML = state.hidden ? '' : stateHtml(name, col); state.dataset.html = html; }
      panel.list.drawAll(col.status === 'done' && col.text ? [{ id: name, kind: 'text', text: col.text, era: 0 }] : [], 0);
    }

    /** Once a second while a model is in line or answering, only the seconds change. */
    function tick() {
      names.forEach((name) => {
        const col = column(name);
        const secs = panels[name] ? panels[name].el.querySelector('.state .secs') : null;
        if (secs && isBusy(col)) secs.textContent = seconds(col);
      });
    }

    function draw() {
      // Nothing asked of them for this tile yet: no empty frames standing beside it.
      holder.hidden = shut || !names.some((name) => column(name).status !== 'idle');
      names.forEach(drawOne);
      drawBadge();
      const busy = names.some((name) => isBusy(column(name)));
      if (busy && !timer) timer = setInterval(tick, TICK_MS);
      if (!busy && timer) { clearInterval(timer); timer = 0; }
    }

    /** One panel per model this machine has; with none there is no column at all. */
    function setModels(list) {
      if (list.join() === names.join()) return;
      names = list.slice();
      holder.textContent = '';
      panels = Object.fromEntries(names.map((name) => {
        const el = doc.createElement('section');
        el.className = 'side';
        el.dataset.col = name;
        el.innerHTML = `<div class="frame"><header class="th"><span class="where">${escapeHtml(name)}</span><span class="st"></span></header>`
          + '<div class="scroll" tabindex="-1"><div class="state" role="status" hidden></div><div class="thread"></div></div></div>';
        holder.appendChild(el);
        return [name, { el, list: createList(el.querySelector('.thread')) }];
      }));
      draw();
    }

    function onColumn(col) {
      columns = { ...columns, [col.conv]: { ...columns[col.conv], [col.name]: col } };
      if (col.conv === conv) draw();
    }

    function onClick(event) {
      const button = event.target.closest('.re, .cp');
      const side = button ? button.closest('.side') : null;
      if (!side) return;
      const text = panels[side.dataset.col].list.blockAt(button);
      if (!text) return;
      if (button.classList.contains('re')) { onQuote({ text, source: side.dataset.col }); return; }
      navigator.clipboard.writeText(text).then(() => { button.textContent = '已複製'; }, () => { button.textContent = '複製不了'; });
      setTimeout(() => { button.textContent = '複製'; }, 1400);
    }

    function toggle() {
      shut = !shut;
      try { localStorage.setItem(SHUT_KEY, shut ? '1' : '0'); } catch { /* not remembered, still folded for now */ }
      draw();
    }

    holder.addEventListener('click', onClick);

    return {
      setModels, onColumn, toggle,
      setAll: (all) => { columns = { ...columns, ...all }; draw(); },
      setConv: (id) => { conv = id; draw(); },
    };
  }

  root.FlaudeSides = { create };
})(self);
