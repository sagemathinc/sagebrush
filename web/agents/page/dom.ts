// The Agents page (web/agents/page.ts): its small DOM helpers.
import { uiNext } from "./ui-flag";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const setText = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; };

/** The least room beside the side panel a message is put in (the panel lies over a phone's page, with less than this). */
const TOAST_ROOM = 260;
let toastTimer = 0, boxSeen: ResizeObserver | undefined;
/** The last line with a button (Undo), and till when: another message meanwhile goes above it, and never takes it away. */
let offer: { line: HTMLElement; until: number; near: boolean } | null = null;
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
 *  panel's foot, out of the document's way, with its ✕ (the prototype's toast); `files`: it's of the files, as the last
 *  Undo is, which it may have ended (what was deleted is put back, or wasn't): in that one's place. */
export function toast(text: string, ms = 1500, action?: { label: string; run: () => unknown }, near = false, files = false) {
  if (hushed()) return;
  const t = $("#toast");
  // (the next UI, whose Files tree says its messages here: read out by a screen reader, as they were in a box of their own)
  if (uiNext()) t.setAttribute("role", "status");
  const kept = !action && !near && !files && offer && !t.hidden && Date.now() < offer.until ? offer : null;
  const line = Object.assign(document.createElement("div"), { textContent: text });
  for (const x of [...t.childNodes]) if (x !== kept?.line) x.remove();
  t.prepend(line);
  offer = action ? { line, until: Date.now() + ms, near } : kept;
  // (where that one is, which doesn't move)
  if (kept) near = kept.near;
  // (near: at the foot of the side panel, out of the document's way, closed with its ✕ or by itself (a transfer's end:
  //  William, Dec 19, the progress toast sat "right in the middle of the document I'm looking at"))
  t.classList.toggle("near", near);
  const beside = Math.max(0, Math.round(($("nav.side") as HTMLElement | null)?.getBoundingClientRect().right ?? 0)) + 12, left = innerWidth - beside - 12 < TOAST_ROOM ? 12 : beside;
  // (else over the middle of the chat, or of what's in its place; not of the window, which is over a document's edge)
  const at = near || !uiNext() ? null : ["main", "#artifacts", "#home", "#board-page"].map((s) => $(s)?.getBoundingClientRect()).find((r) => r && r.width >= TOAST_ROOM && r.height > 0);
  t.style.left = near ? `${left}px` : at ? `${Math.round((Math.max(0, at.left) + Math.min(innerWidth, at.right)) / 2)}px` : "";
  t.style.width = at ? "max-content" : "";
  t.style.maxWidth = near ? `${Math.min(420, innerWidth - left - 12)}px` : at ? `${Math.round(Math.min(innerWidth, at.right) - Math.max(0, at.left)) - 24}px` : "";
  if (near) { const x = Object.assign(document.createElement("button"), { type: "button", className: "toast-x", textContent: "✕", title: "Close" }); x.setAttribute("aria-label", "Close"); x.onclick = () => { if (kept) line.remove(); else t.hidden = true; }; line.append(x); }
  if (action) { const b = Object.assign(document.createElement("button"), { type: "button", className: "toast-act", textContent: action.label }); b.onclick = () => { t.hidden = true; void action.run(); }; line.append(b); }
  t.hidden = false;
  clearOfBox();
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    const left = kept ? kept.until - Date.now() : 0;
    if (left <= 0) { t.hidden = true; return; }
    line.remove();
    toastTimer = window.setTimeout(() => (t.hidden = true), left);
  }, ms);
}
/** What `toast` said is over, if it still stands there; an Undo beside it stays its time. */
export function toastOver(text: string) {
  // (its words alone: a ✕ may stand beside them)
  const t = $("#toast"), line = [...t.children].find((x) => x !== offer?.line && x.firstChild?.nodeValue === text);
  if (!line || t.hidden) return;
  line.remove();
  if (!t.childElementCount) t.hidden = true;
}

let hush = 0;
const hushed = () => Date.now() < hush;
export { CLOSE_MENUS } from "./close-menus";
/** What is said at the page's foot goes, and nothing is said there for `ms` (page/signed-out.ts). */
export function hushToasts(ms: number) {
  hush = Date.now() + ms;
  for (const id of ["toast", "kept-said"]) { const t = document.getElementById(id); if (t) { t.hidden = true; t.replaceChildren(); } }
  removeEventListener("beforeunload", askToCopy);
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
function askToCopy(e: BeforeUnloadEvent) {
  e.preventDefault(); e.returnValue = "";
}
/** Where a closed file's text is, said for eight seconds: a line each, so that of several closed at once none is lost to
 *  the next one's (or to another message); four seconds more for each. `open`: shows that copy (`label`: what it does, if
 *  something else). */
export function toastKept(text: string, open?: (() => unknown) | { copy: string }, label = "Open") {
  if (hushed()) return;
  let t = document.getElementById("kept-said");
  if (!t) {
    t = Object.assign(document.createElement("div"), { id: "kept-said", hidden: true });
    t.setAttribute("role", "status");
    $("#toast").before(t);
  }
  const box = t, close = () => { box.hidden = true; removeEventListener("beforeunload", askToCopy); };
  if (box.hidden) {
    const x = Object.assign(document.createElement("button"), { type: "button", className: "toast-x", textContent: "✕", title: "Close", onclick: close });
    x.setAttribute("aria-label", "Close");
    box.replaceChildren(x);
    box.hidden = false;
  }
  const line = Object.assign(document.createElement("div"), { className: "kept-line" });
  line.append(Object.assign(document.createElement("span"), { textContent: text }));
  const update = () => {
    clearTimeout(keptTimer);
    if (box.hidden) return;
    if (box.querySelector(".to-copy")) addEventListener("beforeunload", askToCopy);
    else {
      removeEventListener("beforeunload", askToCopy);
      keptTimer = window.setTimeout(close, 4000 + 4000 * box.querySelectorAll(".kept-line").length);
    }
  };
  const remove = () => { line.remove(); if (!box.querySelector(".kept-line")) close(); else update(); };
  // The only copy may be here. Leave it until dismissed or copied, even when the clipboard is unavailable.
  if (open && typeof open !== "function") line.classList.add("to-copy");
  if (open) line.append(Object.assign(document.createElement("button"), { type: "button", className: "toast-act", textContent: label, onclick: async () => {
    if (typeof open === "function") { remove(); void open(); return; }
    try { await navigator.clipboard.writeText(open.copy); remove(); }
    catch {
      const field = Object.assign(document.createElement("textarea"), { readOnly: true, value: open.copy, ariaLabel: "What you typed" });
      field.style.cssText = "display:block; width:min(460px, 70vw); font-size:16px";
      line.replaceChildren("Couldn't copy. Select and copy the text here.", field);
      field.select();
    }
  } }));
  box.append(line);
  update();
}
