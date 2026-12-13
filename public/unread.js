/**
 * Which answers have not been read, for sessions Flaude only watches (they run in a terminal).
 * Whether an answer was looked at cannot be told from outside, so nothing here guesses: a turn that
 * ends leaves its session unread, and it is read only by being marked so, or by the session being
 * at work again (the next thing was said to it where it runs). One thing is not a guess: a turn
 * that ends while its session is the one looked at was seen to end, and is read. Looking at it any
 * later reads nothing. The rules are the U panel's (omarchy-setup, Unread.js).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeUnread = api;
})(typeof self !== 'undefined' ? self : this, function () {
  /**
   * One look over the sessions that are alive.
   * @param {Object<string, number>} working id → when it was first seen at work
   * @param {Object<string, number>} unread id → when its turn ended
   * @param {Array<{id:string, busy:boolean}>} sessions
   * @param {number} now  @param {null|((one:object)=>boolean)} lookedAt whether a session is the one looked at now
   * @returns {{working:object, unread:object, came:Array<{id:string, worked:number, watched:boolean}>}}
   */
  function step(working, unread, sessions, now, lookedAt) {
    return sessions.filter((one) => one && one.id).reduce((acc, one) => {
      const since = working[one.id];
      if (one.busy) {
        const { [one.id]: answered, ...rest } = acc.unread;
        return { ...acc, working: { ...acc.working, [one.id]: since === undefined ? now : since }, unread: rest };
      }
      if (since === undefined) return acc;
      const watched = Boolean(lookedAt) && Boolean(lookedAt(one));
      const { [one.id]: before, ...rest } = acc.unread;
      return { ...acc, unread: watched ? rest : { ...rest, [one.id]: now },
        came: acc.came.concat({ id: one.id, worked: now - since, watched }) };
    }, { working: {}, unread: { ...unread }, came: [] });
  }

  /** What is unread, of the sessions still there. */
  function prune(unread, ids) {
    return Object.fromEntries(Object.entries(unread).filter(([id]) => ids.includes(id)));
  }

  function without(unread, id) {
    const { [id]: gone, ...rest } = unread;
    return rest;
  }

  return { step, prune, without };
});
