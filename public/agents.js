/**
 * The quiet line under a tool line that started a sub-agent: its name, what it does now, how long, and how
 * it ended; its last few steps behind a click. The record comes from lib/subagents.js. While it runs, the
 * time carries `data-since` and the tile counts it on (`tick`). Runs in the page and in tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeAgents = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const ENDED = { done: '完成', failed: '失敗', stopped: '停了' };
  const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** 12 秒, 3 分 05 秒 */
  function took(ms) {
    const secs = Math.max(0, Math.round(ms / 1000));
    return secs < 60 ? `${secs} 秒` : `${Math.floor(secs / 60)} 分 ${String(secs % 60).padStart(2, '0')} 秒`;
  }

  /** How long it ran, or has run so far: its own count when it gave one at the end. */
  const lasted = (agent, now) => (agent.state !== 'running' && agent.ms > 0 ? agent.ms : (agent.state === 'running' ? now : agent.end || now) - agent.start);

  /** @returns {string} html; '' for a tool line that started no sub-agent */
  function agentHtml(agent, now) {
    if (!agent) return '';
    const running = agent.state === 'running';
    // The tool line above already says its description: this line names its kind (general-purpose, Explore).
    const name = agent.type || agent.desc || 'sub-agent';
    const said = running ? agent.doing : [ENDED[agent.state] || agent.state, agent.report].filter(Boolean).join(' · ');
    const time = `<span class="at"${running ? ` data-since="${Number(agent.start) || 0}"` : ''}>${took(lasted(agent, now))}</span>`;
    const steps = (agent.steps || []).map((step) => `<li><span class="tn">${escape(step.name)}</span><span class="ts">${escape(step.summary)}</span></li>`).join('');
    return `<details class="agent ${escape(agent.state)}"><summary><span class="an">${escape(name)}</span>`
      + `${said ? `<span class="ad">${escape(said)}</span>` : ''}${time}</summary>`
      + `${steps ? `<ol class="steps">${steps}</ol>` : '<p class="none">還沒有動作</p>'}</details>`;
  }

  /** The running ones' times, counted on without drawing anything else. */
  function tick(container, now) {
    container.querySelectorAll('.agent .at[data-since]').forEach((el) => {
      const text = took(now - Number(el.dataset.since));
      if (el.textContent !== text) el.textContent = text;
    });
  }

  return { agentHtml, tick, took };
});
