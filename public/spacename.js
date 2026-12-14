/**
 * Alt+Shift+R: the workspace being looked at gets a name, typed in place on the bar. Enter keeps it, Esc or
 * leaving the field lets it go, an empty field takes the name away. The bar is not redrawn while the field is up.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlaudeSpaceName = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX = 40;

  /**
   * @param {Document} doc
   * @param {{bar:HTMLElement, given:(n:number)=>string, keep:(n:number, name:string)=>void, done:()=>void}} deps
   *   given: the name a workspace has now; keep: called with what Enter kept; done: the field is gone
   */
  function create(doc, { bar, given, keep, done }) {
    let editing = 0;

    function close(n, name) {
      const field = bar.querySelector('.wsname');
      editing = 0;
      if (field) field.remove();
      if (name !== null) keep(n, name);
      done();
    }

    function open(n) {
      const mark = bar.querySelector(`.ws[data-n="${n}"]`);
      if (!mark || editing) return;
      editing = n;
      const field = doc.createElement('input');
      field.className = 'wsname';
      field.value = given(n);
      field.maxLength = MAX;
      field.placeholder = `工作區 ${n} 的名字`;
      field.setAttribute('aria-label', `工作區 ${n} 的名字，Enter 留下，Esc 取消`);
      field.spellcheck = false;
      mark.after(field);
      field.addEventListener('keydown', (event) => {
        // The page's own keys wait while a name is typed: Enter and Esc are this field's.
        event.stopPropagation();
        if (event.key === 'Enter') { event.preventDefault(); close(n, field.value); }
        else if (event.key === 'Escape') { event.preventDefault(); close(n, null); }
      });
      field.addEventListener('blur', () => { if (editing === n) close(n, null); });
      field.focus();
      field.select();
    }

    return { open, isOpen: () => Boolean(editing) };
  }

  return { create, MAX };
});
