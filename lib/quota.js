/**
 * Why another model did not answer, read for one thing: is it out of quota, and until when.
 * A model that says "try again at 1:06 PM" is not asked again before then; the column says so in one line.
 */
const LIMIT = /usage limit|rate limit|quota|too many requests|resource[_ ]exhausted|out of credits/i;
const CLOCK = /(\d{1,2}):(\d{2})(?:\s*([AaPp])\.?[Mm]\.?)?/;
const DATE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/;
const SPAN = /(\d+)\s*(day|hour|hr|minute|min|second|sec)s?\b/gi;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const UNIT_MS = { day: 86400000, hour: 3600000, hr: 3600000, minute: 60000, min: 60000, second: 1000, sec: 1000 };
const GUESS_MS = 15 * 60000;
const DAY_MS = 86400000;
const two = (n) => String(n).padStart(2, '0');

/** "try again at [Dec 15th, 2026] 1:06 PM" → that moment in this machine's own time, or 0 */
function namedTime(tail, now) {
  const time = CLOCK.exec(tail);
  if (!time) return 0;
  const half = (time[3] || '').toLowerCase();
  const hour = (Number(time[1]) % (half ? 12 : 24)) + (half === 'p' ? 12 : 0);
  const date = DATE.exec(tail);
  const today = new Date(now);
  const when = date
    ? new Date(Number(date[3]), MONTHS.indexOf(date[1].toLowerCase()), Number(date[2]), hour, Number(time[2]))
    : new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, Number(time[2]));
  if (Number.isNaN(when.getTime())) return 0;
  // A bare hour that has already gone by today is tomorrow's.
  return !date && when.getTime() <= now ? when.getTime() + DAY_MS : when.getTime();
}

/** "try again in 2 hours 5 minutes" → that long from now, or 0 */
function namedSpan(tail, now) {
  const total = Array.from(tail.matchAll(SPAN)).reduce((sum, part) => sum + Number(part[1]) * UNIT_MS[part[2].toLowerCase()], 0);
  return total > 0 ? now + total : 0;
}

/**
 * @param {string} why what the model's CLI said when it failed
 * @param {number} now
 * @returns {null|{until:number, guessed:boolean}} null when the failure is not about a limit; guessed when
 *   it named no time, and a short rest is taken instead
 */
function readLimit(why, now) {
  const text = String(why || '');
  if (!LIMIT.test(text)) return null;
  const again = /(?:try again|retry|resets?|available)\s+(at|in|on|after)\b([\s\S]*)/i.exec(text);
  const until = again ? (again[1].toLowerCase() === 'in' ? namedSpan(again[2], now) : namedTime(again[2], now)) : 0;
  return until > now ? { until, guessed: false } : { until: now + GUESS_MS, guessed: true };
}

/** 13:06 today, 12/14 09:05 on another day */
function clock(until, now) {
  const when = new Date(until);
  const hm = `${two(when.getHours())}:${two(when.getMinutes())}`;
  return when.toDateString() === new Date(now).toDateString() ? hm : `${when.getMonth() + 1}/${when.getDate()} ${hm}`;
}

/** The one line the column shows. `skipped`: this sentence was not sent to the model at all. */
function restNote(name, rest, now, skipped) {
  const hm = clock(rest.until, now);
  if (rest.guessed) return `${name} 額度用完，${hm} 再問它`;
  return skipped ? `${name} 額度用完，${hm} 恢復前先不問它` : `${name} 額度用完，${hm} 恢復`;
}

module.exports = { readLimit, restNote, clock };
