/**
 * The outcome-driven day, as rules: what a line is, what state it is in, how time at work is counted,
 * how the day reads by hour blocks, when the four-hour check is due. No disk and no page in here; the
 * server (lib/today.js), the sheet (today.js) and the tests use the same code.
 *
 * Time at work is counted the way a dev log on a desktop bar does it: every sign of the person is a
 * moment, moments within five minutes of each other are one stretch, a longer break is not counted, and
 * a turn counts from its sentence to its answer (two hours at most: longer than that nobody was watching).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeDay = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const MIN = 60000;
  const HOUR = 60 * MIN;
  const GAP_MS = 5 * MIN;
  const TURN_CAP_MS = 120 * MIN;
  const CHECK_HOURS = 4;
  const BLOCK_HOURS = 3;
  const CELL_MS = 30 * MIN;
  const LINE_MAX = 200;
  const PARTS_MAX = 6;
  const MIN_RATE_MS = 6 * MIN;
  const WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
  const STATE_WORDS = { new: '還沒交出去', busy: '在做', waiting: '等你', answered: '回過了', done: '完成', open: '還沒決定' };
  const KIND_MARK = { result: '▸', project: '＋', decision: '？' };

  const pad = (n) => String(n).padStart(2, '0');

  /** @returns {string} the local day a moment falls on, as YYYY-MM-DD */
  function dateOf(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** A date as this file writes them, and a real day of the calendar. */
  function isDate(text) {
    if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
    const [y, m, d] = text.split('-').map(Number);
    const made = new Date(y, m - 1, d);
    return made.getFullYear() === y && made.getMonth() === m - 1 && made.getDate() === d;
  }

  /** Local midnight at the start of a date. */
  function startOf(date) {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(y, m - 1, d).getTime();
  }

  const shift = (date, days) => { const [y, m, d] = date.split('-').map(Number); return dateOf(new Date(y, m - 1, d + days).getTime()); };
  const prevDate = (date) => shift(date, -1);
  const endOf = (date) => startOf(shift(date, 1));

  function titleOf(date) {
    const [, m, d] = date.split('-').map(Number);
    return `${m}/${d} ${WEEKDAYS[new Date(startOf(date)).getDay()]}`;
  }

  /**
   * What was typed, as a line of the day. One line each; `?` begins a decision to make, `+` a project to start.
   * @returns {{kind:'result'|'project'|'decision', text:string}|null} null when there is nothing to keep
   */
  function parseLine(typed) {
    const flat = String(typed || '').replace(/\s+/g, ' ').trim();
    const mark = /^[?？]/.test(flat) ? 'decision' : /^[+＋]/.test(flat) ? 'project' : 'result';
    const text = (mark === 'result' ? flat : flat.slice(1).trim()).slice(0, LINE_MAX);
    return text ? { kind: mark, text } : null;
  }

  /**
   * The smaller results an answer proposes: its list lines (`- `, `* `, `1. `), top level only, as lines of the day.
   * @returns {string[]} six at most, none twice
   */
  function partsOf(answer) {
    const found = String(answer || '').split('\n').map((row) => /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(row)).filter(Boolean)
      .map((hit) => hit[1].replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().slice(0, LINE_MAX)).filter(Boolean);
    return found.filter((one, i) => found.indexOf(one) === i).slice(0, PARTS_MAX);
  }

  /** Whether what was typed is more than a line keeps (its mark aside). */
  function tooLong(typed) {
    const flat = String(typed || '').replace(/\s+/g, ' ').trim();
    return (/^[?？+＋]/.test(flat) ? flat.slice(1).trim() : flat).length > LINE_MAX;
  }

  /** One stretch out of any that overlap or lie within the gap of each other. */
  function merged(spans) {
    return spans.slice().sort((a, b) => a[0] - b[0]).reduce((out, [start, end]) => {
      const last = out[out.length - 1];
      if (last && start - last[1] <= GAP_MS) return out.slice(0, -1).concat([[last[0], Math.max(last[1], end)]]);
      return out.concat([[start, end]]);
    }, []);
  }

  /** A sign of the person at `at`: it carries the last stretch on, or begins a new one after a break. */
  function touch(spans, at) {
    if (!Number.isFinite(at)) return spans;
    const last = spans[spans.length - 1];
    if (last && at <= last[1]) return spans;
    return merged(spans.concat([[at, at]]));
  }

  /** A turn, from its sentence to its answer. */
  function addSpan(spans, start, end) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return spans;
    return merged(spans.concat([[start, Math.min(end, start + TURN_CAP_MS)]]));
  }

  /** The stretches of one day: what lies outside it is cut off at its midnights. */
  function within(spans, date) {
    const from = startOf(date);
    const to = endOf(date);
    return spans.map(([start, end]) => [Math.max(start, from), Math.min(end, to)]).filter(([start, end]) => end > start);
  }

  const presentMs = (spans) => spans.reduce((sum, [start, end]) => sum + (end - start), 0);

  /** 3h12, 12m */
  function span(ms) {
    const minutes = Math.floor(Math.max(0, ms) / MIN);
    return minutes >= 60 ? `${Math.floor(minutes / 60)}h${pad(minutes % 60)}` : `${minutes}m`;
  }

  const rowOf = (rows, id) => (rows || []).find((row) => row && row.id === id) || null;
  const waitsOn = (row) => Boolean(row) && (row.unreadAt > 0 || row.asking > 0);
  const atWork = (row) => Boolean(row) && ((row.mode && row.mode !== 'idle') || row.queued > 0);

  /**
   * @param {object} line  @param {object[]} rows the summaries of the conversations it was handed to (those still there)
   * @returns {'done'|'open'|'new'|'waiting'|'busy'|'answered'}
   */
  function stateOf(line, rows) {
    if (line.done) return 'done';
    const mine = (line.convs || []).map((one) => rowOf(rows, one.id));
    if (mine.some(waitsOn)) return 'waiting';
    const looks = line.looks || [];
    if (mine.some(atWork) || looks.some((look) => look.status === 'waiting' || look.status === 'running')) return 'busy';
    if ((line.convs || []).length === 0 && looks.length === 0) return line.kind === 'decision' ? 'open' : 'new';
    return line.kind === 'decision' ? 'open' : 'answered';
  }

  /** Which of a line's conversations a sentence goes to: the one waiting on the person, else the latest still there. */
  function replyTo(line, rows) {
    const there = (line.convs || []).filter((one) => rowOf(rows, one.id));
    const waiting = there.find((one) => waitsOn(rowOf(rows, one.id)));
    const chosen = waiting || there[there.length - 1];
    return chosen ? chosen.id : '';
  }

  const counts = (lines) => ({ done: lines.filter((line) => line.done).length, total: lines.length });

  /** The block (its starting hour) in which each line was finished, by its last word on the matter. */
  function finishedIn(events) {
    const last = {};
    events.forEach((event) => { if (['done', 'decided', 'undone'].includes(event.type)) last[event.line] = event; });
    return Object.values(last).filter((event) => event.type !== 'undone').map((event) => event.at);
  }

  function cellsOf(spans, from, upTo) {
    return Array.from({ length: (BLOCK_HOURS * HOUR) / CELL_MS }, (_, i) => {
      const start = from + i * CELL_MS;
      if (start >= upTo) return '·';
      const ms = presentMs(spans.map(([s, e]) => [Math.max(s, start), Math.min(e, start + CELL_MS)]).filter(([s, e]) => e > s));
      return ms >= 20 * MIN ? '█' : ms >= 5 * MIN ? '▒' : '░';
    }).join('');
  }

  /**
   * The day as blocks of three hours, from the first sign of the person to the last (or to now, today).
   * @param {{date:string, spans:number[][], events:object[]}} day
   * @returns {Array<{from:number, to:number, cells:string, ms:number, done:number, handed:number}>}
   */
  function blocks(day, now) {
    const spans = within(day.spans || [], day.date);
    const events = day.events || [];
    const moments = spans.flat().concat(events.map((event) => event.at));
    if (moments.length === 0) return [];
    const base = startOf(day.date);
    const upTo = Math.min(now, endOf(day.date));
    const index = (ms) => Math.floor((ms - base) / (BLOCK_HOURS * HOUR));
    const first = index(Math.min(...moments));
    const last = Math.max(first, index(Math.min(Math.max(...moments), upTo - 1)));
    const finished = finishedIn(events);
    return Array.from({ length: last - first + 1 }, (_, n) => {
      const from = base + (first + n) * BLOCK_HOURS * HOUR;
      const to = from + BLOCK_HOURS * HOUR;
      const inside = (ms) => ms >= from && ms < to;
      return {
        from: (first + n) * BLOCK_HOURS,
        to: (first + n + 1) * BLOCK_HOURS,
        cells: cellsOf(spans, from, upTo),
        ms: presentMs(spans.map(([s, e]) => [Math.max(s, from), Math.min(e, to)]).filter(([s, e]) => e > s)),
        done: finished.filter(inside).length,
        handed: events.filter((event) => event.type === 'handed' && inside(event.at)).length,
      };
    });
  }

  /** `09–12  ██░░░░  1h10  完成 2 · 交出 1` */
  function blockLine(block) {
    const did = [block.done ? `完成 ${block.done}` : '', block.handed ? `交出 ${block.handed}` : ''].filter(Boolean).join(' · ');
    return [`${pad(block.from)}–${pad(block.to)}`, block.cells, span(block.ms), did].filter(Boolean).join('  ');
  }

  /** Results per hour at work; 0 when there was too little time to make a rate of. */
  const rate = (done, ms) => (ms >= MIN_RATE_MS ? Math.round((done / (ms / HOUR)) * 10) / 10 : 0);

  /** @param {{done:number, ms:number}} today  @param {Array<{done:number, ms:number}>} recent earlier days  @param {string} [label] */
  function rateLine(today, recent, label = '今天') {
    const head = `${label} ${today.done} 個結果 / ${span(today.ms)}`;
    if (today.ms < HOUR) return head;
    const days = recent.filter((day) => day.ms >= MIN_RATE_MS);
    const before = days.length ? ` · 前 ${days.length} 天平均 ${rate(days.reduce((n, day) => n + day.done, 0), days.reduce((n, day) => n + day.ms, 0))}` : '';
    return `${head} = 每小時 ${rate(today.done, today.ms)} 個${before}`;
  }

  /** The bar's item. */
  function barText({ ms, done, total, due }) {
    if (!ms && !total) return '今天';
    return [span(ms), `${done}/${total}`, due ? '看一下方向' : ''].filter(Boolean).join(' · ');
  }

  /**
   * The hours mark (4, 8, …) whose check is due, or 0. One prompt for where the day stands now.
   * @param {Array<{hours:number}>} checks the ones already answered or dismissed
   */
  function checkDue(ms, checks) {
    const mark = Math.floor(ms / (CHECK_HOURS * HOUR)) * CHECK_HOURS;
    return mark > 0 && !(checks || []).some((check) => check.hours >= mark) ? mark : 0;
  }

  /**
   * What the check lays out: finished, at work, not moved since `since`, decisions still open.
   * @returns {{done:string[], busy:string[], waiting:string[], still:string[], open:string[]}}
   */
  function checkSummary(lines, rows, events, since) {
    // Writing a line down is not movement on it.
    const movedSince = (line) => events.some((event) => event.line === line.id && event.at >= since && event.type !== 'written');
    const named = (list) => list.map((line) => line.text);
    const live = lines.filter((line) => !line.done);
    const inState = (state) => live.filter((line) => line.kind !== 'decision' && stateOf(line, rows) === state);
    const busy = inState('busy');
    const waiting = inState('waiting');
    return {
      done: named(lines.filter((line) => line.done)),
      busy: named(busy),
      waiting: named(waiting),
      still: named(live.filter((line) => line.kind !== 'decision' && !busy.includes(line) && !waiting.includes(line) && !movedSince(line))),
      open: named(live.filter((line) => line.kind === 'decision')),
    };
  }

  /** The lines a new day starts with: what the day before left unfinished, each saying which day it is from. */
  function carryOver(prev) {
    if (!prev || !Array.isArray(prev.lines)) return [];
    return prev.lines.filter((line) => !line.done).map((line) => ({ ...line, from: line.from || prev.date }));
  }

  const fromWords = (from, today) => (from === prevDate(today) ? '昨天留下的' : `${titleOf(from).split(' ')[0]} 留下的`);

  /** @param {number} dir -1 up, 1 down */
  function moveLine(lines, id, dir) {
    const at = lines.findIndex((line) => line.id === id);
    const to = at + dir;
    if (at === -1 || to < 0 || to >= lines.length) return lines;
    const next = lines.slice();
    [next[at], next[to]] = [next[to], next[at]];
    return next;
  }

  return { GAP_MS, TURN_CAP_MS, CHECK_HOURS, LINE_MAX, PARTS_MAX, STATE_WORDS, KIND_MARK, dateOf, isDate, startOf, endOf, prevDate, titleOf, parseLine, partsOf, tooLong,
    touch, addSpan, within, presentMs, span, stateOf, replyTo, counts, blocks, blockLine, rate, rateLine, barText, checkDue, checkSummary,
    carryOver, fromWords, moveLine };
});
