/**
 * What claude asks before it goes on: may a tool be used, a question with options, a plan to approve.
 * All three arrive the same way (a can_use_tool request on the control channel) and are answered the
 * same way. Here is what the tile shows for each, and the answer that goes back. The answer is built
 * from what claude asked, kept on the server: the page only says which choice was made.
 */
const { toolSummary, clip, diffOf } = require('./rows');

// What is asked about is kept nearly whole: a yes allows all of it, so all of it should be there to read.
const ASK_MAX = 60000;
const TEXT_MAX = 4000;
const DESCRIPTION_MAX = 160;
const MAX_COMMANDS = 400;
const SAID = { permit: { allow: '允許', always: '允許，之後不用問', deny: '不允許' }, plan: { allow: '照這個做', always: '照這個做', deny: '還不行' },
  question: { deny: '不回答' } };

// Flaude's own Html and Look tools (lib/htmlmcp.js): a yes for always holds for this conversation only, never written to the project.
const HTML_TOOL = 'mcp__flaude__Html';
const LOOK_TOOL = 'mcp__flaude__Look';
const OWN_TOOLS = [HTML_TOOL, LOOK_TOOL];
const scoped = (op) => (OWN_TOOLS.includes(op.tool) ? op.suggestions.map((one) => ({ ...one, destination: 'session' })) : op.suggestions);

/** What a Look will open, in a line: the address and the widths. */
function lookSummary(input) {
  const url = typeof input.url === 'string' ? clip(input.url.trim(), 200) : '';
  const widths = Array.isArray(input.viewports) && input.viewports.length ? input.viewports.filter(Number.isFinite).map(Math.round) : [1280];
  const steps = Array.isArray(input.steps) && input.steps.length ? ` · 先做 ${input.steps.length} 步` : '';
  return `在無頭瀏覽器裡看 ${url} · ${widths.join('、')} 寬${steps}`;
}

/** What an Html render will be, in a line: its title, its size, how much there is. */
function htmlSummary(input) {
  const html = typeof input.html === 'string' ? input.html : '';
  const title = typeof input.title === 'string' && input.title.trim() ? `「${clip(input.title.trim(), 80)}」 ` : '';
  const width = Number.isFinite(input.width) ? Math.round(input.width) : '格子寬';
  const height = Number.isFinite(input.height) ? Math.round(input.height) : 480;
  return `在瀏覽器裡畫${title ? '' : ' '}${title}${width}×${height} · ${html.length} 字的 HTML`;
}

const formOf = (tool) => (tool === 'AskUserQuestion' ? 'question' : tool === 'ExitPlanMode' ? 'plan' : 'permit');

function questionsOf(input) {
  const list = Array.isArray(input.questions) ? input.questions : [];
  return list.filter((q) => q && typeof q.question === 'string').map((q) => ({ question: q.question, header: typeof q.header === 'string' ? q.header : '',
    multi: q.multiSelect === true,
    options: (Array.isArray(q.options) ? q.options : []).filter((o) => o && typeof o.label === 'string')
      .map((o) => ({ label: o.label, description: typeof o.description === 'string' ? o.description : '' })) }));
}

/** What Claude Code offers to remember with a yes, in a few words; '' when it offers nothing. */
function alwaysOf(suggestions) {
  if (suggestions.length === 0) return '';
  return suggestions.some((one) => one && one.type === 'setMode' && one.mode === 'acceptEdits') ? '之後改檔都不用問' : '之後同樣的事不用問';
}

/**
 * @param {{requestId:string, tool:string, input:object, suggestions:Array}} op an 'ask' from lib/rows.js
 * @returns {object} the fields of the item the tile shows
 */
