/**
 * Is anything at work, and stopping a server without cutting work off. A conversation is at work while
 * Claude has a turn going in it or a sentence is waiting its turn. The same count is made by the server
 * (its route) and by the command line (from an older server's list).
 */
const LOOK_MS = 2000;
const HOLD_MS = 30000;

const isBusy = (row) => Boolean(row) && ((row.mode && row.mode !== 'idle') || row.queued > 0);

/** @param {object[]} rows conversations of Flaude's, as summaries or list rows  @returns {{atWork:number, queued:number, asking:number, convs:object[]}} */
function countBusy(rows) {
  const convs = rows.filter((row) => row && (row.kind === undefined || row.kind === 'conv') && isBusy(row))
    .map((row) => ({ id: row.id, name: String(row.name || ''), mode: row.mode || 'idle', queued: row.queued || 0, asking: row.asking || 0 }));
  return { atWork: convs.filter((one) => one.mode !== 'idle').length, queued: convs.reduce((sum, one) => sum + one.queued, 0),
    asking: convs.reduce((sum, one) => sum + one.asking, 0), convs };
}

/** How many pages are open and how many of them run another page than the one served now. A page that did not say counts as behind. */
function countPages(stamps, current) {
  return { open: stamps.length, behind: stamps.filter((stamp) => stamp !== current).length };
}

/** One more line for a terminal; '' from a server that does not count its pages. */
function pagesLine(pages) {
  return pages && Number.isFinite(pages.open) ? `pages: ${pages.open} open, ${Number(pages.behind) || 0} behind` : '';
}

/** One line for a terminal. */
function busyLine(busy) {
  if (busy.convs.length === 0 && !busy.atWork) return 'nothing at work';
  const names = busy.convs.slice(0, 5).map((one) => one.name || one.id).join(', ');
  const many = busy.convs.length || busy.atWork;
  const parts = [`${many} conversation${many === 1 ? '' : 's'} at work`]
    .concat(busy.queued ? `${busy.queued} sentence${busy.queued === 1 ? '' : 's'} waiting` : [])
    .concat(busy.asking ? `${busy.asking} waiting for an answer from you` : []);
  return `${parts.join(', ')}: ${names}${busy.convs.length > 5 ? ', …' : ''}`;
}

/** The server's own count, as it said it. */
const said = (body) => ({ atWork: Number(body.atWork) || 0, queued: Number(body.queued) || 0, asking: Number(body.asking) || 0,
  convs: Array.isArray(body.convs) ? body.convs.map((one) => ({ id: String(one.id || ''), name: String(one.name || '') })) : [] });

/** One look: may it be stopped now? An older server has no /api/rest; its list is read instead. */
async function look(ask) {
  const rest = await ask('/api/rest', {});
  if (rest.status === 200 && rest.body && rest.body.ok) return { quiet: true };
  if (rest.status === 409 && rest.body) return { quiet: false, busy: said(rest.body) };
  const list = await ask('/api/list');
  if (list.status !== 200 || !list.body || !Array.isArray(list.body.rows)) return { quiet: true };
  const busy = countBusy(list.body.rows);
  return busy.convs.length === 0 ? { quiet: true } : { quiet: false, busy };
}

/**
 * Stops the server when nothing is at work in it; until then it waits and looks again.
 * @param {object} deps
 * @param {(route:string, body?:object)=>Promise<{status:number, body:object}>} deps.ask
 * @param {()=>void} deps.stopNow  @param {(line:string)=>void} deps.say  @param {(ms:number)=>Promise<void>} deps.sleep
 * @param {()=>number} deps.now  @param {number} deps.waitMs how long to wait at most  @param {boolean} [deps.atOnce]
 * @returns {Promise<{stopped:boolean, busy?:object}>}
 */
async function stopWhenQuiet({ ask, stopNow, say, sleep, now, waitMs, atOnce }) {
  if (atOnce) { stopNow(); return { stopped: true }; }
  const until = now() + waitMs;
  let told = false;
  for (;;) {
    // A server that does not answer has nothing to finish: it is stopped.
    const seen = await look(ask).catch(() => ({ quiet: true }));
    if (seen.quiet) { stopNow(); return { stopped: true }; }
    if (!told) { say(`${busyLine(seen.busy)}\nwaiting for that to end (--now stops at once)`); told = true; }
    if (now() >= until) return { stopped: false, busy: seen.busy };
    await sleep(LOOK_MS);
  }
}

module.exports = { countBusy, busyLine, countPages, pagesLine, stopWhenQuiet, isBusy, HOLD_MS };
