/**
 * The requests Flaude makes to installed things (lib/installed.js): sending text, fetching the choices offered
 * before a send, asking for a status word. Made here on the server so a secret named in a header is read from
 * <data>/installed-secrets.json only at the moment it goes out: never sent to the page, logged, or put in an
 * answer (a receiver that echoes it back has it blanked). Only the configured URL is called, no redirect is
 * followed, a slow receiver is given up on, and a big answer is cut off.
 */
const fs = require('fs');
const path = require('path');

const SECRETS = 'installed-secrets.json';
const TIMEOUT_MS = 10000;
const MAX_BYTES = 256 * 1024;
const SAY_MAX = 160;
const SECRET = /\{secret:([A-Za-z0-9_]{1,60})\}/g;
const OPTION = /\{option:([a-z][a-z0-9_]{0,19})\}/g;

/** A template with the text and the chosen options put in: strings anywhere inside a JSON body, or a plain body. */
function fill(template, { text = '', options = {} } = {}) {
  if (typeof template === 'string') {
    return template.replace(/\{text\}/g, () => text).replace(OPTION, (all, key) => (typeof options[key] === 'string' ? options[key] : ''));
  }
  if (Array.isArray(template)) return template.map((one) => fill(one, { text, options }));
  if (template && typeof template === 'object') return Object.fromEntries(Object.entries(template).map(([key, value]) => [key, fill(value, { text, options })]));
  return template;
}

/** A filled body as form fields, for a receiver that reads a form: one field for each key, values as words. */
function formOf(filled) {
  const fields = new URLSearchParams();
  Object.entries(filled).forEach(([key, value]) => fields.append(key, typeof value === 'string' ? value : JSON.stringify(value)));
  return fields.toString();
}

/** @returns {*} what is found at a path like data.items in an answer; the answer itself for an empty path */
function pick(value, at) {
  if (!at) return value;
  return at.split('.').reduce((here, key) => (here !== null && typeof here === 'object' ? here[key] : undefined), value);
}

/**
 * @param {string} dataDir
 * @param {{timeoutMs?:number, maxBytes?:number}} [limits]
 * @returns {{request:(req:{method:string, url:string, headers?:object, body?:*}, fill?:{text?:string, options?:object})=>Promise<{ok:true, status:number, json:*}|{ok:false, error:string}>}}
 */
function createOutbound(dataDir, { timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
  const file = path.join(dataDir, SECRETS);

  function secrets() {
    try {
      const held = JSON.parse(fs.readFileSync(file, 'utf8'));
      return held && typeof held === 'object' ? held : {};
    } catch { return null; }
  }

  /** The headers with each secret put in, or the first one that is missing. */
  function withSecrets(headers) {
    const named = Object.values(headers).some((value) => SECRET.test(value));
    SECRET.lastIndex = 0;
    if (!named) return { ok: true, headers, used: [] };
    const held = secrets();
    if (!held) return { ok: false, error: `要用的密鑰在 ${SECRETS} 裡，但那個檔不在或讀不懂` };
    let missing = '';
    const used = [];
    const filled = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, value.replace(SECRET, (all, key) => {
      if (typeof held[key] !== 'string' || !held[key]) { missing = missing || key; return ''; }
      used.push(held[key]);
      return held[key];
    })]));
    return missing ? { ok: false, error: `${SECRETS} 裡沒有 ${missing}` } : { ok: true, headers: filled, used };
  }

  const blank = (text, used) => used.reduce((out, secret) => out.split(secret).join('•••'), String(text));

  async function readCapped(response) {
    const reader = response.body ? response.body.getReader() : null;
    const chunks = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) { reader.cancel().catch(() => {}); return null; }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  function said(text) {
    try { return JSON.parse(text); } catch { return text; }
  }

  function whyOf(status, answer) {
    const word = answer && typeof answer === 'object' ? answer.error || answer.message || '' : answer;
    const plain = typeof word === 'string' ? word : JSON.stringify(word);
    return `對方回了 ${status}${plain ? `：${String(plain).trim().slice(0, SAY_MAX)}` : ''}`;
  }

  async function request({ method, url, headers = {}, body, form = false }, values = {}) {
    const secret = withSecrets(headers);
    if (!secret.ok) return { ok: false, error: secret.error };
    const fields = form && body !== undefined && typeof body !== 'string';
    const json = body !== undefined && typeof body !== 'string' && !fields;
    const payload = body === undefined ? undefined : fields ? formOf(fill(body, values)) : json ? JSON.stringify(fill(body, values)) : fill(body, values);
    const kind = fields ? 'application/x-www-form-urlencoded; charset=utf-8' : json ? 'application/json' : 'text/plain; charset=utf-8';
    const sent = { ...(payload !== undefined ? { 'Content-Type': kind } : {}), ...secret.headers };
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), timeoutMs);
    try {
      const response = await fetch(url, { method, headers: sent, body: payload, redirect: 'manual', signal: stop.signal });
      if (response.status >= 300 && response.status < 400) {
        response.body?.cancel().catch(() => {});
        return { ok: false, error: `對方要轉到別的地方（${response.status}），Flaude 沒有跟過去：網址要寫最後那一個` };
      }
      const text = await readCapped(response);
      if (text === null) return { ok: false, error: `對方回的東西太大（超過 ${Math.round(maxBytes / 1024)} KB），沒有收` };
      const answer = said(blank(text, secret.used));
      return response.ok ? { ok: true, status: response.status, json: answer } : { ok: false, error: whyOf(response.status, answer) };
    } catch (err) {
      if (stop.signal.aborted) return { ok: false, error: `對方 ${Math.round(timeoutMs / 1000)} 秒內沒有回應` };
      return { ok: false, error: `連不上（${blank(err.cause ? err.cause.code || err.cause.message : err.message, secret.used)}）` };
    } finally {
      clearTimeout(timer);
    }
  }

  return { request };
}

module.exports = { createOutbound, fill, pick, formOf, SECRETS };
