/**
 * LocalMonkey, as Flaude uses it: a userscript manager of his own that serves any site from his own address
 * (http://127.0.0.1:30600/p/<site>/) with his scripts put in. It is installed, not built in: Flaude neither
 * ships nor starts it. Where it is and its admin token are in <data>/installed.json:
 *
 *   "localmonkey": { "url": "http://127.0.0.1:30600", "token": "{secret:LOCALMONKEY_TOKEN}" }
 *
 * with the token itself in installed-secrets.json (lib/outbound.js puts it in at the moment a request goes,
 * and it is never answered, logged or sent to the page). Without the entry, the default address is tried.
 *
 * Only two of its admin routes are used: POST /admin/api/scripts and PUT /admin/api/scripts/:id, each with the
 * script's whole source (LocalMonkey reads @match, makes the site, and answers where it serves it). Nothing
 * else of LocalMonkey's is changed: not its settings, not its rules, and not delivery to other devices, which
 * stays his own action in LocalMonkey.
 */
const fs = require('fs');
const path = require('path');

const DEFAULT_URL = 'http://127.0.0.1:30600';
const MAP = 'monkey.json';
const SCRIPT_ID = /^[A-Za-z0-9_-]{1,80}$/;
const SITE_ID = /^[A-Za-z0-9_-]{1,120}$/;
const SECRET_REF = /^\{secret:[A-Za-z0-9_]{1,60}\}$/;
const HOW = 'LocalMonkey 要先自己跑起來，並把它的後台 token 給 Flaude：installed-secrets.json 放 "LOCALMONKEY_TOKEN": "<token>"，'
  + 'installed.json 加 "localmonkey": { "url": "http://127.0.0.1:30600", "token": "{secret:LOCALMONKEY_TOKEN}" }（token 在 LocalMonkey 的 data/admin-token.txt）';

/** @returns {{url:string, token:string}|{error:string}} where LocalMonkey is, from installed.json, or the default */
function configOf(dataDir) {
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(path.join(dataDir, 'installed.json'), 'utf8')); } catch { raw = null; }
  const entry = raw && typeof raw === 'object' && raw.localmonkey && typeof raw.localmonkey === 'object' ? raw.localmonkey : {};
  let url;
  try { url = new URL(typeof entry.url === 'string' && entry.url ? entry.url : DEFAULT_URL); } catch { return { error: 'installed.json 的 localmonkey.url 不是網址' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'localmonkey.url 要是 http 或 https' };
  if (url.username || url.password) return { error: 'localmonkey.url 不要帶帳號密碼；token 寫在 token' };
  // The token is only ever named here, never written: a plain value would be one more copy of a secret.
  if (entry.token !== undefined && !(typeof entry.token === 'string' && SECRET_REF.test(entry.token))) return { error: 'localmonkey.token 要寫成 {secret:名字}，token 本身放 installed-secrets.json' };
  return { url: url.origin, token: entry.token || '' };
}

/**
 * @param {{dataDir:string, outbound:{request:Function}}} deps
 */
function createMonkey({ dataDir, outbound }) {
  const mapFile = path.join(dataDir, MAP);

  function readMap() {
    try {
      const held = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
      return held && typeof held.scripts === 'object' && held.scripts ? held.scripts : {};
    } catch { return {}; }
  }

  function writeMap(scripts) {
    fs.mkdirSync(dataDir, { recursive: true });
    const temp = `${mapFile}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify({ scripts }, null, 2)}\n`);
    fs.renameSync(temp, mapFile);
  }

  const keyOf = (file) => (process.platform === 'win32' ? file.toLowerCase() : file);

  /** @returns {{ok:true, origin:string}|{ok:false, error:string}} */
  function where() {
    const config = configOf(dataDir);
    if (config.error) return { ok: false, error: config.error };
    if (!config.token) return { ok: false, error: `還沒設定 LocalMonkey。${HOW}` };
    return { ok: true, origin: config.url, token: config.token };
  }

  const call = (config, method, route, body) => outbound.request({ method, url: `${config.origin}/admin/api${route}`, headers: { Authorization: `Bearer ${config.token}` }, body });

  /**
   * The script's whole source to LocalMonkey: new, or in place of what it had for this file.
   * @returns {Promise<{ok:true, scriptId:string, targets:Array<{origin:string, siteId:string}>, warnings:string[], origin:string}|{ok:false, error:string}>}
   */
  async function deploy(file, source) {
    const config = where();
    if (!config.ok) return config;
    const known = readMap()[keyOf(file)];
    let answer = known && SCRIPT_ID.test(known) ? await call(config, 'PUT', `/scripts/${known}`, { source }) : null;
    // One LocalMonkey no longer has (deleted there by him) is made again.
    if (!answer || (!answer.ok && /404/.test(answer.error))) answer = await call(config, 'POST', '/scripts', { source });
    if (!answer.ok) return { ok: false, error: /ECONNREFUSED|連不上/.test(answer.error) ? `LocalMonkey 沒在 ${config.origin} 回應（${answer.error}）。${HOW}` : `LocalMonkey 不收：${answer.error}` };
    const script = answer.json && answer.json.script;
    if (!script || !SCRIPT_ID.test(String(script.id))) return { ok: false, error: 'LocalMonkey 的回答裡沒有腳本代號' };
    writeMap({ ...readMap(), [keyOf(file)]: script.id });
    const targets = (Array.isArray(answer.json.targets) ? answer.json.targets : [])
      .filter((one) => one && SITE_ID.test(String(one.siteId)) && typeof one.targetOrigin === 'string')
      .map((one) => ({ origin: one.targetOrigin, siteId: one.siteId }));
    const warnings = (Array.isArray(answer.json.warnings) ? answer.json.warnings : []).filter((one) => typeof one === 'string').map((one) => one.slice(0, 400));
    return { ok: true, scriptId: script.id, targets, warnings, origin: config.origin };
  }

  /** Whether a file is one of the scripts Flaude gave LocalMonkey. */
  const knows = (file) => Boolean(readMap()[keyOf(file)]);

  /** The address LocalMonkey shows a page of a site at: its own origin, /p/<site>, and the page's path. */
  function proxied(origin, siteId, url) {
    const page = new URL(url);
    return `${origin}/p/${siteId}${page.pathname}${page.search}`;
  }

  return { where, deploy, knows, proxied };
}

module.exports = { createMonkey, configOf, DEFAULT_URL, HOW };
