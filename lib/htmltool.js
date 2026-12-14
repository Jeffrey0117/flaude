/**
 * The Html tool on the server. A call comes from the small MCP server a claude process was started with
 * (lib/htmlmcp.js), carrying that process's key; the key says which conversation it is. The document is
 * kept (lib/renders.js), shown under its tool line, and given to the open pages to run; the first page to
 * report back answers the call. No page, no answer in time, a bad call: each is an honest tool error.
 */
const crypto = require('crypto');
const { wrapDocument, checkCall } = require('./htmldoc');
const { harnessTag, MAX_PICTURE } = require('./harness');
const { readBack, checkReport } = require('./readback');

const GRACE_MS = 20000;
const PICTURE = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/;

const failed = (text) => ({ status: 200, result: { content: [{ type: 'text', text }], isError: true } });

/** The quiet line under the frame in the tile. */
function quietOf(report) {
  const bits = [`${report.frame.width}×${report.frame.height}`];
  if (report.errors.length) bits.push(`${report.errors.length} 個錯誤`);
  if (report.blocked.length) bits.push(`擋下 ${report.blocked.length} 個`);
  if (report.failed.length) bits.push(`${report.failed.length} 個沒載入`);
  if (report.doc.width > report.frame.width) bits.push(`比框寬 ${report.doc.width - report.frame.width} px`);
  return { errors: report.errors.length, line: bits.join(' · ') };
}

/**
 * @param {{renders:object, emit:Function, pages:()=>number, attach:(conv:string, toolUseId:string, fields:object)=>void, graceMs?:number}} deps
 *   attach: puts fields on the tool line's `html` (where the frame is drawn)
 */
function createHtmlTool({ renders, emit, pages, attach, graceMs = GRACE_MS }) {
  let keys = {};
  let pending = {};

  /** A key for one claude process of a conversation. */
  function issue(conv) {
    const key = crypto.randomBytes(32).toString('hex');
    keys = { ...keys, [key]: conv };
    return key;
  }

  function release(key) {
    const { [key]: gone, ...rest } = keys;
    keys = rest;
  }

  /** @returns {Promise<{status:403}|{status:200, result:{content:Array, isError:boolean}}>} */
  async function call({ key, toolUseId, args }) {
    const conv = typeof key === 'string' ? keys[key] : undefined;
    if (!conv) return { status: 403 };
    const checked = checkCall(args);
    if (!checked.ok) return failed(checked.error);
    if (pages() === 0) return failed('No Flaude page is open in a browser right now, so nothing was rendered (the user may be away from the computer). Say so; do not guess how it looks.');
    const { html, width, height, waitMs, measure, viewports, title } = checked.value;
    const id = renders.put((made) => wrapDocument(html, harnessTag({ id: made, waitMs, measure })));
    const tool = typeof toolUseId === 'string' ? toolUseId : '';
    attach(conv, tool, { id, title, width, height });
    return new Promise((resolve) => {
      // In time with the main width, the other widths that are missing are said; without it, nothing is known.
      const timer = setTimeout(() => {
        const job = pending[id];
        if (job && job.main) { finish(id); return; }
        drop(id);
        resolve(failed(`The page did not report back within ${Math.round((waitMs + graceMs) / 1000)} s (the tab may be in the background, or the document hung). Nothing is known about how it looks.`));
      }, waitMs + graceMs);
      pending = { ...pending, [id]: { conv, tool, title, resolve, timer, viewports, main: null, picture: '', others: [] } };
      emit('html', { id, conv, width, height, waitMs, viewports });
    });
  }

  function drop(id) {
    const { [id]: gone, ...rest } = pending;
    pending = rest;
  }

  /** Every width has reported, or time is up with the main one: the call is answered. */
  function finish(id) {
    const job = pending[id];
    drop(id);
    clearTimeout(job.timer);
    const done = job.others.map((one) => one.width);
    const missing = job.viewports.filter((width) => !done.includes(width));
    const shot = typeof job.picture === 'string' && job.picture.length <= MAX_PICTURE ? PICTURE.exec(job.picture) : null;
    const content = [{ type: 'text', text: readBack({ title: job.title, report: job.main, others: job.others, missing }) }]
      .concat(shot ? [{ type: 'image', data: shot[2], mimeType: shot[1] }] : []);
    job.resolve({ status: 200, result: { content, isError: false } });
  }

  /**
   * A frame's report: the main width's (with the picture) or one of the other widths'. Each is taken once;
   * ids not waited for are turned away.
   * @param {{width?:number, main?:boolean}} [where] which frame it came from; the main one when not said
   */
  function report(id, raw, picture, where = { main: true }) {
    const job = pending[id];
    if (!job) return false;
    const checked = checkReport(raw);
    if (where.main !== false) {
      if (job.main) return false;
      pending = { ...pending, [id]: { ...job, main: checked, picture } };
      attach(job.conv, job.tool, { read: quietOf(checked) });
    } else {
      const width = Math.round(Number(where.width));
      if (!job.viewports.includes(width) || job.others.some((one) => one.width === width)) return false;
      pending = { ...pending, [id]: { ...job, others: job.others.concat({ width, report: checked }) } };
    }
    const now = pending[id];
    if (now.main && now.others.length === now.viewports.length) finish(id);
    return true;
  }

  return { issue, release, call, report, convOf: (key) => (Object.prototype.hasOwnProperty.call(keys, key) ? keys[key] : undefined), waiting: () => Object.keys(pending).length };
}

module.exports = { createHtmlTool };
