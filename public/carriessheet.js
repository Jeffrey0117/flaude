/**
 * Alt+V, or /memory in a tile: what the focused tile's Claude starts with (lib/carries.js). Grouped by where
 * it comes from, each with its size as an estimate and when it last changed; Enter opens a file.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeCarries = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const escapeText = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const GROUPS = [
    ['instructions', '你的指示和規則'], ['project', '這個專案的 CLAUDE.md 和規則'], ['memory', '記憶'],
    ['skill', '技能（只帶名字和說明，用到才讀全文）'], ['mcp', 'MCP 伺服器'], ['hook', 'Hooks'],
  ];
  const NOT_YET = '這一格還沒跑過回合：技能、MCP 伺服器和記憶資料夾要等第一個回合，Claude Code 說了才知道。下面先列在磁碟上找到的。';
  const CONFIRMED = '技能、MCP 伺服器、記憶資料夾是這一格上一個回合的 Claude Code 自己說的；指示、規則和 hooks 是照它讀檔的方式在磁碟上找到的。大小是估計：英文約 4 個字元一個 token，中文約一字一個。';
  const HINTS = [['↑↓', '選'], ['Enter', '打開檔案'], ['Esc', '關掉']];

  const groupsOf = (rows) => GROUPS.map(([kind, title]) => ({ kind, title, rows: rows.filter((row) => row.kind === kind) })).filter((group) => group.rows.length);

  /** What comes along before anything is asked: instructions, the project chain, the memory index, skill descriptions. */
  const startTokens = (rows) => rows.filter((row) => row.kind !== 'memory' || row.when === 'start').reduce((sum, row) => sum + (row.tokens || 0), 0);

  function tokensWords(n) {
    if (!n) return '';
    return n >= 1000 ? `約 ${(n / 1000).toFixed(1).replace(/\.0$/, '')}k tokens` : `約 ${n} tokens`;
  }

  function shortPath(file, home) {
    if (!home) return file;
    const lower = file.toLowerCase();
    const base = home.toLowerCase().replace(/[\\/]+$/, '');
    return lower.startsWith(`${base}\\`) || lower.startsWith(`${base}/`) ? `~${file.slice(base.length)}` : file;
  }

  function ago(at, now) {
    if (!at) return '';
    const minutes = Math.round((now - at) / 60000);
    if (minutes < 60) return minutes < 1 ? '剛改' : `${minutes} 分鐘前改`;
    const hours = Math.round(minutes / 60);
    if (hours < 48) return `${hours} 小時前改`;
    return `${Math.round(hours / 24)} 天前改`;
  }

  function rowHtml(row, n, at, home, now) {
    const under = row.kind === 'mcp' ? row.note : row.path ? shortPath(row.path, home) : 'Claude Code 自帶或從 claude.ai 來的，這台電腦上沒有它的檔案';
    const side = [row.when === 'asked' ? '用到才讀' : tokensWords(row.tokens), ago(row.changed, now)].filter(Boolean).join(' · ');
    return `<div class="row${n === at ? ' on' : ''}${row.path ? '' : ' quiet'}" role="option" data-n="${n}">`
      + `<div class="rb"><div class="rn">${escapeText(row.name)}</div><div class="ru">${escapeText(under || '')}</div></div>`
      + `<div class="rr"><span class="ago dim">${escapeText(side)}</span></div></div>`;
  }

  /**
   * @param {Document} doc
   * @param {{get:Function, onNotice:(message:string)=>void, onClose:()=>void, openFile:(file:string)=>void, home:()=>string}} deps
   */
  function create(doc, { get, onNotice, onClose, openFile }) {
    const $ = (id) => doc.getElementById(id);
    let rows = [];
    let at = 0;
    let homeDir = '';
    const home = () => homeDir;

    const isOpen = () => !$('carries').hidden;

    function draw(got) {
      const now = Date.now();
      let n = 0;
      const body = groupsOf(rows).map((group) => `<div class="cgroup">${escapeText(group.title)}</div>`
        + group.rows.map((row) => { const html = rowHtml(row, n, at, home(), now); n += 1; return html; }).join('')).join('');
      $('carries-rows').innerHTML = body || '<div class="none">什麼都沒找到。</div>';
      if (got) {
        $('carries-cap').textContent = `這一格的 Claude 帶了什麼 · ${got.chat ? '聊天' : shortPath(got.cwd, home())}`;
        $('carries-head').textContent = `一開始就帶著的${tokensWords(startTokens(rows)) ? `：${tokensWords(startTokens(rows))}（估計）` : ''}。${got.confirmed ? CONFIRMED : NOT_YET}`;
      }
      const on = $('carries-rows').querySelector('.row.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
    }

    // The rows in the order they are drawn, group by group.
    const ordered = () => groupsOf(rows).flatMap((group) => group.rows);

    async function open(id) {
      if (!id) { onNotice('先選一格'); return; }
      $('carries').hidden = false;
      $('carries-rows').innerHTML = '<div class="none">正在看…</div>';
      $('carries-head').textContent = '';
      $('carries-keys').innerHTML = HINTS.map(([keys, does]) => `<span><b>${escapeText(keys)}</b> ${escapeText(does)}</span>`).join('');
      $('carries').querySelector('.sheet').focus();
      try {
        const got = await get(`/api/carries?id=${encodeURIComponent(id)}`);
        homeDir = got.home || '';
        rows = groupsOf(got.rows).flatMap((group) => group.rows);
        at = 0;
        draw(got);
      } catch (err) { onNotice(err.message); close(); }
    }

    function close() {
      if (!isOpen()) return;
      $('carries').hidden = true;
      onClose();
    }

    function choose(n) {
      const row = ordered()[n];
      if (!row || !row.path) return;
      close();
      openFile(row.path);
    }

    function onKey(event) {
      if (!isOpen()) return false;
      const count = rows.length;
      if (event.key === 'Escape') close();
      else if (event.key === 'Enter') choose(at);
      else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) { at = (at + (event.key === 'ArrowDown' ? 1 : -1) + count) % count; draw(null); }
      return true;
    }

    $('carries-rows').addEventListener('click', (event) => {
      const el = event.target.closest('.row');
      if (el) choose(Number(el.dataset.n));
    });
    $('carries').addEventListener('mousedown', (event) => { if (event.target === $('carries')) close(); });

    return { open, close, isOpen, onKey };
  }

  return { create, groupsOf, startTokens, tokensWords, shortPath, NOT_YET };
});
