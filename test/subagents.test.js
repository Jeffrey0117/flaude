const test = require('node:test');
const assert = require('node:assert/strict');
const { interpretRow } = require('../lib/rows');
const { nextAgent, agentTarget, isAgentOp, stillRunning } = require('../lib/subagents');
const { agentHtml } = require('../public/agents.js');

// Rows as claude 2.1.346 wrote them in one real turn (2026-12-14) that started two sub-agents with the
// Agent tool; trimmed to the fields read, the ids shortened.
const AGENT = 'toolu_A';
const ROWS = [
  { type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: AGENT, name: 'Agent', input: { subagent_type: 'general-purpose', description: 'count files', prompt: 'Use Glob to list the files.' } }] }, parent_tool_use_id: null },
  { type: 'system', subtype: 'task_started', task_id: 'a92', tool_use_id: AGENT, description: 'count files', subagent_type: 'general-purpose', is_backgrounded: true, task_type: 'local_agent' },
  { type: 'assistant', message: { id: 'm2', content: [{ type: 'tool_use', id: 'toolu_G', name: 'Glob', input: { pattern: '*' } }] }, parent_tool_use_id: AGENT, agent_id: 'a92' },
  { type: 'system', subtype: 'task_progress', task_id: 'a92', tool_use_id: AGENT, description: 'Finding *', usage: { total_tokens: 35168, tool_uses: 1, duration_ms: 907 }, last_tool_name: 'Glob' },
  { type: 'user', message: { role: 'user', content: [{ tool_use_id: 'toolu_G', type: 'tool_result', content: 'a.txt\nb.txt' }] }, parent_tool_use_id: AGENT },
  { type: 'assistant', message: { id: 'm3', content: [{ type: 'tool_use', id: 'toolu_H', name: 'SubagentHandback', input: { message: '2' } }] }, parent_tool_use_id: AGENT },
  { type: 'system', subtype: 'task_updated', task_id: 'a92', patch: { status: 'completed', end_time: 1797200341498 } },
  { type: 'system', subtype: 'task_notification', task_id: 'a92', tool_use_id: AGENT, description: 'count files', status: 'completed',
    usage: { total_tokens: 38506, tool_uses: 1, duration_ms: 1980 }, handback: 'send', handback_report: { text: '2', toolUseId: 'toolu_H' } },
];

test('sub-agents: the rows of its work become steps of the tool line that started it; the main thread is as it was', () => {
  const ops = ROWS.flatMap(interpretRow);
  assert.deepEqual(ops.filter((op) => op.op === 'tool').map((op) => op.name), ['Agent'], 'a sub-agent\'s own tools are not tool lines of the thread');
  assert.deepEqual(ops.filter(isAgentOp).map((op) => op.op), ['agentStart', 'agentStep', 'agentProgress', 'agentEnd', 'agentEnd']);
  assert.ok(ops.filter(isAgentOp).every((op) => op.toolId === AGENT || op.taskId === 'a92'));
});

test('sub-agents: one live record per sub-agent: what it is, what it does now, its last steps, how it ended', () => {
  const ops = ROWS.flatMap(interpretRow).filter(isAgentOp);
  let items = [{ id: 'i1', kind: 'tool', toolId: AGENT, name: 'Agent' }];
  ops.forEach((op, i) => {
    const hit = agentTarget(items, op);
    assert.ok(hit, `${op.op} finds its tool line`);
    items = items.map((item) => (item.id === hit.id ? { ...item, agent: nextAgent(item.agent, op, 1000 + i * 100) } : item));
    if (op.op === 'agentProgress') assert.equal(items[0].agent.doing, 'Finding *');
  });
  const agent = items[0].agent;
  assert.equal(agent.desc, 'count files');
  assert.equal(agent.type, 'general-purpose');
  assert.equal(agent.state, 'done');
  assert.equal(agent.ms, 1980, 'its own count of the time, when it gives one');
  assert.equal(agent.report, '2');
  assert.deepEqual(agent.steps, [{ name: 'Glob', summary: '*' }], 'the hand-back is how it ends, not a step');
  assert.deepEqual(stillRunning(items), []);
});

test('sub-agents: failed and stopped are told apart; an end does not undo an earlier end; at most five steps', () => {
  const start = nextAgent(undefined, { op: 'agentStart', toolId: AGENT, taskId: 't', description: 'x', agentType: 'Explore', background: false }, 0);
  assert.equal(start.state, 'running');
  assert.equal(nextAgent(start, { op: 'agentEnd', status: 'failed' }, 50).state, 'failed');
  assert.equal(nextAgent(start, { op: 'agentEnd', status: 'killed' }, 50).state, 'stopped');
  const done = nextAgent(start, { op: 'agentEnd', status: 'completed' }, 50);
  assert.equal(nextAgent(done, { op: 'agentEnd', status: 'failed' }, 90).state, 'done');
  assert.equal(done.end, 50);
  const many = Array.from({ length: 8 }, (_, i) => i).reduce((agent, i) => nextAgent(agent, { op: 'agentStep', name: 'Read', summary: `f${i}` }, i), start);
  assert.deepEqual(many.steps.map((step) => step.summary), ['f3', 'f4', 'f5', 'f6', 'f7']);
  assert.equal(many.doing, 'Read f7');
  const items = [{ id: 'i', kind: 'tool', toolId: AGENT, agent: start }, { id: 'j', kind: 'tool', toolId: 'b', agent: done }];
  assert.deepEqual(stillRunning(items), ['i'], 'what is still running when its claude goes away');
});

test('sub-agents: the line under the tool: quiet, one line, what it does now and for how long; its last steps behind a click', () => {
  const agent = { desc: 'count files', type: 'general-purpose', bg: true, state: 'running', start: 1000, end: 0, doing: 'Finding *', tools: 1,
    steps: [{ name: 'Glob', summary: '*' }], report: '' };
  const running = agentHtml(agent, 13000);
  assert.match(running, /class="agent running"/);
  assert.match(running, /general-purpose/, 'its kind: the tool line above already says its description');
  assert.match(running, /Finding \*/);
  assert.match(running, /12 秒/);
  assert.match(running, /Glob/);
  const done = agentHtml({ ...agent, state: 'done', end: 3000, ms: 1980, report: '2' }, 99000);
  assert.match(done, /class="agent done"/);
  assert.match(done, /完成/);
  assert.match(done, /2 秒/);
  assert.match(agentHtml({ ...agent, state: 'failed', end: 5000 }, 9000), /失敗/);
  assert.match(agentHtml({ ...agent, type: '<b>x</b>', doing: '<i>' }, 2000), /&lt;b&gt;x&lt;\/b&gt;.*&lt;i&gt;/, 'what a model wrote is escaped');
  assert.equal(agentHtml(null, 0), '');
});
