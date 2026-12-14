/**
 * 開新的: the name of a new project, typed in a sheet in the picker's style, with the full path it will be
 * under it as he types. Enter makes the folder and carries the chat there (the server makes it, and only on
 * this Enter: `typed`). A name already taken is not made again: it says so, and Enter goes there instead.
 */
(function (root) {
  const { newPath } = root.FlaudeOffer;
  const { escapeHtml } = root.FlaudeMd;
  const HINTS = [['Enter', '建立並帶過去'], ['Esc', '取消']];

  /**
   * @param {{get:Function, post:Function, onNotice:(message:string)=>void, onClose:()=>void}} deps
   */
  function create(doc, { get, post, onNotice, onClose }) {
    const $ = (id) => doc.getElementById(id);
    const input = $('newp-name');
    let place = { parent: '', sep: '\\' };
    let chat = null;
    let then = null;
    // The folder that is already there under the name typed: Enter now goes to it.
    let existing = '';
    let busy = false;

    const isOpen = () => !$('newp').hidden;

    function draw(said, bad) {
      const shown = newPath(place.parent, place.sep, input.value);
      const line = said || (existing ? `已經有 ${existing} 了：Enter 改到那裡做事` : shown.ok ? `會建立：${shown.path}` : input.value.trim() ? shown.error : `會建在：${place.parent || '（還不知道）'}`);
      $('newp-path').textContent = line;
      $('newp-path').className = `newp-path${bad || (!shown.ok && input.value.trim() && !existing) ? ' bad' : ''}${existing ? ' there' : ''}`;
    }

    function close() {
      if (!isOpen()) return;
      $('newp').hidden = true;
      chat = null;
      then = null;
      onClose();
    }

    /** @param {{id:string, name:string}} summary the chat  @param {{done:Function, failed:Function}} after */
    async function open(summary, after) {
      chat = summary;
      then = after;
      existing = '';
      input.value = '';
      $('newp-cap').textContent = `把「${summary.name}」的結論帶去一個新專案`;
      $('newp').hidden = false;
      draw();
      input.focus();
      try { place = await get('/api/newproject'); } catch (err) { onNotice(err.message); }
      if (isOpen()) draw();
    }

    async function make() {
      if (busy || !chat) return;
      const going = { id: chat.id };
      const after = then;
      const shown = newPath(place.parent, place.sep, input.value);
      if (!existing && !shown.ok) { draw(shown.error, true); return; }
      busy = true;
      draw(existing ? `帶去 ${existing}…` : `建立 ${shown.path}…`);
      try {
        await post('/api/handoff', existing ? { ...going, cwd: existing } : { ...going, create: shown.name, typed: true });
        close();
        after.done();
      } catch (err) {
        if (err.exists) { existing = err.path; draw(); } else draw(err.message, true);
      } finally { busy = false; }
    }

    /** @returns {boolean} whether the key was the sheet's: while it is up, every key is */
    function onKey(event) {
      if (!isOpen()) return false;
      if (event.key === 'Escape') { close(); return true; }
      if (event.key === 'Enter' && !event.isComposing) { make(); return true; }
      return event.altKey;
    }

    input.addEventListener('input', () => { existing = ''; draw(); });
    $('newp').addEventListener('mousedown', (event) => { if (event.target === $('newp')) close(); });
    $('newp-keys').innerHTML = HINTS.map(([keys, does]) => `<span><b>${escapeHtml(keys)}</b> ${escapeHtml(does)}</span>`).join('');

    return { open, close, isOpen, onKey };
  }

  root.FlaudeNewProject = { create };
})(self);
