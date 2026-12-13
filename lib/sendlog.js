/**
 * A small record of every sentence taken or turned away: when, by which route, which conversation, and
 * what came of it. Never the words. When someone says "I sent it and nothing happened", this is where
 * to look first: <data>/sends.log.
 */
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 512 * 1024;
const CHECK_EVERY = 200;
const WHY_MAX = 120;
const ID = /^[0-9a-zA-Z-]{1,40}$/;

/** A file that has grown long keeps its later half. */
function trim(file, maxBytes) {
  try {
    if (fs.statSync(file).size <= maxBytes) return;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    fs.writeFileSync(file, lines.slice(Math.floor(lines.length / 2)).join('\n'));
  } catch { /* no file yet */ }
}

/**
 * @param {string} dataDir  @param {()=>Date} [now]  @param {{maxBytes?:number, checkEvery?:number}} [limits] made small in tests
 * @returns {{note:(what:{route:string, conv:string, status:number, error?:string})=>void, file:string}}
 */
function createSendLog(dataDir, now = () => new Date(), { maxBytes = MAX_BYTES, checkEvery = CHECK_EVERY } = {}) {
  const file = path.join(dataDir, 'sends.log');
  let written = 0;
  trim(file, maxBytes);
  function note({ route, conv, status, error }) {
    const came = status < 300 ? 'accepted' : `refused ${status} ${String(error || '').replace(/\s+/g, ' ').slice(0, WHY_MAX)}`;
    const line = `${now().toISOString()} ${String(route).replace(/[^a-z:/]/g, '')} ${ID.test(conv) ? conv : '-'} ${came}\n`;
    // A record that cannot be written never stops a sentence.
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.appendFileSync(file, line); } catch { /* nowhere to write */ }
    written += 1;
    // Looked at now and then while the server runs, not only at its start.
    if (written % checkEvery === 0) trim(file, maxBytes);
  }
  return { note, file };
}

module.exports = { createSendLog };
