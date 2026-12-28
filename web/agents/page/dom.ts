// The Agents page (web/agents/page.ts): its small DOM helpers.
import { uiNext } from "./ui-flag";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const setText = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; };

/** The least room beside the side panel a message is put in (the panel lies over a phone's page, with less than this). */
const TOAST_ROOM = 260;
let toastTimer = 0, boxSeen: ResizeObserver | undefined;
/** The message shown, above the chat's box and what else is under the messages, if it would lie over them; again as they
 *  grow or shrink (the next UI). */
function clearOfBox() {
  const t = $("#toast"), log = document.querySelector("#log"), box = document.querySelector(".composer-wrap .composer");
  if (!uiNext() || t.hidden || !log || !box) return;
  if (!boxSeen) (boxSeen = new ResizeObserver(clearOfBox)).observe(log);
  t.style.bottom = "";
  const end = log.getBoundingClientRect(), b = box.getBoundingClientRect(), r = t.getBoundingClientRect();
  if (end.height && b.width && r.bottom > end.bottom - 8 && r.right > b.left && r.left < b.right) t.style.bottom = `${Math.round(innerHeight - end.bottom + 8)}px`;
}
/** A line for a moment at the foot of the page; with `action`, a button of its own (Undo); `near`: beside the side
 *  panel's foot, out of the document's way, with its ✕ (the prototype's toast). */
export function toast(text: string, ms = 1500, action?: { label: string; run: () => unknown }, near = false) {
  if (hushed()) return;
  const t = $("#toast");
  // (the next UI, whose Files tree says its messages here: read out by a screen reader, as they were in a box of their own)
  if (uiNext()) t.setAttribute("role", "status");
  t.textContent = text;
  // (near: at the foot of the side panel, out of the document's way, closed with its ✕ or by itself (a transfer's end:
  //  William, Dec 19, the progress toast sat "right in the middle of the document I'm looking at"))
  t.classList.toggle("near", near);
  const beside = Math.max(0, Math.round(($("nav.side") as HTMLElement | null)?.getBoundingClientRect().right ?? 0)) + 12, left = innerWidth - beside - 12 < TOAST_ROOM ? 12 : beside;
  // (else over the middle of the chat, or of what's in its place; not of the window, which is over a document's edge)
  const at = near || !uiNext() ? null : ["main", "#artifacts", "#home", "#board-page"].map((s) => $(s)?.getBoundingClientRect()).find((r) => r && r.width >= TOAST_ROOM && r.height > 0);
  t.style.left = near ? `${left}px` : at ? `${Math.round((Math.max(0, at.left) + Math.min(innerWidth, at.right)) / 2)}px` : "";
  t.style.width = at ? "max-content" : "";
  t.style.maxWidth = near ? `${Math.min(420, innerWidth - left - 12)}px` : at ? `${Math.round(Math.min(innerWidth, at.right) - Math.max(0, at.left)) - 24}px` : "";
  if (near) { const x = Object.assign(document.createElement("button"), { type: "button", className: "toast-x", textContent: "✕", title: "Close" }); x.setAttribute("aria-label", "Close"); x.onclick = () => { t.hidden = true; }; t.append(x); }
  if (action) { const b = Object.assign(document.createElement("button"), { type: "button", className: "toast-act", textContent: action.label }); b.onclick = () => { t.hidden = true; void action.run(); }; t.append(b); }
  t.hidden = false;
  clearOfBox();
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), ms);
}

let hush = 0;
const hushed = () => Date.now() < hush;
export { CLOSE_MENUS } from "./close-menus";
/** What is said at the page's foot goes, and nothing is said there for `ms` (page/signed-out.ts). */
export function hushToasts(ms: number) {
  hush = Date.now() + ms;
  for (const id of ["toast", "kept-said"]) { const t = document.getElementById(id); if (t) { t.hidden = true; t.replaceChildren(); } }
  if (Date.now() < sureTill) again();
}
let sureTill = 0, again = () => {};
/** `toast`, for what must be heard and names nothing of anybody's: where that is hushed, or hushed as it's said, it's said
 *  once the hush is over. */
export function toastSure(text: string, ms: number) {
  sureTill = Date.now() + ms;
  again = () => void setTimeout(() => toastSure(text, ms), hush - Date.now() + 20);
  if (hushed()) again(); else toast(text, ms);
}

let keptTimer = 0;
/** Where a closed file's text is, said for eight seconds: a line each, so that of several closed at once none is lost to
 *  the next one's (or to another message); four seconds more for each. `open`: shows that copy (`label`: what it does, if
 *  something else). */
export function toastKept(text: string, open?: () => unknown, label = "Open") {
  if (hushed()) return;
  let t = document.getElementById("kept-said");
  if (!t) {
    t = Object.assign(document.createElement("div"), { id: "kept-said", hidden: true });
    t.setAttribute("role", "status");
    $("#toast").before(t);
  }
  const box = t, close = () => { box.hidden = true; };
  if (box.hidden) {
    const x = Object.assign(document.createElement("button"), { type: "button", className: "toast-x", textContent: "✕", title: "Close", onclick: close });
    x.setAttribute("aria-label", "Close");
    box.replaceChildren(x);
    box.hidden = false;
  }
  const line = Object.assign(document.createElement("div"), { className: "kept-line" });
  line.append(Object.assign(document.createElement("span"), { textContent: text }));
  if (open) line.append(Object.assign(document.createElement("button"), { type: "button", className: "toast-act", textContent: label, onclick: () => { line.remove(); if (!box.querySelector(".kept-line")) close(); void open(); } }));
  box.append(line);
  clearTimeout(keptTimer);
  keptTimer = window.setTimeout(close, 4000 + 4000 * box.querySelectorAll(".kept-line").length);
}
