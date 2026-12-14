/**
 * An edit shown as a real diff: the lines that stay, go and come, in their order, with a long unchanged
 * stretch folded to a count and a long diff capped. The +/- counts become a tiny two-colour bar of five
 * cells. Classes only: the page's rules drop style attributes.
 */
(function (root, factory) {
  const inNode = typeof module === 'object' && module.exports;
  const api = factory(inNode ? require('./md.js') : root.FlaudeMd);
  if (inNode) module.exports = api;
  else root.FlaudeDiff = api;
})(typeof self !== 'undefined' ? self : this, function (Md) {
  const { escapeHtml } = Md;
  // Rows drawn before "還有 n 行": an edit longer than this is read in the file, not here.
  const SHOW = 40;
  // Unchanged lines kept next to a change; a longer stretch between changes is folded to a count.
  const CONTEXT = 2;
  // Above this many cells the middle is not matched line by line: all of it goes out, then all comes in.
  const MATCH_MAX = 250000;
  const CELLS = 5;

  // A file's last line break ends its last line; it is not one more line.
  const linesIn = (text) => (text ? String(text).replace(/\n$/, '').split('\n') : []);

  /** The longest common subsequence of two short lists of lines, as rows in order. */
  function matched(a, b) {
    const width = b.length + 1;
    const table = new Uint32Array((a.length + 1) * width);
    for (let i = a.length - 1; i >= 0; i -= 1) {
      for (let j = b.length - 1; j >= 0; j -= 1) {
        table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    const rows = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { rows.push({ t: 'c', text: a[i] }); i += 1; j += 1; }
      else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) { rows.push({ t: 'd', text: a[i] }); i += 1; }
      else { rows.push({ t: 'a', text: b[j] }); j += 1; }
    }
    return rows.concat(a.slice(i).map((text) => ({ t: 'd', text })), b.slice(j).map((text) => ({ t: 'a', text })));
  }

  /** @returns {{t:'c'|'d'|'a', text:string}[]} c stays, d goes, a comes */
  function lineDiff(del, add) {
    const a = linesIn(del);
    const b = linesIn(add);
    let head = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
    let tail = 0;
    while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
    const midA = a.slice(head, a.length - tail);
    const midB = b.slice(head, b.length - tail);
    const middle = midA.length * midB.length > MATCH_MAX
      ? midA.map((text) => ({ t: 'd', text })).concat(midB.map((text) => ({ t: 'a', text })))
      : matched(midA, midB);
    const same = (text) => ({ t: 'c', text });
    return a.slice(0, head).map(same).concat(middle, a.slice(a.length - tail).map(same));
  }

  /** Unchanged lines far from any change become one row saying how many: g for the gap. */
  function folded(rows) {
    const near = rows.map((row, i) => row.t !== 'c' || rows.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).some((one) => one.t !== 'c'));
    return near.reduce((out, keep, i) => {
      if (keep) return out.concat(rows[i]);
      const last = out[out.length - 1];
      return last && last.t === 'g' ? out.slice(0, -1).concat({ t: 'g', n: last.n + 1 }) : out.concat({ t: 'g', n: 1 });
    }, []);
  }

  const SIGN = { c: ' ', d: '-', a: '+' };
  const rowHtml = (row) => (row.t === 'g'
    ? `<span class="dr g">⋯ ${row.n} 行沒變</span>`
    : `<span class="dr ${row.t}">${SIGN[row.t]} ${escapeHtml(row.text)}</span>`);

  /** The folder quieter than the file's own name. */
  function labelHtml(file) {
    const path = String(file || '');
    const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1;
    // The whole path is kept for a click, which opens the file in a tile (public/client.js).
    return `<div class="df"${/^([A-Za-z]:[\\/]|\/)/.test(path) ? ` data-path="${escapeHtml(path)}" title="打開 ${escapeHtml(path)}"` : ''}><span class="dd">${escapeHtml(path.slice(0, cut))}</span><b>${escapeHtml(path.slice(cut))}</b></div>`;
  }

  /** @param {{file:string, del:string, add:string}} diff */
  function diffHtml(diff) {
    const rows = folded(lineDiff(diff.del, diff.add));
    const more = rows.length > SHOW ? `\n<span class="dr m">還有 ${rows.length - SHOW} 行</span>` : '';
    return `<div class="diff">${labelHtml(diff.file)}<pre class="dv">${rows.slice(0, SHOW).map(rowHtml).join('\n')}${more}</pre></div>`;
  }

  /** Five cells shared between what came in (green) and what went (red); one line either way is never rounded away. */
  function statHtml(out, into) {
    const total = out + into;
    const red = total ? Math.min(CELLS - (into ? 1 : 0), Math.max(out ? 1 : 0, Math.round((out / total) * CELLS))) : 0;
    const green = total ? CELLS - red : 0;
    const cells = 'a'.repeat(green) + 'd'.repeat(red) + 'n'.repeat(CELLS - green - red);
    return `<span class="dstat" aria-hidden="true">${cells.split('').map((c) => `<i class="${c}"></i>`).join('')}</span>`;
  }

  return { lineDiff, diffHtml, statHtml, linesIn, SHOW };
});
