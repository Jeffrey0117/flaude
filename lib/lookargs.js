/**
 * What a Look call may ask for. Only a page served on this machine's loopback (localhost, 127.0.0.1, [::1]),
 * over http or https, on any port but Flaude's own: the tool is for the project being worked on, not for the
 * web and not for Flaude's own routes. Sizes, lists and waits are held to their caps.
 */
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const MAX_URL = 2000;
const LIMITS = { width: [200, 2000], height: [300, 4000], viewports: 4, measure: 20, selector: 200, waitMs: 10000 };
const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 900;

const clamp = (n, [lo, hi]) => Math.min(hi, Math.max(lo, Math.round(n)));
const defaultPort = (protocol) => (protocol === 'https:' ? 443 : 80);

/** Whether an address is a page of this machine's loopback, by its host alone. */
const isLoopback = (url) => LOOPBACK.includes(url.hostname);
/** The port an address goes to, written or not. */
const portOf = (url) => Number(url.port) || defaultPort(url.protocol);

/**
 * @param {string} raw the address as Claude gave it (a bare `localhost:3000/x` is read as http)
 * @param {number} ownPort Flaude's own port, which is refused
 * @returns {{ok:true, url:string}|{ok:false, error:string}}
 */
function checkUrl(raw, ownPort) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (text.length > MAX_URL) return { ok: false, error: `The address is too long (over ${MAX_URL} characters).` };
  const withScheme = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(text) ? `http://${text}` : text;
  let url;
  try { url = new URL(withScheme); } catch { return { ok: false, error: `"${text.slice(0, 200)}" is not an address. Give the page's full address, such as http://localhost:5173/.` }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: `Look opens http or https pages only, not ${url.protocol} addresses.` };
  if (!isLoopback(url)) return { ok: false, error: `Look opens only pages served on this machine (localhost, 127.0.0.1 or [::1]); ${url.host} is not one. For a document of your own, use Html.` };
  if (portOf(url) === Number(ownPort)) return { ok: false, error: `Port ${ownPort} is Flaude itself, which Look does not open.` };
  return { ok: true, url: url.href };
}

const numbers = (v) => (Array.isArray(v) ? v.filter((n) => typeof n === 'number' && Number.isFinite(n)) : []);
const strings = (v, max) => (Array.isArray(v) ? v.filter((s) => typeof s === 'string' && s.trim() && s.length <= max) : []);

/** wait_for: a selector to wait for, or a number of milliseconds; null for the load alone. */
function waitOf(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return { ms: clamp(v, [0, LIMITS.waitMs]) };
  if (typeof v === 'string' && v.trim()) return { selector: v.trim().slice(0, LIMITS.selector) };
  return null;
}

/**
 * @param {object} args the call's arguments
 * @param {number} ownPort
 * @returns {{ok:true, value:object}|{ok:false, error:string}}
 */
function checkLook(args, ownPort) {
  const a = args && typeof args === 'object' ? args : {};
  if (typeof a.url !== 'string' || !a.url.trim()) return { ok: false, error: 'Look needs `url`: the address of a page served on this machine, such as http://localhost:5173/.' };
  const checked = checkUrl(a.url, ownPort);
  if (!checked.ok) return checked;
  const widths = numbers(a.viewports).map((n) => clamp(n, LIMITS.width)).filter((n, i, all) => all.indexOf(n) === i).slice(0, LIMITS.viewports);
  return {
    ok: true,
    value: {
      url: checked.url,
      viewports: widths.length ? widths : [DEFAULT_WIDTH],
      height: typeof a.height === 'number' && Number.isFinite(a.height) ? clamp(a.height, LIMITS.height) : DEFAULT_HEIGHT,
      measure: strings(a.measure, LIMITS.selector).slice(0, LIMITS.measure),
      waitFor: waitOf(a.wait_for),
      steps: [],
    },
  };
}

module.exports = { checkUrl, checkLook, isLoopback, portOf, LIMITS };
