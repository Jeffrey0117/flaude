/**
 * Palettes, named after Omarchy's themes. The colours themselves are in themes.css; this is which
 * ones exist, which one to start with, and the colour of a tile.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudePalette = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const PALETTES = [
    { name: 'tokyo-night', dark: true },
    { name: 'catppuccin', dark: true },
    { name: 'gruvbox', dark: true },
    { name: 'everforest', dark: true },
    { name: 'nord', dark: true },
    { name: 'rose-pine', dark: true },
    { name: 'kanagawa', dark: true },
    { name: 'matte-black', dark: true },
    { name: 'catppuccin-latte', dark: false },
    { name: 'rose-pine-dawn', dark: false },
    { name: 'flexoki-light', dark: false },
    { name: 'everforest-light', dark: false },
  ];
  const names = PALETTES.map((p) => p.name);

  /** @param {string} saved the remembered choice, or ''  @param {boolean} prefersDark what the OS says */
  function pick(saved, prefersDark) {
    if (names.includes(saved)) return saved;
    return prefersDark ? 'tokyo-night' : 'catppuccin-latte';
  }

  function next(current, back) {
    const at = Math.max(0, names.indexOf(current));
    return names[(at + (back ? -1 : 1) + names.length) % names.length];
  }

  const isDark = (name) => (PALETTES.find((p) => p.name === name) || PALETTES[0]).dark;

  /** Slots step round the colour wheel by the golden angle, which keeps any run of them well apart. */
  function hueOf(slot) {
    return ((Number(slot) || 0) * 137.508 + 200) % 360;
  }

  return { PALETTES, pick, next, isDark, hueOf };
});
