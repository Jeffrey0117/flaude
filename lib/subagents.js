/**
 * Sub-agents (the Agent tool) as the tool line that started them sees them. Claude Code reports each one
 * on the stream (seen with claude 2.1.346, 2026-12-14): `system/task_started` names it (tool_use_id,
 * description, subagent_type, is_backgrounded), `task_progress` says what it does now (a phrase such as
 * "Reading a.txt") with its tool count, its own assistant rows carry `parent_tool_use_id`, and
 * `task_updated` / `task_notification` say how it ended. Everything here is pure: the record lives on the
 * tool item as `agent`.
 */
const STEPS = 5;
const AGENT_OPS = ['agentStart', 'agentProgress', 'agentStep', 'agentEnd'];
// Claude Code's words for how a task ended, as the tile says them.
const ENDS = { completed: 'done', failed: 'failed', error: 'failed', killed: 'stopped', stopped: 'stopped', cancelled: 'stopped', canceled: 'stopped' };

const isAgentOp = (op) => Boolean(op) && AGENT_OPS.includes(op.op);

/** @returns {object} the record after one op; the one given is never changed */
function nextAgent(agent, op, now) {
  const was = agent || { taskId: '', type: '', desc: '', bg: false, state: 'running', start: now, end: 0, doing: '', tools: 0, steps: [], report: '' };
  if (op.op === 'agentStart') {
    return { ...was, taskId: op.taskId || was.taskId, type: op.agentType || was.type, desc: op.description || was.desc, bg: Boolean(op.background) };
  }
  // Two rows tell the same end (task_updated, then task_notification with the time and the report): the
  // second only adds what the first did not say.
  if (was.state !== 'running') return op.op === 'agentEnd' ? { ...was, ...(op.ms > 0 && !was.ms ? { ms: op.ms } : {}), ...(op.report && !was.report ? { report: op.report } : {}) } : was;
  if (op.op === 'agentProgress') return { ...was, doing: op.doing || was.doing, tools: Number.isFinite(op.tools) ? op.tools : was.tools };
  if (op.op === 'agentStep') {
    return { ...was, doing: [op.name, op.summary].filter(Boolean).join(' '), steps: was.steps.concat({ name: op.name, summary: op.summary }).slice(-STEPS) };
  }
  if (op.op === 'agentEnd') {
    return { ...was, state: ENDS[op.status] || 'stopped', end: now, ...(op.ms > 0 ? { ms: op.ms } : {}), ...(op.report ? { report: op.report } : {}) };
  }
  return was;
}

/** The tool item an op is about: by the id of the tool call that started it, or by the task's own id. */
function agentTarget(items, op) {
  const found = (test) => items.slice().reverse().find((item) => item.kind === 'tool' && test(item));
  if (op.toolId) return found((item) => item.toolId === op.toolId) || null;
  if (op.taskId) return found((item) => Boolean(item.agent) && item.agent.taskId === op.taskId) || null;
  return null;
}

/** Ids of the items whose sub-agent is still said to be running. */
const stillRunning = (items) => items.filter((item) => item.agent && item.agent.state === 'running').map((item) => item.id);

module.exports = { nextAgent, agentTarget, isAgentOp, stillRunning, STEPS };
