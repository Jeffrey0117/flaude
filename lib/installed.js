/**
 * What is installed in Flaude: outside things the person put on his desk himself, in <data>/installed.json.
 * Each has a name and a small mark; some open as a window of their own beside Flaude, some can be sent text,
 * some say a word of status. Flaude ships the list empty. Entries that can be sent to are written in the file
 * by hand (docs/design.md shows how); the sheet adds and removes the simple window ones.
 *
 * A header value may be `{secret:NAME}`: the value is read from <data>/installed-secrets.json on the server
 * when a request goes out, and is never sent to the page, logged or answered by any route (lib/outbound.js).
 */
const fs = require('fs');
const path = require('path');

const FILE = 'installed.json';
const NAME_MAX = 30;
const MAX_THINGS = 30;
const MAX_OPTIONS = 3;
const MAX_CHOICES = 12;
const HEADER = /^[A-Za-z0-9-]{1,60}$/;
const KEY = /^[a-z][a-z0-9_]{0,19}$/;
const PATH = /^[A-Za-z0-9_$-]+(\.[A-Za-z0-9_$-]+)*$/;
const SVG_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]{1,400}$/;
const PICTURE = /\p{Extended_Pictographic}/u;
const METHODS = ['POST', 'PUT', 'PATCH'];

const fail = (error) => ({ ok: false, error });
const done = (value) => ({ ok: true, value });
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** @returns {string} the URL as written, when it is http or https; '' otherwise */
function webUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 2000) return '';
  try {
    const url = new URL(raw.trim());
    // A name or password before the host is refused: the sheet shows only the host, so https://trusted@elsewhere
    // would read as trusted.
    if (url.username || url.password) return '';
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}

function checkHeaders(raw) {
  if (raw === undefined) return done({});
  if (!isObject(raw)) return fail('headers 要是 { "名稱": "值" }');
  const bad = Object.entries(raw).find(([name, value]) => !HEADER.test(name) || typeof value !== 'string' || value.length > 2000);
  return bad ? fail(`header ${String(bad[0]).slice(0, 60)} 寫法不對`) : done({ ...raw });
}

/** A request the server makes for this thing: where, how, and with which headers. */
function checkRequest(raw, what, { body = false } = {}) {
  if (!isObject(raw)) return fail(`${what} 要是一個物件`);
  const url = webUrl(raw.url);
  if (!url) return fail(`${what}.url 要是 http 或 https 的網址`);
  const headers = checkHeaders(raw.headers);
  if (!headers.ok) return fail(`${what}: ${headers.error}`);
  const method = body ? String(raw.method || 'POST').toUpperCase() : 'GET';
  if (body && !METHODS.includes(method)) return fail(`${what}.method 只能是 ${METHODS.join('、')}`);
  if (body && !(typeof raw.body === 'string' || isObject(raw.body))) return fail(`${what}.body 要是字串或物件，裡面用 {text} 代表要送的字`);
  if (body && raw.form !== undefined && !(raw.form === true && isObject(raw.body))) return fail(`${what}.form 只能是 true，而且 body 要是物件（每一欄一個值）`);
  return done({ url, method, headers: headers.value, ...(body ? { body: raw.body } : {}), ...(body && raw.form === true ? { form: true } : {}) });
}

const checkPath = (raw, what) => (raw === undefined || (typeof raw === 'string' && PATH.test(raw)) ? done(raw || '') : fail(`${what} 要是像 data.count 這樣的路徑`));

function checkMark(raw, name) {
  if (raw === undefined) return done(Array.from(name)[0]);
  if (isObject(raw) && typeof raw.path === 'string' && SVG_PATH.test(raw.path)) return done({ path: raw.path });
  if (typeof raw !== 'string' || PICTURE.test(raw)) return fail('mark 要是一兩個字，或 { "path": "M…" }，不要表情符號');
  const chars = Array.from(raw.trim());
  return chars.length >= 1 && chars.length <= 2 ? done(chars.join('')) : fail('mark 要是一兩個字');
}

