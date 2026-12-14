/**
 * What has already played stays played. A rise, a tick settling, a frame landing are each meant to be seen
 * once, at the moment they happen; but the browser starts every animation of an element over when the
 * element comes back from being out of the page's layout (a tile on a workspace brought to the front, a
 * folded run of tool lines opened). Without this a whole thread rose and ticked again on every change of
 * workspace. Here such movement is taken to its end at once; what goes round for as long as something is
 * at work (a sweep, a blink) is left running.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeStill = api;
})(typeof self !== 'undefined' ? self : this, function () {
  /** Still moving, and of a kind that ends by itself. */
  function oneTime(animation) {
    if (!animation || animation.playState !== 'running' || !animation.effect) return false;
    return Number.isFinite(animation.effect.getTiming().iterations);
  }

  /** Ends every one-time movement inside `el`. @returns {number} how many were ended */
  function settle(el) {
    if (!el || typeof el.getAnimations !== 'function') return 0;
    const moving = el.getAnimations({ subtree: true }).filter(oneTime);
    moving.forEach((animation) => animation.finish());
    return moving.length;
  }

  return { oneTime, settle };
});
