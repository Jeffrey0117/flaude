/**
 * Runs jobs one at a time. A job that is still waiting is replaced when a newer job with the
 * same key arrives (the question it was for is no longer the current one); a running job is left to finish.
 */
function createSerialQueue() {
  let waiting = [];
  let running = false;

  function next() {
    if (running || waiting.length === 0) return;
    const [job, ...rest] = waiting;
    waiting = rest;
    running = true;
    Promise.resolve()
      .then(() => job.run())
      .catch(() => { /* each job reports its own failure */ })
      .then(() => { running = false; next(); });
  }

  /** @param {string} key  @param {() => Promise<void>} run  @returns {boolean} whether an older waiting job was dropped */
  function push(key, run) {
    const kept = waiting.filter((job) => job.key !== key);
    const dropped = kept.length !== waiting.length;
    waiting = kept.concat({ key, run });
    next();
    return dropped;
  }

  return { push, size: () => waiting.length + (running ? 1 : 0), isRunning: () => running };
}

module.exports = { createSerialQueue };
