/**
 * What makes a running tool line look alive: its seconds, counted once a second for the lines that are running
 * and on screen, and how long it took once it is done. The sweep and the tick are drawn by prose.css.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeLive = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const TICK_MS = 1000;

  /** When an item was written: its id carries it (lib/conversation.js); 0 when it does not. */
  function madeAt(item) {
    const made = /^i([0-9a-z]+)-/.exec(String(item && item.id));
    return made ? parseInt(made[1], 36) : 0;
  }

  /** "4 秒", "1 分 15 秒"; nothing in the first second, when a count would only flicker. */
  function elapsedText(ms) {
    const secs = Math.floor(ms / 1000);
    if (secs < 1) return '';
    return secs < 60 ? `${secs} 秒` : `${Math.floor(secs / 60)} 分 ${secs % 60} 秒`;
  }

  /** How long a finished tool took, said only when it was long enough to notice. */
  function tookText(ms) {
    if (!(ms >= 1000)) return '';
    return ms < 10000 ? `${(ms / 1000).toFixed(1)} 秒` : elapsedText(ms);
  }

  /** Counts the seconds on every running line that can be seen; a hidden page or tile is left alone. */
  function startTicking(doc) {
    const tick = () => {
      if (doc.hidden) return;
      const now = Date.now();
      doc.querySelectorAll('.toolrow.running .tsec[data-from]').forEach((el) => {
        if (!el.closest('.toolrow').offsetParent) return;
        const text = elapsedText(now - Number(el.dataset.from));
        if (el.textContent !== text) el.textContent = text;
      });
    };
    tick();
    return setInterval(tick, TICK_MS);
  }

  return { madeAt, elapsedText, tookText, startTicking };
});
