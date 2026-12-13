/**
 * Turns one line of `claude --output-format stream-json` into a short list of operations.
 * Shapes were taken from a real run (claude 2.1.346, 2026-12-13), not from memory:
 *   system/init · stream_event (content_block_start|delta, with api_message_id + event.index) ·
 *   assistant (one content block per row, carries usage) · user (tool_result) · result (is_error, result).
 * Rows that belong to a subagent (parent_tool_use_id set) are ignored: only the main conversation is shown.
 */
const { carried } = require('./baggage');
const { readLimits } = require('./limits');

const SUMMARY_KEYS = ['description', 'file_path', 'command', 'pattern', 'query', 'url', 'prompt', 'skill', 'path'];
const SUMMARY_MAX = 90;
const RESULT_MAX = 2000;
const DIFF_MAX = 4000;
// Claude Code calls asking every time "default" in what it reports and "manual" in what it is started with.
const MODE_NAMES = { default: 'manual', manual: 'manual', auto: 'auto', acceptEdits: 'acceptEdits', plan: 'plan' };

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

/** What an edit takes out and puts in, for the tools that change a file; null for the others. */
function diffOf(name, input, max = DIFF_MAX) {
  if (!input || typeof input !== 'object' || typeof input.file_path !== 'string') return null;
  if (name === 'Edit') return { file: input.file_path, del: clip(input.old_string || '', max), add: clip(input.new_string || '', max) };
  if (name === 'Write') return { file: input.file_path, del: '', add: clip(input.content || '', max) };
  return null;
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
      const diff = diffOf(part.name, part.input);
      return [{ op: 'tool', toolId: part.id, name: String(part.name || 'tool'), summary: toolSummary(part.input),
        detail: clip(JSON.stringify(part.input || {}, null, 2), RESULT_MAX), ...(diff ? { diff } : {}) }];
    }
    return [];
  });
  const usage = msg.usage ? [{ op: 'usage', msgId: msg.id, carried: carried(msg.usage) }] : [];
  return blocks.concat(usage);
}

function fromUser(row) {
  // A line written to claude, said back as claude takes it up.
  if (row.isReplay) return typeof row.uuid === 'string' ? [{ op: 'heard', uuid: row.uuid }] : [];
  const content = row.message && Array.isArray(row.message.content) ? row.message.content : [];
  // Claude Code notes beside a result why a tool did not run: a hook of the person's refused it.
  const notes = Array.isArray(row.tool_result_meta) ? row.tool_result_meta : [];
  const byHook = (toolId) => notes.some((note) => note && note.id === toolId && note.refused_by === 'hook');
  return content
    .filter((part) => part && part.type === 'tool_result')
    .map((part) => ({ op: 'toolResult', toolId: part.tool_use_id, isError: Boolean(part.is_error),
      text: clip(resultText(part.content), RESULT_MAX), ...(byHook(part.tool_use_id) ? { hook: true } : {}) }));
}

function fromSystem(row) {
  if (row.subtype === 'init') {
    return [{ op: 'init', sessionId: row.session_id, ...(row.model ? { model: String(row.model) } : {}),
      ...(MODE_NAMES[row.permissionMode] ? { permMode: MODE_NAMES[row.permissionMode] } : {}),
      ...(Array.isArray(row.terminal_slash_commands) ? { terminalOnly: row.terminal_slash_commands.filter((name) => typeof name === 'string') } : {}) }];
  }
  if (row.subtype === 'status') {
    const permMode = MODE_NAMES[row.permissionMode] || '';
    // "requesting" comes with every request to the model: it says nothing the stream does not.
    return row.status === 'requesting' ? [] : [{ op: 'status', status: typeof row.status === 'string' ? row.status : '', permMode }];
  }
  if (row.subtype === 'compact_boundary') {
    const meta = row.compact_metadata || {};
    return [{ op: 'compact', pre: Number(meta.pre_tokens) || 0, post: Number(meta.post_tokens) || 0 }];
  }
  if (row.subtype === 'background_tasks_changed') return [{ op: 'tasks', count: Array.isArray(row.tasks) ? row.tasks.length : 0 }];
  return [];
}

/** What claude asks of whoever started it: may a tool be used (a permission, a question, a plan), or something Flaude has no answer to. */
function fromControl(row) {
  const req = row.request || {};
  if (req.subtype !== 'can_use_tool') return [{ op: 'control', requestId: String(row.request_id), subtype: String(req.subtype || '') }];
  return [{ op: 'ask', requestId: String(row.request_id), tool: String(req.tool_name || 'tool'), input: req.input && typeof req.input === 'object' ? req.input : {},
    toolUseId: String(req.tool_use_id || ''), description: typeof req.description === 'string' ? req.description : '',
    suggestions: Array.isArray(req.permission_suggestions) ? req.permission_suggestions : [] }];
}

function fromAnswer(row) {
  const res = row.response || {};
  return [{ op: 'answer', requestId: String(res.request_id || ''), ok: res.subtype === 'success', response: res.response && typeof res.response === 'object' ? res.response : {} }];
}

/** @returns {Array<{op:string}>} */
function interpretRow(row) {
  if (!row || typeof row !== 'object' || row.parent_tool_use_id) return [];
  if (row.type === 'system') return fromSystem(row);
  if (row.type === 'control_request') return fromControl(row);
  if (row.type === 'control_cancel_request') return [{ op: 'askGone', requestId: String(row.request_id) }];
  if (row.type === 'control_response') return fromAnswer(row);
  if (row.type === 'conversation_reset') return [{ op: 'reset' }];
  if (row.type === 'rate_limit_event') { const limits = readLimits(row.rate_limit_info); return limits ? [{ op: 'limits', limits }] : []; }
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

module.exports = { interpretRow, toolSummary, createLineReader, clip, diffOf };
