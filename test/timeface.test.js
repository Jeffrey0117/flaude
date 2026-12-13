/** The time card and the day record, as text: four figures, projects by time, seven days in blocks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Face = require('../public/timeface.js');

const MIN = 60000;
const H = 60 * MIN;
const day = (date, presentMs, aiMs = presentMs, turns = 1) => ({ date, presentMs, aiMs, turns });

test('a bar is blocks to the half cell, the longest filling the width', () => {
  assert.equal(Face.bar(4 * H, 4 * H, 8), '████████');
  assert.equal(Face.bar(2 * H, 4 * H, 8), '████');
  assert.equal(Face.bar(2.25 * H, 4 * H, 8), '████▌');
  assert.equal(Face.bar(0, 4 * H, 8), '');
  assert.equal(Face.bar(MIN, 4 * H, 8), '▌', 'something, however little, shows');
  assert.equal(Face.bar(H, 0, 8), '');
});

test('the card: time present, AI time, turns and commits; the projects by time; the last seven days', () => {
  const html = Face.cardHtml({
    ready: true,
    today: { date: '2026-03-10', presentMs: 4 * H + 41 * MIN, aiMs: 6 * H + 12 * MIN, turns: 38, commits: 9,
      projects: [{ name: 'webshop', ms: 3 * H, turns: 21 }, { name: '<b>reports</b>', ms: 48 * MIN, turns: 6 }] },
    week: [day('2026-03-04', 0, 0, 0), day('2026-03-05', 2 * H), day('2026-03-06', 0, 0, 0), day('2026-03-07', H), day('2026-03-08', 0, 0, 0), day('2026-03-09', 3 * H), day('2026-03-10', 4 * H + 41 * MIN, 6 * H + 12 * MIN, 38)],
  }, { done: 2, total: 5 });
  ['在場', '4h41', 'AI', '6h12', '回合', '38', 'commit', '9'].forEach((words) => assert.ok(html.includes(words), words));
  assert.match(html, /webshop[\s\S]*3h00[\s\S]*21 回合/);
  assert.ok(html.includes('&lt;b&gt;reports&lt;/b&gt;') && !html.includes('<b>reports'), 'a folder name is text');
  assert.match(html, /03\/10 週二[\s\S]*4h41/);
  assert.match(html, /03\/04 週三[\s\S]*·/, 'a day with nothing is a dot, not a gap');
  assert.match(html, /結果 2\/5/);
  // Commits not counted yet, and no record at all yet.
  assert.match(Face.cardHtml({ ready: true, today: { date: '2026-03-10', presentMs: 0, aiMs: 0, turns: 0, commits: null, projects: [] }, week: [] }, { done: 0, total: 0 }), /…<\/b><i>commit/);
  assert.match(Face.cardHtml({ ready: false, today: { date: '2026-03-10', presentMs: 0, aiMs: 0, turns: 0, commits: null, projects: [] }, week: [] }, { done: 0, total: 0 }), /正在讀 Claude Code 的紀錄/);
});

test('the record: the days newest first with one chosen; a day opens to its turns by project, with times and what was asked', () => {
  const days = [day('2026-03-09', 3 * H, 4 * H, 12), day('2026-03-10', H, H, 3)];
  const list = Face.daysHtml(days, 0);
  assert.ok(list.indexOf('03/10') < list.indexOf('03/09'));
  assert.equal((list.match(/class="tr on"/g) || []).length, 1);
  assert.match(list, /class="tr on"[^>]*data-date="2026-03-10"/);
  assert.match(Face.daysHtml([], 0), /還沒有紀錄/);
  const at = (h, m) => new Date(2026, 2, 10, h, m).getTime();
  const record = Face.recordHtml({ date: '2026-03-10', title: '3/10 週二', presentMs: H, aiMs: H, turns: 2,
    projects: [{ name: 'webshop', ms: H, turns: [{ start: at(9, 5), end: at(9, 20), prompt: '部署 <一直> 失敗', session: 'abcd1234', title: '修部署' }, { start: at(23, 50), end: at(0, 30) + 24 * H, prompt: '半夜', session: 'abcd1234', title: '' }] }],
    commits: [{ hash: 'aaaaaaaaaa', at: at(9, 10), subject: 'fix: deploy', project: 'webshop' }] });
  assert.match(record, /webshop[\s\S]*1h00[\s\S]*2 回合/);
  assert.match(record, /09:05–09:20[\s\S]*部署 &lt;一直&gt; 失敗/);
  assert.match(record, /23:50–00:30/);
  assert.match(record, /09:10[\s\S]*fix: deploy/);
  assert.match(Face.recordHtml(null), /這一天沒有紀錄/);
});

test('the card names the eight projects with the most time and adds the rest up in one row', () => {
  const projects = Array.from({ length: 11 }, (_, i) => ({ name: `p${i}`, ms: (20 - i) * MIN, turns: 2 }));
  const html = Face.cardHtml({ ready: true, today: { date: '2026-03-10', presentMs: H, aiMs: H, turns: 22, commits: 0, projects }, week: [] }, { done: 0, total: 0 });
  assert.ok(html.includes('p7') && !html.includes('p8'));
  assert.match(html, /其他 3 個[\s\S]*33m {2}6 回合/);
});

test('what ran with nobody there is one quieter line, on the card and in a day; nothing is said when there was none', () => {
  const today = { date: '2026-03-10', presentMs: H, aiMs: 2 * H, turns: 5, commits: 1, projects: [{ name: 'webshop', ms: 2 * H, turns: 5 }], unattended: { aiMs: 3 * H + 5 * MIN, turns: 40 } };
  const card = Face.cardHtml({ ready: true, today, week: [] }, { done: 0, total: 0 });
  assert.match(card, /class="tq auto">沒有人在場時另外跑了 40 回合，AI 做了 3h05（排程、hook、其他程式叫的）/);
  assert.ok(card.indexOf('在場') < card.indexOf('沒有人在場時'), 'the person\'s figures come first');
  assert.doesNotMatch(Face.cardHtml({ ready: true, today: { ...today, unattended: { aiMs: 0, turns: 0 } }, week: [] }, { done: 0, total: 0 }), /沒有人在場時/);
  const record = Face.recordHtml({ date: '2026-03-10', title: '3/10 週二', presentMs: 0, aiMs: 0, turns: 0, projects: [], commits: [], unattended: { aiMs: 30 * MIN, turns: 2 } });
  assert.match(record, /沒有人在場時另外跑了 2 回合，AI 做了 30m/);
});
