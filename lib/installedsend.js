/**
 * Sending text to an installed thing (lib/installed.js): the choices offered first, then the send itself.
 * Only from the page, on a person's key press (`typed`, as the `!` line): nothing Claude writes and nothing
 * at the door reaches these routes. The request is made here (lib/outbound.js), so a secret stays on the
 * server. Every send is recorded in <data>/installed-sends.log: when, which thing, what came of it, never
 * the text and never the receiver's words (they may quote the text).
 */
const fs = require('fs');
const path = require('path');
const { pick } = require('./outbound');

const TEXT_MAX = 20000;
const VALUE_MAX = 200;
const CHOICES_MAX = 50;
const SAID_MAX = 80;

/** The choices a thing offers, by its own mapping: items with a label and a value, the rest left out. */
function choicesOf(answer, from) {
  const list = pick(answer, from.list);
  if (!Array.isArray(list)) return [];
  const wanted = Object.entries(from.where || {});
  return list.filter((item) => wanted.every(([at, word]) => String(pick(item, at)) === word))
    .slice(0, CHOICES_MAX).map((item) => ({ label: pick(item, from.label), value: pick(item, from.value) }))
    .filter((one) => ['string', 'number'].includes(typeof one.label) && ['string', 'number'].includes(typeof one.value))
    .map((one) => ({ label: String(one.label).slice(0, 60), value: String(one.value).slice(0, VALUE_MAX) }));
}

/** A moment the receiver gave as milliseconds, said the way a person reads it: 12/15 20:00 on this machine's clock. */
function timeOf(word) {
  const at = new Date(Number(word));
  if (word === null || word === '' || Number.isNaN(at.getTime())) return '';
  const two = (n) => String(n).padStart(2, '0');
  return `${at.getMonth() + 1}/${at.getDate()} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/**
 * @param {{dataDir:string, list:object, outbound:object, light:(name:string)=>void, now?:()=>Date}} deps
 */
function createInstalledSend({ dataDir, list, outbound, light, now = () => new Date() }) {
  const file = path.join(dataDir, 'installed-sends.log');

  function record(name, outcome) {
    const line = `${now().toISOString()} send ${String(name).replace(/\s+/g, '_')} ${outcome}\n`;
    try { fs.appendFileSync(file, line); } catch { /* a record that cannot be written never stops a send */ }
  }

  const sender = (name) => list.read().things.find((one) => one.name === name && one.send) || null;

  async function options(reply, body) {
    const thing = sender(body.name);
    if (!thing) return reply(400, { error: '這個東西不收字' });
    const filled = await Promise.all(thing.options.map(async (one) => {
      if (!one.from) return { key: one.key, label: one.label, choices: one.choices };
      const answer = await outbound.request({ method: 'GET', url: one.from.url, headers: one.from.headers });
      return { key: one.key, label: one.label, choices: one.choices.concat(answer.ok ? choicesOf(answer.json, one.from) : []), ...(answer.ok ? {} : { error: answer.error }) };
    }));
    return reply(200, { options: filled });
  }

  /** The options chosen: one value for each option the thing has, a fixed one among its fixed choices. */
  function checkChosen(thing, chosen) {
    const given = chosen && typeof chosen === 'object' ? chosen : {};
    const bad = thing.options.find((one) => {
      const value = given[one.key];
      if (typeof value !== 'string' || value.length > VALUE_MAX) return true;
      return !one.from && !one.choices.some((choice) => choice.value === value);
    });
    return bad ? null : Object.fromEntries(thing.options.map((one) => [one.key, given[one.key]]));
  }

  async function send(reply, body) {
    const thing = sender(body.name);
    if (!thing) return reply(400, { error: '這個東西不收字' });
    const text = typeof body.text === 'string' ? body.text : '';
    if (!text.trim() || text.length > TEXT_MAX) return reply(400, { error: text.trim() ? '太長了' : '沒有要送的字' });
    const chosen = checkChosen(thing, body.options);
    if (!chosen) return reply(400, { error: '選項不對' });
    const answer = await outbound.request(thing.send, { text, options: chosen });
    if (!answer.ok) {
      record(thing.name, 'failed');
      return reply(502, { error: `沒送到 ${thing.name}：${answer.error}` });
    }
    record(thing.name, `ok ${answer.status}`);
    light(thing.name);
    const word = thing.send.answer ? pick(answer.json, thing.send.answer) : '';
    const shown = thing.send.answerAs === 'time' ? timeOf(word) : word;
    const plain = shown === undefined || shown === null || typeof shown === 'object' ? '' : String(shown).slice(0, SAID_MAX);
    return reply(200, { ok: true, said: `已送去 ${thing.name}${plain ? ` · ${plain}` : ''}` });
  }

  /** @returns {false|Promise} false when the route is not this one's */
  function post(reply, pathname, body) {
    if (pathname !== '/api/installed/options' && pathname !== '/api/installed/send') return false;
    if (body.typed !== true) return Promise.resolve(reply(403, { error: '只有在頁面上按鍵才能送' }));
    if (typeof body.name !== 'string') return Promise.resolve(reply(400, { error: '要有名字' }));
    return pathname === '/api/installed/send' ? send(reply, body) : options(reply, body);
  }

  return { post };
}

module.exports = { createInstalledSend, choicesOf, timeOf };
