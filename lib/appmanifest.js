/**
 * Flaude as an app on the desktop: the web app manifest Chrome and Edge read to offer "install", and the
 * icons it names. An installed Flaude opens in its own window with a taskbar icon and no address bar, and a
 * window like that leaves more of the keys to the page than a tab does.
 *
 * The icons are the tab's icon (public/favicon.js) painted larger, by the same PNG writer as the .ico
 * (lib/ico.js): made when the server starts, so they can never be older than the letter they show.
 * dev/appicons.js writes them to files to look at.
 */
const Favicon = require('../public/favicon.js');
const { png } = require('./ico');

// The theme Flaude starts in. The window's title bar follows the theme the page shows (its theme-color
// meta, public/look.js); this is only what the window is before the page has drawn.
const GROUND = Favicon.DEFAULT.bg;
// A maskable icon may be cut to a circle of 80% of its size: the letter is drawn smaller to stay inside it.
const MASK_SCALE = 0.68;

const ICONS = [
  { src: '/icons/192.png', sizes: '192x192', type: 'image/png' },
  { src: '/icons/512.png', sizes: '512x512', type: 'image/png' },
  { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
];

/** @returns {object} the manifest, as JSON is written */
function manifest() {
  return {
    id: '/',
    name: 'Flaude',
    short_name: 'Flaude',
    description: 'Claude Code in a browser page: tiled conversations driven from the keyboard.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    // The top bar becomes the title bar, beside the window's own buttons (style.css); the person can fold the
    // title bar back from the window's own menu.
    display_override: ['window-controls-overlay', 'standalone'],
    theme_color: GROUND,
    background_color: GROUND,
    icons: ICONS,
  };
}

/** The same picture with the letter drawn smaller about the middle; outside it is ground. */
const shrunk = (paint, scale) => (u, v) => paint(0.5 + (u - 0.5) / scale, 0.5 + (v - 0.5) / scale);

/** @returns {Object<string, {type:string, body:string|Buffer}>} every file the manifest names, by path */
function appFiles() {
  const paint = Favicon.paint(Favicon.DEFAULT);
  return {
    '/manifest.webmanifest': { type: 'application/manifest+json', body: JSON.stringify(manifest()) },
    '/icons/192.png': { type: 'image/png', body: png(192, paint) },
    '/icons/512.png': { type: 'image/png', body: png(512, paint) },
    '/icons/maskable-512.png': { type: 'image/png', body: png(512, shrunk(paint, MASK_SCALE)) },
    '/favicon.svg': { type: 'image/svg+xml', body: Favicon.svg(Favicon.DEFAULT) },
  };
}

module.exports = { manifest, appFiles, MASK_SCALE };
