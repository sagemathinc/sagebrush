// The next UI on a phone (a window at most 480 px wide): nearly all of the screen is the chat's (#28150). Above it one row:
// the list, whom a message goes to, New chat, Turns | Chat, and "…" for every other button of the bars. An open turn has no bar of
// its own: the two round arrows go up and down in it and on to the next, with its number beside them. Under it the message
// box is one row while there's nothing in it. (The looks: index.html, "a phone:". A wider window has none of this.)
import { $ } from "./dom";
import { hooks } from "./hooks";
import { editor } from "./state";
import { menuKeys } from "./sidebar";
import type { Thread, Turn } from "../../workspace/agent-chat/events";
import { uiNext } from "./ui-flag";

const PHONE = typeof matchMedia === "undefined" ? null : matchMedia("(max-width: 480px)");
export const phone = () => !!PHONE?.matches && uiNext();
const bar = (sel: string) => document.querySelector<HTMLButtonElement>(`#reader-bar ${sel}`);

// ---- the arrows, in an open turn
/** On a phone with a turn open: whether there's one before it and one after it, and which it is; else null. */
export function phoneTurn(): { prev: boolean; next: boolean; at: string } | null {
  if (!phone() || !document.body.classList.contains("reader-item")) return null;
  const on = (sel: string) => { const b = bar(sel); return !!b && !b.disabled; }, state = document.querySelector("#reader-bar .rb-state")?.textContent?.trim();
  return { prev: on(".rb-prev"), next: on(".rb-next"), at: [(document.querySelector("#reader-bar .rb-pos")?.textContent ?? "").replace(/^Turn /, ""), state].filter(Boolean).join(" · ") };
}
export const stepTurn = (by: -1 | 1) => bar(by < 0 ? ".rb-prev" : ".rb-next")?.click();

let quiet = 0;
/** The arrows are seen for a moment (scrolled, touched, something new came), then not, where they would lie on text. */
export function wakeArrows() {
  const at = document.querySelector<HTMLElement>(".to-end-at");
  if (!at) return;
  clearTimeout(quiet);
  at.classList.remove("rest");
  quiet = window.setTimeout(() => at.classList.add("rest"), 1500);
}

