/**
 * The type panel (Alt+Y), after Omarchy's font menu: a short list of faces and a preview. Up and down
 * change the face, left and right the size, and the whole page changes as you go; Enter keeps it,
 * Esc puts back what was there. The choice is remembered in this browser.
 */
(function (root) {
  const { FACES, DEFAULT, stackOf, readChoice, stepFace, stepSize, zoomOf } = root.FlaudeFonts;
  const { escapeHtml } = root.FlaudeMd;
  const KEY = 'flaude.type';
  const PROBE = 'mmmmmmmmmmlli 0O 中文字';
  const PREVIEW = '<p class="lead"><strong>快取放在反向代理那一層最划算：</strong>同一個網址回的內容一樣，就不該每次重組。</p>'
    + '<p>中文和 English 混排，粗細、大小、行距要像同一個人寫的；標點（，、。：；「」）不撐開一行。</p>'
    + '<p>The quick brown fox jumps over the lazy dog. <code>0O 1lI |{}[]() =&gt; != ===</code></p>'
    + '<pre>function cached(handler, seconds = 60) {\n  return (req, res) =&gt; handler(req, res); // 快取 60 秒\n}\n\n┌────────┬────────┐   public/\n│ before │ after  │   ├── tiles.js\n├────────┼────────┤   └── vendor/\n│ 420 ms │   3 ms │       └── fonts/\n└────────┴────────┘</pre>';

  /** Is a face installed here? A word set in it is as wide as the fallback's only when it is not. */
  function installed(doc, family) {
    const ctx = doc.createElement('canvas').getContext('2d');
    const width = (font) => { ctx.font = `72px ${font}`; return ctx.measureText(PROBE).width; };
    return family.split(',').map((name) => name.trim()).some((name) =>
      width(`${name}, monospace`) !== width('monospace') || width(`${name}, serif`) !== width('serif'));
  }

  /**
   * @param {{onClose:()=>void, onMotion?:()=>void}} deps onClose: the panel is gone, the keyboard goes back to where it was;
   *   onMotion: M, movement on or off (kept in the workspace, not here)
   */
  function create(doc, { onClose, onMotion = () => {} }) {
    const $ = (id) => doc.getElementById(id);
    const has = FACES.filter((face) => face.vendored || installed(doc, face.family)).map((face) => face.id);
    const stored = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
    let choice = readChoice(stored(), has);
    let kept = choice;
    // A face a theme brings, shown while that theme is being looked at; '' when there is none.
    let peeked = '';

    function apply() {
      doc.documentElement.style.setProperty('--mono', stackOf(peeked || choice.face));
      doc.documentElement.style.setProperty('--z', String(zoomOf(choice.size)));
    }

    function draw() {
      $('type-faces').innerHTML = FACES.filter((face) => has.includes(face.id)).map((face) =>
        `<div class="tf${face.id === choice.face ? ' on' : ''}" data-face="${escapeHtml(face.id)}"><span>${escapeHtml(face.name)}</span>`
        + `<span class="dim">${face.vendored ? '內建' : '這台有'}</span></div>`).join('');
      $('type-size').textContent = `${choice.size} px${choice.size === DEFAULT.size ? '（預設）' : ''}`;
    }

    function set(next) {
      choice = next;
      apply();
      draw();
    }

    const isOpen = () => !$('type').hidden;
    function open() {
      kept = choice;
      peeked = '';
      apply();
      // The line being typed in must not hear the panel's Enter as "send".
      if (doc.activeElement && doc.activeElement !== doc.body) doc.activeElement.blur();
      $('type').hidden = false;
      draw();
    }

    /** @param {boolean} keep Enter keeps what is shown; Esc puts back what was there when the panel opened */
    function close(keep) {
      $('type').hidden = true;
      if (!keep) set(kept);
      else try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* shown now, not remembered */ }
      onClose();
    }

    /** @returns {boolean} whether the key was the panel's */
    function onKey(event) {
      if (!isOpen() || event.altKey || event.ctrlKey || event.metaKey) return false;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') set({ ...choice, face: stepFace(has, choice.face, event.key === 'ArrowDown' ? 1 : -1) });
      else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') set({ ...choice, size: stepSize(choice.size, event.key === 'ArrowRight' ? 1 : -1) });
      else if (event.key === 'Enter') close(true);
      else if (event.key === 'Escape') close(false);
      else if (event.key === '0') set({ ...choice, size: DEFAULT.size });
      else if (event.key === 'm' || event.key === 'M') onMotion();
      // Anything else typed while the panel is up goes nowhere: it is not for the line behind it.
      return true;
    }

    $('type-preview').innerHTML = PREVIEW;
    $('type-faces').addEventListener('click', (event) => {
      const row = event.target.closest('.tf');
      if (row) set({ ...choice, face: row.dataset.face });
    });
    $('type').addEventListener('mousedown', (event) => { if (event.target === $('type')) close(false); });
    apply();

    /** A theme's typeface, looked at with the theme. Faces this machine cannot show are passed over. */
    function peekFace(id) {
      const face = has.includes(id) ? id : '';
      if (face === peeked) return;
      peeked = face;
      apply();
    }

    /** A theme was kept and it brings a typeface: that is the face now, as if chosen here. */
    function keepFace(id) {
      peeked = '';
      if (has.includes(id)) {
        choice = { ...choice, face: id };
        try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* shown now, not remembered */ }
      }
      apply();
    }

    /** What the workspace says about movement, shown under the size. */
    const showMotion = (on) => { $('type-motion').textContent = on ? '開' : '關'; };

    return { isOpen, onKey, peekFace, keepFace, showMotion, toggle: () => (isOpen() ? close(false) : open()), close: () => { if (isOpen()) close(false); } };
  }

  root.FlaudeType = { create };
})(self);
