/**
 * Baggage = what a conversation re-reads on every turn (input + cache read + cache creation).
 * Thresholds mirror ~/.claude/scripts/baggage.js so the status bar agrees with the terminal's status line.
 */
const YELLOW_AT = 200000;
const RED_AT = 350000;
const RELAY_AT = 250000;
const RETRY_AFTER_TURNS = 5;

/** @param {object} usage the `usage` object of one assistant message from stream-json */
function carried(usage) {
  if (!usage || typeof usage !== 'object') return 0;
  const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  return n(usage.input_tokens) + n(usage.cache_read_input_tokens) + n(usage.cache_creation_input_tokens);
}

function levelOf(baggage) {
  if (baggage >= RED_AT) return 'red';
  if (baggage >= YELLOW_AT) return 'yellow';
  return 'ok';
}

/** 317000 → "32 萬" */
function wan(tokens) {
  return tokens >= 10000 ? `${Math.round(tokens / 10000)} 萬` : String(tokens);
}

/**
 * Asked only when Claude has just finished a round — never in the middle of one.
 * After a failed relay, wait a few turns before trying again.
 */
function shouldRelay({ baggage, relayAt, turns = 0, blockedUntilTurn = 0 }) {
  if (!Number.isFinite(relayAt) || relayAt <= 0) return false;
  if (turns < blockedUntilTurn) return false;
  return baggage >= relayAt;
}

module.exports = { carried, levelOf, wan, shouldRelay, YELLOW_AT, RED_AT, RELAY_AT, RETRY_AFTER_TURNS };
