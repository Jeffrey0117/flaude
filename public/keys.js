/**
 * The keyboard. A page never receives the Super key, so Alt stands in for it, with Omarchy's own
 * letters where Chrome on Windows leaves them free (it keeps Alt+F, E, Home, Space, Tab, F4; Alt+D is
 * its address bar unless the page takes the key first, which this page does).
 *
 * Keys are matched by the physical key (event.code): an input method changes event.key, not this.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeKeys = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // The arrows only, as in Omarchy: there Super+L is the layout and Super+J the split, not directions.
  const DIRS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  const PLAIN = { KeyT: 'themes', KeyW: 'close', KeyU: 'list', KeyM: 'full', KeyO: 'sides', KeyY: 'type', Slash: 'keys', KeyL: 'layout', KeyD: 'cols', KeyG: 'carry' };
  // Omarchy steps through workspaces with Super+Tab; Alt+Tab is Windows' own, so the brackets stand in.
  const STEP = { BracketRight: 1, BracketLeft: -1 };

  /** @returns {null|{name:string, dir?:string|number, n?:number, back?:boolean}} what a keydown asks for, if anything */
  function actionOf(event) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyK') return { name: 'list' };
    if (!event.altKey || event.ctrlKey || event.metaKey) return null;
    const { code, shiftKey } = event;
    if (DIRS[code]) return { name: shiftKey ? 'swap' : 'focus', dir: DIRS[code] };
    if (code === 'Enter' || code === 'NumpadEnter') return { name: shiftKey ? 'work' : 'new' };
    // With Shift, as it was before there was a menu: straight to the palette before this one.
    if (code === 'KeyT' && shiftKey) return { name: 'palette', back: true };
    if (code === 'KeyP') return { name: 'wall', own: Boolean(shiftKey) };
    if (/^Digit[1-9]$/.test(code)) return { name: shiftKey ? 'send' : 'space', n: Number(code.slice(5)) };
    if (shiftKey) return null;
    if (STEP[code]) return { name: 'step', dir: STEP[code] };
    return PLAIN[code] ? { name: PLAIN[code] } : null;
  }

  /** What the list adds while it is up. */
  function listActionOf(event) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
    const name = { KeyR: 'rename', KeyB: 'fork', KeyA: 'read', KeyX: 'close' }[event.code];
    return name ? { name } : null;
  }

  // By what one wants to do, the most used first in each group.
  const KEY_GROUPS = [
    { title: '說話', rows: [
      { keys: 'Enter', does: '送出，Claude 還在答也可以送' },
      { keys: 'Shift+Enter', does: '換行' },
      { keys: 'Ctrl+V', does: '貼上圖片，會變成 [圖1]' },
      { keys: '↑', does: '叫回上一句（輸入框是空的時候）' },
      { keys: 'Esc', does: '停下 Claude，或取消引用' },
    ] },
    { title: '格子', rows: [
      { keys: 'Alt+Enter', does: '開一格新的聊天' },
      { keys: 'Alt+← ↑ ↓ →', does: '換到旁邊那一格' },
      { keys: 'Alt+U', does: '清單：所有對話，選一場打開（Ctrl+K 也可以）' },
      { keys: 'Alt+W', does: '關掉這一格，對話留在清單裡' },
      { keys: 'Alt+M', does: '這一格放到最大，再按一次還原' },
      { keys: 'Alt+Shift+← ↑ ↓ →', does: '跟旁邊那一格換位置' },
    ] },
    { title: '工作區', rows: [
      { keys: 'Alt+1 … 9', does: '到第幾個工作區' },
      { keys: 'Alt+Shift+1 … 9', does: '把這一格帶到那個工作區' },
      { keys: 'Alt+] / Alt+[', does: '下一個 / 上一個有東西的工作區' },
      { keys: 'Alt+L', does: '這個工作區換排法：平鋪 / 左右排' },
      { keys: 'Alt+D', does: '左右排的時候，一個畫面排幾欄：1、2、3' },
    ] },
    { title: '做事', rows: [
      { keys: 'Alt+Shift+Enter', does: '選一個專案，在它的資料夾裡開一格做事' },
      { keys: 'Alt+G', does: '帶去做事：把這場聊天的結論帶到專案裡動手，聊天留著' },
    ] },
    { title: '外觀', rows: [
      { keys: 'Alt+T', does: '配色選單：邊選邊看，Enter 就用，Esc 還原' },
      { keys: 'Alt+P', does: '換這個配色的下一張桌布（加 Shift 回到它自己畫的）' },
      { keys: 'Alt+Y', does: '字體：用看的選字體和大小' },
      { keys: 'Alt+O', does: '收起 / 打開旁邊的 codex、agy' },
      { keys: '?', does: '這張按鍵表（打字中用 Alt+/）' },
    ] },
  ];
  const KEYS = KEY_GROUPS.flatMap((group) => group.rows);

  const LIST_KEYS = [
    { keys: '打字', does: '找對話；貼上資料夾路徑就在那裡做事' },
    { keys: '↑ ↓', does: '選一場' },
    { keys: 'Enter', does: '打開成一格' },
    { keys: 'Tab', does: '到右邊那一行，Enter 直接送，不用打開' },
    { keys: 'Alt+R', does: '改名字' },
    { keys: 'Alt+B', does: '分支：從這場的全部內容開一場新的' },
    { keys: 'Alt+A', does: '標成已讀' },
    { keys: 'Alt+X', does: '關掉它那一格' },
  ];

  const HINTS = [['Alt+Enter', '新聊天'], ['Alt+Shift+Enter', '到專案做事'], ['Alt+G', '帶去做事'], ['Alt+U', '清單'], ['Alt+←→', '換格'], ['Alt+1-9', '工作區'], ['Alt+L', '排法'], ['Alt+M', '放大'], ['Alt+W', '關'], ['Alt+/', '全部按鍵']];

  const PICK_HINTS = [['↑↓', '選'], ['Enter', '就在這裡'], ['打字', '找專案，或貼上資料夾路徑'], ['Esc', '離開']];

  const LIST_HINTS = [['Enter', '打開'], ['Tab', '說一句'], ['Alt+R', '改名'], ['Alt+B', '分支'], ['Alt+A', '已讀'], ['Alt+X', '關格'], ['Esc', '離開']];

  return { actionOf, listActionOf, KEYS, KEY_GROUPS, LIST_KEYS, HINTS, LIST_HINTS, PICK_HINTS };
});
