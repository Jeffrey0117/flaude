/**
 * The time record over HTTP, read-only.
 *
 *   GET /api/time                    today's figures, its projects by time, the last seven days, the day's results
 *   GET /api/time/days               every recorded day, oldest first
 *   GET /api/time/day?date=YYYY-MM-DD  one day opened up: its turns by project, and its commits
 *
 * Answers are a status and a body, so the server and the demo's stand-in for it can answer from the same code.
 */
const Day = require('../public/day.js');

const NONE = { status: 404, json: { error: '這裡沒有時間紀錄' } };

/** @param {{worklog:object|null, counts:()=>{done:number, total:number}}} deps worklog: lib/worklog.js, or null where there are no transcripts to read */
function createTimeRoutes({ worklog, counts }) {
  /** @param {string} pathname  @param {URLSearchParams} query */
  async function handle(pathname, query) {
    if (!worklog) return NONE;
    if (pathname === '/api/time') { const { done, total } = counts(); return { status: 200, json: { ...worklog.summary(), counts: { done, total } } }; }
    if (pathname === '/api/time/days') return { status: 200, json: { days: worklog.days() } };
    if (pathname === '/api/time/day') {
      const date = query.get('date') || '';
      if (!Day.isDate(date)) return { status: 400, json: { error: '日期不對' } };
      return { status: 200, json: { record: await worklog.record(date) } };
    }
    return { status: 404, json: { error: '沒有這一頁' } };
  }
  return { handle };
}

module.exports = { createTimeRoutes };
