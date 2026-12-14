/**
 * What is installed, put together for the page: the sheet (public/kitsheet.js), the bar's marks
 * (public/marks.js) and the windows beside Flaude (public/webwin.js), all drawn from one view that the
 * server sends whenever it changes (the `installed` event).
 */
(function (root) {
  const { marksHtml, nextChange } = root.FlaudeMarks;

  /** @param {{get:Function, post:Function, onNotice:(message:string)=>void, onClose:()=>void}} deps */
  function create(doc, { get, post, onNotice, onClose }) {
    const holder = doc.getElementById('marks');
    const web = root.FlaudeWebWin.createWebWin(root);
    let view = { things: [], problems: [], status: {}, trouble: {}, lit: {} };
    let relight = 0;

    function openThing(thing) {
      const opened = web.open(thing);
      if (!opened.ok) onNotice(opened.error);
    }

    const sheet = root.FlaudeKitSheet.create(doc, { post, onNotice, onClose, openThing });

    function drawMarks() {
      const html = marksHtml(view, Date.now());
      if (holder.dataset.html !== html) { holder.innerHTML = html; holder.dataset.html = html; }
      clearTimeout(relight);
      const wait = nextChange(view, Date.now());
      if (wait) relight = setTimeout(drawMarks, wait + 20);
    }

    function setView(next) {
      view = next || view;
      sheet.setView(view);
      drawMarks();
    }

    holder.addEventListener('click', (event) => {
      const mark = event.target.closest('.mk');
      if (!mark) return;
      const thing = view.things.find((one) => one.name === mark.dataset.name);
      if (thing && thing.open) openThing(thing);
      else sheet.open();
    });

    get('/api/installed').then(setView, () => {});

    return {
      setView, onKey: sheet.onKey, isOpen: sheet.isOpen,
      toggle: () => (sheet.isOpen() ? sheet.close() : sheet.open()),
      view: () => view,
    };
  }

  root.FlaudeKit = { create };
})(self);
