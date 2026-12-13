/**
 * The site's one page, as a function of its text: every word a visitor reads comes from site/text/<lang>.json,
 * and the page is whole without JavaScript. The figures are drawn in ASCII, the same in every language.
 *
 * The order is a manual's: the mark and one line, the live Flaude, what it is for, how to get it, then one
 * section a feature (a heading, a sentence, a way into the manual, one picture, three short columns).
 */
const Mark = require('../public/mark.js');

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FIGURES = {
  tiles: [
    ' 1 2 3                  16:00                2 new · 1 at work ',
    '┌─ webshop ───────────────────┐ ┌─ chat ─────────────────────┐',
    '│ > fix the deploy            │ │ > SSE or WebSocket?        │',
    '│ * working                   │ │ o use SSE                  │',
    '│                             │ ├─ reports ──────────────────┤',
    '│                             │ │ > why is this query slow?  │',
    '│                             │ │ * working                  │',
    '└─────────────────────────────┘ └────────────────────────────┘',
  ],
  modes: [
    '┌─ chat ─────────────────┐            ┌─ work ──────────────────┐',
    '│ no rules, no tools     │   Alt+G    │ your rules, hooks, MCP  │',
    '│ reads files, searches  │ ─────────▶ │ edits files, runs cmds  │',
    '│ ~7k a sentence         │  ~400 ch.  │ 80k+ a sentence         │',
    '└────────────────────────┘            └─────────────────────────┘',
  ],
  back: [
    '┌─ work: webshop ────────┐            ┌─ chat ──────────────────┐',
    '│ * editing checkout.js  │   Alt+G    │ > keep the old API?     │',
    '│   writes where it      │ ─────────▶ │ o no: one version only  │',
    '│   stands               │ ◀───────── │                         │',
    '│ > carry on: one API    │   Alt+G    │ ~7k a sentence          │',
    '└────────────────────────┘            └─────────────────────────┘',
  ],
  asks: [
    '┌─ webshop ───────────────────────────────────────────────────┐',
    '│ * Bash  npm run deploy                                      │',
    '│ ? allow this?                                               │',
    '│   1 yes     2 no     or type what to do instead             │',
    '├─────────────────────────────────────────────────────────────┤',
    '│ > /mo                          > look at @src/ch            │',
    '│   /model    choose a model       src/chat.js                │',
    '│   /compact  make it lighter      src/checkout/cart.js       │',
    '└─────────────────────────────────────────────────────────────┘',
  ],
};
const MODES = FIGURES.modes;

/** The feature sections in the order they are read: a screenshot or a figure each, and where in the manual it goes on. */
const FEATURES = [
  { id: 'inbox', shot: 'list.png', size: [1600, 1000], anchor: 'keys' },
  { id: 'day', shot: 'today.png', size: [1280, 800], anchor: 'day' },
  { id: 'tiles', fig: 'tiles', anchor: 'keys' },
  { id: 'modes', fig: 'modes', anchor: 'how', note: true },
  { id: 'back', fig: 'back', anchor: 'day' },
  { id: 'asks', fig: 'asks', anchor: 'keys' },
  { id: 'more', anchor: '' },
];
const COMMANDS = (command, repo) => [command, `${command} start`, `git clone ${repo}`];

/**
 * @param {object} t the page's text in one language (site/text/*.json)
 * @param {{base:string, otherHref:string, repo:string, command:string, themes:Array<{name:string, dark:boolean}>, demoLang:string}} opts
 *   base: the way from this page to the site's root ('' or '../')
 * @returns {string} the whole document
 */
