/**
 * A test run drawn, not printed: a bar of cells (green passed, red failed, grey skipped), the counts and the
 * time beside it, and the first failures by name. The run is read on the server (lib/testrun.js); the output
 * as printed stays in the tool line's fold. Classes only: the page's rules drop style attributes.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeTestBar = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const SHARE = 100;
  const FRESH_MS = 6000;
  const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** One letter per cell: the run's own when it has them, else a hundred shared out, a failure never rounded away. */
  function cellsOf(run) {
    if (run.cells) return run.cells;
    const share = (n) => (n > 0 ? Math.max(1, Math.round((n / run.total) * SHARE)) : 0);
    const failed = share(run.failed);
    const skipped = share(run.skipped);
    return 'p'.repeat(Math.max(0, SHARE - failed - skipped)) + 's'.repeat(skipped) + 'f'.repeat(failed);
  }

  const seconds = (ms) => (ms < 1000 ? `${ms} ms` : ms >= 10000 ? `${Math.round(ms / 1000)} 秒` : `${(ms / 1000).toFixed(1)} 秒`);

  /** Was this item written a moment ago? Its id carries when (lib/conversation.js); an old one is drawn still. */
  function freshItem(item, now = Date.now()) {
    const made = /^i([0-9a-z]+)-/.exec(String(item && item.id));
    return Boolean(made) && now - parseInt(made[1], 36) < FRESH_MS;
  }

  /** @param {object} run  @param {boolean} [fresh] it just came: the cells fill in from the left */
  function runHtml(run, fresh = false) {
    const red = run.failed > 0;
    const greened = !red && run.before && run.before.failed > 0;
    const cells = cellsOf(run).split('').map((c) => `<i class="c ${c}"></i>`).join('');
    const counts = [`<b class="np">${run.passed}</b> 過`, red ? `<b class="nf">${run.failed}</b> 沒過` : '', run.skipped ? `${run.skipped} 略過` : '',
      run.ms ? seconds(run.ms) : ''].filter(Boolean).join(' · ');
    const prev = run.before ? `<span class="tprev">上一次 ${run.before.failed ? `<b class="nf">${run.before.failed}</b> 沒過` : '全過'}</span>` : '';
    const failures = red && run.failures && run.failures.length ? `<p class="tfail">沒過：${run.failures.map(escape).join(' · ')}</p>` : '';
    return `<div class="trun ${red ? 'bad' : 'ok'}${fresh ? ' fresh' : ''}${greened ? ' greened' : ''}"><span class="tbar${run.cells ? '' : ' share'}">${cells}</span>`
      + `<span class="tnum">${counts}</span>${prev}</div>${failures}`;
  }

  return { runHtml, cellsOf, freshItem };
});
