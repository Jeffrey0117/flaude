/**
 * Where the tiles go. Nothing is dragged: the layout is worked out from the order of the tiles alone,
 * as Hyprland's dwindle does, or as its scrolling layout does (a row of columns). Runs in the browser and in node tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeLayout = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // Under this width tiles side by side are too thin to read: one shows at a time.
  const NARROW = 700;
  const SIDES = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

  /** The first tile takes half, the rest keep halving what is left: side by side when wider than tall. */
  function dwindle(count, box) {
    const rects = [];
    let rest = { x: 0, y: 0, w: box.w, h: box.h };
    for (let i = 0; i < count; i += 1) {
      if (i === count - 1) { rects.push(rest); break; }
      const beside = rest.w > rest.h;
      const first = beside ? { ...rest, w: rest.w / 2 } : { ...rest, h: rest.h / 2 };
      rects.push(first);
      rest = beside ? { ...rest, x: rest.x + rest.w / 2, w: rest.w / 2 } : { ...rest, y: rest.y + rest.h / 2, h: rest.h / 2 };
    }
    return rects;
  }

  const isSingle = (box, full) => Boolean(full) || box.w < NARROW;
  const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

  /**
   * Hyprland's scrolling layout: full-height columns in a row, `cols` of them to a screen, the row
   * sliding sideways. `first` is the column at the left edge. Fewer columns than `cols` share the whole
   * width. A column off the screen is `off`, not hidden: it keeps its size, so an answer streams into it.
   */
  function columns(count, box, { first = 0, cols = 2 } = {}) {
    const shown = Math.max(1, Math.min(count, cols));
    const w = box.w / shown;
    return Array.from({ length: count }, (_, i) => ({ x: (i - first) * w, y: 0, w, h: box.h, hidden: false, off: i < first || i >= first + shown }));
  }

  /**
   * The column at the left edge. The strip moves only as far as it must to bring the focused column fully into
   * view (the "fit" way of a scrolling window manager): in view already, nothing moves; out on the left, it becomes
   * the leftmost column; out on the right, the rightmost. No empty space at either end.
   * @param {number} prev where the view stood
   */
  function firstFor(prev, focus, count, cols) {
    const shown = Math.max(1, Math.min(count, cols));
    const last = Math.max(0, count - shown);
    if (focus < 0) return clamp(prev, 0, last);
    const stood = clamp(prev, 0, last);
    if (focus < stood) return focus;
    if (focus >= stood + shown) return focus - shown + 1;
    return stood;
  }

  /**
   * A key along the row. The next tile is in view: focus goes to it and nothing slides. It is out of view: the row
   * slides one column and focus stays where it is, so the tile that was at the edge is now at the other side with
   * the next one beside it; the press after that moves focus onto it. At the end of the row nothing happens.
   * @param {number} first the column at the left edge  @param {'left'|'right'} dir
   * @returns {{first:number, focus:number}}
   */
  function stepAlong(first, focus, count, cols, dir) {
    const shown = Math.max(1, Math.min(count, cols));
    const stood = clamp(first, 0, Math.max(0, count - shown));
    const to = focus + (dir === 'right' ? 1 : -1);
    if (to < 0 || to >= count) return { first: stood, focus };
    if (to >= stood && to < stood + shown) return { first: stood, focus: to };
    return { first: stood + (dir === 'right' ? 1 : -1), focus };
  }

  /**
   * @param {{focus?:number, full?:boolean, layout?:'tiling'|'scroll', cols?:number, first?:number}} how
   * @returns {Array<{x,y,w,h,hidden,off?}>} one per tile; on a narrow page or a filled tile only the focused one shows
   */
  function arrange(count, box, { focus = 0, full = false, layout = 'tiling', cols = 2, first = 0 } = {}) {
    if (isSingle(box, full)) {
      return Array.from({ length: count }, (_, i) => ({ x: 0, y: 0, w: box.w, h: box.h, hidden: i !== focus }));
    }
    if (layout === 'scroll') return columns(count, box, { first, cols });
    return dwindle(count, box).map((rect) => ({ ...rect, hidden: false }));
  }

  const POINTER_STEP = 4;
  /**
   * Whether the pointer has really moved since `anchor` (where it was when focus was last set), with no button
   * down. A layout that shifts under a still pointer, a tremble, and a drag are not moves.
   * @param {{x:number, y:number}|null} anchor  @param {{x:number, y:number}} pos  @param {number} buttons
   */
  function pointerMoved(anchor, pos, buttons) {
    if (!anchor || buttons) return false;
    return Math.abs(pos.x - anchor.x) + Math.abs(pos.y - anchor.y) >= POINTER_STEP;
  }

  /**
   * The tile a point is over, by where the tiles are placed and not by where a slide has got to; -1 for none.
   * @param {Array<{x,y,w,h,hidden?}>} rects  @param {{x:number, y:number}} pos in the holder's own coordinates
   */
  function tileAt(rects, pos) {
    return rects.findIndex((rect) => !rect.hidden && pos.x >= rect.x && pos.x < rect.x + rect.w && pos.y >= rect.y && pos.y < rect.y + rect.h);
  }

  /**
   * Whether the pointer takes focus to the tile it is over. It does when it has crossed into that tile: a
   * pointer still inside `home`, the tile it was over when the tiles were last drawn, takes nothing, however
   * far the hand moves in it. So focus the keys moved stays where the keys put it.
   * @param {{anchor:object|null, pos:object, buttons:number, home:number, over:number, focus:number}} seen  tiles by index, -1 for none
   */
  function pointerTakes({ anchor, pos, buttons, home, over, focus }) {
    if (over < 0 || over === focus || over === home) return false;
    return pointerMoved(anchor, pos, buttons);
  }

  /** The tile the pointer rests in after a move that took no focus: the focused one once the pointer is inside it. */
  function restsIn({ home, over, focus }) {
    return over >= 0 && over === focus ? over : home;
  }

  const MAX_SPACE = 9;
  /** The left-edge column of each workspace as the page noted it down, from the note's text; {} when it cannot be read. */
  function firstsFrom(text) {
    let noted = null;
    try { noted = JSON.parse(text); } catch { return {}; }
    if (!noted || typeof noted !== 'object' || Array.isArray(noted)) return {};
    const good = ([n, first]) => Number.isInteger(Number(n)) && Number(n) >= 1 && Number(n) <= MAX_SPACE && Number.isInteger(first) && first >= 0;
    return Object.fromEntries(Object.entries(noted).filter(good));
  }

  const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > 1;

  /** How far `to` lies from `from` on that side, or null when it is not on that side at all. */
  function reach(from, to, [dx, dy]) {
    const gap = dx > 0 ? to.x - (from.x + from.w) : dx < 0 ? from.x - (to.x + to.w)
      : dy > 0 ? to.y - (from.y + from.h) : from.y - (to.y + to.h);
    if (gap < -1) return null;
    const shares = dx !== 0 ? overlap(from.y, from.y + from.h, to.y, to.y + to.h) : overlap(from.x, from.x + from.w, to.x, to.x + to.w);
    const across = dx !== 0 ? Math.abs(to.y + to.h / 2 - (from.y + from.h / 2)) : Math.abs(to.x + to.w / 2 - (from.x + from.w / 2));
    return { shares, gap, across };
  }

  /** The index of the tile to go to from `index` in a direction; `index` itself at an edge. */
  function neighbour(rects, index, dir) {
    const count = rects.length;
    if (count < 2 || !rects[index]) return index;
    if (rects.some((rect) => rect.hidden)) {
      const step = dir === 'right' || dir === 'down' ? 1 : -1;
      return (index + step + count) % count;
    }
    const found = rects
      .map((rect, i) => ({ i, at: i === index ? null : reach(rects[index], rect, SIDES[dir]) }))
      .filter((entry) => entry.at)
      .sort((a, b) => (Number(b.at.shares) - Number(a.at.shares)) || (a.at.gap - b.at.gap) || (a.at.across - b.at.across) || (a.i - b.i));
    return found.length ? found[0].i : index;
  }

  function swapped(order, a, b) {
    return order.map((id, i) => (i === a ? order[b] : i === b ? order[a] : id));
  }

  /** "2/3": a tile's place among the tiles. */
  function placeOf(order, id) {
    const at = order.indexOf(id);
    return at === -1 ? '' : `${at + 1}/${order.length}`;
  }

  return { dwindle, columns, firstFor, stepAlong, pointerMoved, tileAt, pointerTakes, restsIn, firstsFrom, arrange, neighbour, swapped, placeOf, isSingle, NARROW };
});