function render(t, { base, otherHref, repo, command, themes, demoLang }) {
  const e = escapeHtml;
  const demoSrc = `${base}demo/index.html${demoLang === 'en' ? '?lang=en' : ''}`;
  const blob = `${repo}/blob/master/`;
  const manual = (anchor) => `${blob}${t.readme}${anchor ? `#${t.anchors[anchor]}` : ''}`;
  const cmd = (line) => `<div class="cmd"><span class="prompt">$</span><code>${e(line)}</code><button type="button" class="copy" data-copy="${e(line)}" data-done="${e(t.hero.copied)}">${e(t.hero.copy)}</button></div>`;
  const more = (href, words) => `<a class="more" href="${e(href)}">${e(words)}</a>`;
  const small = (rows, cls) => `<span class="mark ${cls}" role="img" aria-label="Flaude"><pre class="md">${rows.join('\n')}</pre><pre class="ms">${rows.join('\n')}</pre></span>`;
  const cols = (list) => `<div class="cols">${list.map(([title, body]) => `<div><h3>${e(title)}</h3><p>${e(body)}</p></div>`).join('')}</div>`;
  /** A section opens with the notched rule and its name, then the heading, one sentence, and the way on. */
  const section = (id, part, href, body, cls = '') => `<section id="${id}"${cls ? ` class="${cls}"` : ''}><div class="wrap">
  <div class="rule" aria-hidden="true"><span>┫ ${e(part.label)} ┣</span></div>
  <div class="head"><div><h2>${e(part.h2)}</h2>${part.sub ? `<p class="sub">${e(part.sub)}</p>` : ''}</div>${href ? more(href, part.link) : ''}</div>
  ${body}
</div></section>`;
  const fig = (name) => `<pre class="fig" aria-hidden="true">${e(FIGURES[name].join('\n'))}</pre>`;
  const shot = (file, [w, h], alt) => `<img class="screen" src="${base}assets/${file}" width="${w}" height="${h}" alt="${e(alt)}" loading="lazy">`;

  const nav = [['demo', '#demo'], ['features', '#inbox'], ['keys', '#keys'], ['manual', manual('')]]
    .map(([id, href]) => `<a href="${e(href)}">${e(t.nav[id])}</a>`).join('');
  const features = FEATURES.map((feature) => {
    const part = t.features[feature.id];
    const stage = feature.shot ? shot(feature.shot, feature.size, part.alt) : feature.fig ? fig(feature.fig) : '';
    const note = feature.note ? `<p class="note">${e(t.figNote)}</p>` : '';
    return section(feature.id, part, manual(feature.anchor), `${stage}${cols(part.cols)}${note}`);
  }).join('\n');
  const lines = COMMANDS(command, repo);
  const cards = t.install.cards.map((card, i) => `<div class="card"><h3>${e(card.t)}<span>${e(card.tag)}</span></h3><p>${e(card.b)}</p>${cmd(lines[i])}</div>`).join('');
  const word = (theme) => (theme.dark ? t.themes.dark : t.themes.light);
  const names = themes.map((theme) => `<button type="button" class="tn" data-pick="${e(theme.name)}">${e(theme.name)}</button>`).join('<i>/</i>');
  // A theme's colours reach whatever carries its name (demo/themes.css), so each small tile and each row is drawn in its own.
  const minis = themes.map((theme) => `<button type="button" class="mini" data-pick="${e(theme.name)}" data-theme="${e(theme.name)}" title="${e(theme.name)}">`
    + `<span class="mc">${e(theme.name)}</span><span class="ml q"></span><span class="ml a"></span><span class="ml b"></span><span class="ml c"></span></button>`).join('');
  const rows = themes.map((theme) => `<li><button type="button" class="tm" data-pick="${e(theme.name)}"><span class="ck">✓</span><b>${e(theme.name)}</b><i>${e(word(theme))}</i>`
    + `<span class="sw" data-theme="${e(theme.name)}"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span></button></li>`).join('');
  const keyChips = t.demo.keys.map(([key, does]) => `<span><kbd>${e(key)}</kbd>${e(does)}</span>`).join('');
  const keys = t.keys.rows.map(([key, does]) => `<dt><kbd>${e(key)}</kbd></dt><dd>${e(does)}</dd>`).join('');
  const faq = t.faq.items.map(([q, a]) => `<div><dt>${e(q)}</dt><dd>${e(a)}</dd></div>`).join('');
  const list = (title, links) => `<div><h3>${e(title)}</h3>${links.map(([words, href]) => `<a href="${e(href)}">${e(words)}</a>`).join('')}</div>`;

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
<link rel="icon" type="image/svg+xml" href="${base}favicon.svg">
<link rel="alternate icon" href="${base}favicon.ico" sizes="32x32">
<link rel="stylesheet" href="${base}demo/fonts.css">
<link rel="stylesheet" href="${base}demo/themes.css">
<link rel="stylesheet" href="${base}site.css">
<noscript><link rel="stylesheet" href="${base}noscript.css"></noscript>
</head>
<body>
<a class="skip" href="#demo">${e(t.nav.skip)}</a>
<header id="top"><div class="wrap">
  <a class="brand" href="#home">${small(Mark.COMPACT, 'tiny')}</a>
  <nav>${nav}</nav>
  <span class="right"><button type="button" id="palette" title="T">${e(t.nav.theme)} <kbd>T</kbd></button><a class="lang" href="${e(otherHref)}">${e(t.nav.other)}</a><a href="${e(repo)}">GitHub</a><a class="btn solid" href="#install">${e(t.nav.install)}</a></span>
</div></header>
<main>
<section class="hero" id="home">
  <a class="news" href="#inbox">${e(t.hero.news)}</a>
  ${Mark.html()}
  <h1>${e(t.hero.h1)}</h1>
  <p class="sub">${t.hero.sub.map((line) => `<span>${e(line)}</span>`).join('')}</p>
  <p class="acts"><a class="btn solid" href="#install">${e(t.hero.get)}</a><a class="btn" href="#demo">${e(t.hero.try)}</a></p>
</section>
${section('demo', t.demo, demoSrc, `<div class="live">
    <iframe src="${demoSrc}" title="Flaude" loading="lazy"></iframe>
    <img class="shot d" src="${base}assets/hero-dark.png" width="1600" height="900" alt="${e(t.demo.alt)}" loading="lazy">
    <img class="shot l" src="${base}assets/hero-light.png" width="1600" height="900" alt="${e(t.demo.alt)}" loading="lazy">
  </div>
  <p class="chips">${keyChips}</p>
  <p class="note narrow">${e(t.demo.small)}</p>`, 'stage')}
${section('about', t.about, '', `<div class="two"><div class="prose">${t.about.body.map((line) => `<p>${e(line)}</p>`).join('')}</div>
  <div class="creed"><p class="say">${e(t.about.creed)}</p><p>${e(t.about.fact)}</p></div></div>`)}
${section('install', t.install, manual('run'), `<div class="cards">${cards}</div><p class="note">${e(t.install.note)}</p>`)}
${features}
${section('themes', t.themes, `${blob}docs/themes.md`, `<p class="names">${names}</p>
  <div class="minis">${minis}</div>
  ${shot('desktop.png', [1600, 900], t.themes.alt)}
  ${cols(t.themes.cols)}`)}
${section('keys', t.keys, manual('keys'), `<dl class="keys">${keys}</dl>`)}
${section('faq', t.faq, '', `<dl class="faq">${faq}</dl>`)}
</main>
<footer><div class="wrap">
  <div class="about"><a href="#home">${small(Mark.COMPACT, 'low')}</a><p>${e(t.foot.tagline)}</p>${cmd(command)}</div>
  ${list(t.foot.explore, [[t.nav.demo, '#demo'], [t.nav.install, '#install'], [t.nav.features, '#inbox'], [t.themes.label, '#themes'], [t.nav.keys, '#keys'], [t.faq.h2, '#faq']])}
  ${list(t.foot.manual, [[t.foot.readme, manual('')], [t.foot.themesDoc, `${blob}docs/themes.md`], [t.foot.design, `${blob}docs/design.md`]])}
  ${list(t.foot.project, [[t.foot.github, repo], [t.foot.issues, `${repo}/issues`], [t.foot.license, `${blob}LICENSE`], [t.nav.other, otherHref]])}
  <p class="small">${e(t.foot.disclaimer)}</p>
  <p class="small">${e(t.foot.fonts)}</p>
</div></footer>
<div class="veil" id="look" hidden><div class="sheet" role="dialog" aria-label="${e(t.themes.label)}">
  <h2 class="cap">┫ ${e(t.themes.label)} ┣</h2>
  <ul>${rows}</ul>
  <p class="foot">${e(t.themes.hint)}</p>
</div></div>
<script src="${base}demo/palette.js"></script>
<script src="${base}site.js"></script>
</body>
</html>
`;
}

module.exports = { render, escapeHtml, FIGURES, MODES };
