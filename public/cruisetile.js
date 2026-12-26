/**
 * The summary of 巡航 (lib/cruise.js) in a tile of its own: what waits for the person first, then what was put
 * away and what it came to. A press opens a conversation again; 就做這個 says yes to what a finished one still asked.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeCruiseTile = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  const SMALL = 520;
  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const two = (n) => String(n).padStart(2, '0');
  const clock = (at) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
  const HTML = '<div class="frame"><div class="cut" aria-hidden="true"><div class="edge"></div></div><header class="th"><span class="where"><b class="kind">巡航</b><span class="wn">總結</span></span>'
    + '<span class="st"></span><span class="cnow" role="button" title="現在就把停下來的格子都看一次">現在巡一次</span></header><div class="cbody" tabindex="-1"></div></div>'
    + '<div class="label"><i class="dot"></i><span class="nm">巡航總結</span><span class="pl"></span></div>';

  const yesOf = (ask) => `好，就做這個：${ask}`;
  const button = (act, id, label) => `<button type="button" data-act="${act}" data-id="${escapeText(id)}">${escapeText(label)}</button>`;

  function rowHtml(one, away) {
    const said = away ? one.result : one.ask || one.result;
    const more = away && one.ask ? `<p class="cask"><span>它還問：${escapeText(one.ask)}</span>${button('yes', one.id, '就做這個')}</p>` : '';
    return `<li><div class="crow"><b>${escapeText(one.name)}</b><small>${clock(one.at)}</small>${button('open', one.id, away ? '開回來' : '打開')}</div>`
      + `${said ? `<p>${escapeText(said)}</p>` : ''}${more}</li>`;
  }

  /** @param {null|{on:boolean, at:number, running:boolean, waits:object[], shut:object[]}} view */
  function html(view) {
    const { waits = [], shut = [] } = view || {};
    const part = (title, rows, away) => (rows.length ? `<h3>${title} <i>${rows.length}</i></h3><ul>${rows.map((one) => rowHtml(one, away)).join('')}</ul>` : '');
    const none = view && view.running ? '正在看停下來的格子…' : view && view.at ? '沒有等你決定的，也沒有收掉的。' : '還沒巡過。';
    return part('等你決定', waits, false) + part('收掉的', shut, true) || `<p class="cnone">${none}</p>`;
  }

  const stateOf = (view) => (!view ? '' : view.running ? '正在巡…' : [view.at ? `${clock(view.at)} 巡過` : '', view.on ? '自動巡航開著' : '自動巡航關著'].filter(Boolean).join('，'));

  function create(doc, id, { post, onNotice, onFocus }) {
    const el = doc.createElement('section');
    el.className = 'tile filet cruiset';
    el.dataset.id = id;
    el.innerHTML = HTML;
    root.FlaudeFrameCut.attach(el.querySelector('.frame'), el.querySelector('.label'));
    const q = (selector) => el.querySelector(selector);
    let view = null;
    let drawn = '';

    function setView(next) {
      view = next || null;
      q('.st').textContent = stateOf(view);
      const made = html(view);
      if (made !== drawn) { q('.cbody').innerHTML = made; drawn = made; }
    }

    async function act(name, conv, hit) {
      hit.disabled = true;
      try {
        const one = ((view && view.shut) || []).find((row) => row.id === conv);
        if (name === 'yes' && one) await post('/api/send', { conv, text: yesOf(one.ask) });
        await post('/api/open', { id: conv });
      } catch (err) { onNotice(err.message); hit.disabled = false; }
    }

    el.addEventListener('click', (event) => {
      if (event.target.closest('.cnow')) {
        post('/api/cruise/now', {}).then((done) => onNotice(done.failed ? '有幾格問不到 Haiku（額度或登入），先留著' : `巡完了：收了 ${done.shut} 格，${done.waits} 件等你`, !done.failed), (err) => onNotice(err.message));
        return;
      }
      const hit = event.target.closest('button[data-act]');
      if (hit) act(hit.dataset.act, hit.dataset.id, hit);
    });
    el.addEventListener('mousedown', () => onFocus(id));

    function setRect(rect) {
      el.hidden = rect.hidden;
      el.style.left = `${rect.x}px`;
      el.style.top = `${rect.y}px`;
      el.style.width = `${rect.w}px`;
      el.style.height = `${rect.h}px`;
      el.classList.toggle('small', rect.w < SMALL);
      el.classList.toggle('off', Boolean(rect.off));
      el.classList.toggle('part', Boolean(rect.part));
    }

    return {
      el, id, kind: 'cruise', setRect, setView,
      setPlace: (place) => { q('.pl').textContent = place; },
      mayClose: () => true,
      setFocused: (on) => el.classList.toggle('focused', on),
      focus: () => q('.cbody').focus({ preventScroll: true }),
      remove: () => el.remove(),
      // It runs no conversation: what the page asks of one is answered by doing nothing.
      retheme: () => {}, setSetup: () => {}, setWelcome: () => {}, setSummary: () => {}, setItems: () => {}, onItem: () => {}, onDelta: () => {},
      redecorate: () => {}, toggleProcess: () => {}, latest: () => {}, setQuote: () => {}, setCarry: () => {}, carrying: () => null,
      escape: () => {}, offer: () => null, summary: () => null, latestAnswer: () => null, noteSent: () => {},
      draft: () => ({ id, text: '', quote: null, pics: 0 }), setDraft: () => {}, onDisk: () => {}, onSite: () => {},
    };
  }

  return { create, html, stateOf, yesOf };
});
