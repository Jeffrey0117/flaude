/**
 * The mouse on the tiles, as Omarchy's Super with the mouse, Alt in its place: Alt held and the left button
 * drag a tile (dropped on another, the two change places); Alt held and the right button drag its size, from
 * the edges nearest where the drag began. The gaps between tiles drag too, and a double click there evens
 * them. Only these presses are taken: a plain click, a selection and a link are the page's as before.
 */
(function (root) {
  const { gapAt } = root.FlaudeLayout;
  // Under this many pixels a press is a click, not a drag.
  const STEP = 4;
  // How near the line between two tiles a press counts as on it (the gap is twelve pixels).
  const REACH = 9;

  /**
   * @param {Document} doc
   * @param {{holder:HTMLElement, within:(pos:object)=>object, indexAt:(pos:object)=>number, rectOf:(index:number)=>object|null,
   *   lines:()=>Array, focus:(index:number)=>void, base:()=>Array, sized:(base:Array, what:object, dx:number, dy:number)=>void,
   *   keep:()=>void, swap:(from:number, to:number)=>void, even:(line:object)=>void, elOf:(index:number)=>HTMLElement|null}} deps
   */
  function create(doc, deps) {
    const { holder } = deps;
    let drag = null;
    // A right-button drag ends in the browser's menu on Windows: that one menu is not shown.
    let menuOff = false;
    // A drag ends in a click on whatever is under the button: that one click is not a click.
    let clickOff = false;

    const mark = (index, name, on) => { const el = deps.elOf(index); if (el) el.classList.toggle(name, on); };

    function startTile(event, kind) {
      const pos = deps.within({ x: event.clientX, y: event.clientY });
      const index = deps.indexAt(pos);
      if (index < 0) return;
      event.preventDefault();
      event.stopPropagation();
      deps.focus(index);
      const rect = deps.rectOf(index);
      const sides = rect ? { x: pos.x < rect.x + rect.w / 2 ? 'left' : 'right', y: pos.y < rect.y + rect.h / 2 ? 'top' : 'bottom' } : { x: 'right', y: 'bottom' };
      drag = { kind, index, from: pos, moved: false, base: kind === 'size' ? deps.base() : null, sides, over: -1 };
      if (kind === 'size') menuOff = true;
      begin();
    }

    function startGap(event) {
      if (event.target !== holder || event.button !== 0) return;
      const pos = deps.within({ x: event.clientX, y: event.clientY });
      const line = gapAt(deps.lines(), pos, REACH);
      if (!line) return;
      event.preventDefault();
      drag = { kind: 'gap', line, from: pos, moved: false, base: deps.base() };
      begin();
    }

    function begin() {
      holder.classList.add('dragging', `drag-${drag.kind}`);
      doc.addEventListener('mousemove', onMove, true);
      doc.addEventListener('mouseup', onUp, true);
    }

    function onMove(event) {
      if (!drag) return;
      const pos = deps.within({ x: event.clientX, y: event.clientY });
      const dx = pos.x - drag.from.x;
      const dy = pos.y - drag.from.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < STEP) return;
      drag.moved = true;
      event.preventDefault();
      if (drag.kind === 'move') {
        mark(drag.index, 'lifted', true);
        const over = deps.indexAt(pos);
        if (over !== drag.over) { if (drag.over >= 0) mark(drag.over, 'drop', false); drag.over = over === drag.index ? -1 : over; if (drag.over >= 0) mark(drag.over, 'drop', true); }
        return;
      }
      if (drag.kind === 'gap') deps.sized(drag.base, { line: drag.line }, dx, dy);
      else deps.sized(drag.base, { index: drag.index, sides: drag.sides }, dx, dy);
    }

    function onUp(event) {
      doc.removeEventListener('mousemove', onMove, true);
      doc.removeEventListener('mouseup', onUp, true);
      const done = drag;
      drag = null;
      holder.classList.remove('dragging', 'drag-move', 'drag-size', 'drag-gap');
      if (!done) return;
      if (done.moved) { clickOff = true; setTimeout(() => { clickOff = false; }, 0); event.preventDefault(); }
      if (done.kind === 'move') {
        mark(done.index, 'lifted', false);
        if (done.over >= 0) { mark(done.over, 'drop', false); deps.swap(done.index, done.over); }
        return;
      }
      if (done.moved) deps.keep();
      if (done.kind === 'size') setTimeout(() => { menuOff = false; }, 400);
    }

    holder.addEventListener('mousedown', (event) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        if (event.button === 0) startTile(event, 'move');
        else if (event.button === 2) startTile(event, 'size');
        return;
      }
      startGap(event);
    }, true);
    holder.addEventListener('dblclick', (event) => {
      if (event.target !== holder) return;
      const line = gapAt(deps.lines(), deps.within({ x: event.clientX, y: event.clientY }), REACH);
      if (line) deps.even(line);
    });
    holder.addEventListener('mousemove', (event) => {
      if (drag || event.target !== holder) { holder.classList.remove('on-gap-x', 'on-gap-y'); return; }
      const line = gapAt(deps.lines(), deps.within({ x: event.clientX, y: event.clientY }), REACH);
      holder.classList.toggle('on-gap-x', Boolean(line) && line.axis === 'x');
      holder.classList.toggle('on-gap-y', Boolean(line) && line.axis === 'y');
    });
    doc.addEventListener('click', (event) => { if (clickOff) { event.preventDefault(); event.stopPropagation(); clickOff = false; } }, true);
    doc.addEventListener('contextmenu', (event) => { if (menuOff) { event.preventDefault(); menuOff = false; } }, true);

    return { busy: () => Boolean(drag) };
  }

  root.FlaudeTileDrag = { create };
})(self);
