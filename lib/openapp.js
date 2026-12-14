/**
 * `flaude open`: Flaude in its own app window. An installed Flaude (installed from the address bar of Chrome or
 * Edge, lib/appmanifest.js) is opened as itself; without one, Chrome or Edge opens the page as an app window
 * (`--app=`), which has no address bar and leaves the keys to the page as the installed one does.
 * What the machine has is handed in, so it can be tested.
 */
const path = require('path');

// The name the browser gives the installed app's shortcut (the manifest's name).
const NAME = 'Flaude';

const winBrowsers = (env) => [
  [env.ProgramFiles, 'Google\\Chrome\\Application\\chrome.exe'],
  [env['ProgramFiles(x86)'], 'Google\\Chrome\\Application\\chrome.exe'],
  [env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe'],
  [env.ProgramFiles, 'Microsoft\\Edge\\Application\\msedge.exe'],
  [env['ProgramFiles(x86)'], 'Microsoft\\Edge\\Application\\msedge.exe'],
].filter(([dir]) => dir).map(([dir, file]) => path.win32.join(dir, file));

const MAC_BROWSERS = [['/Applications/Google Chrome.app', 'Google Chrome'], ['/Applications/Microsoft Edge.app', 'Microsoft Edge']];
const LINUX_BROWSERS = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];

/** The installed app's Start menu shortcut: the browser files it in a folder of its own ("Chrome Apps", localised) or at the top. */
function startMenuShortcut(env, exists, readdir) {
  if (!env.APPDATA) return null;
  const programs = path.win32.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  let folders = [];
  try { folders = readdir(programs); } catch { return null; }
  return ['', ...folders].map((folder) => path.win32.join(programs, folder, `${NAME}.lnk`)).find((file) => exists(file)) || null;
}

/**
 * @param {{platform:string, env:object, url:string, exists:(file:string)=>boolean, readdir:(dir:string)=>string[]}} machine
 * @returns {{program:string, args:string[], installed:boolean}|null} null: no browser here makes app windows
 */
function appCommand({ platform, env, url, exists, readdir }) {
  const app = `--app=${url}`;
  if (platform === 'win32') {
    const shortcut = startMenuShortcut(env, exists, readdir);
    if (shortcut) return { program: 'rundll32', args: ['url.dll,FileProtocolHandler', shortcut], installed: true };
    const browser = winBrowsers(env).find((file) => exists(file));
    return browser ? { program: browser, args: [app], installed: false } : null;
  }
  if (platform === 'darwin') {
    const installed = env.HOME ? path.posix.join(env.HOME, 'Applications', 'Chrome Apps.localized', `${NAME}.app`) : '';
    if (installed && exists(installed)) return { program: 'open', args: [installed], installed: true };
    const browser = MAC_BROWSERS.find(([bundle]) => exists(bundle));
    return browser ? { program: 'open', args: ['-na', browser[1], '--args', app], installed: false } : null;
  }
  const dirs = String(env.PATH || '').split(':').filter((dir) => dir.startsWith('/'));
  const browser = LINUX_BROWSERS.flatMap((name) => dirs.map((dir) => path.posix.join(dir, name))).find((file) => exists(file));
  return browser ? { program: browser, args: [app], installed: false } : null;
}

/**
 * The browser program itself, for driving it headless (the Look tool, lib/headless.js): Chrome first, then Edge.
 * @param {{platform:string, env:object, exists:(file:string)=>boolean}} machine
 * @returns {string|null}
 */
function browserProgram({ platform, env, exists }) {
  if (platform === 'win32') return winBrowsers(env).find((file) => exists(file)) || null;
  if (platform === 'darwin') {
    const found = MAC_BROWSERS.find(([bundle]) => exists(bundle));
    return found ? path.posix.join(found[0], 'Contents', 'MacOS', found[1]) : null;
  }
  const dirs = String(env.PATH || '').split(':').filter((dir) => dir.startsWith('/'));
  return LINUX_BROWSERS.flatMap((name) => dirs.map((dir) => path.posix.join(dir, name))).find((file) => exists(file)) || null;
}

module.exports = { appCommand, browserProgram };
