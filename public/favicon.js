/**
 * The tab's icon: the block F of the wordmark on the theme's ground, and a small block in the corner
 * while answers wait unread (the tab's title says how many). Drawn as an SVG of plain rectangles, in the
 * theme's own colours; the same picture can be painted pixel by pixel for a file (lib/ico.js).
 *
 * The first half is plain logic, also run by the server, the site's build and the tests; `create` is the page's.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeFavicon = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const SIZE = 16;
  // The wordmark's F (public/mark.js): nine pixels wide, ten high, as [x, y, w, h].
  const F = [[0, 0, 9, 2], [0, 2, 3, 2], [0, 4, 7, 2], [0, 6, 3, 4]];
  const AT = { x: 3.5, y: 3 };
  // The corner block that says something is unread, with a ground-coloured edge so it reads on the letter.
  const DOT = { x: 11, y: 0, w: 5, h: 5 };
  // Tokyo Night's, the theme Flaude starts in: what the icon is before the page has read its theme.
  const DEFAULT = { bg: '#1a1b26', fg: '#7aa2f7', dot: '#9ece6a' };
  const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\))$/i;
  const colour = (value, fallback) => { const said = String(value || '').trim(); return COLOUR.test(said) ? said : fallback; };

  /** @param {{bg?:string, fg?:string, dot?:string, unread?:boolean}} how  @returns {string} the icon as an SVG document */
  function svg({ bg, fg, dot, unread = false } = {}) {
    const letter = F.map(([x, y, w, h]) => `M${x + AT.x} ${y + AT.y}h${w}v${h}h${-w}z`).join('');
    const corner = unread ? `<rect x="${DOT.x - 1}" y="0" width="${DOT.w + 1}" height="${DOT.h + 1}" fill="${colour(bg, DEFAULT.bg)}"/>`
      + `<rect x="${DOT.x}" y="${DOT.y}" width="${DOT.w}" height="${DOT.h}" fill="${colour(dot, DEFAULT.dot)}"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="${colour(bg, DEFAULT.bg)}"/>`
      + `<path d="${letter}" fill="${colour(fg, DEFAULT.fg)}"/>${corner}</svg>`;
  }

  const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).concat(255);

  /**
   * The same picture for a file of any size: which colour a point of the icon has.
   * @param {{bg:string, fg:string}} colours six-digit hex  @returns {(u:number, v:number)=>number[]} u, v in 0..1 → [r, g, b, a]
   */
  function paint({ bg, fg }) {
    const ground = rgb(bg);
    const letter = rgb(fg);
    return (u, v) => {
      const x = u * SIZE - AT.x;
      const y = v * SIZE - AT.y;
      return F.some(([fx, fy, w, h]) => x >= fx && x < fx + w && y >= fy && y < fy + h) ? letter : ground;
    };
  }

  /** @param {Document} doc the page: its <link id="favicon"> follows the theme and what is unread */
  function create(doc) {
    const link = doc.getElementById('favicon');
    let unread = false;
    let shown = '';
    let url = '';
    function draw() {
      const style = getComputedStyle(doc.documentElement);
      const picture = svg({ bg: style.getPropertyValue('--bg'), fg: style.getPropertyValue('--accent'), dot: style.getPropertyValue('--green'), unread });
      if (picture === shown || !link) return;
      shown = picture;
      const next = URL.createObjectURL(new Blob([picture], { type: 'image/svg+xml' }));
      link.href = next;
      if (url) URL.revokeObjectURL(url);
      url = next;
    }
    // A theme is chosen by a name on the root element; its colours are in place a moment later.
    new MutationObserver(() => setTimeout(draw, 0)).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    draw();
    return { setUnread: (count) => { unread = count > 0; draw(); } };
  }

  return { F, svg, paint, create, DEFAULT, SIZE };
});
