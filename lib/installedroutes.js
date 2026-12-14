/**
 * The routes of what is installed (lib/installed.js) and the status words on the bar. The page gets names,
 * marks and choices, never addresses or headers. Adding and removing are a person's key press in the sheet
 * (`typed`, as the `!` line). Status is asked of a thing at most once a minute, and only while a page is open.
 */
const { createInstalledList, publicOf } = require('./installed');
const { createOutbound, pick } = require('./outbound');
const { createInstalledSend } = require('./installedsend');

const STATUS_EVERY_MS = 60000;
const SAY_MAX = 40;

/** @returns {string} the status as it shows beside the mark: '' when there is nothing to say */
function statusText(answer, { path, say }) {
  const value = pick(answer, path);
  const counted = Array.isArray(value) ? value.length : value;
  if (counted === undefined || counted === null || counted === '' || counted === 0 || counted === false) return '';
  const plain = typeof counted === 'object' ? JSON.stringify(counted) : String(counted);
  return say.replace(/\{value\}/g, plain).slice(0, SAY_MAX);
}

/**
 * @param {{dataDir:string, emit:(type:string, data:object)=>void, pagesOpen:()=>boolean, outbound?:object, now?:()=>number}} deps
 */
function createInstalledRoutes({ dataDir, emit, pagesOpen, outbound = createOutbound(dataDir), now = Date.now }) {
  const list = createInstalledList(dataDir);
  let status = {};
  let trouble = {};
  let lit = {};
  let askedAt = {};
  let told = '';

  function view() {
    const { things, problems } = list.read();
    const names = new Set(things.map((one) => one.name));
    const only = (held) => Object.fromEntries(Object.entries(held).filter(([name]) => names.has(name)));
    return { things: publicOf(things), problems, status: only(status), trouble: only(trouble), lit: only(lit) };
  }

  /** Every page hears of a change, once. */
  function tell() {
    const now = view();
    const said = JSON.stringify(now);
    if (said === told) return;
    told = said;
    emit('installed', now);
  }

  async function askStatus(thing) {
    askedAt = { ...askedAt, [thing.name]: now() };
    const answer = await outbound.request({ method: 'GET', url: thing.status.url, headers: thing.status.headers });
    const { [thing.name]: oldWord, ...otherWords } = status;
    const { [thing.name]: oldTrouble, ...otherTrouble } = trouble;
    const word = answer.ok ? statusText(answer.json, thing.status) : '';
    status = word ? { ...otherWords, [thing.name]: word } : otherWords;
    trouble = answer.ok ? otherTrouble : { ...otherTrouble, [thing.name]: answer.error };
  }

  /** Each thing with a status, when a page is open and its minute has passed. */
  async function poll() {
    if (!pagesOpen()) return;
    const due = list.read().things.filter((thing) => thing.status && now() - (askedAt[thing.name] || 0) >= STATUS_EVERY_MS);
    await Promise.all(due.map(askStatus));
    tell();
  }

  /** Just sent to: lit for a moment, and its status asked again now rather than within the minute. */
  function light(name) {
    lit = { ...lit, [name]: now() };
    const { [name]: was, ...rest } = askedAt;
    askedAt = rest;
    tell();
    poll().catch(() => {});
  }

  /** @param {(status:number, json:object)=>void} reply @returns {false|Promise} false when the route is not this one's */
  function get(reply, pathname) {
    if (pathname !== '/api/installed') return false;
    reply(200, view());
    return Promise.resolve();
  }

  function changed(reply, done) {
    if (!done.ok) return reply(400, { error: done.error });
    tell();
    return reply(200, view());
  }

  function post(reply, pathname, body) {
    const sent = sending.post(reply, pathname, body);
    if (sent) return sent;
    if (pathname !== '/api/installed/add' && pathname !== '/api/installed/remove') return false;
    // Only the sheet, on a key press, changes the list: nothing a conversation says or a program sends.
    if (body.typed !== true) return Promise.resolve(reply(403, { error: '只有在面板裡按鍵才能改清單' }));
    if (typeof body.name !== 'string') return Promise.resolve(reply(400, { error: '要有名字' }));
    if (pathname === '/api/installed/remove') return Promise.resolve(changed(reply, list.remove(body.name)));
    return Promise.resolve(changed(reply, list.addWindow(body.name, typeof body.url === 'string' ? body.url : '')));
  }

  const sending = createInstalledSend({ dataDir, list, outbound, light });

  const timer = setInterval(() => { poll().catch(() => {}); }, STATUS_EVERY_MS / 4);
  timer.unref();

  return { get, post, poll, light, view, list, close: () => clearInterval(timer) };
}

module.exports = { createInstalledRoutes, statusText, STATUS_EVERY_MS };
