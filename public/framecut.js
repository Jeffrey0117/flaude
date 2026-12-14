/**
 * A header stands in a real gap of its frame line. The line (and the light that travels round it while the tile
 * works) is drawn in .cut, and .cut is masked where the header's pieces stand: nothing is laid over the line to
 * hide it, so whatever is behind the frame (glass, a wallpaper) shows behind the words as it does beside them.
 * The pieces' places are measured whenever a piece or the tile changes size.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeFrameCut = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // How far .cut reaches past the frame (style.css): room for the light's ripple when a turn ends.
  const OUTSET = 12;
  // The top band the gaps are cut in: the line and the light's ring, never the sides below them.
  const BAND = OUTSET + 4;

  /**
   * @param {{left:number, width:number}} wrap .cut's box  @param {{left:number, right:number}[]} pieces the header's pieces
   * @param {number} pad room left either side of a piece
   * @returns {number[][]} the gaps, [from, to] in .cut's pixels, sorted and merged
   */
  function rangesOf(wrap, pieces, pad) {
    const spans = pieces.map((one) => [Math.max(0, Math.round(one.left - wrap.left - pad)), Math.min(wrap.width, Math.round(one.right - wrap.left + pad))])
      .filter(([from, to]) => to > from).sort((a, b) => a[0] - b[0]);
    return spans.reduce((merged, span) => {
      const last = merged[merged.length - 1];
      return last && span[0] <= last[1] ? merged.slice(0, -1).concat([[last[0], Math.max(last[1], span[1])]]) : merged.concat([span]);
    }, []);
  }

  /** The mask for .cut: opaque except the gaps in the top band. */
  function cutMask(ranges, band) {
    if (!ranges.length) return 'none';
    const stops = ranges.reduce((all, [from, to], n) => all.concat(`#000 ${n ? ranges[n - 1][1] : 0}px ${from}px`, `transparent ${from}px ${to}px`), []);
    const end = ranges[ranges.length - 1][1];
    return `linear-gradient(to right, ${stops.join(', ')}, #000 ${end}px) top / 100% ${band}px no-repeat, linear-gradient(#000 0 0) bottom / 100% calc(100% - ${band}px) no-repeat`;
  }

  /** The pieces that show: the place at the left, and the figures at the right as one stretch. */
  function piecesOf(header) {
    const shown = [...header.children].filter((el) => el.textContent.trim() || el.querySelector('.gauge'));
    const boxes = shown.map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0);
    return boxes.map((box) => ({ left: box.left, right: box.right }));
  }

  /** Keeps a frame's gaps where its header's pieces are. @returns {() => void} redraw now */
  function attach(frame) {
    const header = frame.querySelector('.th');
    const cut = frame.querySelector('.cut');
    if (!header || !cut || typeof ResizeObserver !== 'function') return () => {};
    let queued = 0;
    let last = '';
    const draw = () => {
      queued = 0;
      const box = cut.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(header).fontSize) * 0.5;
      const mask = cutMask(rangesOf({ left: box.left, width: box.width }, piecesOf(header), pad), BAND);
      if (mask !== last) { last = mask; cut.style.mask = mask; cut.style.webkitMask = mask; }
    };
    const soon = () => { if (!queued) queued = requestAnimationFrame(draw); };
    const watch = new ResizeObserver(soon);
    watch.observe(frame);
    const observeAll = () => [...header.children].forEach((el) => watch.observe(el));
    observeAll();
    // A piece that appears (a status word, the gauge) is watched from then on.
    new MutationObserver(() => { observeAll(); soon(); }).observe(header, { childList: true, subtree: true, characterData: true });
    soon();
    return soon;
  }

  return { rangesOf, cutMask, attach, OUTSET, BAND };
});
