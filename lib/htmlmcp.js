#!/usr/bin/env node
/**
 * The MCP server a claude process of Flaude's is started with (`--mcp-config`, beside the person's own
 * servers). It offers one tool, Html, speaks MCP's JSON-RPC over stdio by hand, and passes each call to the
 * Flaude server over loopback with this process's key (FLAUDE_TOOL_URL, FLAUDE_TOOL_KEY). It holds no state
 * and touches nothing on the machine.
 */
const CALL_TIMEOUT_MS = 120000;

const DESCRIPTION = [
  'Render an HTML document in the user\'s real browser (a sandboxed frame shown in the Flaude tile under this call) and read back what happened:',
  'layout problems first, with their causes as DevTools would show them (an element wider or taller than its container, with the descendant that',
  'sticks out, how far past each ancestor, and the computed values that usually explain it; clipped text with its scroll and client sizes;',
  'zero-sized containers; content outside the frame), each with its chain of ancestors and their display, position, box, overflow, flex or grid',
  'values, margins and paddings; uncaught errors with line numbers, console output, resources that failed or were blocked, the frame and document',
  'size, the box, font, colours and ancestor chain of each CSS selector in `measure`, the structure as laid out, the visible text, and a picture',
  'redrawn from the DOM (not a screenshot: the first line says what it could not show, such as images, canvases or web fonts).',
  'Pass `viewports` (for example [390, 1280]) to lay the document out at those widths too and get their problems.',
  'Use it after writing or changing front-end code (a component, a page, a layout, a chart) to see the result, and read the read-back before saying',
  'it is done; render again after each fix.',
  '`html` may be a whole document or a fragment. Load libraries the way a page would: <script> tags or ES module imports from https CDNs',
  '(React, Vue, Svelte, Tailwind\'s play CDN, d3, three.js); inline everything else.',
  'Network rule: scripts, styles, fonts and images from https: or data: only. Plain http, fetch, XHR, WebSocket and forms are blocked, so inline any',
  'data the page needs. It cannot reach the user\'s localhost or files. Nothing on the machine changes.',
].join(' ');

const TOOL = {
  name: 'Html',
  title: 'Render HTML in the browser',
  description: DESCRIPTION,
  inputSchema: {
    type: 'object',
    properties: {
      html: { type: 'string', description: 'A whole HTML document or a fragment (a fragment is wrapped in a page). At most 256 KB.' },
      title: { type: 'string', description: 'A few words saying what this is, shown above the frame.' },
      width: { type: 'number', description: 'Frame width in CSS px, 200-2000. Default: the width of the tile.' },
      height: { type: 'number', description: 'Frame height in CSS px, 100-4000. Default 480.' },
      wait_ms: { type: 'number', description: 'How long to let the page settle after it loads before reading it, 0-10000. Default 1000.' },
      measure: { type: 'array', items: { type: 'string' }, description: 'CSS selectors whose boxes, fonts, colours and ancestor chains to report (up to 20).' },
      viewports: { type: 'array', items: { type: 'number' }, description: 'Other widths in CSS px (200-2000, up to 4) to lay the document out at as well; their layout problems are reported per width.' },
    },
    required: ['html'],
  },
  // It changes nothing on the machine but it does reach the network for CDN files: not read-only in the sense that matters.
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
};

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const errorResult = (text) => ({ content: [{ type: 'text', text }], isError: true });

/** One call, passed to Flaude. */
async function forward(params, env) {
  const meta = params && params._meta && typeof params._meta === 'object' ? params._meta : {};
  try {
    const res = await fetch(env.FLAUDE_TOOL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: env.FLAUDE_TOOL_KEY, toolUseId: meta['claudecode/toolUseId'] || '', args: params.arguments || {} }),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    if (res.status === 403) return errorResult('Flaude does not know this tool\'s key: this conversation\'s process is no longer Flaude\'s. Nothing was rendered.');
    const body = await res.json();
    return body && Array.isArray(body.content) ? body : errorResult('Flaude answered without a result.');
  } catch (err) {
    return errorResult(`Flaude could not be reached to render (${err.name}). Nothing was rendered.`);
  }
}

/** @returns {Promise<object|null>} the answer to one message, or null for a notification */
async function answer(msg, env) {
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  if (msg.id === undefined) return null;
  if (msg.method === 'initialize') {
    const version = msg.params && msg.params.protocolVersion ? msg.params.protocolVersion : '2025-06-18';
    return reply({ protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: 'flaude', version: '1' } });
  }
  if (msg.method === 'ping') return reply({});
  if (msg.method === 'tools/list') return reply({ tools: [TOOL] });
  if (msg.method === 'tools/call') {
    if (!msg.params || msg.params.name !== 'Html') return reply(errorResult('No such tool.'));
    return reply(await forward(msg.params, env));
  }
  return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } };
}

function serve(input, env) {
  let buf = '';
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buf += chunk;
    const lines = buf.split('\n');
    buf = lines.pop();
    lines.filter((line) => line.trim()).forEach((line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
      answer(msg, env).then((out) => { if (out) send(out); });
    });
  });
  input.on('end', () => process.exit(0));
}

if (require.main === module) serve(process.stdin, process.env);

module.exports = { answer, TOOL };
