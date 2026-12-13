/**
 * The time record as it is shown: a card (four figures, today's projects by time, the last seven days) and
 * the record of every day (a day opens to its turns by project). Bars are block characters, as everywhere
 * in Flaude. All of it is text made here from data; every word that came from a folder name, a commit or a
 * sentence is escaped. Runs in the page and in node tests.
 */
(function (root, factory) {
  const need = (name, file) => (typeof module === 'object' && module.exports ? require(file) : root[name]);
  const api = factory(need('FlaudeDay', './day.js'), need('FlaudeMd', './md.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeTimeFace = api;
})(typeof self !== 'undefined' ? self : this, function (Day, { escapeHtml }) {
  const BAR = 18;
  // The card names the projects most of the day went to; the day's record has them all.
  const TOP = 8;
  const pad = (n) => String(n).padStart(2, '0');
  const clock = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  /** `03/10 週二` */
  const dayName = (date) => { const [month, rest] = Day.titleOf(date).split(' ')[0].split('/'); return `${pad(month)}/${pad(rest)} ${Day.titleOf(date).split(' ')[1]}`; };

  /** @returns {string} blocks for `ms` where `most` fills `width` cells; a half cell is the least that shows */
  function bar(ms, most, width) {
    if (!(ms > 0) || !(most > 0)) return '';
    const halves = Math.max(1, Math.round((Math.min(ms, most) / most) * width * 2));
    return '█'.repeat(Math.floor(halves / 2)) + (halves % 2 ? '▌' : '');
  }

  const figure = (label, value) => `<span class="tf"><b>${escapeHtml(String(value))}</b><i>${escapeHtml(label)}</i></span>`;
  const row = (cls, name, blocks, words, attrs = '') => `<div class="${cls}"${attrs}><span class="tn">${escapeHtml(name)}</span><span class="tb">${escapeHtml(blocks)}</span><span class="tw">${escapeHtml(words)}</span></div>`;

  /** What ran with nobody there (a schedule, a hook, another program's call): said once, quietly, after the person's own figures. */
  function autoLine(unattended) {
    if (!unattended || !unattended.turns) return '';
    return `<p class="tq auto">${escapeHtml(`沒有人在場時另外跑了 ${unattended.turns} 回合，AI 做了 ${Day.span(unattended.aiMs)}（排程、hook、其他程式叫的）`)}</p>`;
  }

  /**
   * @param {{ready:boolean, today:object, week:object[]}} summary what GET /api/time answers
   * @param {{done:number, total:number}} counts the day's results
   */
  function cardHtml(summary, counts) {
    const { today, week } = summary;
    const head = `<div class="tfs">${figure('在場', Day.span(today.presentMs))}${figure('AI 在做', Day.span(today.aiMs))}${figure('回合', today.turns)}`
      + `${figure('commit', today.commits === null || today.commits === undefined ? '…' : today.commits)}</div>`;
    if (!summary.ready) return `${head}<p class="tq">正在讀 Claude Code 的紀錄，等一下就有。</p>`;
    const mostProject = Math.max(0, ...today.projects.map((one) => one.ms));
    const rest = today.projects.slice(TOP);
    const projects = today.projects.length
      ? today.projects.slice(0, TOP).map((one) => row('tr', one.name, bar(one.ms, mostProject, BAR), `${Day.span(one.ms).padStart(5)}  ${one.turns} 回合`)).join('')
        + (rest.length ? row('tr rest', `其他 ${rest.length} 個`, '', `${Day.span(rest.reduce((sum, one) => sum + one.ms, 0)).padStart(5)}  ${rest.reduce((sum, one) => sum + one.turns, 0)} 回合`) : '')
      : '<p class="tq">今天還沒有回合。</p>';
    const mostDay = Math.max(0, ...week.map((one) => one.presentMs));
    const days = week.map((one) => row(`tr${one.date === today.date ? ' now' : ''}`, dayName(one.date), one.presentMs ? bar(one.presentMs, mostDay, BAR) : '·',
      one.presentMs ? `${Day.span(one.presentMs).padStart(5)}  AI ${Day.span(one.aiMs)}` : '')).join('');
    const rate = Day.rate(counts.done, today.presentMs);
    const results = `結果 ${counts.done}/${counts.total}${rate ? ` · 每小時 ${rate} 個` : ''}`;
    return `${head}<h3>今天的專案<i>照 AI 做的時間排</i></h3>${projects}<h3>最近七天<i>在場時間</i></h3>${days}<p class="tq">${escapeHtml(results)}</p>${autoLine(today.unattended)}`;
  }

  /** @param {object[]} days every recorded day, oldest first  @param {number} at which row is chosen, counted from the newest */
  function daysHtml(days, at) {
    if (days.length === 0) return '<p class="tq">還沒有紀錄。</p>';
    const most = Math.max(0, ...days.map((one) => one.presentMs));
    return days.slice().reverse().map((one, i) => row(`tr${i === at ? ' on' : ''}`, dayName(one.date), bar(one.presentMs, most, BAR) || '·',
      `${Day.span(one.presentMs).padStart(5)}  AI ${Day.span(one.aiMs).padStart(5)}  ${one.turns} 回合`, ` data-date="${escapeHtml(one.date)}"`)).join('');
  }

  /** @param {null|object} record what GET /api/time/day answers: a day's turns by project, and its commits */
  function recordHtml(record) {
    if (!record) return '<p class="tq">這一天沒有紀錄。</p>';
    const head = `<div class="tfs">${figure('在場', Day.span(record.presentMs))}${figure('AI 在做', Day.span(record.aiMs))}${figure('回合', record.turns)}${figure('commit', record.commits.length)}</div>`;
    const projects = record.projects.map((project) => `<h3>${escapeHtml(project.name)}<i>${escapeHtml(`${Day.span(project.ms)} · ${project.turns.length} 回合`)}</i></h3>`
      + project.turns.map((turn) => `<div class="tt"><span class="th">${clock(turn.start)}–${clock(turn.end)}</span><span class="tp">${escapeHtml(turn.prompt)}</span></div>`).join('')).join('');
    const commits = record.commits.length ? `<h3>commit<i>${record.commits.length} 個</i></h3>`
      + record.commits.map((one) => `<div class="tt"><span class="th">${clock(one.at)}</span><span class="tp"><i>${escapeHtml(one.project)}</i> ${escapeHtml(one.subject)}</span></div>`).join('') : '';
    return head + projects + commits + autoLine(record.unattended);
  }

  return { bar, cardHtml, daysHtml, recordHtml, dayName };
});
