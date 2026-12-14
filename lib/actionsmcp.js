/**
 * The three tools of the action system as the MCP server offers them (lib/htmlmcp.js), and the one paragraph
 * that tells Claude when to use them. A work conversation reads these words on every turn: they are kept few.
 */
const ACTIONS = {
  name: 'Actions',
  title: 'List the kept actions',
  description: 'The actions kept on this machine: changes that were made once and can be run again with other values. One line each: '
    + '`name — what a person would say for it (blank:kind=default, …)`. Look here before writing code for a change. '
    + 'A blank of kind element takes a selector as the stylesheet writes it, with the rule\'s place when you know it '
    + '(`.hero h1 @ style.css:12`, as Look reports it); a blank ending in ? may be left out.',
  inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'A few words to narrow the list; omit to see all.' } } },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

const ACT = {
  name: 'Act',
  title: 'Run a kept action',
  description: 'Run a kept action on a project instead of writing the change again: Flaude runs its run.js in the project folder with the '
    + 'blanks given and answers with the files it changed (+added −removed lines). If it fails, the files are put back.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'The action\'s name, from Actions.' },
      params: { type: 'object', description: 'A value for each blank; one with a default may be left out.' },
      folder: { type: 'string', description: 'The project folder. Default: this conversation\'s.' },
    },
    required: ['name'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
};

const KEEP = {
  name: 'Keep',
  title: 'Keep a change as an action',
  description: 'Keep a change you just made by hand as an action, so it can be run again with other values. `run` is the text of run.js: '
    + '`module.exports = async ({ params, tools }) => { …; return { note }; }`. It has no require; its tools take paths inside the project: '
    + 'read(path), write(path, text), replace(path, from, to) → count (from: text or RegExp, every match), list(folder?) → paths, exists(path), '
    + 'remove(path). Make it throw when the project does not have what it needs. `values` are the blanks\' values for the change just made: '
    + 'Flaude replays run.js with them on the project as it was when the turn began, and keeps the action only if the result is exactly the '
    + 'project as it is now; otherwise it says which files differ.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Lowercase letters, digits and dashes.' },
      says: { type: 'string', description: 'One plain line: how a person would ask for it.' },
      params: {
        type: 'array',
        description: 'The blanks: what changes from one use to the next.',
        items: { type: 'object', properties: { name: { type: 'string' }, kind: { type: 'string', enum: ['text', 'color', 'number', 'choice', 'path', 'element'] },
          hint: { type: 'string' }, default: { type: ['string', 'number'] }, options: { type: 'array', items: { type: 'string' } }, optional: { type: 'boolean' } }, required: ['name', 'kind'] },
      },
      values: { type: 'object', description: 'The blanks\' values that make the change just made.' },
      run: { type: 'string', description: 'The text of run.js.' },
      where: { type: 'string', description: 'What kind of project it fits, in a few words.' },
      folder: { type: 'string', description: 'The project folder. Default: this conversation\'s.' },
    },
    required: ['name', 'says', 'run'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
};

const ACTION_TOOLS = [ACTIONS, ACT, KEEP];

const ACTIONS_NOTE = 'Before writing code for a change in a project, call mcp__flaude__Actions; if a kept action fits, run it with mcp__flaude__Act '
  + 'instead of writing the change. After making a change by hand that someone could want again with other values (a colour, a name, a size), '
  + 'keep it with mcp__flaude__Keep.';

module.exports = { ACTION_TOOLS, ACTIONS_NOTE };
