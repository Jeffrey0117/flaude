/** What the project picker lists for what has been typed. Runs in the page and in tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeProjects = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const looksLikePath = (text) => /^(~|\.{1,2}[\\/]|[a-zA-Z]:[\\/]|[\\/])/.test(String(text).trim());
  const HOME_NAME = '家目錄，不在任何專案裡';
  const baseName = (dir) => String(dir).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || String(dir);

  /**
   * @param {Array<{cwd:string, name:string, at:number, count:number}>} projects most recent first
   * @returns the projects whose name or folder holds what was typed; a typed path is offered as itself
   */
  function rowsFor(projects, typed) {
    // Explorer's "copy as path" wraps the folder in quotes.
    const text = String(typed).trim().replace(/^"(.*)"$/, '$1').trim();
    if (looksLikePath(text)) return [{ kind: 'path', cwd: text, name: baseName(text) }];
    const needle = text.toLowerCase();
    // The home folder is no project: its row says so, and those words find it.
    return projects.map((project) => (project.home ? { ...project, name: HOME_NAME } : project))
      .filter((project) => !needle || project.name.toLowerCase().includes(needle) || project.cwd.toLowerCase().includes(needle));
  }

  /** Where the row for `cwd` is now, so a list that arrives late does not move the choice to another project. */
  function keepAt(rows, cwd, at) {
    const found = rows.findIndex((row) => row.cwd === cwd);
    return found !== -1 ? found : Math.min(at, Math.max(0, rows.length - 1));
  }

  /**
   * Alt+G in a chat that was opened to talk a piece of work over: the work it came from is offered first.
   * @param {{id:string, name:string, cwd:string}|null} back that work conversation, if it is still there
   */
  function carryRows(projects, typed, back) {
    const rows = rowsFor(projects, typed);
    return back && !String(typed).trim() ? [{ kind: 'back', id: back.id, name: back.name, cwd: back.cwd }].concat(rows) : rows;
  }

  return { rowsFor, carryRows, looksLikePath, baseName, keepAt };
});
