/**
 * 帶去做事 as a button. A chat's Claude ends an answer that has to be done in a project with one line of a
 * fixed form, `帶去做事：webshop` (lib/chat-prompt.md). Unrecognised, it still reads as a plain sentence;
 * recognised, it is not shown as prose but as a button that does what Alt+G → pick → Enter does, with the
 * project already chosen. It can offer nothing else: the name is only looked up in the projects the
 * server knows, and nothing happens without a click or the key. Runs in the page and in tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeOffer = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // One folder name or none: no spaces, no separators, nothing a shell or a path would read.
  const LINE = /^帶去做事[:：][ \t]*(?:`([^`\s\\/:*?"<>|]*)`|([^`\s\\/:*?"<>|]*))[ \t]*$/;
  const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** @returns {{name:string, body:string}|null} the offer on the answer's last line, and the answer without it */
  function offerOf(text) {
    const lines = String(text || '').replace(/\s+$/, '').split('\n');
    const found = LINE.exec(lines[lines.length - 1].trim());
    if (!found) return null;
    const name = found[1] !== undefined ? found[1] : found[2];
    if (name === '.' || name === '..') return null;
    const above = lines.slice(0, -1);
    // Inside a code block that has not closed, it is code, not an offer.
    if (above.filter((line) => /^\s*```/.test(line)).length % 2 === 1) return null;
    return { name, body: above.join('\n').replace(/\s+$/, '') };
  }

  /** The button; only the chat's latest answer has a live one, the rest are shown spent. */
  function offerHtml(offer, live) {
    const words = offer.name ? `帶去 ${escape(offer.name)} 做事` : '帶去做事';
    return `<p class="offerp"><button type="button" class="offer${live ? ' live' : ''}" data-name="${escape(offer.name)}"${live ? '' : ' disabled'}><span class="ow">${words}</span><kbd>Alt+G</kbd></button></p>`;
  }

  /**
   * What Alt+G (or the button) does now.
   * @param {{chat:boolean, turns:number}} summary  @param {{name:string}|null} offer the live one  @param {string[]} known project names
   * @returns {{kind:'project', name:string}|{kind:'pick'}|{kind:'talk'}|{kind:'none'}}
   */
  function carryPlan(summary, offer, known) {
    if (!summary.chat) return { kind: 'talk' };
    if (!summary.turns) return { kind: 'none' };
    const name = offer && offer.name ? offer.name.toLowerCase() : '';
    const hit = name ? known.find((one) => String(one).toLowerCase() === name) : '';
    return hit ? { kind: 'project', name: hit } : { kind: 'pick' };
  }

  /**
   * The offer that is live in a tile: a chat's, on its latest answer, with nothing after it, once the answer is written.
   * @returns {{id:string, name:string, body:string}|null}
   */
  function liveOffer(items, summary) {
    if (!summary || !summary.chat || summary.mode !== 'idle' || !items.length) return null;
    const last = items[items.length - 1];
    const offer = last.kind === 'text' ? offerOf(last.text) : null;
    return offer ? { id: last.id, ...offer } : null;
  }

  /**
   * The buttons in a thread: only the live one can be pressed. A name that is not one of this machine's
   * projects (`known`, lower case; null until it has been fetched) is offered as the plain 帶去做事.
   */
  function markOffers(container, liveId, known) {
    container.querySelectorAll('.offer').forEach((button) => {
      const holder = button.closest('[data-id]');
      const live = Boolean(holder) && holder.dataset.id === liveId;
      button.classList.toggle('live', live);
      button.disabled = !live;
      const name = button.dataset.name;
      const words = name && (!known || known.includes(name.toLowerCase())) ? `帶去 ${name} 做事` : '帶去做事';
      const label = button.querySelector('.ow');
      if (label && label.textContent !== words) label.textContent = words;
    });
  }

  return { offerOf, offerHtml, carryPlan, liveOffer, markOffers };
});
