/**
 * Which typefaces Flaude can be set in, and how a choice becomes a font stack. Two faces come with
 * Flaude (public/vendor/fonts), so the page looks the same on any machine; the others are offered only
 * where they are installed. Chinese comes from the best face the machine has. Runs in the page and in tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeFonts = api;
})(typeof self !== 'undefined' ? self : this, function () {
  /** `own`: the face has Chinese letters of its own, drawn to go with its Latin. */
  const FACES = [
    { id: 'jetbrains', name: 'JetBrains Mono', family: '"Flaude JetBrains Mono"', vendored: true },
    { id: 'plex', name: 'IBM Plex Mono', family: '"Flaude Plex Mono"', vendored: true },
    { id: 'sarasa', name: 'Sarasa Mono TC 更紗黑體', family: '"Sarasa Mono TC"', own: true },
    { id: 'wenkai', name: 'LXGW WenKai Mono TC 霞鶩文楷', family: '"LXGW WenKai Mono TC"', own: true },
    { id: 'maple', name: 'Maple Mono', family: '"Maple Mono NF CN", "Maple Mono CN", "Maple Mono"', own: true },
    { id: 'cascadia', name: 'Cascadia Code', family: '"Cascadia Code"' },
    { id: 'consolas', name: 'Consolas', family: 'Consolas' },
    { id: 'sfmono', name: 'SF Mono', family: '"SF Mono"' },
  ];
  // Chinese, best first: a monospaced hei, then the system's hei with real weights, then whatever hei there is.
  const CJK = ['"Sarasa Mono TC"', '"Noto Sans TC"', '"Noto Sans CJK TC"', '"PingFang TC"', '"Microsoft JhengHei UI"', '"Microsoft JhengHei"'];
  const DEFAULT = { face: 'jetbrains', size: 15 };
  const BASE = 14;
  const MIN = 11;
  const MAX = 20;
  const STEP = 0.5;

  const faceOf = (id) => FACES.find((face) => face.id === id) || FACES.find((face) => face.id === DEFAULT.face);

  /** The font-family for a face: itself, the Chinese chain, any monospace. */
  function stackOf(id) {
    const face = faceOf(id);
    return [face.family].concat(CJK.filter((family) => !face.family.includes(family)), 'monospace').join(', ');
  }

  /** @param {string} saved what was remembered  @param {string[]} has ids of the faces this machine can show */
  function readChoice(saved, has) {
    let kept = null;
    try { kept = JSON.parse(saved || 'null'); } catch { return DEFAULT; }
    if (!kept || typeof kept !== 'object' || Array.isArray(kept)) return DEFAULT;
    const size = Number.isFinite(kept.size) && kept.size >= MIN && kept.size <= MAX ? kept.size : DEFAULT.size;
    return { face: has.includes(kept.face) ? kept.face : DEFAULT.face, size };
  }

  function stepFace(has, id, dir) {
    const from = has.indexOf(id);
    return from === -1 ? has[0] : has[(from + dir + has.length) % has.length];
  }

  const stepSize = (size, dir) => Math.min(MAX, Math.max(MIN, size + dir * STEP));
  /** How much every size on the page is multiplied by. */
  const zoomOf = (size) => size / BASE;

  return { FACES, CJK, DEFAULT, faceOf, stackOf, readChoice, stepFace, stepSize, zoomOf };
});
