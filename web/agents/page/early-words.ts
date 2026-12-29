// What the person types while a new notebook is still being made, read and drawn: a box of its own, that nobody sees, has the
// cursor from the press on, and what is in it goes into the notebook's first cell, with the cursor. (Typed into the page
// itself it would be lost; and a box takes what a composition or a paste gives, which keys alone don't.)
import { toastKept } from "./dom";

export type EarlyWords = {
  /** what was typed is put into this field, and the cursor too, unless the person has put it elsewhere (or `stay`) */
  into(field: HTMLTextAreaElement, stay?: boolean): Promise<void>;
  /** no field will take it, as it couldn't be made or shown: what was typed is offered to the person */
  lost(): void;
};

export function earlyWords(label: string, box = document.createElement("textarea")): EarlyWords {
  // (as large as an iPhone wants a field's letters, or it enlarges the page; and no keyboard comes up on a phone for it)
  Object.assign(box, { className: "vh", spellcheck: false, autocapitalize: "off", inputMode: "none", tabIndex: -1 });
  box.style.cssText = "position: fixed; top: 0; left: 0; font-size: 16px";
  box.setAttribute("autocomplete", "off");
  box.setAttribute("aria-label", label);
  let open = true, composed: (() => void) | null = null, composing = !!box.dataset.composing;
  box.addEventListener("compositionstart", () => { composing = true; });
  box.addEventListener("compositionend", () => { composing = false; composed?.(); });
  // Plain Enter and Tab in a new code cell (notebook.js, editKey). Leave the input method's keys alone.
  box.onkeydown = (e) => {
    if (composing || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || (e.key !== "Tab" && e.key !== "Enter")) return;
    const v = box.value, p = box.selectionStart, line = v.slice(v.lastIndexOf("\n", p - 1) + 1, p);
    let indent = /^[ \t]*/.exec(line)![0];
    if (/:\s*(#.*)?$/.test(line)) indent += "    ";
    else if (/^\s*(return|pass|break|continue|raise)\b/.test(line) && !v.slice(box.selectionEnd).split("\n", 1)[0]) indent = indent.slice(0, -4);
    e.preventDefault();
    const insert = e.key === "Tab" ? "    " : "\n" + indent;
    if (!document.execCommand?.("insertText", false, insert)) box.setRangeText(insert, p, box.selectionEnd, "end");
  };
  // (a press on something that takes no cursor, as the notebook not drawn yet: it stays here)
  box.addEventListener("blur", () => setTimeout(() => { if (open && document.activeElement === document.body && document.hasFocus()) box.focus({ preventScroll: true }); }));
  if (!box.isConnected) { document.body.append(box); box.focus({ preventScroll: true }); }
  const leave = (e: BeforeUnloadEvent) => { if (box.value) { e.preventDefault(); e.returnValue = ""; } };
  addEventListener("beforeunload", leave);
  const end = () => { open = false; removeEventListener("beforeunload", leave); box.remove(); return box.value; };
  return {
    lost() {
      if (!open) return;
      const text = end(), shown = text.trim();
      if (text) toastKept(`What you typed isn't in a notebook: ${shown.length > 80 ? `${shown.slice(0, 80)}…` : shown || "white space"}`, { copy: text }, "Copy it");
    },
    async into(field, stay = false) {
      if (!open) return;
      if (composing) await new Promise<void>((r) => (composed = r));
      // The tab may have closed while the input method was still using the box.
      if (!field.isConnected) return this.lost();
      const at = document.activeElement, mine = !stay && (at === box || at === document.body), text = box.value;
      const { selectionStart: from, selectionEnd: to, selectionDirection: way } = box;
      end();
      if (mine) field.focus();
      if (!text) return;
      const before = field.selectionStart;
      // (as if typed there, so Undo takes it back; where the browser doesn't do that, or the cursor is elsewhere, put in)
      if (!(mine && document.activeElement === field && document.execCommand?.("insertText", false, text))) {
        field.setRangeText(text, field.selectionStart, field.selectionEnd, "end");
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      // (the cursor, or what was selected, where it was in those words: it may have been moved back in them)
      if (mine && document.activeElement === field) field.setSelectionRange(before + from, before + to, way);
    },
  };
}