// ---- "…"
type Item = { t: string; run: () => void };
/** What's in the bars and not on the row, by the buttons themselves: their words, and pressed for the person. */
function items(): Item[][] {
  const words = (b: HTMLElement) => (b.id === "arts-top" ? (b.textContent ?? "").replace("☰", "").trim() : (b.getAttribute("aria-label") || b.textContent || b.title).trim());
  const all = (sel: string) => [...document.querySelectorAll<HTMLButtonElement>(sel)].filter((b) => !b.hidden && !b.disabled && !b.classList.contains("mark-none") && words(b)).map((b) => ({ t: words(b), run: () => b.click() }));
  const turn: Item[] = [];
  if (phoneTurn()) {
    const star = bar(".rb-star"), mark = bar(".rb-mark"), un = bar(".rb-unreadn");
    if (un && !un.hidden) turn.push({ t: `Next unread turn (${un.firstChild?.textContent ?? ""})`, run: () => un.click() });
    if (star) turn.push({ t: star.getAttribute("aria-pressed") === "true" ? "Remove this turn's star" : "Star this turn", run: () => star.click() });
    if (mark) turn.push({ t: "Mark this turn unread", run: () => mark.click() });
  }
  const sw = document.querySelector<HTMLElement>("main > .top .rd-toggle");
  // (a header too narrow for both has the other of Turns and Chat here; in an open turn, the way back to the list)
  const views: Item[] = sw && !sw.hidden && !sw.getClientRects().length ? [...sw.querySelectorAll<HTMLButtonElement>("button[data-view]")].filter((b) => b.getAttribute("aria-pressed") !== "true" || (b.dataset.view === "turns" && !!phoneTurn())).map((b) => ({ t: b.dataset.view === "turns" ? "Turns" : "Chat", run: () => b.click() })) : [];
  // (what the chat's first line has in a wide window)
  const copy = document.getElementById("copychat"), log = document.getElementById("log-tools");
  const whole: Item[] = copy && log && !log.hidden && !document.body.classList.contains("reader-list") ? [{ t: "Copy chat", run: () => copy.click() }] : [];
  return [views, turn, [...all("main > .top .top-actions button:not(.rd-toggle button, #howto)"), ...whole], all("main > .top > button:not(#menu, #who, #in-project, #new-top, #chat-more, #chat-close)"), [{ t: "Close this chat", run: () => $("#chat-close").click() }]].filter((g) => g.length);
}
/** The menu of a "…" button: `says`, if given, is its first line, which isn't a choice. */
function openMore(b: HTMLElement, name: string, groups: Item[][], says = "") {
  const was = document.querySelector(".tmenu");
  was?.remove();
  if (was && b.getAttribute("aria-expanded") === "true") return;
  const menu = Object.assign(document.createElement("div"), { id: "chat-more-menu", className: "tmenu" }), back = () => b.focus({ preventScroll: true });
  menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", name);
  if (says) menu.append(Object.assign(document.createElement("div"), { className: "tm-says", textContent: says }));
  for (const g of groups) for (const [i, x] of g.entries()) {
    const m = Object.assign(document.createElement("button"), { type: "button", textContent: x.t });
    if (!i && menu.querySelector("button")) m.className = "tm-new";
    m.setAttribute("role", "menuitem");
    m.onclick = () => { menu.remove(); back(); x.run(); };
    menu.append(m);
  }
  document.body.append(menu);
  const r = b.getBoundingClientRect();
  // (under the button, or over it where there's no room under it)
  const top = r.bottom + menu.offsetHeight > innerHeight - 4 ? r.top - menu.offsetHeight : r.bottom;
  Object.assign(menu.style, { left: `${Math.max(4, Math.min(innerWidth - menu.offsetWidth - 4, Math.round(r.right - menu.offsetWidth)))}px`, top: `${Math.max(4, Math.round(top))}px` });
  b.setAttribute("aria-expanded", "true");
  new MutationObserver((_, o) => { if (!menu.isConnected) { b.setAttribute("aria-expanded", "false"); o.disconnect(); } }).observe(document.body, { childList: true });
  menuKeys(menu, back);
  // (pressed elsewhere: shut, and that press is what it is)
  const out = (e: Event) => { if (menu.isConnected && (menu.contains(e.target as Node) || b.contains(e.target as Node))) return; menu.remove(); removeEventListener("pointerdown", out, true); };
  addEventListener("pointerdown", out, true);
}

// ---- each message's own "…"
const NS = "http://www.w3.org/2000/svg";
function dots(): SVGSVGElement {
  const s = document.createElementNS(NS, "svg");
  for (const [k, v] of [["viewBox", "0 0 16 16"], ["width", "20"], ["height", "20"], ["fill", "currentColor"], ["aria-hidden", "true"]]) s.setAttribute(k, v);
  for (const x of ["3", "8", "13"]) { const c = document.createElementNS(NS, "circle"); for (const [k, v] of [["cx", x], ["cy", "8"], ["r", "1.4"]]) c.setAttribute(k, v); s.append(c); }
  return s;
}
/** What a message can do (its Copy and what stands beside it in a wide window), and what an answer was made with. */
function messageMore(node: HTMLElement) {
  if (!phone() || node.querySelector(":scope > .msg-more") || !node.querySelector(":scope > .copy-msg")) return;
  const b = Object.assign(document.createElement("button"), { type: "button", className: "msg-more", title: "More for this message" });
  b.setAttribute("aria-label", "More for this message"); b.setAttribute("aria-haspopup", "menu");
  b.append(dots());
  // (what was selected as this was pressed is selected again for the button chosen, which may take that part alone)
  let part: Range | null = null;
  b.onpointerdown = () => { const s = getSelection(); part = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0).cloneRange() : null; };
  b.onclick = (e) => {
    const was = e.detail ? part : null;
    part = null;
    const its = [...node.querySelectorAll<HTMLButtonElement>(":scope > .copy-msg")].filter((x) => !x.hidden && !x.disabled).map((x) => ({ t: (x.textContent?.trim() || x.getAttribute("aria-label") || x.title).trim(), run: () => { if (was && !was.collapsed) { const s = getSelection(); s?.removeAllRanges(); s?.addRange(was); } x.click(); } }));
    const who = node.querySelector(":scope > .who"), said = who ? [...who.childNodes].filter((n) => !(n as Element).classList?.contains("avatar")).map((n) => n.textContent?.trim()).filter(Boolean).join(" · ") : "";
    openMore(b, "This message", [its], said);
  };
  node.append(b);
}
/** An answer by the same agent, model and level as the one before it: not said again on a phone. What isn't known yet, as a
 *  turn begins, is taken as the same: the line doesn't come and go again, with the words under it. */
