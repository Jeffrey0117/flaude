/**
 * The demo's time record: made-up days in the shape lib/worklog.js gives, so the time card and the record
 * of each day can be looked at without a machine behind them. Nothing is read; the figures are the seed's.
 */
(function (root) {
  const MIN = 60000;
  const H = 60 * MIN;
  const pad = (n) => String(n).padStart(2, '0');
  const dateOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  // Hours present on each of the last seven days, today last.
  const PRESENT = [3.2, 0, 5.1, 4.4, 1.5, 6.3, 2.6];
  const PLAN = [['webshop', 9, 5, 42], ['webshop', 9, 52, 18], ['reports', 10, 20, 35], ['members', 11, 10, 26], ['webshop', 13, 30, 31]];

  /** @param {{asks:string[], commits:string[]}} words what the turns asked and the commits said, in the page's language */
  function create({ asks, commits }, now = () => Date.now()) {
    const midnight = (back) => { const d = new Date(now()); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime(); };
    const turnsOf = (back) => (PRESENT[6 - back] ? PLAN.slice(0, back === 0 ? 4 : 5) : []).map(([project, h, m, mins], i) => ({
      project, start: midnight(back) + h * H + m * MIN, end: midnight(back) + h * H + (m + mins) * MIN, prompt: asks[i % asks.length], session: `demo${i}`, title: '' }));
    const brief = (back) => {
      const turns = turnsOf(back);
      const presentMs = Math.round(PRESENT[6 - back] * H);
      return { date: dateOf(midnight(back) + 12 * H), presentMs, aiMs: Math.round(presentMs * 1.3), turns: turns.length };
    };
    const projectsOf = (turns) => turns.map((turn) => turn.project).filter((name, i, all) => all.indexOf(name) === i).map((name) => {
      const own = turns.filter((turn) => turn.project === name);
      return { name, ms: own.reduce((sum, turn) => sum + turn.end - turn.start, 0), turns: own };
    }).sort((a, b) => b.ms - a.ms);
    const week = () => [6, 5, 4, 3, 2, 1, 0].map(brief);
    function summary() {
      const today = brief(0);
      return { ready: true, scannedAt: now(), week: week(),
        today: { ...today, commits: commits.length, unattended: { aiMs: 48 * MIN, turns: 7 }, projects: projectsOf(turnsOf(0)).map((one) => ({ name: one.name, ms: one.ms, turns: one.turns.length })) } };
    }
    async function record(date) {
      const back = [0, 1, 2, 3, 4, 5, 6].find((n) => brief(n).date === date);
      if (back === undefined || !PRESENT[6 - back]) return null;
      const made = brief(back);
      const d = new Date(midnight(back));
      return { ...made, unattended: { aiMs: (back === 0 ? 48 : 20) * MIN, turns: back === 0 ? 7 : 3 }, title: `${d.getMonth() + 1}/${d.getDate()} 週${'日一二三四五六'[d.getDay()]}`, projects: projectsOf(turnsOf(back)),
        commits: commits.map((subject, i) => ({ hash: `d${i}`, at: midnight(back) + (10 + i) * H + 12 * MIN, subject, project: i % 2 ? 'reports' : 'webshop' })) };
    }
    return { summary, record, days: () => week().filter((one) => one.presentMs > 0), spans: () => null, scan: async () => undefined };
  }

  root.FlaudeDemoHours = { create };
})(self);
