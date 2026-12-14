/**
 * 開新專案: the name of a new project, typed in a sheet in the picker's style, with the full path it will be
 * under it as he types (the parent dim, the name in the accent). A name is offered from the chat, selected, so
 * Enter alone is usually enough and typing replaces it. Nothing is red before he has typed something unusable. Enter makes the folder and carries the chat there (the server makes it, and only on
 * this Enter: `typed`). A name already taken is not made again: it says so, and Enter goes there instead.
 */
(function (root) {
  const { newPath } = root.FlaudeOffer;
  const { suggestName, pathView, enterDoes } = root.FlaudeNewName;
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

    let known = false;

    function draw(said, bad) {
      const line = $('newp-path');
      if (said || existing) {
        line.textContent = said || `已經有 ${existing} 了：Enter 改到那裡做事`;
        line.className = `newp-path${bad ? ' bad' : ''}${existing && !said ? ' there' : ''}`;
        return;
      }
      // Before the parent is known there is nothing to say yet, and nothing wrong.
      if (!known) { line.innerHTML = '<span class="np">…</span>'; line.className = 'newp-path'; return; }
      const view = pathView(place.parent, place.sep, input.value);
      line.className = `newp-path${view.state === 'bad' ? ' bad' : ''}`;
      line.title = view.state === 'ok' ? newPath(place.parent, place.sep, input.value).path : place.parent;
      line.innerHTML = view.state === 'bad' ? escapeHtml(view.error)
        : `<span class="np">${escapeHtml(view.parent)}</span>${view.name ? `<span class="nn">${escapeHtml(view.name)}</span>` : '<span class="np">…</span>'}`;
    }

    function shake() {
      const field = $('newp').querySelector('.newp-field');
      field.classList.remove('shake');
      // Read the layout so the animation starts again when it is asked for twice.
      void field.offsetWidth;
      field.classList.add('shake');
    }

    function close() {
      if (!isOpen()) return;
      $('newp').hidden = true;
      chat = null;
      then = null;
      onClose();
    }

    /** @param {{id:string, name:string}} summary the chat  @param {{done:Function, failed:Function}} after */
    /** @param {{id:string, name:string}} summary the chat  @param {{done:Function}} after  @param {string} [answer] its latest answer, for a name */
    async function open(summary, after, answer = '') {
      chat = summary;
      then = after;
      existing = '';
      known = false;
      input.value = suggestName({ title: summary.name, answer });
      $('newp').hidden = false;
      draw();
      input.focus();
      input.select();
      try { place = await get('/api/newproject'); known = true; } catch (err) { onNotice(err.message); }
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
      if (event.key === 'Enter' && !event.isComposing) {
        const does = enterDoes({ value: input.value, repeat: event.repeat });
        if (does === 'make') make();
        else if (does === 'shake') shake();
        return true;
      }
      return event.altKey;
    }

    input.addEventListener('input', () => { existing = ''; draw(); });
    $('newp').addEventListener('mousedown', (event) => { if (event.target === $('newp')) close(); });
    $('newp-keys').innerHTML = HINTS.map(([keys, does]) => `<span><b>${escapeHtml(keys)}</b> ${escapeHtml(does)}</span>`).join('');

    return { open, close, isOpen, onKey };
  }

  root.FlaudeNewProject = { create };
})(self);
