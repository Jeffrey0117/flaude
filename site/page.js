/**
 * The site's one page, as a function of its text: every word a visitor reads comes from site/text/<lang>.json,
 * and the page is whole without JavaScript. The figures are drawn in ASCII, the same in every language.
 */
const Mark = require('../public/mark.js');

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FIGURES = {
  tiles: [
    '┌─ webshop ───────┐ ┌─ chat ──────────┐',
    '│ > fix deploy    │ │ > SSE or WS?    │',
    '│ * ...           │ │ o use SSE       │',
    '└─────────────────┘ ├─ reports ───────┤',
    '                    │ > slow query    │',
    '                    │ * ...           │',
    '                    └─────────────────┘',
  ],
  bars: [
    'chat      █ 7k',
    'terminal  ████████████ 80k+',
  ],
  handoff: [
    '┌─ chat ───────┐  Alt+G   ┌─ webshop ─────┐',
    '│ 12 turns     │ ───────▶ │ > handoff     │',
    '│ 30k          │ 400 ch.  │ * working     │',
    '└──────────────┘          └───────────────┘',
  ],
  relay: [
    'baggage  310k ──┐',
    '                └──▶  90k',
    Mark.rule('relayed', 31),
  ],
  three: [
    '┌─ Claude ──────┐┌─ codex ─┐┌─ agy ───┐',
    '│ * ...         ││ o ...   ││ o ...   │',
    '└───────────────┘└─────────┘└─────────┘',
  ],
};

const MODES = [
  '┌─ chat ─────────────────┐            ┌─ work ──────────────────┐',
  '│ no rules, no tools     │   Alt+G    │ your rules, hooks, MCP  │',
  '│ reads files, searches  │ ─────────▶ │ edits files, runs cmds  │',
  '│ ~7k a sentence         │  ~400 ch.  │ 80k+ a sentence         │',
  '└────────────────────────┘            └─────────────────────────┘',
];

const figure = (name, palettes) => (name === 'palettes'
  ? `<div class="swatches">${palettes.map((p) => `<button type="button" class="swatch" data-palette="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}</div>`
  : `<pre class="fig" aria-hidden="true">${escapeHtml(FIGURES[name].join('\n'))}</pre>`);

const framed = (id, cap, body) => `<section class="frame" id="${id}"><h2 class="cap">${escapeHtml(cap)}</h2>${body}</section>`;

/**
 * @param {object} t the page's text in one language (site/text/*.json)
 * @param {{base:string, otherHref:string, repo:string, command:string, palettes:string[], demoLang:string}} opts
 *   base: the way from this page to the site's root ('' or '../')
 * @returns {string} the whole document
 */
function render(t, { base, otherHref, repo, command, palettes, demoLang }) {
  const e = escapeHtml;
  const demoSrc = `${base}demo/index.html${demoLang === 'en' ? '?lang=en' : ''}`;
  const install = `<div class="cmd"><span class="prompt">$</span><code>${e(command)}</code><button type="button" class="copy" data-copy="${e(command)}" data-done="${e(t.hero.copied)}">${e(t.hero.copy)}</button></div>`;
  const nav = ['why', 'modes', 'install', 'keys', 'faq'].map((id) => `<a href="#${id}">${e(t.nav[id])}</a>`).join('');
  const why = t.why.items.map((item, i) => `<li><div class="rt"><span class="n">${i + 1}</span><b>${e(item.t)}</b> ${e(item.b)}</div>`
    + `${figure(item.fig, palettes)}<p class="note">${e(t.why.figNotes[item.fig])}</p></li>`).join('');
  const keys = t.keys.rows.map(([key, does]) => `<dt>${e(key)}</dt><dd>${e(does)}</dd>`).join('');
  const faq = t.faq.items.map(([q, a]) => `<dt>${e(q)}</dt><dd>${e(a)}</dd>`).join('');
  const steps = t.install.steps.map((step, i) => `<li>${e(step)}${i === 0 ? install : ''}</li>`).join('');
  return `<!DOCTYPE html>
<html lang="${e(t.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${e(t.title)}</title>
<meta name="description" content="${e(t.description)}">
<meta property="og:title" content="${e(t.title)}">
<meta property="og:description" content="${e(t.description)}">
<meta property="og:image" content="${base}assets/hero-dark.png">
<link rel="stylesheet" href="${base}demo/fonts.css">
<link rel="stylesheet" href="${base}demo/themes.css">
<link rel="stylesheet" href="${base}site.css">
<noscript><link rel="stylesheet" href="${base}noscript.css"></noscript>
</head>
<body>
<header id="top">
  <a class="brand" href="#top">Flaude</a>
  <nav>${nav}<a href="${e(repo)}">GitHub</a></nav>
  <span class="right"><a href="${e(otherHref)}">${e(t.nav.other)}</a><button type="button" id="palette" title="${e(t.nav.palette)}">${e(t.nav.palette)}</button></span>
</header>
<main>
<section class="hero">
  ${Mark.html()}
  <p class="kicker">${e(t.hero.kicker)}</p>
  <h1>${e(t.hero.h1)}</h1>
  <p class="sub">${e(t.hero.sub)}</p>
  ${install}
  <p class="then">${e(t.hero.then)} · <a href="${e(repo)}">${e(t.hero.star)}</a></p>
</section>
<section class="frame live" id="demo">
  <h2 class="cap">${e(t.demo.cap)}</h2>
  <iframe src="${demoSrc}" title="Flaude" loading="lazy"></iframe>
  <img class="shot" src="${base}assets/hero-dark.png" alt="${e(t.demo.alt)}" loading="lazy">
  <span class="cap foot"><a href="${demoSrc}">${e(t.demo.full)}</a></span>
</section>
<p class="hint wide">${e(t.demo.hint)}</p>
<p class="hint narrow">${e(t.demo.small)}</p>
<section class="lead">${t.hero.lead.map((line) => `<p>${e(line)}</p>`).join('')}<p class="note">${e(t.hero.note)}</p></section>
${framed('why', t.why.h2, `<ol class="why">${why}</ol>`)}
${framed('modes', t.modes.h2, `<p>${e(t.modes.lead)}</p><pre class="fig big" aria-hidden="true">${e(MODES.join('\n'))}</pre><ul class="legend">${t.modes.legend.map((line) => `<li>${e(line)}</li>`).join('')}</ul>`)}
${framed('beginner', t.beginner.h2, `<p>${e(t.beginner.body)}</p><ul class="todo">${t.beginner.steps.map((step) => `<li><span class="tick">[ ]</span>${e(step)}</li>`).join('')}</ul>`)}
${framed('install', t.install.h2, `<p>${e(t.install.need)}</p><ol class="steps">${steps}</ol><p class="note">${e(t.install.more)}</p>`)}
${framed('keys', t.keys.h2, `<p>${e(t.keys.lead)}</p><dl class="keys">${keys}</dl>`)}
${framed('faq', t.faq.h2, `<dl class="faq">${faq}</dl>`)}
</main>
<footer>
  <p><a class="cta" href="#install">${e(t.foot.cta)}</a> · <a href="${e(repo)}">${e(t.foot.github)}</a> · ${e(t.foot.license)}</p>
  <p class="note">${e(t.foot.disclaimer)}</p>
  <p class="note">${e(t.foot.fonts)}</p>
</footer>
<script src="${base}demo/palette.js"></script>
<script src="${base}site.js"></script>
</body>
</html>
`;
}

module.exports = { render, escapeHtml, FIGURES, MODES };
