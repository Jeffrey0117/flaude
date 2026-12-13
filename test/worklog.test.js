/**
 * The time record: computed from Claude Code's own transcripts, every conversation on the machine, the
 * terminal's included. Two figures: time present (all turns merged, short gaps bridged) and AI time
 * (each turn from its sentence to its last reply, summed).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { turnsOf, figures, createWorklog, FIRST_SCAN_DAYS } = require('../lib/worklog');
const Day = require('../public/day.js');

const MIN = 60000;
const D = '2026-03-10';
const at = (h, m = 0, date = D) => { const [y, mo, d] = date.split('-').map(Number); return new Date(y, mo - 1, d, h, m).getTime(); };
const iso = (ms) => new Date(ms).toISOString();
const user = (ms, text, more = {}) => JSON.stringify({ type: 'user', timestamp: iso(ms), cwd: 'C:\\code\\webshop', message: { role: 'user', content: text }, ...more });
const reply = (ms, tools = []) => JSON.stringify({ type: 'assistant', timestamp: iso(ms), message: { content: [{ type: 'text', text: '好' }].concat(tools.map((name) => ({ type: 'tool_use', name }))) } });
const toolResult = (ms) => JSON.stringify({ type: 'user', timestamp: iso(ms), message: { content: [{ type: 'tool_result', content: 'ok' }] } });

test('a transcript is read as turns: from a sentence the person typed to the last reply to it', () => {
  const lines = [
    JSON.stringify({ type: 'ai-title', aiTitle: '修部署' }),
    user(at(9, 0), '部署一直失敗\n第二行不算'),
    reply(at(9, 1), ['Bash']),
    toolResult(at(9, 1)),
    reply(at(9, 4), ['Edit', 'Read']),
    user(at(9, 5), '<system-reminder>不是他打的</system-reminder>'),
    user(at(9, 6), 'x', { isMeta: true }),
    user(at(9, 7), 'y', { isSidechain: true }),
    user(at(9, 7), 'This session is being continued from a previous conversation', { isCompactSummary: true }),
    user(at(9, 7), '<bash-input>ls</bash-input>'),
    reply(at(9, 8)),
    user(at(9, 30), [{ type: 'text', text: '再確認一次' }]),
    'not json at all',
    reply(at(9, 31)),
    user(at(10, 0), '掛著沒人理'),
    reply(at(13, 30)),
  ];
  const { turns, title } = turnsOf(lines);
  assert.equal(title, '修部署');
  assert.deepEqual(turns.map((turn) => [turn.start, turn.end, turn.prompt, turn.tools, turn.edits]), [
    [at(9, 0), at(9, 8), '部署一直失敗', 3, 1],
    [at(9, 30), at(9, 31), '再確認一次', 0, 0],
    [at(10, 0), at(12, 0), '掛著沒人理', 0, 0],
  ]);
  assert.equal(turns[0].cwd, 'C:\\code\\webshop');
  // What Flaude put in front of a sentence (another model's views, a quote) is not what the person asked.
  const md = require('../public/md.js');
  const carried = turnsOf([user(at(9, 0), md.buildCarried([{ name: 'codex', text: '看法' }], '照它說的改')), user(at(9, 5), md.buildQuoted('被引用的', '這句是什麼意思', ''))]).turns;
  assert.deepEqual(carried.map((turn) => turn.prompt), ['照它說的改', '這句是什麼意思']);
});

test('time present merges every turn and bridges short gaps; AI time adds the turns up, side by side or not', () => {
  const turn = (start, end, project = 'webshop') => ({ id: `s:${start}`, start, end, project, prompt: 'p' });
  // Two conversations at once, then one four minutes later (bridged), then one after a long break.
  const turns = [turn(at(9, 0), at(9, 20)), turn(at(9, 5), at(9, 30), 'reports'), turn(at(9, 34), at(9, 40)), turn(at(11, 0), at(11, 10))];
  const made = figures(turns);
  assert.deepEqual(made.spans, [[at(9, 0), at(9, 40)], [at(11, 0), at(11, 10)]]);
  assert.equal(made.presentMs, 50 * MIN);
  assert.equal(made.aiMs, (20 + 25 + 6 + 10) * MIN, 'parallel turns each count');
  assert.equal(made.turns, 4);
  assert.deepEqual(made.projects, [{ name: 'webshop', ms: 36 * MIN, turns: 3 }, { name: 'reports', ms: 25 * MIN, turns: 1 }]);
  // A gap of more than five minutes is a break.
  assert.equal(figures([turn(at(9, 0), at(9, 10)), turn(at(9, 16), at(9, 20))]).presentMs, 14 * MIN);
  assert.deepEqual(figures([]), { spans: [], presentMs: 0, aiMs: 0, turns: 0, projects: [] });
});

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flaude-worklog-'));
  const projectsDir = path.join(root, 'projects');
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(path.join(projectsDir, 'C--code-webshop'), { recursive: true });
  let now = at(12, 0);
  const calls = [];
  const git = async (cwd, args) => {
    calls.push([cwd, args[0]]);
    if (args[0] === 'rev-parse') return cwd.includes('webshop-fix') ? 'C:/code/webshop-fix\nC:/code/webshop/.git\n' : cwd.includes('webshop') ? 'C:/code/webshop\nC:/code/webshop/.git\n' : null;
    if (args[0] === 'config') return 'me@example.com\n';
    if (args[0] === 'log') return [`${'a'.repeat(40)}\t${Math.floor(at(9, 10) / 1000)}\tfix: deploy`, `${'b'.repeat(40)}\t${Math.floor(at(10, 0, '2026-03-09') / 1000)}\tyesterday's`].join('\n');
    return null;
  };
  const make = () => createWorklog({ projectsDir, dataDir, now: () => now, git, homeDir: 'C:\\Users\\me', chatDir: 'C:\\Users\\me\\.flaude\\chat' });
  const file = (name) => path.join(projectsDir, 'C--code-webshop', `${name}.jsonl`);
  const write = (name, lines, mtime) => { fs.writeFileSync(file(name), `${lines.join('\n')}\n`); if (mtime) fs.utimesSync(file(name), mtime / 1000, mtime / 1000); };
  return { make, file, write, calls, dataDir, setNow: (ms) => { now = ms; } };
}

test('worklog: a scan reads every transcript on the machine into days; a turn belongs to the day it began', async () => {
  const t = setup();
  t.write('11111111-aaaa', [user(at(9, 0), '部署一直失敗'), reply(at(9, 20))]);
  t.write('22222222-bbbb', [user(at(23, 50, '2026-03-09'), '半夜那一輪'), reply(at(0, 30)), user(at(9, 5), '另一場', { cwd: 'C:\\code\\webshop-fix' }), reply(at(9, 30))]);
  const log = t.make();
  assert.equal(log.summary().ready, false, 'nothing is known before the first scan, and nothing waits for it');
  await log.scan();
  const today = log.day(D);
  assert.deepEqual(today.turns.map((turn) => [turn.prompt, turn.project, turn.session]), [['部署一直失敗', 'webshop', '11111111'], ['另一場', 'webshop', '22222222']], 'a worktree counts as its repository');
  assert.equal(today.presentMs, 30 * MIN);
  assert.equal(today.aiMs, 45 * MIN);
  const before = log.day('2026-03-09');
  assert.equal(before.turns.length, 1);
  assert.equal(before.presentMs, 40 * MIN, 'the whole turn is the day it began');
  assert.deepEqual(log.dates(), ['2026-03-09', D]);
  assert.deepEqual(log.spans(D), [[at(9, 0), at(9, 30)]]);
  assert.equal(log.spans('2026-01-01'), null);

  const sum = log.summary();
  assert.equal(sum.ready, true);
  assert.deepEqual([sum.today.date, sum.today.presentMs, sum.today.aiMs, sum.today.turns], [D, 30 * MIN, 45 * MIN, 2]);
  assert.equal(sum.week.length, 7);
  assert.deepEqual(sum.week.slice(-2).map((one) => [one.date, one.presentMs]), [['2026-03-09', 40 * MIN], [D, 30 * MIN]]);
  assert.equal(sum.week[0].presentMs, 0);
});

test('worklog: a day stays recorded after its transcript is gone, and what is appended is read without reading the rest again', async () => {
  const t = setup();
  t.write('11111111-aaaa', [user(at(9, 0), '第一輪'), reply(at(9, 10)), user(at(9, 20), '第二輪'), reply(at(9, 21))]);
  const first = t.make();
  await first.scan();
  assert.equal(first.stats().bytes > 0, true);
  const read = first.stats().bytes;
  await first.scan();
  assert.equal(first.stats().bytes, read, 'a file that has not changed is not read again');

  // The open turn goes on, and a new one begins: only the end of the file is read.
  fs.appendFileSync(t.file('11111111-aaaa'), `${[reply(at(9, 25)), user(at(9, 40), '第三輪'), reply(at(9, 45))].join('\n')}\n`);
  await first.scan();
  assert.ok(first.stats().bytes - read < fs.statSync(t.file('11111111-aaaa')).size, 'only from the last turn on, not the whole file');
  assert.deepEqual(first.day(D).turns.map((turn) => [turn.prompt, turn.end]), [['第一輪', at(9, 10)], ['第二輪', at(9, 25)], ['第三輪', at(9, 45)]]);

  // Claude Code prunes old transcripts: the day is still there, for this server and the next.
  fs.unlinkSync(t.file('11111111-aaaa'));
  await first.scan();
  assert.equal(first.day(D).turns.length, 3);
  const second = t.make();
  await second.scan();
  assert.equal(second.day(D).turns.length, 3);
  assert.equal(second.day(D).presentMs, 20 * MIN);
  assert.equal(second.summary().today.commits, 1, 'the commits are counted after a scan that found nothing new, too');
});

test('worklog: the first scan goes back only so far, newest first; commits are counted for the projects worked in', async () => {
  const t = setup();
  const old = at(9, 0) - (FIRST_SCAN_DAYS + 3) * 24 * 60 * MIN;
  t.write('99999999-old', [user(old, '很久以前'), reply(old + MIN)], old + MIN);
  // A conversation still going on that began long ago: its old turns are part of days this record cannot know whole.
  t.write('11111111-aaaa', [user(old, '同一場的舊回合'), reply(old + MIN), user(at(9, 0), '今天'), reply(at(9, 20))]);
  const log = t.make();
  await log.scan();
  assert.deepEqual(log.dates(), [D], 'no half-known days from before');
  // After the first time, a transcript that turns up is read whole.
  t.write('33333333-cccc', [user(at(8, 0, '2026-03-08'), '後來才出現的'), reply(at(8, 5, '2026-03-08'))]);
  await log.scan();
  assert.deepEqual(log.dates(), ['2026-03-08', D]);
  const commits = await log.commits(D);
  assert.deepEqual(commits, [{ hash: 'aaaaaaaaaa', at: at(9, 10), subject: 'fix: deploy', project: 'webshop' }]);
  const logs = t.calls.filter((call) => call[1] === 'log').length;
  await log.commits(D);
  assert.equal(t.calls.filter((call) => call[1] === 'log').length, logs, 'asked of git once, then kept for a while');
  assert.equal((await log.record(D)).commits.length, 1);
  const record = await log.record(D);
  assert.deepEqual(record.projects.map((one) => [one.name, one.turns.length]), [['webshop', 1]]);
  assert.deepEqual(Object.keys(record.projects[0].turns[0]).sort(), ['end', 'prompt', 'session', 'start', 'title']);
  assert.equal((await log.record('2026-01-01')), null);
  assert.equal(Day.isDate(record.date), true);
});

test('app: the time record is asked for read-only; without transcripts to read there is none', async () => {
  const http = require('http');
  const { create } = require('../app');
  const t = setup();
  t.write('11111111-aaaa', [user(Date.now() - 20 * MIN, '今天的一輪'), reply(Date.now() - 10 * MIN)]);
  const boot = async (extra) => {
    const app = create({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'flaude-time-')), checkClaude: async () => 'ok', spawnClaude: () => ({ send() {}, interrupt() {}, close() {} }),
      detectModels: async () => ({ names: [], ask: async () => '' }), sessions: { list: async () => [], load: async () => null }, scout: async () => '', ...extra });
    await app.ready;
    const server = http.createServer(app.handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const get = async (url) => { const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`); return { status: res.status, body: await res.json() }; };
    return { get, stop: () => { app.close(); server.close(); } };
  };
  const none = await boot({});
  try { assert.equal((await none.get('/api/time')).status, 404); } finally { none.stop(); }
  const log = createWorklog({ projectsDir: path.dirname(path.dirname(t.file('x'))), dataDir: t.dataDir, git: async () => null });
  await log.scan();
  const some = await boot({ worklog: log });
  try {
    const card = (await some.get('/api/time')).body;
    assert.equal(card.ready, true);
    assert.equal(card.today.presentMs, 10 * MIN);
    assert.deepEqual(card.counts, { done: 0, total: 0 });
    assert.equal(card.week.length, 7);
    const today = card.today.date;
    assert.deepEqual((await some.get('/api/time/days')).body.days.map((one) => one.date), [today]);
    const opened = (await some.get(`/api/time/day?date=${today}`)).body.record;
    assert.equal(opened.projects[0].turns[0].prompt, '今天的一輪');
    assert.equal((await some.get('/api/time/day?date=nope')).status, 400);
    assert.equal((await some.get('/api/time/day?date=2020-01-01')).body.record, null);
    // The day's hours are the record's.
    assert.equal((await some.get('/api/day')).body.ms, 10 * MIN);
  } finally { some.stop(); }
});

test('worklog: a folder git could not place is asked about again by the next server, not remembered as no project', async () => {
  const t = setup();
  t.write('11111111-aaaa', [user(at(9, 0), '在別處', { cwd: 'C:\\code\\elsewhere' }), reply(at(9, 20))]);
  await t.make().scan();
  const kept = JSON.parse(fs.readFileSync(path.join(t.dataDir, 'worklog', 'index.json'), 'utf8'));
  assert.deepEqual(Object.keys(kept.places), []);
  t.write('22222222-bbbb', [user(at(10, 0), '在專案裡'), reply(at(10, 20))]);
  await t.make().scan();
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(t.dataDir, 'worklog', 'index.json'), 'utf8')).places), ['C:\\code\\webshop']);
  // A scan that finds nothing new writes nothing.
  const log = t.make();
  await log.scan();
  const before = fs.statSync(path.join(t.dataDir, 'worklog', 'index.json')).mtimeMs;
  fs.utimesSync(path.join(t.dataDir, 'worklog', 'index.json'), 1000, 1000);
  await log.scan();
  assert.equal(fs.statSync(path.join(t.dataDir, 'worklog', 'index.json')).mtimeMs, 1000000, `was ${before}`);
});
