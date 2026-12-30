// A Markdown, LaTeX or text file just made, from any menu (Home's New, the Files tree's "+", ⋯ and right-click), opens ready
// to type in, the caret in its text. One rule for all of them, called as its tab opens (tabs.ts, `made`), whichever view
// shows it. (A new notebook takes what is typed meanwhile too: early-words.ts.) A file that is only opened never takes the
// caret from where the person is.
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import { hostKey, shownHost } from "./pane";

/** What is typed in there, once it's ready: null, not yet. A LaTeX document's is in the frame of its editor. */
function field(el: HTMLElement): HTMLElement | null {
  const frame = el.querySelector<HTMLIFrameElement>("iframe.tex-frame"), root: ParentNode | null | undefined = frame ? frame.contentDocument : el;
  const f = root?.querySelector<HTMLElement>(frame ? ".tex-page[data-view] .tex-src" : `.code-edit textarea, textarea.code-edit, .mb-edit textarea, [contenteditable="true"]`);
  return f && f.getClientRects().length && !(f as HTMLTextAreaElement).readOnly ? f : null;
}
/** Whether the person types somewhere else, or has a dialog open: the caret stays theirs. */
function elsewhere(el: HTMLElement): boolean {
  const a = document.activeElement;
  return !!document.querySelector("dialog[open]") || (!!a && !el.contains(a) && (a.tagName === "IFRAME" || !!a.closest("input, textarea, select, [contenteditable]")));
}

const WAIT_MS = 20_000;
let nth = 0;
/** The caret put in `a`, just made and opened in `thread`, as soon as it can be typed in; never once the person pressed
 *  anywhere meanwhile, types elsewhere, or another file is shown. A whiteboard and a whitespace have no text to begin in. */
export async function caretIn(thread: Thread, a: Artifact): Promise<void> {
  if (a.kind === "board" || a.kind === "notebook" || /\.(ipynb|space\.json|board\.json)$/i.test(a.path ?? "")) return;
  const key = hostKey(thread.id, a.id), n = ++nth, till = Date.now() + WAIT_MS;
  let over = false, asked = false;
  const press = () => (over = true);
  addEventListener("pointerdown", press, true);
  try {
    while (!over && n === nth && Date.now() < till) {
      const h = shownHost();
      if (h?.key !== key) { if (h) return; } else {
        if (elsewhere(h.el)) return;
        // (text, shown to be read: edited, as its own button has it)
        const edit = asked ? null : [...h.el.querySelectorAll<HTMLButtonElement>(".mode-toggle")].find((b) => b.getClientRects().length && !b.disabled && b.textContent === "✎ Edit");
        if (edit) { asked = true; edit.click(); }
        // (the plain Markdown editor: a block of it is written in once it's pressed)
        const block = !edit && [...h.el.querySelectorAll<HTMLElement>(".mb.doc .mb-block")].find((b) => b.getClientRects().length);
        if (block && !field(h.el) && !elsewhere(h.el)) block.click();
        const f = field(h.el);
        if (over || n !== nth || shownHost() !== h || elsewhere(h.el)) return;
        if (f) return put(f);
      }
      await new Promise((r) => setTimeout(r, 40));
    }
  } finally { removeEventListener("pointerdown", press, true); }
}
function put(f: HTMLElement) {
  f.focus();
  // (a LaTeX document's: on the empty line between its \begin and \end)
  const t = f as HTMLTextAreaElement, i = f.classList.contains("tex-src") ? t.value.indexOf("\\begin{document}\n\n") : -1;
  if (i >= 0) { const at = i + "\\begin{document}\n".length; t.setSelectionRange(at, at); }
}
