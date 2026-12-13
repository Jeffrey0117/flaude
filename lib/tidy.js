/**
 * The workspace file as it is taken in at start: anything that does not hold together is left out.
 */
const { isUuid } = require('./claude');
const { CONV_ID } = require('./store');
const Spaces = require('../public/spaces.js');

const { allTiles } = Spaces;
const KEEP_CLOSED = 60;
const EMPTY = { space: 1, spaces: {}, modes: {}, workDir: '', convs: {}, outside: {} };

/** Which sessions in a terminal have an answer not yet read: session id → when its turn ended. */
function tidyOutside(saved) {
  const kept = saved && typeof saved === 'object' ? saved : {};
  return Object.fromEntries(Object.entries(kept).filter(([id, at]) => isUuid(id) && Number.isFinite(at) && at > 0));
}

/** The workspace as saved, with anything that does not hold together left out. */
function tidy(saved, homeDir) {
  const all = saved && saved.convs && typeof saved.convs === 'object' ? saved.convs : {};
  // An id names a file: one that is not Flaude's own shape is not followed.
  const convs = Object.fromEntries(Object.entries(all).filter(([id, meta]) => CONV_ID.test(id) && meta && typeof meta === 'object'));
  const { space, spaces } = Spaces.tidy(saved, (id) => Boolean(convs[id]));
  const tiles = allTiles(spaces);
  // Closed conversations are kept for the list, the most recent ones.
  const closed = Object.keys(convs).filter((id) => !tiles.includes(id)).sort((a, b) => (convs[b].at || 0) - (convs[a].at || 0));
  const kept = tiles.concat(closed.slice(0, KEEP_CLOSED));
  return {
    space,
    spaces,
    modes: Spaces.tidyModes(saved && saved.modes),
    workDir: saved && typeof saved.workDir === 'string' && saved.workDir ? saved.workDir : homeDir,
    convs: Object.fromEntries(kept.map((id) => [id, { name: '', title: '', slot: 0, at: 0, unreadAt: 0, sessionIds: [], summary: {}, ...convs[id] }])),
    outside: tidyOutside(saved && saved.outside),
    dropped: closed.slice(KEEP_CLOSED),
  };
}

module.exports = { tidy, EMPTY, KEEP_CLOSED };
