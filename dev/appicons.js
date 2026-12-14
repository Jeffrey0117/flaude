/**
 * The app's icons as files, to look at: the server makes the same ones when it starts (lib/appmanifest.js)
 * and serves them to the browser that installs Flaude, so nothing here is kept in the repo.
 *
 *   node dev/appicons.js [folder]   → 192.png, 512.png, maskable-512.png and favicon.svg (default: ./app-icons)
 */
const fs = require('fs');
const path = require('path');
const { appFiles } = require('../lib/appmanifest');

const out = path.resolve(process.argv[2] || 'app-icons');
fs.mkdirSync(out, { recursive: true });
const files = appFiles();
Object.keys(files).filter((route) => route !== '/manifest.webmanifest').forEach((route) => {
  const file = path.join(out, path.basename(route));
  fs.writeFileSync(file, files[route].body);
  process.stdout.write(`${file}\n`);
});
