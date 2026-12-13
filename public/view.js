/**
 * Turns items into DOM. Everything that came from a model goes through FlaudeMd (escape first, then
 * format) or textContent — nothing from a model is ever placed into innerHTML unescaped.
 *
 * A reply is drawn block by block: while it streams, only the blocks whose html changed are replaced,
 * so the page does not jump and a selection or an open tool line above is left alone.
 */
(function (root) {
  const { render, escapeHtml, carriedOf } = root.FlaudeMd;
  const { askHtml, diffHtml, diffLines } = root.FlaudeAsking;
  const { agentHtml } = root.FlaudeAgents;
  // An edit this short is shown open: it is read faster than it is clicked.
  const OPEN_LINES = 16;
  // The plan Claude Code writes to its own folder is shown as the plan it then asks about, not twice.
  const PLAN_FILE = /[\\/]\.claude[\\/]plans[\\/]/;
  // Tools that run a command: what they print is what was asked for.
  const COMMANDS = ['Bash', 'PowerShell'];
  // Claude Code's words for a tool the person themselves refused: they know.
  const SAID_NO = /^The user doesn't want to proceed with this tool use/;
  const OUT_LINES = 12;
  const OUT_CHARS = 1200;

  const wan = (n) => (n >= 10000 ? `${Math.round(n / 10000)} 萬` : String(Math.round(n)));
  const baseName = (dir) => String(dir).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || String(dir);

  /** The pictures sent with a sentence, small. Their ids are the server's own; a picture it no longer has is hidden. */
  function picsHtml(images) {
    if (!Array.isArray(images) || images.length === 0) return '';
    const shots = images.map((image, i) => `<img alt="圖${i + 1}" src="/api/image?id=${encodeURIComponent(image.id)}">`).join('');
    return `<span class="shots">${shots}</span>`;
  }

  /** What the person sent: the block they were answering (if any) small and grey, then their words. */
  function userHtml(item) {
    // What the other models said went to Claude with it (public/md.js); here only whose, and the person's own words.
    const { names, said: own } = carriedOf(item.text);
    const chip = names.length ? `<span class="carried">帶了 ${escapeHtml(names.join('、'))} 的看法</span>` : '';
    const lines = own.split('\n');
    const cut = lines.findIndex((line) => !line.startsWith('> '));
    const quoted = lines.slice(0, cut === -1 ? lines.length : cut).map((line) => line.slice(2)).join('\n');
    const said = (cut === -1 ? [] : lines.slice(cut)).join('\n').trim();
    return chip + (quoted ? `<span class="quoted">${escapeHtml(quoted)}</span>` : '') + (said || !chip ? `<span class="said">${escapeHtml(said)}</span>` : '') + picsHtml(item.images);
  }

  /** A change to a file: what goes out and what comes in, counted in the line and shown under it. */
  function editHtml(item) {
    const { out, into } = diffLines(item.diff);
    const count = `<span class="dc"><b class="plus">+${into}</b>${out ? ` <b class="minus">-${out}</b>` : ''}</span>`;
    // An edit that failed says why under its line, whether or not the change itself is folded.
    const shown = shownOutput(item);
    const failed = item.isError && item.result && !shown.whole ? `<pre>${escapeHtml(item.result)}</pre>` : '';
    return `<details class="tool edit${item.isError ? ' bad' : ''}"${out + into <= OPEN_LINES && !PLAN_FILE.test(item.diff.file) ? ' open' : ''}><summary><span class="tn">${escapeHtml(item.name)}</span>`
      + `<span class="ts">${escapeHtml(baseName(item.diff.file))}</span>${count}</summary>${diffHtml(item.diff)}${failed}</details>${shown.html}`;
  }

  /** A tool a hook refused says so in its line, with the hook's own words under it. */
  const hookSaidNo = (item) => item.hook === true;
  /** The hook's own words, without the name of the event and the command line before them. */
  const hookWords = (text) => String(text || '').replace(/^\w+:\w+ hook error: (\[[^\]]*\]: )?/, '');

  /**
   * What stands under a tool's line without a click: a command's short output, and the output of anything
   * that failed (its end, when long: that is where the reason is). Long output that went well stays folded.
   * @returns {{html:string, whole:boolean}} whole: all of the output is in it, so the fold need not repeat it
   */
  function shownOutput(item) {
    const text = String(item.result || '').replace(/\s+$/, '');
    if (!text || (item.isError && SAID_NO.test(text)) || (!item.isError && !COMMANDS.includes(item.name))) return { html: '', whole: false };
    const rows = text.split('\n');
    const short = rows.length <= OUT_LINES && text.length <= OUT_CHARS;
    if (!short && !item.isError) return { html: '', whole: false };
    const tail = rows.slice(-OUT_LINES).join('\n').slice(-OUT_CHARS);
    const more = short ? '' : `<span class="more">${rows.length > OUT_LINES ? `前面還有 ${rows.length - OUT_LINES} 行` : '前面還有'}，點上面那行看全部</span>\n`;
    return { html: `<pre class="to${item.isError ? ' bad' : ''}">${more}${escapeHtml(short ? text : tail)}</pre>`, whole: short };
  }

  function toolHtml(item) {
    const blocked = hookSaidNo(item);
    if (item.diff && !blocked) return editHtml(item);
    const summary = item.summary ? `<span class="ts">${escapeHtml(item.summary)}</span>` : '';
    const shown = blocked ? { html: '', whole: false } : shownOutput(item);
    const result = blocked ? `<p class="hw">${escapeHtml(hookWords(item.result))}</p>` : item.result && !shown.whole ? `<pre>${escapeHtml(item.result)}</pre>` : '';
    return `<details class="tool${item.isError ? ' bad' : ''}"${blocked ? ' open' : ''}><summary><span class="tn">${escapeHtml(item.name)}</span>${summary}`
      + `${blocked ? '<span class="hk">被 hook 擋下</span>' : ''}</summary><pre>${escapeHtml(item.detail || '')}</pre>${result}</details>${shown.html}`
      // A sub-agent it started: one quiet line under it, live (public/agents.js).
      + agentHtml(item.agent, Date.now());
  }

  /** "已接力 · 行李 31 萬 → 9 萬": the number it dropped to is the one thing on the line that matters. */
  function lineHtml(item) {
    const text = escapeHtml(item.text);
    const arrow = text.lastIndexOf('→');
    if (!item.relay || arrow === -1) return `<span>${text}</span>`;
    return `<span>${text.slice(0, arrow + 1)}<b class="drop">${text.slice(arrow + 1)}</b></span>`;
  }

  /** @returns {{className:string, parts:string[]|null, html:string, blocks:Array}} what one item looks like */
  function describe(item, askState) {
    if (item.kind === 'ask') return { className: `msg askrow${item.state === 'open' ? ' open' : ''}`, parts: null, html: askHtml(item, askState ? askState(item) : null), blocks: [] };
    // Where a sentence stands when it is not simply said (the words are in prose.css): waiting its turn, never arrived, cut off by a restart.
    const flags = `${item.queued ? ' queued' : ''}${item.unsent ? ' unsent' : ''}${item.cut ? ' cut' : ''}`;
    if (item.kind === 'user') return { className: `msg user${flags}`, parts: null, html: userHtml(item), blocks: [] };
    if (item.kind === 'tool') return { className: `msg toolrow${item.asked ? ' asked' : ''}`, parts: null, html: toolHtml(item), blocks: [] };
    if (item.kind === 'line') return { className: 'msg line', parts: null, html: lineHtml(item), blocks: [] };
    if (item.kind === 'error') return { className: 'msg error', parts: null, html: escapeHtml(item.text), blocks: [] };
    const out = render(item.text, { lead: Boolean(item.first), ask: true });
    return { className: `msg text${item.first ? ' first' : ''}`, parts: out.parts, html: '', blocks: out.blocks };
  }

  /** Replace only the children whose html differs from last time. */
  function patchParts(node, parts, before) {
    parts.forEach((html, i) => {
      const child = node.children[i];
      if (!child) node.insertAdjacentHTML('beforeend', html);
      else if (before[i] !== html) child.outerHTML = html;
    });
    Array.from(node.children).slice(parts.length).forEach((extra) => extra.remove());
  }

  /** Keeps one element per item inside `container`; remembers each item's blocks for "複製". */
  function createList(container, { askState } = {}) {
    let nodes = {};
    let drawn = {};

    function draw(item, era) {
      const view = describe(item, askState);
      const existing = nodes[item.id];
      const node = existing || document.createElement('div');
      const before = drawn[item.id];
      const wasOpen = Boolean(node.querySelector('details.tool[open]'));
      const agentOpen = Boolean(node.querySelector('details.agent[open]'));
      node.className = `${view.className}${item.era < era && item.kind !== 'line' ? ' old' : ''}`;
      node.dataset.id = item.id;
      node.dataset.era = item.era;
      if (view.parts) patchParts(node, view.parts, before && before.parts ? before.parts : []);
      else if (!before || before.html !== view.html) node.innerHTML = view.html;
      // A tool line the person has opened stays open when its result arrives.
      if (wasOpen && node.querySelector('details.tool')) node.querySelector('details.tool').open = true;
      if (agentOpen && node.querySelector('details.agent')) node.querySelector('details.agent').open = true;
      if (!existing) container.appendChild(node);
      nodes = { ...nodes, [item.id]: node };
      drawn = { ...drawn, [item.id]: view };
    }

    function drawAll(items, era) {
      container.textContent = '';
      nodes = {};
      drawn = {};
      items.forEach((item) => draw(item, era));
    }

    /** After a relay everything said before it fades; nothing is redrawn. */
    function setEra(era) {
      Object.values(nodes).forEach((node) => {
        node.classList.toggle('old', Number(node.dataset.era) < era && !node.classList.contains('line'));
      });
    }

    /** The raw text of the block a "複製" button belongs to, or '' */
    function blockAt(button) {
      const holder = button.closest('[data-id]');
      const view = holder ? drawn[holder.dataset.id] : null;
      const block = view ? view.blocks[Number(button.dataset.i)] : null;
      return block ? block.raw : '';
    }

    return { draw, drawAll, setEra, blockAt, count: () => Object.keys(nodes).length };
  }

  root.FlaudeView = { createList, describe, wan, baseName };
})(self);
