/**
 * Turns items into DOM. Everything that came from a model goes through FlaudeMd (escape first, then
 * format) or textContent — nothing from a model is ever placed into innerHTML unescaped.
 *
 * A reply is drawn block by block: while it streams, only the blocks whose html changed are replaced,
 * so the page does not jump and a selection or an open tool line above is left alone.
 */
(function (root) {
  const { render, escapeHtml } = root.FlaudeMd;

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
    const lines = item.text.split('\n');
    const cut = lines.findIndex((line) => !line.startsWith('> '));
    const quoted = lines.slice(0, cut === -1 ? lines.length : cut).map((line) => line.slice(2)).join('\n');
    const said = (cut === -1 ? [] : lines.slice(cut)).join('\n').trim();
    return (quoted ? `<span class="quoted">${escapeHtml(quoted)}</span>` : '') + `<span class="said">${escapeHtml(said)}</span>` + picsHtml(item.images);
  }

  function toolHtml(item) {
    const summary = item.summary ? `<span class="ts">${escapeHtml(item.summary)}</span>` : '';
    const result = item.result ? `<pre>${escapeHtml(item.result)}</pre>` : '';
    return `<details class="tool${item.isError ? ' bad' : ''}"><summary><span class="tn">${escapeHtml(item.name)}</span>${summary}</summary>`
      + `<pre>${escapeHtml(item.detail || '')}</pre>${result}</details>`;
  }

  /** "已接力 · 行李 31 萬 → 9 萬": the number it dropped to is the one thing on the line that matters. */
  function lineHtml(item) {
    const text = escapeHtml(item.text);
    const arrow = text.lastIndexOf('→');
    if (!item.relay || arrow === -1) return `<span>${text}</span>`;
    return `<span>${text.slice(0, arrow + 1)}<b class="drop">${text.slice(arrow + 1)}</b></span>`;
  }

  /** @returns {{className:string, parts:string[]|null, html:string, blocks:Array}} what one item looks like */
  function describe(item) {
    const flags = `${item.queued ? ' queued' : ''}${item.unsent ? ' unsent' : ''}`;
    if (item.kind === 'user') return { className: `msg user${flags}`, parts: null, html: userHtml(item), blocks: [] };
    if (item.kind === 'tool') return { className: 'msg toolrow', parts: null, html: toolHtml(item), blocks: [] };
    if (item.kind === 'line') return { className: 'msg line', parts: null, html: lineHtml(item), blocks: [] };
    if (item.kind === 'error') return { className: 'msg error', parts: null, html: escapeHtml(item.text), blocks: [] };
    const out = render(item.text, { lead: Boolean(item.first), ask: true, reply: item.reply });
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

  /** Keeps one element per item inside `container`; remembers each item's blocks for "回這句" and "複製". */
  function createList(container) {
    let nodes = {};
    let drawn = {};

    function draw(item, era) {
      const view = describe(item);
      const existing = nodes[item.id];
      const node = existing || document.createElement('div');
      const before = drawn[item.id];
      const wasOpen = Boolean(node.querySelector('details[open]'));
      node.className = `${view.className}${item.era < era && item.kind !== 'line' ? ' old' : ''}`;
      node.dataset.id = item.id;
      node.dataset.era = item.era;
      if (view.parts) patchParts(node, view.parts, before && before.parts ? before.parts : []);
      else if (!before || before.html !== view.html) node.innerHTML = view.html;
      // A tool line the person has opened stays open when its result arrives.
      if (wasOpen && node.querySelector('details')) node.querySelector('details').open = true;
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

    /** The raw text of the block a "回這句" or "複製" button belongs to, or '' */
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
