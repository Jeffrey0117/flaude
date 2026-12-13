/**
 * What a conversation looks like from outside: the line under its name in the list, how long ago,
 * the letter on its face, and the order of the list. Used by the server (summaries) and by the page.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./md.js') : root.FlaudeMd);
  if (node) module.exports = api;
  else root.FlaudePreview = api;
})(typeof self !== 'undefined' ? self : this, function ({ replaceMath }) {
  const LINE_MAX = 140;
  const NEST = 6;
  const SYMBOLS = {
    pm: '±', mp: '∓', times: '×', cdot: '·', div: '÷', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈',
    infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', sum: '∑', prod: '∏', int: '∫', partial: '∂',
    nabla: '∇', in: '∈', ldots: '…', cdots: '…', dots: '…', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε',
    theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ',
    Omega: 'Ω', Gamma: 'Γ', Theta: 'Θ', Lambda: 'Λ', Phi: 'Φ', left: '', right: '', quad: ' ', qquad: ' ',
  };
  const script = (mark) => (_, inner) => (inner.length > 1 ? `${mark}(${inner})` : `${mark}${inner}`);

  /** One pass over the innermost braces: fractions, roots, plain text, raised and lowered parts. */
  function unbrace(tex) {
    return tex
      .replace(/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
      .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, '$1')
      .replace(/\^\{([^{}]*)\}/g, script('^'))
      .replace(/_\{([^{}]*)\}/g, script('_'));
  }

  /** A formula as a line a person can read where no formula can be drawn: x = (-b ± √(b^2 - 4ac))/(2a). */
  function texToText(tex) {
    const flat = Array.from({ length: NEST }).reduce((text) => unbrace(text), String(tex));
    return flat
      .replace(/\\[,;:!]|\\\\|\\ /g, ' ')
      .replace(/\\([A-Za-z]+)/g, (_, name) => (name in SYMBOLS ? SYMBOLS[name] : name))
      .replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
  }

  /** One line of plain words from markdown: marks off, formulas as readable text, cut to length. */
  function plain(text) {
    const line = replaceMath(String(text || ''), texToText).split('\n').map((l) => l.trim()).find((l) => l && !/^(```|~~~|[-*_]{3,}$|\|?[\s:|-]+\|?$)/.test(l)) || '';
    const words = line
      .replace(/^#{1,6}\s+/, '').replace(/^>\s?/, '').replace(/^([-*+]|\d+[.)])\s+/, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '')
      .replace(/^\||\|$/g, '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
    return words.length > LINE_MAX ? `${words.slice(0, LINE_MAX)}…` : words;
  }

  /** What was typed, without the quoted block put in front of it. */
  function typedOf(text) {
    return String(text || '').split('\n').filter((line) => !line.startsWith('> ')).join('\n').trim();
  }

  /**
   * @param {Array<{kind:string, text?:string}>} items a conversation's items
   * @returns {{said:string, reply:string, waiting:boolean}} what was last said, how its answer begins,
   *   and whether it is still without an answer
   */
  function previewOf(items) {
    const list = Array.isArray(items) ? items : [];
    const last = list.map((item) => item.kind).lastIndexOf('user');
    if (last === -1) {
      const any = list.find((item) => item.kind === 'text');
      return { said: '', reply: any ? plain(any.text) : '', waiting: false };
    }
    const answer = list.slice(last + 1).find((item) => item.kind === 'text' && plain(item.text));
    return { said: plain(typedOf(list[last].text)), reply: answer ? plain(answer.text) : '', waiting: !answer };
  }

  /** The line under a name in the list. */
  function underline(row) {
    if (row.mode === 'chat' || row.mode === 'relay') return '正在輸入…';
    if (row.waiting && row.said) return `你：${row.said}`;
    if (row.reply) return row.reply;
    return row.said ? `你：${row.said}` : '還沒有回覆';
  }

  function ago(at, now) {
    const minutes = Math.max(0, Math.floor((now - at) / 60000));
    if (minutes < 1) return '剛剛';
    if (minutes < 60) return `${minutes} 分`;
    if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} 時`;
    return `${Math.floor(minutes / 1440)} 天`;
  }

  /** The letter on a conversation's face. */
  function faceOf(name) {
    // The first letter or digit: a name that begins with a bracket or a quote still gets a letter.
    const first = Array.from(String(name || '')).find((char) => /[\p{L}\p{N}]/u.test(char));
    return first ? first.toUpperCase() : '·';
  }

  /** 0 unread · 1 at work · 2 open · 3 closed · 4 a session Flaude has not been used with */
  function rank(row) {
    if (row.kind === 'session') return 4;
    if (row.unreadAt > 0) return 0;
    if (row.mode === 'chat' || row.mode === 'relay') return 1;
    return row.open ? 2 : 3;
  }

  function sortRows(rows) {
    return rows.slice().sort((a, b) => (rank(a) - rank(b)) || ((b.unreadAt || 0) - (a.unreadAt || 0)) || ((b.at || 0) - (a.at || 0)));
  }

  return { plain, typedOf, previewOf, underline, ago, faceOf, rank, sortRows };
});
