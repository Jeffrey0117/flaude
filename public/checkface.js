/**
 * 健檢 as the list shows it (lib/checks.js runs them): the three checks and their keys, what was typed to order
 * them, and one project's row and peek in words. Runs in the page, on the server and in tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeCheckFace = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const CHECKS = [
    { kind: 'security', key: '1', label: '資安' },
    { kind: 'speed', key: '2', label: '體驗快' },
    { kind: 'structure', key: '3', label: '結構' },
    { kind: 'upgrade', key: '4', label: '升級' },
  ];
  const HOW = '打 1 資安、2 體驗快、3 結構、4 升級（可以一次打好幾個），Enter 排進去；前面加「全部」就排給下面列著的每個專案。'
    + '上面的搜尋找得到每個專案，Alt+P 釘在清單上';
  const STATES = { run: '在跑', wait: '等你', review: '待收', taken: '收下', ended: '結束了' };

  /** Typed in the line: "13", "資安 結構", "全部 2" → which checks, and whether for every project shown (全部 first, only). */
  function readOrder(text) {
    const said = String(text || '');
    return { kinds: CHECKS.filter((one) => said.includes(one.key) || said.includes(one.label)).map((one) => one.kind), everyProject: /^\s*(全部|all\b)/i.test(said) };
  }

  const day = (at) => { const d = new Date(at); return `${d.getMonth() + 1}/${d.getDate()}`; };

  /** One check of one project in a few words: "12/22 收下 3/3 ✓", "在跑", "排隊中", "—". */
  function cellOf(project, kind) {
    const last = project.checks && project.checks[kind];
    if (project.queued && project.queued.includes(kind)) return '排隊中';
    if (!last) return '—';
    const ticks = last.n ? ` ${last.ok}/${last.n} ✓` : '';
    return last.state === 'run' || last.state === 'wait' ? STATES[last.state] : `${day(last.at)} ${STATES[last.state] || ''}${last.state === 'taken' || last.state === 'review' ? ticks : ''}`.trim();
  }

  /** Under a project's name: each check where it stands. */
  const underOf = (project) => CHECKS.map((one) => `${one.label} ${cellOf(project, one.kind)}`).join(' · ');

  /** The peek beside a chosen project, as markdown: where it is, each check in a line, and the keys. */
  function peekOf(project, hold) {
    const rows = CHECKS.map((one) => `- **${one.key} ${one.label}**：${cellOf(project, one.kind)}`).join('\n');
    return `\`${project.cwd}\`\n\n${rows}${hold ? `\n\n暫停：${hold}` : ''}\n\n${HOW}`;
  }

  return { CHECKS, HOW, readOrder, cellOf, underOf, peekOf };
});
