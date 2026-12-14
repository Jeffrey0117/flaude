/**
 * The steps of a Look, before the page is read: click an element, fill a field, press a key, wait for an element.
 * They are done as a person would, with the mouse and keys of the DevTools protocol (Input.*), so the page's
 * own handlers run as they would for a person. Each is said in a line; the first that cannot be done stops the
 * rest, and the page is read as it is then.
 */
const STEP_WAIT_MS = 5000;
const WAIT_FOR_MS = 10000;
const AFTER_MS = 300;
const NAV_MS = 15000;
const POLL_MS = 100;
const WORLD = 'flaude-look-steps';

// The named keys a step may press, with what the protocol needs for each; any single character is typed as itself.
const KEYS = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Tab: { code: 'Tab', keyCode: 9 },
  Escape: { code: 'Escape', keyCode: 27 },
  Backspace: { code: 'Backspace', keyCode: 8 },
  Delete: { code: 'Delete', keyCode: 46 },
  Space: { code: 'Space', keyCode: 32, text: ' ', key: ' ' },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  PageDown: { code: 'PageDown', keyCode: 34 },
};

const isKey = (key) => typeof key === 'string' && (Object.prototype.hasOwnProperty.call(KEYS, key) || [...key].length === 1);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createSteps(page) {
  let contextId = 0;

  async function world() {
    if (contextId) return contextId;
    const { frameTree } = await page.send('Page.getFrameTree');
    contextId = (await page.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: WORLD })).executionContextId;
    return contextId;
  }

  async function evaluate(expression) {
    const out = await page.send('Runtime.evaluate', { expression, returnByValue: true, contextId: await world() });
    return out.exceptionDetails ? null : out.result.value;
  }

  /** The element's middle on the screen once it is scrolled into view; waits for it to be there and shown. */
  async function find(selector, ms) {
    const expr = `(function () { var el = document.querySelector(${JSON.stringify(selector)}); if (!el) return { missing: true };
      el.scrollIntoView({ block: 'center', inline: 'center' }); var r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown: r.width > 0 && r.height > 0 }; })()`;
    const end = Date.now() + ms;
    let last = null;
    while (Date.now() <= end) {
      last = await evaluate(expr).catch(() => null);
      if (last && last.shown) return last;
      await wait(POLL_MS);
    }
    return last && !last.missing ? { hidden: true } : { missing: true };
  }

  /** After a click or a key: a moment for the page, and its load when it began to go somewhere else. */
  async function afterInput(went) {
    await wait(AFTER_MS);
    if (!went.started) return '';
    contextId = 0;
    const loaded = await Promise.race([went.loaded.then(() => true), wait(NAV_MS).then(() => false)]);
    await wait(AFTER_MS);
    return loaded ? ' (the page went on to another document)' : ' (a new document began loading and did not finish)';
  }

  function watchNavigation() {
    const went = { started: false };
    const off = page.on((e) => { if (e.method === 'Page.frameStartedLoading') went.started = true; });
    went.loaded = page.once('Page.loadEventFired');
    return { went, off };
  }

  async function click(selector) {
    const at = await find(selector, STEP_WAIT_MS);
    if (!at.x && at.x !== 0) return { ok: false, line: at.hidden ? `click ${selector}: it is there but not shown (zero size or hidden)` : `click ${selector}: nothing matches it` };
    const { went, off } = watchNavigation();
    const base = { x: at.x, y: at.y, button: 'left', clickCount: 1 };
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
    await page.send('Input.dispatchMouseEvent', { ...base, type: 'mousePressed' });
    await page.send('Input.dispatchMouseEvent', { ...base, type: 'mouseReleased' });
    const after = await afterInput(went);
    off();
    return { ok: true, line: `clicked ${selector} at ${Math.round(at.x)},${Math.round(at.y)}${after}` };
  }

  async function fill(selector, text) {
    const at = await find(selector, STEP_WAIT_MS);
    if (!at.x && at.x !== 0) return { ok: false, line: `fill ${selector}: ${at.hidden ? 'it is there but not shown' : 'nothing matches it'}` };
    const focused = await evaluate(`(function () { var el = document.querySelector(${JSON.stringify(selector)}); el.focus();
      if (el.select) el.select(); else if (el.isContentEditable) document.execCommand('selectAll'); return document.activeElement === el; })()`);
    if (!focused) return { ok: false, line: `fill ${selector}: it does not take the keyboard (not a field)` };
    await page.send('Input.insertText', { text });
    return { ok: true, line: `filled ${selector} with ${JSON.stringify(text.length > 60 ? `${text.slice(0, 60)}…` : text)}` };
  }

  async function press(name) {
    const known = KEYS[name];
    const key = known ? known.key || name : name;
    const fields = known ? { key, code: known.code, windowsVirtualKeyCode: known.keyCode, nativeVirtualKeyCode: known.keyCode } : { key, text: name };
    const { went, off } = watchNavigation();
    await page.send('Input.dispatchKeyEvent', { type: known && !known.text ? 'rawKeyDown' : 'keyDown', ...fields, ...(known && known.text ? { text: known.text } : {}) });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...fields });
    const after = await afterInput(went);
    off();
    return { ok: true, line: `pressed ${name}${after}` };
  }

  async function waitFor(selector) {
    const at = await find(selector, WAIT_FOR_MS);
    return at.x || at.x === 0 ? { ok: true, line: `${selector} is there` } : { ok: false, line: `wait_for ${selector}: it did not appear within ${WAIT_FOR_MS / 1000} s` };
  }

  /** @returns {Promise<{ok:boolean, line:string}>} */
  function run(step) {
    if (step.click) return click(step.click);
    if (step.fill) return fill(step.fill, step.text);
    if (step.press) return press(step.press);
    return waitFor(step.wait_for);
  }

  return { run };
}

/**
 * @param {object} page  @param {Array<object>} steps as lib/lookargs.js checked them
 * @returns {Promise<string[]>} a line for each step done, and for the one that stopped them
 */
async function runSteps(page, steps) {
  const doer = createSteps(page);
  let lines = [];
  for (const [n, step] of steps.entries()) {
    const done = await doer.run(step).catch((err) => ({ ok: false, line: `${Object.keys(step)[0]}: ${err.message}` }));
    lines = lines.concat(`Step ${n + 1}: ${done.line}${done.ok ? '' : `. The steps stopped here; the page was read as it was.`}`);
    if (!done.ok) break;
  }
  return lines;
}

module.exports = { runSteps, KEYS, isKey };