function askFields(op) {
  const form = formOf(op.tool);
  const base = { kind: 'ask', askId: op.requestId, tool: op.tool, form, state: 'open' };
  if (op.tool === HTML_TOOL) {
    const html = typeof op.input.html === 'string' ? op.input.html : '';
    return { ...base, summary: htmlSummary(op.input), detail: clip(html, ASK_MAX), always: op.suggestions.length ? '這場對話裡不用再問' : '',
      ...(html.length > ASK_MAX ? { cut: html.length } : {}) };
  }
  if (op.tool === LOOK_TOOL) {
    return { ...base, summary: lookSummary(op.input), detail: clip(JSON.stringify(op.input, null, 2), ASK_MAX), always: op.suggestions.length ? '這場對話裡不用再問' : '' };
  }
  if (form === 'question') return { ...base, questions: questionsOf(op.input) };
  if (form === 'plan') return { ...base, plan: clip(String(op.input.plan || ''), TEXT_MAX * 3) };
  const diff = diffOf(op.tool, op.input, ASK_MAX);
  const whole = typeof op.input.command === 'string' && op.input.command ? op.input.command : JSON.stringify(op.input, null, 2);
  const sizes = diff ? ['old_string', 'new_string', 'content'].map((key) => String(op.input[key] || '').length) : [whole.length];
  // Longer than is kept: the tile says so, with the size of what a yes would allow.
  const cut = sizes.some((size) => size > ASK_MAX) ? sizes.reduce((sum, size) => sum + size, 0) : 0;
  return { ...base, summary: toolSummary(op.input), ...(diff ? { diff } : {}),
    detail: diff ? '' : clip(whole, ASK_MAX), always: alwaysOf(op.suggestions), ...(cut ? { cut } : {}) };
}

/** The answers to a question, as claude wants them: its own question text → the label chosen (or what was typed). */
function answersOf(op, picked) {
  const questions = questionsOf(op.input);
  const lists = Array.isArray(picked) ? picked : [];
  const pairs = questions.map((q, i) => [q.question, (Array.isArray(lists[i]) ? lists[i] : []).filter((one) => typeof one === 'string' && one.trim()).map((one) => clip(one.trim(), 600))]);
  return pairs.length > 0 && pairs.every(([, labels]) => labels.length > 0) ? Object.fromEntries(pairs.map(([question, labels]) => [question, labels.join(', ')])) : null;
}

/**
 * @param {object} op the ask as it came  @param {{choice:string, text?:string, answers?:string[][]}} pick what the person chose
 * @returns {null|{response:object, state:string, said:string}} null when the choice does not fit the question
 */
function answerFor(op, pick) {
  const form = formOf(op.tool);
  const choice = pick && pick.choice;
  const text = pick && typeof pick.text === 'string' ? clip(pick.text.trim(), TEXT_MAX) : '';
  if (choice === 'deny') {
    const said = SAID[form].deny + (text ? `：${text}` : '');
    // With nothing said the turn stops and waits, as Esc does in a terminal; with a reason claude reads it and goes on.
    const response = text ? { behavior: 'deny', message: `The user said no to this, and told you: ${text}` }
      : { behavior: 'deny', message: 'The user does not want this done.', interrupt: true };
    return { response, state: 'denied', said };
  }
  if (form === 'question') {
    const answers = choice === 'allow' ? answersOf(op, pick.answers) : null;
    return answers ? { response: { behavior: 'allow', updatedInput: { ...op.input, answers } }, state: 'answered', said: Object.values(answers).join(' · ') } : null;
  }
  if (choice !== 'allow' && choice !== 'always') return null;
  const grant = choice === 'always' && form === 'permit' && op.suggestions.length > 0 ? { updatedPermissions: scoped(op) } : {};
  const said = grant.updatedPermissions && OWN_TOOLS.includes(op.tool) ? '允許，這場對話裡不用再問' : SAID[form][choice];
  return { response: { behavior: 'allow', updatedInput: op.input, ...grant }, state: 'allowed', said };
}

/**
 * The commands a claude process says it has (its answer to "initialize"), for the / menu.
 * @param {object} response  @param {string[]} terminalOnly the ones that do nothing outside a terminal
 * @returns {Array<{name:string, description:string, hint:string, builtin?:boolean}>} builtin: Claude Code's own, not a skill
 */
function readCommands(response, terminalOnly) {
  const list = response && Array.isArray(response.commands) ? response.commands : [];
  return list.filter((one) => one && typeof one.name === 'string' && one.name && !terminalOnly.includes(one.name)).slice(0, MAX_COMMANDS)
    .map((one) => ({ name: one.name, description: clip(typeof one.description === 'string' ? one.description : '', DESCRIPTION_MAX),
      hint: typeof one.argumentHint === 'string' ? clip(one.argumentHint, 80) : '', ...(one.builtin === true ? { builtin: true } : {}) }));
}

module.exports = { askFields, answerFor, readCommands, formOf };
