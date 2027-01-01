// How a notebook looks while it changes tabs (web/page/handover.ts `taking`): its cells can't be edited for a moment, what is
// typed meanwhile isn't kept, and the person sees both from the first moment.  If something typed wasn't kept, a line says so for
// a while after: the change may be over before anything of it was painted.
const AFTER = 2000;

/** The cells in `view` shown so, and one line that says it, or no more. */
export function takingMark(view: HTMLElement) {
  let note: HTMLElement | null = null, later: ReturnType<typeof setTimeout> | undefined;
  return (on: boolean, refused = false) => {
    view.classList.toggle("taking-over", on);
    clearTimeout(later);
    if (!on && refused && note) {
      note.textContent = "Changing tabs: what you typed just now wasn't kept.";
      later = setTimeout(() => { note?.remove(); note = null; }, AFTER);
      return;
    }
    note?.remove();
    note = null;
    if (!on) return;
    if (!document.getElementById("taking-over-css")) {
      const css = document.createElement("style");
      css.id = "taking-over-css";
      css.textContent = ".taking-over .cell{opacity:.5;cursor:progress}.taking-over .cell textarea{caret-color:transparent;cursor:progress}.taking-over-note{position:fixed;z-index:9;top:40%;left:50%;transform:translateX(-50%);padding:6px 12px;border:1px solid var(--line,#999);border-radius:6px;font-size:13px;color:var(--fg,CanvasText);background:var(--cell,Canvas);pointer-events:none}";
      document.head.append(css);
    }
    note = document.createElement("div");
    note.className = "taking-over-note";
    note.setAttribute("role", "status");
    note.textContent = "Changing tabs: this notebook can't be edited for a moment, and what you type now isn't kept.";
    document.body.append(note);
  };
}
