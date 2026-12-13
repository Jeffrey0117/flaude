/**
 * `flaude .` (or `flaude <folder>`): the way into Flaude from a terminal that is standing in a project.
 * A work tile is opened on that folder in the Flaude that is running (one is started in the background
 * if none is) and the page is brought up. What it does to the machine is handed in, so it can be tested.
 */

/** @returns {[string, string[]]} the program and arguments that open an address in the person's browser */
function browserCommand(platform, url) {
  if (platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', url]];
  return [platform === 'darwin' ? 'open' : 'xdg-open', [url]];
}

/**
 * @param {object} deps
 * @param {string} deps.dir the folder to work in  @param {string} deps.url where Flaude answers
 * @param {()=>Promise<boolean>} deps.alive  @param {()=>void} deps.start  @param {(path:string, body:object)=>Promise<object>} deps.post
 * @param {(url:string)=>void} deps.show  @param {(ms:number)=>Promise<void>} deps.sleep
 * @param {boolean} [deps.quiet] leave the browser alone
 * @returns {Promise<{id:string, url:string, started:boolean}>}
 */
async function openHere({ dir, url, alive, start, post, show, sleep, quiet = false, waitMs = 10000, stepMs = 250 }) {
  const wasUp = await alive();
  if (!wasUp) {
    start();
    let up = false;
    for (let waited = 0; !up && waited < waitMs; waited += stepMs) {
      await sleep(stepMs);
      up = await alive();
    }
    if (!up) throw new Error(`flaude did not come up at ${url}`);
  }
  const made = await post('/api/new', { cwd: dir });
  if (!quiet) show(url);
  return { id: made.id, url, started: !wasUp };
}

module.exports = { openHere, browserCommand };
