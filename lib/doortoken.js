/**
 * The door's token: one long random word in the data folder, made the first time it is wanted and the
 * same from then on. A program that can read the data folder may use the door; the token is never put
 * in a log, an address or an answer.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = 'door.token';
const SHAPE = /^[0-9a-f]{64}$/;

function kept(file) {
  try {
    const read = fs.readFileSync(file, 'utf8').trim();
    return SHAPE.test(read) ? read : '';
  } catch { return ''; }
}

/**
 * Writes a new token unless a good one is already there: two starts at once end with the same one.
 * @param {string} dataDir  @param {()=>string} [random]
 */
function makeToken(dataDir, random = () => crypto.randomBytes(32).toString('hex')) {
  const file = path.join(dataDir, FILE);
  const made = random();
  fs.mkdirSync(dataDir, { recursive: true });
  try {
    fs.writeFileSync(file, `${made}\n`, { mode: 0o600, flag: 'wx' });
    return made;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  const theirs = kept(file);
  if (theirs) return theirs;
  // What is there is not a token (cut short, edited): it is replaced.
  fs.writeFileSync(file, `${made}\n`, { mode: 0o600 });
  return made;
}

/** @param {string} dataDir  @returns {string} the token, made and written if there was none (or a broken one) */
function readToken(dataDir) {
  return kept(path.join(dataDir, FILE)) || makeToken(dataDir);
}

/** Whether a request's Authorization header carries the token; compared in constant time. */
function holdsToken(header, token) {
  const given = /^Bearer ([0-9a-f]{64})$/.exec(String(header || ''));
  if (!given || !SHAPE.test(token)) return false;
  return crypto.timingSafeEqual(Buffer.from(given[1]), Buffer.from(token));
}

module.exports = { readToken, makeToken, holdsToken, FILE };
