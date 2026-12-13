/**
 * Which characters a woff2 font file has: its character map, read with nothing but Node's own zlib
 * (a woff2 is its tables behind one brotli stream; the cmap table is stored as it is).
 * Used by the tests to be sure a glyph is drawn from a face Flaude comes with.
 */
const fs = require('fs');
const zlib = require('zlib');

const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp',
  'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix',
  'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf',
  'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

/** A number written seven bits to a byte. @returns {[number, number]} the number and where the next thing starts */
function base128(bytes, at) {
  let value = 0;
  for (let i = 0; i < 5; i += 1) {
    const byte = bytes[at + i];
    value = (value << 7) | (byte & 127);
    if (!(byte & 128)) return [value, at + i + 1];
  }
  throw new Error('not a woff2 number');
}

/** The table directory: each table's tag and its length inside the brotli stream. */
function tablesOf(bytes) {
  const count = bytes.readUInt16BE(12);
  let at = 48;
  const tables = [];
  for (let i = 0; i < count; i += 1) {
    const flags = bytes[at];
    const named = (flags & 63) === 63;
    const tag = named ? bytes.toString('latin1', at + 1, at + 5) : KNOWN[flags & 63];
    const [length, next] = base128(bytes, at + (named ? 5 : 1));
    const version = flags >> 6;
    const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
    const [stored, after] = transformed ? base128(bytes, next) : [length, next];
    tables.push({ tag, length: stored });
    at = after;
  }
  return { tables, at };
}

/** One segment-mapped subtable (format 4): the code points that lead to a glyph. */
function format4(cmap, start) {
  const segments = cmap.readUInt16BE(start + 6) / 2;
  const ends = start + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const offsets = deltas + segments * 2;
  const found = [];
  for (let k = 0; k < segments; k += 1) {
    const [end, first, delta, offset] = [cmap.readUInt16BE(ends + k * 2), cmap.readUInt16BE(starts + k * 2), cmap.readInt16BE(deltas + k * 2), cmap.readUInt16BE(offsets + k * 2)];
    for (let code = first; code <= end && code !== 0xffff; code += 1) {
      const glyph = offset === 0 ? (code + delta) & 0xffff : cmap.readUInt16BE(offsets + k * 2 + offset + (code - first) * 2);
      if (glyph) found.push(code);
    }
  }
  return found;
}

/** One grouped subtable (format 12). */
function format12(cmap, start) {
  const groups = cmap.readUInt32BE(start + 12);
  return Array.from({ length: groups }, (_, k) => [cmap.readUInt32BE(start + 16 + k * 12), cmap.readUInt32BE(start + 20 + k * 12)])
    .flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => first + i));
}

/** @param {string} file a .woff2  @returns {Set<number>} the code points it has a glyph for */
function codePointsOf(file) {
  const bytes = fs.readFileSync(file);
  const { tables, at } = tablesOf(bytes);
  const data = zlib.brotliDecompressSync(bytes.subarray(at, at + bytes.readUInt32BE(20)));
  const before = tables.slice(0, tables.findIndex((table) => table.tag === 'cmap')).reduce((sum, table) => sum + table.length, 0);
  const cmap = data.subarray(before, before + tables.find((table) => table.tag === 'cmap').length);
  const subtables = Array.from({ length: cmap.readUInt16BE(2) }, (_, i) => cmap.readUInt32BE(8 + i * 8));
  return new Set(subtables.flatMap((start) => {
    const format = cmap.readUInt16BE(start);
    return format === 4 ? format4(cmap, start) : format === 12 ? format12(cmap, start) : [];
  }));
}

module.exports = { codePointsOf };
