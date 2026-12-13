/**
 * Turns one line of `claude --output-format stream-json` into a short list of operations.
 * Shapes were taken from a real run (claude 2.1.346, 2026-12-13), not from memory:
 *   system/init · stream_event (content_block_start|delta, with api_message_id + event.index) ·
 *   assistant (one content block per row, carries usage) · user (tool_result) · result (is_error, result).
 * Rows that belong to a subagent (parent_tool_use_id set) are ignored: only the main conversation is shown.
 */
const { carried } = require('./baggage');

const SUMMARY_KEYS = ['description', 'file_path', 'command', 'pattern', 'query', 'url', 'prompt', 'skill', 'path'];
const SUMMARY_MAX = 90;
const RESULT_MAX = 2000;

function clip(text, max) {
  const flat = String(text);
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** One line that says what a tool call is doing. */
function toolSummary(input) {
  if (!input || typeof input !== 'object') return '';
  const key = SUMMARY_KEYS.find((k) => typeof input[k] === 'string' && input[k].trim());
  const text = key ? input[key] : Object.values(input).find((v) => typeof v === 'string' && v.trim()) || '';
  return clip(String(text).replace(/\s+/g, ' ').trim(), SUMMARY_MAX);
}

function resultText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => (part && part.type === 'text' ? String(part.text || '') : '')).join('\n');
}

function fromStream(row) {
  const ev = row.event || {};
  const key = `${row.api_message_id || 'msg'}:${ev.index}`;
  if (ev.type === 'content_block_start' && ev.content_block && ev.content_block.type === 'text') {
    return [{ op: 'textStart', key, msgId: row.api_message_id }];
  }
  if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') {
    return [{ op: 'textDelta', key, msgId: row.api_message_id, text: String(ev.delta.text || '') }];
  }
  return [];
}

function fromAssistant(row) {
  const msg = row.message || {};
  const content = Array.isArray(msg.content) ? msg.content : [];
  const blocks = content.flatMap((part) => {
    if (part.type === 'text') return [{ op: 'textFull', msgId: msg.id, text: String(part.text || '') }];
    if (part.type === 'tool_use') {
      return [{ op: 'tool', toolId: part.id, name: String(part.name || 'tool'), summary: toolSummary(part.input),
        detail: clip(JSON.stringify(part.input || {}, null, 2), RESULT_MAX) }];
    }
    return [];
  });
  const usage = msg.usage ? [{ op: 'usage', msgId: msg.id, carried: carried(msg.usage) }] : [];
  return blocks.concat(usage);
}

function fromUser(row) {
  const content = row.message && Array.isArray(row.message.content) ? row.message.content : [];
  return content
    .filter((part) => part && part.type === 'tool_result')
    .map((part) => ({ op: 'toolResult', toolId: part.tool_use_id, isError: Boolean(part.is_error),
      text: clip(resultText(part.content), RESULT_MAX) }));
}

/** @returns {Array<{op:string}>} */
function interpretRow(row) {
  if (!row || typeof row !== 'object' || row.parent_tool_use_id) return [];
  if (row.type === 'system') return row.subtype === 'init' ? [{ op: 'init', sessionId: row.session_id }] : [];
  if (row.type === 'stream_event') return fromStream(row);
  if (row.type === 'assistant') return fromAssistant(row);
  if (row.type === 'user') return fromUser(row);
  if (row.type === 'result') return [{ op: 'done', isError: Boolean(row.is_error), text: String(row.result || '') }];
  return [];
}

/** Splits a byte stream into JSON rows; a line that is not JSON is skipped. */
function createLineReader(onRow) {
  const { StringDecoder } = require('string_decoder');
  const decoder = new StringDecoder('utf8');
  let rest = '';
  return (chunk) => {
    const lines = (rest + decoder.write(chunk)).split('\n');
    rest = lines[lines.length - 1];
    lines.slice(0, -1).forEach((line) => {
      if (!line.trim()) return;
      let row;
      try { row = JSON.parse(line); } catch { return; /* not a JSON row: nothing to show */ }
      onRow(row);
    });
  };
}

module.exports = { interpretRow, toolSummary, createLineReader, clip };
