/**
 * The wordmark: FLAUDE in block letters, and the rule that goes with it. Every glyph is a block
 * element or a box-drawing character, which both faces Flaude comes with are known to have
 * (test/fonts.test.js reads their tables); the page sets the mark in the vendored face whatever
 * face the person has chosen, so it never falls back to another font's blocks.
 *
 * The letters are drawn ten pixels high and nine wide, two pixels to a character row (▀ ▄ █), so
 * a stroke is three columns wide and the shoulders of A, U and D are rounded by half a row. The
 * page colours the mark with the theme's own colours (style.css, .mark): nothing here knows a colour.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeMark = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const MARK = [
    '█████████  ███         ▄█████▄   ███   ███  ███████▄   █████████',
    '███        ███        ███   ███  ███   ███  ███   ███  ███      ',
    '███████    ███        ███▄▄▄███  ███   ███  ███   ███  ███████  ',
    '███        ███        ███▀▀▀███  ███   ███  ███   ███  ███      ',
    '███        █████████  ███   ███   ▀█████▀   ███████▀   █████████',
  ];
  // For a narrow place: six pixels high, strokes two columns wide.
  const COMPACT = [
    '██▀▀▀▀ ██     ▄█▀▀█▄ ██  ██ ██▀▀█▄ ██▀▀▀▀',
    '██▀▀▀  ██     ██▄▄██ ██  ██ ██  ██ ██▀▀▀ ',
    '██     ██▄▄▄▄ ██  ██ ▀█▄▄█▀ ██▄▄█▀ ██▄▄▄▄',
  ];
  const RULE_MIN = 12;

  const layer = (rows, cls) => `<pre class="${cls}">${rows.join('\n')}</pre>`;
  const one = (rows, cls) => `<span class="mark ${cls}">${layer(rows, 'md')}${layer(rows, 'ms')}</span>`;

  /** The mark as the page shows it: a depth layer under the letters, the wide one and the narrow one (CSS shows one of them). */
  function html() {
    return `<div class="marks" role="img" aria-label="Flaude">${one(MARK, 'wide')}${one(COMPACT, 'narrow')}</div>`;
  }

  /**
   * A rule with words set into a notch, for places that are only text (a README, a code block):
   * light at its ends, heavy toward the notch.   ╶──╼━━━━┫ relayed ┣━━━━╾──╴
   * @param {string} label  @param {number} width in characters; the label is counted one column a character
   */
  function rule(label, width) {
    const words = label ? `┫ ${label} ┣` : '';
    const room = Math.max(RULE_MIN, width) - Array.from(words).length;
    const left = Math.floor(room / 2);
    const right = room - left;
    const arm = (n) => (n < 5 ? '━'.repeat(Math.max(0, n)) : `╶──╼${'━'.repeat(n - 4)}`);
    const back = (n) => (n < 5 ? '━'.repeat(Math.max(0, n)) : `${'━'.repeat(n - 4)}╾──╴`);
    return `${arm(left)}${words}${back(right)}`;
  }

  /** The mark as plain text, for a terminal or a code block. @param {boolean} [compact] the three-row one */
  const text = (compact) => (compact ? COMPACT : MARK).join('\n');

  return { MARK, COMPACT, html, rule, text };
});
