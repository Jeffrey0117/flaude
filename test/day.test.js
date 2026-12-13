/**
 * The outcome-driven day: the rules that have no disk and no page in them. Time at work (what counts,
 * when a break ends a stretch, where a day ends), the hour blocks, the states of a line, the check.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Day = require('../public/day.js');

const MIN = 60000;
const HOUR = 60 * MIN;
const at = (date, h, m = 0) => new Date(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).getTime();
const D = '2026-12-13';

test('day: a date is the local day; the day before and the words for it', () => {
  assert.equal(Day.dateOf(at(D, 0, 0)), D);
  assert.equal(Day.dateOf(at(D, 23, 59)), D);
  assert.equal(Day.startOf(D), at(D, 0));
  assert.equal(Day.prevDate('2026-12-01'), '2026-11-30');
  assert.equal(Day.prevDate('2027-01-01'), '2026-12-31');
  assert.equal(Day.titleOf(D), '12/13 週日');
  assert.equal(Day.isDate('2026-12-13'), true);
  assert.equal(Day.isDate('2026-13-40'), false);
  assert.equal(Day.isDate('../x'), false);
});

test('day: a line is a result, a project to start (+) or a decision to make (?)', () => {
  assert.deepEqual(Day.parseLine('  拍吧首頁改版上線 '), { kind: 'result', text: '拍吧首頁改版上線' });
  assert.deepEqual(Day.parseLine('? 要不要換金流'), { kind: 'decision', text: '要不要換金流' });
  assert.deepEqual(Day.parseLine('？要不要換金流'), { kind: 'decision', text: '要不要換金流' });
  assert.deepEqual(Day.parseLine('+ 翻譯測驗站'), { kind: 'project', text: '翻譯測驗站' });
  assert.equal(Day.parseLine('   '), null);
  assert.equal(Day.parseLine('?'), null);
  assert.equal(Day.parseLine('第一行\n第二行').text, '第一行 第二行', 'one line each');
  assert.equal(Day.parseLine('x'.repeat(500)).text.length, Day.LINE_MAX);
});

test('time at work: input within five minutes of the last is one stretch; a longer break starts another', () => {
  let spans = [];
  spans = Day.touch(spans, at(D, 9, 0));
  spans = Day.touch(spans, at(D, 9, 1));
  spans = Day.touch(spans, at(D, 9, 6));
  assert.deepEqual(spans, [[at(D, 9, 0), at(D, 9, 6)]]);
  spans = Day.touch(spans, at(D, 9, 12));
  assert.deepEqual(spans, [[at(D, 9, 0), at(D, 9, 6)], [at(D, 9, 12), at(D, 9, 12)]], 'six minutes away: the break is not counted');
  spans = Day.touch(spans, at(D, 9, 17));
  assert.equal(Day.presentMs(spans), 11 * MIN);
  // A clock that went back (or a late beacon) does not make time.
  assert.deepEqual(Day.touch(spans, at(D, 9, 14)), spans);
  assert.deepEqual(Day.touch([], NaN), []);
});

test('time at work: a turn counts from the sentence to its answer, two hours at most, and joins what it touches', () => {
  const typed = [[at(D, 9, 0), at(D, 9, 10)]];
  const joined = Day.addSpan(typed, at(D, 9, 12), at(D, 9, 40));
  assert.deepEqual(joined, [[at(D, 9, 0), at(D, 9, 40)]]);
  const apart = Day.addSpan(joined, at(D, 11, 0), at(D, 11, 20));
  assert.equal(apart.length, 2);
  // Two turns side by side are one stretch of the person's time, not two.
  assert.equal(Day.presentMs(Day.addSpan(apart, at(D, 11, 5), at(D, 11, 15))), 60 * MIN);
  // One left running all afternoon was not being watched.
  assert.deepEqual(Day.addSpan([], at(D, 13, 0), at(D, 18, 0)), [[at(D, 13, 0), at(D, 15, 0)]]);
  assert.deepEqual(Day.addSpan([], at(D, 13, 0), at(D, 12, 0)), [], 'an end before its start is nothing');
  // A stretch that bridges two others makes one of the three.
  const three = Day.addSpan([[at(D, 9, 0), at(D, 9, 10)], [at(D, 9, 30), at(D, 9, 40)]], at(D, 9, 12), at(D, 9, 28));
  assert.deepEqual(three, [[at(D, 9, 0), at(D, 9, 40)]]);
});

test('time at work: a stretch over midnight is cut at midnight, each part on its own day', () => {
  const late = [[at(D, 23, 40), at('2026-12-14', 0, 30)]];
  assert.deepEqual(Day.within(late, D), [[at(D, 23, 40), at('2026-12-14', 0, 0)]]);
  assert.deepEqual(Day.within(late, '2026-12-14'), [[at('2026-12-14', 0, 0), at('2026-12-14', 0, 30)]]);
  assert.deepEqual(Day.within(late, '2026-12-15'), []);
  assert.equal(Day.span(3 * HOUR + 12 * MIN), '3h12');
  assert.equal(Day.span(5 * MIN + 40000), '5m');
  assert.equal(Day.span(0), '0m');
  assert.equal(Day.span(10 * HOUR + 5 * MIN), '10h05');
});

const line = (patch = {}) => ({ id: 'l-1', kind: 'result', text: '結果', at: at(D, 9), convs: [], looks: [], done: 0, decision: '', ...patch });
const row = (patch = {}) => ({ id: 'c-1', mode: 'idle', asking: 0, unreadAt: 0, queued: 0, ...patch });

test('a line\'s state: not handed out, at work, waiting on the person, answered, done; a decision is open until written', () => {
  assert.equal(Day.stateOf(line(), []), 'new');
  const handed = line({ convs: [{ id: 'c-1', who: 'claude' }] });
  assert.equal(Day.stateOf(handed, [row({ mode: 'chat' })]), 'busy');
  assert.equal(Day.stateOf(handed, [row({ unreadAt: 5 })]), 'waiting');
  assert.equal(Day.stateOf(handed, [row({ mode: 'chat', asking: 1 })]), 'waiting', 'a question from Claude waits on the person even mid-turn');
  assert.equal(Day.stateOf(handed, [row()]), 'answered');
  assert.equal(Day.stateOf(handed, []), 'answered', 'its conversation is gone: what was said stays said');
  // Two conversations on one line: the one that waits decides.
  const two = line({ convs: [{ id: 'c-1', who: 'claude' }, { id: 'c-2', who: 'claude' }] });
  assert.equal(Day.stateOf(two, [row({ mode: 'chat' }), row({ id: 'c-2', unreadAt: 9 })]), 'waiting');
  assert.equal(Day.stateOf(two, [row({ mode: 'chat' }), row({ id: 'c-2' })]), 'busy');
  // A side model's look-up.
  assert.equal(Day.stateOf(line({ looks: [{ who: 'codex', status: 'running' }] }), []), 'busy');
  assert.equal(Day.stateOf(line({ looks: [{ who: 'codex', status: 'done', text: '查到了' }] }), []), 'answered');
  // Done is the person's word, whatever its conversations are doing.
  assert.equal(Day.stateOf({ ...handed, done: 7 }, [row({ mode: 'chat' })]), 'done');
  assert.equal(Day.stateOf(line({ kind: 'decision' }), []), 'open');
  assert.equal(Day.stateOf(line({ kind: 'decision', convs: [{ id: 'c-1', who: 'claude' }] }), [row({ unreadAt: 3 })]), 'waiting');
  assert.equal(Day.stateOf(line({ kind: 'decision', decision: '換', done: 8 }), []), 'done');
  assert.deepEqual(Day.counts([line(), line({ done: 3 }), line({ kind: 'decision', done: 4, decision: 'x' })]), { done: 2, total: 3 });
});

test('the conversation a reply goes to: the one waiting on the person, else the latest', () => {
  const two = line({ convs: [{ id: 'c-1', who: 'claude' }, { id: 'c-2', who: 'claude' }] });
  assert.equal(Day.replyTo(two, [row({ unreadAt: 4 }), row({ id: 'c-2' })]), 'c-1');
  assert.equal(Day.replyTo(two, [row(), row({ id: 'c-2' })]), 'c-2');
  assert.equal(Day.replyTo(two, [row()]), 'c-1', 'the latest one is gone');
  assert.equal(Day.replyTo(line(), []), '');
});

test('the day by hour blocks: time at work in each three hours, and what was finished in them', () => {
  const day = {
    date: D,
    spans: [[at(D, 9, 0), at(D, 9, 50)], [at(D, 10, 0), at(D, 11, 30)], [at(D, 13, 10), at(D, 13, 18)]],
    events: [{ at: at(D, 9, 5), type: 'written', line: 'l-1' }, { at: at(D, 9, 6), type: 'handed', line: 'l-1' },
      { at: at(D, 11, 20), type: 'done', line: 'l-1' }, { at: at(D, 13, 15), type: 'decided', line: 'l-2' }, { at: at(D, 13, 16), type: 'undone', line: 'l-9' }],
  };
  const blocks = Day.blocks(day, at(D, 13, 30));
  assert.deepEqual(blocks.map((b) => [b.from, b.to, b.cells, b.ms / MIN, b.done, b.handed]), [
    [9, 12, '█████░', 140, 1, 1],
    [12, 15, '░░▒···', 8, 1, 0],
  ]);
  assert.equal(Day.blockLine(blocks[0]), '09–12  █████░  2h20  完成 1 · 交出 1');
  assert.equal(Day.blockLine(blocks[1]), '12–15  ░░▒···  8m  完成 1');
  assert.deepEqual(Day.blocks({ date: D, spans: [], events: [] }, at(D, 8, 0)), []);
  // A day looked back on is drawn to its end; today is drawn to now.
  assert.equal(Day.blocks(day, at('2026-12-14', 10))[1].cells, '░░▒░░░');
});

test('the one number: results done over hours at work, today and against recent days', () => {
  assert.equal(Day.rate(2, 4 * HOUR), 0.5);
  assert.equal(Day.rate(3, 2 * HOUR), 1.5);
  assert.equal(Day.rate(1, 2 * MIN), 0, 'too little time to make a rate of');
  assert.equal(Day.rateLine({ done: 2, ms: 4 * HOUR }, [{ done: 1, ms: 4 * HOUR }, { done: 2, ms: 4 * HOUR }, { done: 0, ms: 0 }]),
    '今天 2 個結果 / 4h00 = 每小時 0.5 個 · 前 2 天平均 0.4');
  assert.equal(Day.rateLine({ done: 3, ms: 2 * HOUR }, [], '這一天'), '這一天 3 個結果 / 2h00 = 每小時 1.5 個');
  assert.equal(Day.rateLine({ done: 0, ms: 30 * MIN }, []), '今天 0 個結果 / 30m');
  assert.equal(Day.barText({ ms: 3 * HOUR + 12 * MIN, done: 2, total: 5, due: 0 }), '3h12 · 2/5');
  assert.equal(Day.barText({ ms: 4 * HOUR + 2 * MIN, done: 2, total: 5, due: 4 }), '4h02 · 2/5 · 看一下方向');
  assert.equal(Day.barText({ ms: 0, done: 0, total: 0, due: 0 }), '今天');
});

test('the four-hour check: once past four hours at work, and once more each four after; an answer or a dismissal settles it', () => {
  assert.equal(Day.checkDue(3 * HOUR + 59 * MIN, []), 0);
  assert.equal(Day.checkDue(4 * HOUR, []), 4);
  assert.equal(Day.checkDue(5 * HOUR, [{ hours: 4, at: 1, answer: '方向對' }]), 0);
  assert.equal(Day.checkDue(8 * HOUR + MIN, [{ hours: 4, at: 1, answer: '' }]), 8);
  assert.equal(Day.checkDue(9 * HOUR, []), 8, 'one prompt for where the day is now, not one for every four missed');
  const lines = [line({ id: 'a', done: 5, text: '做完的' }), line({ id: 'b', text: '在做的', convs: [{ id: 'c-1' }] }), line({ id: 'c', text: '沒動的' }),
    line({ id: 'd', kind: 'decision', text: '沒決定的' }), line({ id: 'e', text: '回過沒動', convs: [{ id: 'c-2' }] }), line({ id: 'f', text: '在等的', convs: [{ id: 'c-3' }] })];
  const events = [{ at: at(D, 9), type: 'handed', line: 'e' }, { at: at(D, 12), type: 'answered', line: 'b' }];
  const sum = Day.checkSummary(lines, [row({ mode: 'chat' }), row({ id: 'c-2' }), row({ id: 'c-3', unreadAt: 4 })], events, at(D, 10));
  assert.deepEqual([sum.done, sum.busy, sum.waiting, sum.still, sum.open], [['做完的'], ['在做的'], ['在等的'], ['沒動的', '回過沒動'], ['沒決定的']]);
});

test('a new day: what was not finished comes along and says where it came from; what was finished stays behind', () => {
  const prev = { date: '2026-12-12', lines: [line({ id: 'a', done: 5 }), line({ id: 'b', text: '沒做完', convs: [{ id: 'c-1', who: 'claude' }] }),
    line({ id: 'c', kind: 'decision', text: '沒決定', from: '2026-12-10' })] };
  const carried = Day.carryOver(prev);
  assert.deepEqual(carried.map((one) => [one.id, one.from, one.convs.length]), [['b', '2026-12-12', 1], ['c', '2026-12-10', 0]]);
  assert.deepEqual(Day.carryOver(null), []);
  assert.equal(Day.fromWords('2026-12-12', D), '昨天留下的');
  assert.equal(Day.fromWords('2026-12-10', D), '12/10 留下的');
});

test('moving a line: up or down by one, staying inside the list', () => {
  const ids = (lines) => lines.map((one) => one.id).join('');
  const lines = [line({ id: 'a' }), line({ id: 'b' }), line({ id: 'c' })];
  assert.equal(ids(Day.moveLine(lines, 'b', -1)), 'bac');
  assert.equal(ids(Day.moveLine(lines, 'b', 1)), 'acb');
  assert.equal(ids(Day.moveLine(lines, 'a', -1)), 'abc');
  assert.equal(ids(Day.moveLine(lines, 'x', 1)), 'abc');
});

test('parts: the smaller results in an answer are its list lines, as lines of the day', () => {
  const { partsOf, LINE_MAX } = require('../public/day.js');
  assert.deepEqual(partsOf('可以這樣拆：\n- 第一個\n  - 不算縮排的細項\n* **第二個**\n1. 第三個\n2) 第四個\n\n其他的話'), ['第一個', '第二個', '第三個', '第四個']);
  assert.deepEqual(partsOf('- 一樣\n- 一樣\n- '), ['一樣']);
  assert.deepEqual(partsOf(Array.from({ length: 9 }, (_, i) => `- 第 ${i} 個`).join('\n')).length, 6);
  assert.equal(partsOf(`- ${'長'.repeat(LINE_MAX + 20)}`)[0].length, LINE_MAX);
  assert.deepEqual(partsOf('不用拆'), []);
  assert.deepEqual(partsOf(''), []);
});
