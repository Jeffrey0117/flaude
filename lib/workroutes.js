/**
 * The routes of working in a tile as one works in a terminal: answering what claude asks, the tile's
 * permission mode, the / commands, the files for @, and taking a conversation over from a terminal.
 * What comes in is checked here, at the boundary.
 */
const { sendJson, checkTarget, checkSend, isConvId } = require('./http');
const { MODES } = require('./claude');

const CHOICES = ['allow', 'always', 'deny'];
const MAX_ASK_ID = 100;
const MAX_TEXT = 4000;
const MAX_QUESTIONS = 8;
const MAX_PICKS = 12;
const MAX_LABEL = 600;
const MAX_QUERY = 200;

const isPicks = (list) => Array.isArray(list) && list.length <= MAX_PICKS && list.every((one) => typeof one === 'string' && one.length <= MAX_LABEL);

/** @returns {{ok:true, value:{conv:string, ask:string, pick:object}}|{ok:false, error:string}} */
function checkAnswer(body) {
  const { conv, ask, choice } = body;
  const text = body.text === undefined ? '' : body.text;
  const answers = body.answers === undefined ? [] : body.answers;
  if (!isConvId(conv)) return { ok: false, error: '對話代號不對' };
  if (typeof ask !== 'string' || !ask || ask.length > MAX_ASK_ID) return { ok: false, error: '問題代號不對' };
  if (!CHOICES.includes(choice)) return { ok: false, error: '這個回答不對' };
  if (typeof text !== 'string' || text.length > MAX_TEXT) return { ok: false, error: '回答太長' };
  if (!Array.isArray(answers) || answers.length > MAX_QUESTIONS || !answers.every(isPicks)) return { ok: false, error: '這個回答不對' };
  return { ok: true, value: { conv, ask, pick: { choice, text, answers } } };
}

/** @returns {{ok:true, value:{id:string, mode:string}}|{ok:false, error:string}} */
function checkPermission(body) {
  if (!isConvId(body.id)) return { ok: false, error: '對話代號不對' };
  return MODES.includes(body.mode) ? { ok: true, value: { id: body.id, mode: body.mode } } : { ok: false, error: '沒有這種權限模式' };
}

/**
 * @param {object} deps
 * @param {object} deps.workspace  @param {{find:(cwd:string, query:string)=>Promise<string[]>}} deps.files
 * @param {()=>string[]} deps.models the other models' names (a quote may come from one)
 * @param {()=>Promise<string>} deps.setupError '' when Claude Code is ready, else what to tell the person
 */
function createWorkRoutes({ workspace, files, models, setupError }) {
  function answer(res, body) {
    const checked = checkAnswer(body);
    if (!checked.ok) return sendJson(res, 400, { error: checked.error });
    const done = workspace.answer(checked.value.conv, checked.value.ask, checked.value.pick);
    return done.error ? sendJson(res, 409, { error: done.error }) : sendJson(res, 200, { ok: true });
  }

  function permission(res, body) {
    const checked = checkPermission(body);
    if (!checked.ok) return sendJson(res, 400, { error: checked.error });
    const done = workspace.setPermission(checked.value.id, checked.value.mode);
    return done.error ? sendJson(res, 409, { error: done.error }) : sendJson(res, 200, { ok: true });
  }

  /** The terminal's copy is ended and the conversation goes on here, with the sentence typed (if any) as its next one. */
  async function takeover(res, body) {
    const target = checkTarget(body);
    const sentence = body.text === undefined || body.text === '' ? { ok: true, value: null } : checkSend(body, models());
    const bad = [target, sentence].find((one) => !one.ok);
    if (bad) return sendJson(res, 400, { error: bad.error });
    const notReady = sentence.value ? await setupError() : '';
    if (notReady) return sendJson(res, 409, { error: notReady });
    const done = await workspace.takeOver(target.value, { input: sentence.value, force: body.force === true });
    return done.error ? sendJson(res, 409, { error: done.error, ...(done.busy ? { busy: true } : {}) }) : sendJson(res, 200, done);
  }

  function commands(res, params) {
    const target = checkTarget({ id: params.get('id') });
    return target.ok ? sendJson(res, 200, { commands: workspace.commands(target.value) }) : sendJson(res, 400, { error: target.error });
  }

  async function find(res, params) {
    const id = params.get('id');
    const query = params.get('q') || '';
    if (!isConvId(id) || query.length > MAX_QUERY) return sendJson(res, 400, { error: '要找的東西不對' });
    const cwd = workspace.workFolder(id);
    return cwd ? sendJson(res, 200, { files: await files.find(cwd, query) }) : sendJson(res, 404, { error: '找不到這場對話' });
  }

  /** @returns {Promise|false} false when the path is not one of these */
  function post(res, pathname, body) {
    if (pathname === '/api/answer') return Promise.resolve(answer(res, body));
    if (pathname === '/api/permission') return Promise.resolve(permission(res, body));
    if (pathname === '/api/takeover') return takeover(res, body);
    return false;
  }

  function get(res, url) {
    if (url.pathname === '/api/commands') return Promise.resolve(commands(res, url.searchParams));
    if (url.pathname === '/api/files') return find(res, url.searchParams);
    return false;
  }

  return { post, get };
}

module.exports = { createWorkRoutes, checkAnswer, checkPermission };
