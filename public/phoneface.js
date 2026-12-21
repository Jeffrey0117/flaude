/**
 * The phone page's sums, with no DOM (public/phone.js draws): what a row of the list says about its
 * conversation, how items change as they stream in, when a swipe is a swipe, how tall the line grows.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudePhoneFace = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const TABS = ['list', 'thread', 'files', 'more'];
  const TAB_NAMES = { list: '清單', thread: '對話', files: '檔案', more: '更多' };
  // A swipe: this far across, and mostly across rather than down.
  const SWIPE_PX = 70;
  const SWIPE_SLOPE = 0.6;
  // A long press: held this long without moving more than this.
  const HOLD_MS = 480;
  const HOLD_SLOP = 10;
  // The line grows up to this many lines, then scrolls.
  const MAX_LINES = 6;

  /** What a row of the list says beside its name, in the order it matters to someone away from the desk. */
  function rowState(row) {
    if (!row) return { word: '', tone: '' };
    if (row.asking > 0 || row.waiting) return { word: '在等你回答', tone: 'ask' };
    if (row.outside) return { word: '在終端機', tone: 'dim' };
    if (row.mode && row.mode !== 'idle') return { word: '在做', tone: 'busy' };
    if (row.unreadAt > 0) return { word: '有新回覆', tone: 'new' };
    return { word: '', tone: '' };
  }

  /** When anything last happened in a conversation: said, answered, or an answer come in. The list goes by it, as a chat app's. */
  const lastAt = (row) => Math.max(row.at || 0, row.unreadAt || 0, row.movedAt || 0);
  const newestFirst = (rows) => rows.slice().sort((a, b) => lastAt(b) - lastAt(a));

  /**
   * A conversation's name with what Flaude itself put around it taken off: the pictures' marks, where it was carried
   * from or to (the row says its project apart, placeOf), the marks of a branch and of work handed over.
   */
  function titleOf(row) {
    const name = String((row && row.name) || '');
    const carried = /^.+? · 從「(.+?)」帶來/.exec(name);
    const short = (carried ? carried[1] : name).replace(/（做事(?:：[^）]*)?）/g, '')
      .replace(/^(?:\[圖\d+\]\s*)+/, '').replace(/^#+\s+/, '').replace(/(?:\s*(?:⑂|· 交辦|· 交?…))+$/, '').trim();
    return short || name;
  }

  /** Where a row's conversation lives, in a word: the project's folder, or that it is a chat. */
  function placeOf(row) {
    if (row.app) return 'App';
    if (row.chat) return '聊天';
    return String(row.cwd || '').split(/[\\/]/).filter(Boolean).pop() || '';
  }

  /**
   * Work or a chat, in the desk's words: said under an open conversation's name, and in its empty line.
   * @returns {{work:boolean, word:string, place:string, hint:string}} place: the project worked in
   */
  function kindOf(row) {
    if (!row) return { work: false, word: '', place: '', hint: '說點什麼' };
    if (row.chat) return { work: false, word: '聊天', place: '', hint: '聊點什麼' };
    const place = placeOf(row);
    return { work: true, word: '做事', place, hint: place ? `叫它在 ${place} 做什麼` : '叫它做什麼' };
  }

  /** A conversation running in a terminal right now: the phone reads its record again now and then. */
  const inTerminal = (row) => Boolean(row) && ((row.kind === 'session' && Boolean(row.live)) || Boolean(row.outside));
  /** Only Flaude's own conversations can be said to from the phone; a terminal's sessions are read only (their record is followed). */
  const canSay = (row) => Boolean(row) && row.kind !== 'session' && !row.outside;
  /** The list's rows: one that can only be looked at is left out. One of the Claude App stays, for its link there. */
  const answerable = (rows) => rows.filter((row) => canSay(row) || Boolean(row.app));

  function when(at, now) {
    if (!at) return '';
    const minutes = Math.floor((now - at) / 60000);
    if (minutes < 1) return '剛剛';
    if (minutes < 60) return `${minutes} 分`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} 小時`;
    return `${Math.floor(hours / 24)} 天`;
  }

  /** An item that came in: replaces the one with its id, or comes after the rest. */
  const withItem = (items, item) => (items.some((one) => one.id === item.id) ? items.map((one) => (one.id === item.id ? item : one)) : items.concat(item));
  const withDelta = (items, id, text) => items.map((one) => (one.id === id ? { ...one, text: `${one.text || ''}${text}` } : one));

  /** @returns {''|'back'|'forward'} what a finger's move from start to end was */
  function swipeOf(start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dy) > Math.abs(dx) * SWIPE_SLOPE) return '';
    return dx > 0 ? 'back' : 'forward';
  }

  const movedTooFar = (start, now) => Math.hypot(now.x - start.x, now.y - start.y) > HOLD_SLOP;

  /** The line's height for what it holds: one line at least, MAX_LINES at most. */
  function lineHeightFor(contentPx, linePx, padPx) {
    const lines = Math.max(1, Math.min(MAX_LINES, Math.ceil((contentPx - padPx) / linePx)));
    return { px: lines * linePx + padPx, scrolls: contentPx - padPx > MAX_LINES * linePx };
  }

  /** The files there are to read from the phone: those open in tiles on the desk, by name. */
  function filesOf(files) {
    return Object.values(files || {}).filter((one) => one && typeof one.path === 'string')
      .map((one) => ({ path: one.path, name: one.path.split(/[\\/]/).pop() || one.path }))
      .filter((one, i, all) => all.findIndex((other) => other.path === one.path) === i);
  }

  /** A permission question on the phone: once, or not; "always" is the desk's to say. */
  function phoneChoices(ask) {
    if (!ask || ask.form === 'question') return [];
    return ask.form === 'plan' ? [{ choice: 'allow', says: '照這個做' }, { choice: 'deny', says: '還不行' }] : [{ choice: 'allow', says: '允許這一次' }, { choice: 'deny', says: '不允許' }];
  }

  /**
   * A short yes to a chat's question whether to take it to work (要, 好, 可以, ok, 要啦 靠杯 快點…): the phone carries
   * the chat's conclusion there by itself instead of sending the word to the chat. The line is cut at spaces and marks,
   * and every piece must be a yes, or a swear or a hurry around one; with any other word (不要, 先, 嗎, 但是) the
   * line is said to the chat instead. A question mark is no cut: 要? asks back.
   */
  const YES_MAX = 30;
  const PIECES = /[\s!！。.,，、~～]+/;
  const AROUND = '(?:靠杯|靠北|拜託|馬上|現在|直接|(?:快點|趕快|快)[啊啦]*)';
  const YES_WORDS = [
    '(?:要|好|可以|行|對)的',
    '(?:要|好|可以|行|走|去做|去|開始|開工|開|動手|做)吧',
    '(?:要|好|可以|可|行|okay|ok|yes|y|go|帶去做|帶過去|帶去|帶|去做|去|走|開始做|開始|開工|開|動手|做)[啊啦喔哦呀耶欸]*',
    '(?:嗯|對)[啊啦]*',
    '好{2,3}|要{2,3}|對{2,3}|嗯{2,3}',
  ];
  const YES = new RegExp(`^${AROUND}*(?:${YES_WORDS.join('|')})${AROUND}*$`, 'i');
  const HURRY = /^(?:快點|趕快|快)[啊啦]*$/;
  const BESIDE = new RegExp(`^${AROUND}+$`);
  function saysYes(text) {
    const said = String(text || '').trim();
    if (said.length > YES_MAX) return false;
    const pieces = said.split(PIECES).filter(Boolean);
    const yes = (piece) => YES.test(piece) || HURRY.test(piece);
    return pieces.some(yes) && pieces.every((piece) => yes(piece) || BESIDE.test(piece));
  }

  // ----- pictures sent from the phone (public/phonepics.js) -----
  // As many as lib/images.js takes. A phone's photo is several MB: a big one is made smaller before it goes.
  const MAX_PICS = 8;
  const PIC_SIDE = 2048;
  const PIC_AS_IS = 1536 * 1024;
  const PIC_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

  /** The size a picture goes in: its longer side at most PIC_SIDE. */
  function fitPic(width, height) {
    const scale = Math.min(1, PIC_SIDE / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scaled: scale < 1 };
  }
  /** Sent as it came, not drawn again as a JPEG: small already, and a kind the server takes. */
  const keepsPic = (file, fit) => !fit.scaled && file.size <= PIC_AS_IS && PIC_TYPES.includes(file.type);
  /** The words with their pictures named as the desk names them, [圖1] [圖2]; pictures alone are a sentence too. */
  const withMarks = (text, count) => [text, Array.from({ length: count }, (_, i) => `[圖${i + 1}]`).join(' ')].filter(Boolean).join('\n');
  const picsBody = (pics) => (pics.length ? { images: pics.map(({ type, data }) => ({ type, data })) } : {});

  return { lastAt, newestFirst, titleOf, placeOf, kindOf, saysYes, MAX_PICS, fitPic, keepsPic, withMarks, picsBody, TABS, TAB_NAMES, HOLD_MS, MAX_LINES, rowState, canSay, answerable, inTerminal, when, withItem, withDelta, swipeOf, movedTooFar, lineHeightFor, filesOf, phoneChoices };
});