function checkChoices(raw) {
  if (raw === undefined) return done([]);
  const fine = Array.isArray(raw) && raw.length <= MAX_CHOICES
    && raw.every((one) => isObject(one) && typeof one.label === 'string' && one.label.trim() && one.label.length <= 60 && typeof one.value === 'string' && one.value.length <= 200);
  return fine ? done(raw.map((one) => ({ label: one.label.trim(), value: one.value }))) : fail(`choices 要是最多 ${MAX_CHOICES} 個 { "label", "value" }`);
}

/** One choice to make before sending: fixed choices, or ones fetched from the thing, or both. */
/** Which fetched items are offered: only those whose named fields hold exactly these words. */
function checkWhere(raw, what) {
  if (raw === undefined) return done({});
  const entries = isObject(raw) ? Object.entries(raw) : null;
  if (!entries || entries.length > 5 || entries.some(([key, value]) => !checkPath(key, what).ok || !key || typeof value !== 'string' || value.length > 100)) {
    return fail(`${what} 要是 { "欄位": "值" }，最多五個`);
  }
  return done(Object.fromEntries(entries));
}

function checkOption(raw) {
  if (!isObject(raw) || !KEY.test(String(raw.key))) return fail('options 每一項要有 key（小寫英文）');
  const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 30) : raw.key;
  const choices = checkChoices(raw.choices);
  if (!choices.ok) return fail(`options.${raw.key}: ${choices.error}`);
  if (raw.from === undefined) return choices.value.length ? done({ key: raw.key, label, choices: choices.value }) : fail(`options.${raw.key} 沒有可以選的`);
  const from = checkRequest(raw.from, `options.${raw.key}.from`);
  if (!from.ok) return from;
  const paths = ['list', 'label', 'value'].map((part) => checkPath(raw.from[part], `options.${raw.key}.from.${part}`));
  const badPath = paths.find((one) => !one.ok);
  if (badPath) return badPath;
  const [list, labelAt, valueAt] = paths.map((one) => one.value);
  const where = checkWhere(raw.from.where, `options.${raw.key}.from.where`);
  if (!where.ok) return where;
  return done({ key: raw.key, label, choices: choices.value, from: { ...from.value, list, label: labelAt || 'name', value: valueAt || 'id', where: where.value } });
}

function checkOptions(raw) {
  if (raw === undefined) return done([]);
  if (!Array.isArray(raw) || raw.length > MAX_OPTIONS) return fail(`options 要是最多 ${MAX_OPTIONS} 項的陣列`);
  const checked = raw.map(checkOption);
  const bad = checked.find((one) => !one.ok);
  if (bad) return bad;
  const keys = checked.map((one) => one.value.key);
  return new Set(keys).size === keys.length ? done(checked.map((one) => one.value)) : fail('options 的 key 重複了');
}

function checkStatus(raw) {
  if (raw === undefined) return done(null);
  const request = checkRequest(raw, 'status');
  if (!request.ok) return request;
  const at = checkPath(raw.path, 'status.path');
  if (!at.ok) return at;
  const say = typeof raw.say === 'string' && raw.say.length <= 40 ? raw.say : '{value}';
  return done({ ...request.value, path: at.value, say });
}

/** @returns {{ok:true, value:object}|{ok:false, error:string}} one entry of the list, checked */
function checkThing(raw) {
  if (!isObject(raw)) return fail('每一項要是一個物件');
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > NAME_MAX) return fail(`name 要有，最多 ${NAME_MAX} 字`);
  const mark = checkMark(raw.mark, name);
  if (!mark.ok) return fail(`${name}: ${mark.error}`);
  const open = raw.open === undefined ? '' : webUrl(raw.open);
  if (raw.open !== undefined && !open) return fail(`${name}: open 要是 http 或 https 的網址`);
  const send = raw.send === undefined ? done(null) : checkRequest(raw.send, 'send', { body: true });
  const answer = send.ok && raw.send ? checkPath(raw.send.answer, 'send.answer') : done('');
  if (raw.send && raw.send.answerAs !== undefined && raw.send.answerAs !== 'time') return fail(`${name}: send.answerAs 只能是 "time"`);
  const options = checkOptions(raw.options);
  const status = checkStatus(raw.status);
  const bad = [send, answer, options, status].find((one) => !one.ok);
  if (bad) return fail(`${name}: ${bad.error}`);
  if (!open && !send.value && !status.value) return fail(`${name}: 至少要有 open、send 或 status 其中一個`);
  return done({ name, mark: mark.value, open, send: send.value ? { ...send.value, answer: answer.value, ...(raw.send.answerAs === 'time' ? { answerAs: 'time' } : {}) } : null, options: options.value, status: status.value });
}

