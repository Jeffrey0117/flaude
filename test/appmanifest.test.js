const test = require('node:test');
const assert = require('node:assert');
const zlib = require('zlib');
const { manifest, appFiles, MASK_SCALE } = require('../lib/appmanifest');

/** Width, height and the colour of one pixel of a PNG written by lib/ico.js (8 bits a channel, RGBA, no filter). */
function readPng(buf) {
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const at = buf.indexOf('IDAT') - 4;
  const rows = zlib.inflateSync(buf.subarray(at + 8, at + 8 + buf.readUInt32BE(at)));
  const pixel = (x, y) => Array.from(rows.subarray(y * (1 + width * 4) + 1 + x * 4, y * (1 + width * 4) + 5 + x * 4));
  return { width, height, pixel };
}

test('the manifest makes an installable app window at the root, with a fixed id', () => {
  const made = manifest();
  assert.strictEqual(made.name, 'Flaude');
  assert.strictEqual(made.id, '/');
  assert.strictEqual(made.start_url, '/');
  assert.strictEqual(made.scope, '/');
  assert.strictEqual(made.display, 'standalone');
  // The top bar is the title bar where the window lets it be (style.css), a plain window elsewhere.
  assert.deepStrictEqual(made.display_override, ['window-controls-overlay', 'standalone']);
  assert.match(made.theme_color, /^#[0-9a-f]{6}$/);
  assert.strictEqual(made.background_color, made.theme_color);
});

test('the manifest names a 192, a 512, a maskable 512 and the SVG, and every one is served', () => {
  const files = appFiles();
  const icons = manifest().icons;
  assert.deepStrictEqual(icons.map((icon) => [icon.sizes, icon.purpose || 'any']),
    [['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable'], ['any', 'any']]);
  icons.forEach((icon) => {
    assert.ok(files[icon.src], `${icon.src} is served`);
    assert.strictEqual(files[icon.src].type, icon.type);
  });
  assert.strictEqual(files['/manifest.webmanifest'].type, 'application/manifest+json');
  assert.deepStrictEqual(JSON.parse(files['/manifest.webmanifest'].body), manifest());
});

test('the PNGs are the size they say, the letter on the ground', () => {
  const files = appFiles();
  const small = readPng(files['/icons/192.png'].body);
  assert.deepStrictEqual([small.width, small.height], [192, 192]);
  const big = readPng(files['/icons/512.png'].body);
  assert.deepStrictEqual([big.width, big.height], [512, 512]);
  // The corner is ground; the F's top bar starts 3.5 of 16 in and 3 down.
  assert.notDeepStrictEqual(big.pixel(2, 2), big.pixel(Math.round(512 * 4 / 16), Math.round(512 * 3.5 / 16)));
});

test('the maskable icon keeps the letter inside the safe circle', () => {
  const mask = readPng(appFiles()['/icons/maskable-512.png'].body);
  const ground = mask.pixel(0, 0);
  // Every letter pixel lies within 40% of the size from the middle, the circle a mask may cut to.
  let far = 0;
  for (let y = 0; y < 512; y += 4) {
    for (let x = 0; x < 512; x += 4) {
      const letter = mask.pixel(x, y).join() !== ground.join();
      if (letter) far = Math.max(far, Math.hypot(x + 0.5 - 256, y + 0.5 - 256) / 512);
    }
  }
  assert.ok(far > 0.1, 'there is a letter');
  assert.ok(far <= 0.4, `the letter reaches ${far.toFixed(3)} of the size from the middle`);
  assert.ok(MASK_SCALE < 1);
});
