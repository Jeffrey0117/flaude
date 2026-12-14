/**
 * The Look tool on the server. A call comes from the same small MCP server as Html (lib/htmlmcp.js) with its
 * process's key; the key says which conversation it is. The page is opened in the headless browser
 * (lib/headless.js, lib/lookpage.js), its screenshots are kept like Html's documents and shown under the tool
 * line, and Claude gets the read-back (lib/lookback.js) with the screenshots. Every wait has an end.
 */
const { checkLook } = require('./lookargs');
const { lookAt } = require('./lookpage');
const { lookBack, quietOf } = require('./lookback');
const { runSteps: realSteps } = require('./looksteps');

const TOTAL_MS = 60000;

const failed = (text) => ({ status: 200, result: { content: [{ type: 'text', text }], isError: true } });

/**
 * @param {{headless:object, shots:object, attach:(conv:string, toolUseId:string, fields:object)=>void, convOf:(key:string)=>string|undefined,
 *   ownPort:number, runSteps?:Function, totalMs?:number}} deps
 */
function createLookTool({ headless, shots, attach, convOf, ownPort, runSteps = realSteps, totalMs = TOTAL_MS }) {
  /** One look, ended when it runs past the total time: its page is thrown away and what waits on it fails. */
  function look(ask) {
    return headless.use((page) => {
      let timer = null;
      const late = new Promise((_, reject) => {
        timer = setTimeout(() => { page.close(); reject(new Error(`it took longer than ${Math.round(totalMs / 1000)} s`)); }, totalMs);
      });
      return Promise.race([lookAt(page, { ...ask, ownPort, runSteps }), late]).finally(() => clearTimeout(timer));
    });
  }

  /** @returns {Promise<{status:403}|{status:200, result:{content:Array, isError:boolean}}>} */
  async function call({ key, toolUseId, args }) {
    const conv = typeof key === 'string' ? convOf(key) : undefined;
    if (!conv) return { status: 403 };
    const checked = checkLook(args, ownPort);
    if (!checked.ok) return failed(checked.error);
    const ask = checked.value;
    const tool = typeof toolUseId === 'string' ? toolUseId : '';
    attach(conv, tool, { look: true, url: ask.url });
    let result;
    try {
      result = await look(ask);
    } catch (err) {
      attach(conv, tool, { read: { errors: 1, line: '沒看成' } });
      return failed(`Look could not finish: ${err.message}. Nothing is known about how the page looks; say so rather than guess.`);
    }
    const kept = result.widths.filter((one) => one.shot)
      .map((one) => ({ id: shots.put(Buffer.from(one.shot.data, 'base64')), width: one.width, mime: one.shot.mime, data: one.shot.data }));
    attach(conv, tool, { shots: kept.map(({ id, width }) => ({ id, width })), read: quietOf(result) });
    const text = lookBack({ url: ask.url, height: ask.height, result });
    const content = [{ type: 'text', text }].concat(kept.map((one) => ({ type: 'image', data: one.data, mimeType: one.mime })));
    return { status: 200, result: { content, isError: result.widths.length === 0 } };
  }

  return { call };
}

module.exports = { createLookTool };