/** @returns {{things:object[], problems:string[]}} the list as the file has it, and why any entry was left out */
function tidyList(raw) {
  const entries = isObject(raw) && Array.isArray(raw.things) ? raw.things.slice(0, MAX_THINGS) : [];
  return entries.reduce((acc, entry, n) => {
    const checked = checkThing(entry);
    if (!checked.ok) return { ...acc, problems: acc.problems.concat(`第 ${n + 1} 項：${checked.error}`) };
    if (acc.things.some((one) => one.name.toLowerCase() === checked.value.name.toLowerCase())) return { ...acc, problems: acc.problems.concat(`第 ${n + 1} 項：${checked.value.name} 重複了`) };
    return { ...acc, things: acc.things.concat(checked.value) };
  }, { things: [], problems: isObject(raw) || raw === null ? [] : ['installed.json 不是 { "things": [...] }'] });
}

/** What the page is told: nothing about where text goes or with what headers. */
function publicOf(things) {
  return things.map((thing) => ({
    name: thing.name, mark: thing.mark, open: thing.open, sends: Boolean(thing.send), status: Boolean(thing.status),
    options: thing.options.map((one) => ({ key: one.key, label: one.label, fetched: Boolean(one.from), choices: one.choices })),
  }));
}

/**
 * @param {string} dataDir
 * @returns {{read:()=>{things:object[], problems:string[]}, addWindow:(name:string, url:string)=>{ok:boolean, error?:string}, remove:(name:string)=>{ok:boolean, error?:string}, file:string}}
 */
function createInstalledList(dataDir) {
  const file = path.join(dataDir, FILE);

  function raw() {
    try { return { ok: true, value: JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (err) {
      return err.code === 'ENOENT' ? { ok: true, value: { things: [] } } : { ok: false, value: null, error: 'installed.json 讀不懂（JSON 寫錯了？）' };
    }
  }

  function read() {
    const got = raw();
    return got.ok ? tidyList(got.value) : { things: [], problems: [got.error] };
  }

  /** Written whole to a file beside it and moved into place, so a crash never leaves half a list. */
  function write(value) {
    fs.mkdirSync(dataDir, { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
    fs.renameSync(temp, file);
  }

  // Entries the sheet did not make, or that do not read right, are kept exactly as they are.
  function addWindow(name, url) {
    const got = raw();
    if (!got.ok) return fail(got.error);
    const checked = checkThing({ name, open: url });
    if (!checked.ok) return checked;
    if (read().things.some((one) => one.name.toLowerCase() === checked.value.name.toLowerCase())) return fail(`已經有一個叫 ${checked.value.name} 的了`);
    const things = isObject(got.value) && Array.isArray(got.value.things) ? got.value.things : [];
    if (things.length >= MAX_THINGS) return fail(`最多 ${MAX_THINGS} 個`);
    write({ ...(isObject(got.value) ? got.value : {}), things: things.concat({ name: checked.value.name, open: checked.value.open }) });
    return { ok: true };
  }

  function remove(name) {
    const got = raw();
    if (!got.ok) return fail(got.error);
    const things = isObject(got.value) && Array.isArray(got.value.things) ? got.value.things : [];
    const left = things.filter((one) => !(isObject(one) && typeof one.name === 'string' && one.name.trim().toLowerCase() === String(name).trim().toLowerCase()));
    if (left.length === things.length) return fail('沒有這一個');
    write({ ...got.value, things: left });
    return { ok: true };
  }

  return { read, addWindow, remove, file };
}

module.exports = { createInstalledList, checkThing, tidyList, publicOf, webUrl, NAME_MAX, MAX_THINGS };
