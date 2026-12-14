/**
 * The turn's own progress. While Claude works, a thin line under the tile's top edge in the tile's colour
 * creeps on and breathes; when the answer lands it runs out to full and fades. The baggage figure in the
 * header is a small gauge that fills as the conversation grows, yellow and then red at the same thresholds as
 * the figure itself. The movement is in style.css; here, what state each is in.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeTurnLine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // The full gauge when the server has not said where this conversation relays: the red level of lib/baggage.js.
  const USUAL_RELAY = 350000;

  const wan = (n) => (n >= 10000 ? `${Math.round(n / 10000)} 萬` : String(Math.round(n)));

  /** @returns {{fill:number, level:string, text:string}|null} null when there is no baggage to show */
  function gaugeOf({ baggage, relayAt, level }) {
    if (!(baggage > 0)) return null;
    const fill = Math.min(1, baggage / (relayAt > 0 ? relayAt : USUAL_RELAY));
    return { fill: Math.round(fill * 1000) / 1000, level: level || 'ok', text: `行李 ${wan(baggage)}` };
  }

  const gaugeHtml = () => '<span class="bn"></span><span class="gauge" aria-hidden="true"><i></i></span>';

  /** 'work' while busy, 'land' at the moment a turn ends, '' otherwise; a page just opened (was unknown) never lands. */
  function phaseOf(wasBusy, busy) {
    if (busy) return 'work';
    return wasBusy === true ? 'land' : '';
  }

  /** Draws the baggage into the header's .bag: empty when there is none, so the dot before it goes too. */
  function drawGauge(bag, summary) {
    const gauge = gaugeOf(summary);
    if (!gauge) { if (bag.textContent) bag.textContent = ''; bag.className = 'bag'; return; }
    if (!bag.querySelector('.gauge')) bag.innerHTML = gaugeHtml();
    bag.querySelector('.bn').textContent = gauge.text;
    bag.querySelector('.gauge i').style.transform = `scaleX(${gauge.fill})`;
    bag.className = `bag${gauge.level === 'ok' ? '' : ` ${gauge.level}`}`;
  }

  /** Moves the top line into its phase. Landing starts from where the creeping line is now, then runs to full. */
  function drawLine(line, phase) {
    const bar = line.firstElementChild;
    if (phase === 'work') {
      if (!line.classList.contains('work')) { line.classList.remove('land'); line.classList.add('work'); }
      return;
    }
    if (phase !== 'land') return;
    // Held where the breathing line is now (its length and its brightness), then let go into the landing.
    const now = getComputedStyle(bar);
    bar.style.transform = now.transform;
    bar.style.opacity = now.opacity;
    line.classList.remove('work');
    void bar.offsetWidth;
    line.classList.add('land');
    bar.style.transform = '';
    bar.style.opacity = '';
    const done = () => { line.classList.remove('land'); bar.removeEventListener('transitionend', done); };
    bar.addEventListener('transitionend', (event) => { if (event.propertyName === 'opacity') done(); });
    setTimeout(done, 2000);
  }

  return { gaugeOf, gaugeHtml, phaseOf, drawGauge, drawLine };
});
