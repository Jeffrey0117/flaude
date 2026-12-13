/**
 * The day's board over HTTP. What comes in is checked here; what goes out is a status and a body, so
 * the server (app.js) and the demo's stand-in for it answer from the same code.
 *
 *   GET  /api/day[?date=YYYY-MM-DD]   the board: today's, or a day looked back on
 *   POST /api/day/add     {text}                    a line: a result, `+` a project, `?` a decision
 *   POST /api/day/hand    {line, cwd?, who?, extra?} hand it out: Claude in a folder or a chat, or a side model
 *   POST /api/day/done    {line, done}              finished, or not after all
 *   POST /api/day/decide  {line, text}              a decision, written down
 *   POST /api/day/move    {line, dir}               one up (-1) or down (1)
 *   POST /api/day/remove  {line}
 *   POST /api/day/check   {answer} | {dismiss:true} settle the four-hour check
 *   POST /api/day/seen    {}                        the page saw the person
 */
const Day = require('../public/day.js');
const { LINE_ID } = require('./today');

const TEXT_MAX = 600;
const WHO = /^[a-z0-9][a-z0-9-]{0,31}$/;
const bad = (error, status = 400) => ({ status, json: { error } });

function checkLine(body) {
  return typeof body.line === 'string' && LINE_ID.test(body.line) ? '' : '這一條的代號不對';
}

const isText = (value, max = TEXT_MAX) => typeof value === 'string' && value.length <= max;

/**
 * @param {{today:object, setupError:()=>Promise<string>, checkFolder:(cwd:string)=>{ok:boolean, value?:string, error?:string}}} deps
 */
function createDayRoutes({ today, setupError, checkFolder }) {
  const sent = (made) => (made.error ? bad(made.error, made.missing ? 404 : 409) : { status: 200, json: made });

  async function hand(body) {
    if (body.who !== undefined && !(typeof body.who === 'string' && WHO.test(body.who))) return bad('不知道要交給誰');
    if (body.extra !== undefined && !isText(body.extra)) return bad('補充的話太長');
    const folder = body.cwd === undefined || body.cwd === '' ? { ok: true, value: '' } : checkFolder(body.cwd);
    if (!folder.ok) return bad(folder.error);
    if (!body.who || body.who === 'claude') {
      const trouble = await setupError();
      if (trouble) return bad(trouble, 409);
    }
    return sent(await today.hand(body.line, { cwd: folder.value, who: body.who || '', extra: (body.extra || '').trim() }));
  }

  const POSTS = {
    '/api/day/split': (body) => (checkLine(body) ? bad(checkLine(body)) : setupError().then((error) => (error ? { status: 409, json: { error } } : sent(today.split(body.line))))),
    '/api/day/part': (body) => (checkLine(body) ? bad(checkLine(body)) : typeof body.take !== 'boolean' ? bad('要說是收下還是不要') : sent(today.part(body.line, body.take))),
    '/api/day/add': (body) => (isText(body.text, Day.LINE_MAX * 2) ? sent(today.add(body.text)) : bad('這一行不對')),
    '/api/day/hand': (body) => (checkLine(body) ? bad(checkLine(body)) : hand(body)),
    '/api/day/done': (body) => (checkLine(body) ? bad(checkLine(body)) : typeof body.done !== 'boolean' ? bad('要說是完成還是沒完成') : sent(today.done(body.line, body.done))),
    '/api/day/decide': (body) => (checkLine(body) ? bad(checkLine(body)) : !isText(body.text) || !body.text.trim() ? bad('把決定寫成一句') : sent(today.decide(body.line, body.text))),
    '/api/day/move': (body) => (checkLine(body) ? bad(checkLine(body)) : body.dir !== 1 && body.dir !== -1 ? bad('只能往上或往下一格') : sent(today.move(body.line, body.dir))),
    '/api/day/remove': (body) => (checkLine(body) ? bad(checkLine(body)) : sent(today.remove(body.line))),
    '/api/day/check': (body) => (body.dismiss === true ? sent(today.check({ dismiss: true })) : isText(body.answer) ? sent(today.check({ answer: body.answer })) : bad('這一句太長')),
    '/api/day/seen': () => sent(today.seen()),
  };

  /**
   * @param {'GET'|'POST'} method  @param {string} pathname  @param {object|URLSearchParams} input the body, or the query
   * @returns {Promise<{status:number, json:object}|null>} null when the route is not the day's
   */
  async function handle(method, pathname, input) {
    if (method === 'GET' && pathname === '/api/day') {
      const date = input.get('date') || '';
      if (date && !Day.isDate(date)) return bad('日期不對');
      return sent(today.view(date || undefined));
    }
    if (method !== 'POST' || !POSTS[pathname]) return null;
    return POSTS[pathname](input && typeof input === 'object' ? input : {});
  }

  return { handle };
}

module.exports = { createDayRoutes };
