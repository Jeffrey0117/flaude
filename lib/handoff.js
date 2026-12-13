/**
 * 帶去做事: a chat is where thinking is cheap, a work conversation is where things get done but every
 * sentence costs ten times as much. So the talk stays in the chat, and only its conclusion goes over:
 * the chat is asked, out of sight, to write a short handoff, and that is the first sentence of a new
 * work conversation in the project. The relay's baton, pointed at another conversation.
 */
const HANDOFF_PROMPT = [
  '（這一句是 Flaude 自動送的，不是使用者說的。）使用者要把這場聊天的結論帶到一個專案資料夾裡動手做。',
  '請寫一段交接，給在那個資料夾裡做事的 Claude 看。它沒看過這場聊天，只會看到你寫的這一段：',
  '1. 要做什麼（一句話）',
  '2. 已經決定的事，和為什麼',
  '3. 具體要做的步驟',
  '4. 還沒決定、動手前要先問使用者的',
  '400 字以內，純文字，直接寫交接內容，不要開場白。不要用任何工具。',
].join('\n');

const MIN_CHARS = 20;

/** The first sentence of the work conversation: the person sees it, so it says where it came from. */
function handoffSentence(from, text) {
  return `（從聊天「${from}」帶過來的交接）\n\n${text}`;
}

/** What the chat wrote, or '' when it is not something to act on. */
function usable(text) {
  const clean = String(text || '').trim();
  return clean.length >= MIN_CHARS ? clean : '';
}

module.exports = { HANDOFF_PROMPT, handoffSentence, usable };
