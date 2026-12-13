/**
 * How much of the subscription's limits is used, as Claude Code reports it with a turn
 * (a rate_limit_event row). Only the windows a person knows by name are kept.
 */
const WINDOWS = ['five_hour', 'seven_day'];

/**
 * @param {object} info the row's rate_limit_info
 * @returns {null|{status:string, windows:Array<{name:string, used:number, resetsAt:number}>}} used is a percentage, resetsAt in milliseconds
 */
function readLimits(info) {
  const windows = info && typeof info === 'object' && info.unifiedWindows && typeof info.unifiedWindows === 'object' ? info.unifiedWindows : null;
  if (!windows) return null;
  const kept = WINDOWS.filter((name) => windows[name] && Number.isFinite(windows[name].utilization)).map((name) => ({
    name, used: Math.round(windows[name].utilization * 100), resetsAt: (Number(windows[name].resetsAt) || 0) * 1000 }));
  return kept.length ? { status: typeof info.status === 'string' ? info.status : '', windows: kept } : null;
}

module.exports = { readLimits };