function sameAsBefore(thread: Thread, e: Turn): boolean {
  const at = thread.entries.indexOf(e), before = thread.entries.slice(0, Math.max(0, at)).findLast((x): x is Turn => x.kind === "turn");
  const same = (now?: string, was?: string) => !now || now === (was ?? "");
  return !!before && same(e.agent, before.agent) && same(e.info?.model, before.info?.model) && same(e.info?.effort, before.info?.effort);
}
if (uiNext()) hooks.entryNode.push((node, thread, e) => {
  if (e.kind === "turn") node.classList.toggle("who-same", sameAsBefore(thread, e));
  // (once what the others put beside its Copy is there)
  queueMicrotask(() => { messageMore(node); for (const x of node.querySelectorAll<HTMLElement>(".inline-steer")) messageMore(x); });
});

// ---- the message box, one row while it's empty and nobody writes in it
const MENUS = ".composer .om-menu, .om-menu, #plus-menu, #send-menu:not([hidden]), .stop-confirm", BUSY = "#adding:not([hidden]), #mic.rec";
let pressed = false;
export function slimBox() {
  const box = document.querySelector<HTMLElement>(".composer"), ed = document.getElementById("editor");
  if (!box || !ed || pressed) return;
  // (a wide window: nothing to ask, at each step of an answer)
  if (!phone() && !box.classList.contains("slim")) return;
  const slim = phone() && !editor?.value.trim() && !ed.contains(document.activeElement) && !document.activeElement?.matches(".composer select, .composer .no-ask") && !document.querySelector(BUSY);
  // (a menu opened from its buttons keeps it as it is)
  if (slim !== box.classList.contains("slim") && !(phone() && document.querySelector(MENUS))) box.classList.toggle("slim", slim);
}

/** `arrows`: draws the two arrows anew (render.ts), as another turn is shown. */
export function mountPhone(arrows: () => void) {
  if (!uiNext()) return;
  const more = $<HTMLButtonElement>("#chat-more");
  more.onclick = () => openMore(more, "This chat", items());
  // (an open turn's "Turns" is the way back to their list, which its own bar has in a wide window)
  document.addEventListener("click", (e) => { if (phoneTurn() && (e.target as Element).closest?.('.rd-toggle [data-view="turns"]')) bar(".rb-back")?.click(); }, true);
  const at = document.querySelector(".to-end-at"), where = Object.assign(document.createElement("span"), { id: "turn-at" });
  at?.append(where);
  $("#log").addEventListener("scroll", wakeArrows, { passive: true });
  $("#log").addEventListener("pointerup", wakeArrows, { passive: true });
  // (a press anywhere is finished before the box changes: one in the chat takes the focus out of the box, which would be one
  //  row at once, and what's pressed would move away under the finger before its click)
  const box = $(".composer"), later = () => { setTimeout(slimBox, 60); }, ed = $("#editor");
  let over = 0;
  addEventListener("pointerdown", () => { clearTimeout(over); pressed = true; }, true);
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { clearTimeout(over); over = window.setTimeout(() => { pressed = false; slimBox(); }, 60); }, true);
  box.addEventListener("focusin", slimBox);
  box.addEventListener("focusout", later); box.addEventListener("input", slimBox);
  // (a draft put in, or sent; a menu shut)
  new MutationObserver(slimBox).observe(ed, { childList: true, subtree: true, characterData: true });
  new MutationObserver(slimBox).observe($(".composer .row"), { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
  const turns = document.getElementById("reader-bar"), asks = () => more.classList.toggle("asks", ["#connect", "#review"].some((x) => document.querySelector<HTMLElement>(x)?.hidden === false));
  if (turns) new MutationObserver(arrows).observe(turns, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "disabled"] });
  hooks.headerRender.push(asks); asks();
  PHONE?.addEventListener("change", () => { slimBox(); arrows(); for (const x of document.querySelectorAll<HTMLElement>("#log :is(.user, .turn, .inline-steer)")) messageMore(x); });
  hooks.headerRender.push(slimBox); hooks.threadRender.push(slimBox);
  slimBox();
}
