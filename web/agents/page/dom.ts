// The Agents page (web/agents/page.ts): its small DOM helpers.

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const setText = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; };

let toastTimer = 0;
/** A line for a moment at the foot of the page; with `action`, a button of its own (Undo); `near`: beside the side
 *  panel's foot, out of the document's way, with its ✕ (the prototype's toast). */
export function toast(text: string, ms = 1500, action?: { label: string; run: () => unknown }, near = false) {
  const t = $("#toast");
  t.textContent = text;
  // (near: at the foot of the side panel, out of the document's way, closed with its ✕ or by itself (a transfer's end:
  //  William, Dec 19, the progress toast sat "right in the middle of the document I'm looking at"))
  t.classList.toggle("near", near);
  t.style.left = near ? `${Math.round(($("nav.side") as HTMLElement | null)?.getBoundingClientRect().right ?? 0) + 12}px` : "";
  if (near) { const x = Object.assign(document.createElement("button"), { type: "button", className: "toast-x", textContent: "✕", title: "Close" }); x.setAttribute("aria-label", "Close"); x.onclick = () => { t.hidden = true; }; t.append(x); }
  if (action) { const b = Object.assign(document.createElement("button"), { type: "button", className: "toast-act", textContent: action.label }); b.onclick = () => { t.hidden = true; void action.run(); }; t.append(b); }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), ms);
}
