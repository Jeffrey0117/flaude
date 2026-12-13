/**
 * The `!` line on the page: in a work tile, a line that starts with `!` is a shell command of the person's
 * own (lib/bang.js), and the line says so the moment it does, with `!` where the `>` stood. Deleting the `!`
 * is the way back. Runs in the page and in tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeBang = api;
})(typeof self !== 'undefined' ? self : this, function () {
  /** Whether what stands in the line is a command: a work tile, and the line begins with `!`. */
  function commandMode(text, summary) {
    return Boolean(summary) && !summary.chat && String(text).startsWith('!');
  }

  /**
   * Whether Enter sends the line as the person's own command: from a chat too, where the server answers in one
   * line that commands run in a work tile, so a `!` line never reaches a chat's Claude as a sentence.
   */
  function sendsAsCommand(text, summary) {
    return Boolean(summary) && String(text).startsWith('!') && String(text).trim().length > 1;
  }

  /** The line's prompt mark and look, for what stands in it now. */
  function markLine(line, prompt, on) {
    line.classList.toggle('cmd', on);
    const mark = on ? '!' : '>';
    if (prompt.textContent !== mark) prompt.textContent = mark;
  }

  return { commandMode, sendsAsCommand, markLine };
});
