/**
 * Looks at the built site on this machine, under the same kind of path GitHub Pages gives it:
 *
 *   node site/serve.js [port]   builds into _site and serves it at http://127.0.0.1:<port>/flaude/
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { build } = require('./build');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const PREFIX = '/flaude/';
const port = Number(process.argv[2]) || 4496;
const out = build({ out: path.join(__dirname, '..', '_site') });

http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://127.0.0.1');
  if (!pathname.startsWith(PREFIX)) { res.writeHead(302, { Location: PREFIX }); res.end(); return; }
  let asked = '';
  try { asked = decodeURIComponent(pathname.slice(PREFIX.length)); } catch { asked = '\0'; }
  const wanted = path.join(out, asked);
  const file = pathname.endsWith('/') ? path.join(wanted, 'index.html') : wanted;
  // Only files of the built site are served: inside the folder itself, not one whose name merely begins the same.
  const inside = file.startsWith(out + path.sep) && !asked.includes('\0');
  if (!inside || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => process.stdout.write(`site: http://127.0.0.1:${port}${PREFIX}\n`));
