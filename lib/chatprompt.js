/**
 * What a chat is told at start: Flaude's chat prompt, and the names of the projects on this machine, so
 * that an answer that has to be done in one can end with `帶去做事：<name>` (public/offer.js). Names only:
 * the server turns a name back into a folder against its own project list and takes nothing else.
 */
const fs = require('fs');
const path = require('path');
const { PROMPT_FILE } = require('./chat');

const MAX_NAMES = 60;
const NAME = /^[^\s\\/:*?"<>|`]+$/;
const lower = (text) => String(text).toLowerCase();

/** The folder a project name stands for, from the server's own list; '' for anything not on it. */
function projectNamed(rows, name) {
  if (typeof name !== 'string' || !NAME.test(name) || name === '.' || name === '..') return '';
  const row = rows.find((one) => !one.home && lower(one.name) === lower(name));
  return row ? row.cwd : '';
}

/** The chat prompt with the projects named after it; the prompt alone when there are none. */
function chatPromptText(base, rows) {
  const names = rows.filter((row) => !row.home && row.at > 0 && NAME.test(row.name)).map((row) => row.name);
  const unique = names.filter((name, at) => names.findIndex((other) => lower(other) === lower(name)) === at).slice(0, MAX_NAMES);
  if (!unique.length) return base;
  return `${base.replace(/\s+$/, '')}\n\nThe user's projects on this machine (folder names, most recent first; use one of these in the 帶去做事 line): ${unique.join(', ')}\n`;
}

/**
 * Writes the chat prompt with the names into the data folder. A chat started later reads it.
 * @returns {Promise<string>} the file, or Flaude's own prompt when the list could not be had
 */
async function writeChatPrompt(dataDir, projects) {
  try {
    const rows = await projects.list();
    const file = path.join(dataDir, 'chat-prompt.md');
    await fs.promises.writeFile(file, chatPromptText(await fs.promises.readFile(PROMPT_FILE, 'utf8'), rows));
    return file;
  } catch { return PROMPT_FILE; }
}

module.exports = { projectNamed, chatPromptText, writeChatPrompt };
