// The Agents page on a phone: the chat has the screen. The header is one row, the message box one line; the other things of
// the header are in its ⋯ menu, and the box's options are there while a message is written. How they look is in index.html
// (the phone's header and message box); here is when: whether something is being written, whether the keyboard is up, and
// whether the header has slid away, as it does while the person reads on.
import { $ } from "./dom";
import { hooks } from "./hooks";
import { current } from "./session";
import { uiNext } from "./ui-flag";

/** A phone, upright or on its side. The same words as in index.html and first-paint.js. */
export const PHONE = "(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 480px)";
const phone = () => typeof matchMedia === "function" && matchMedia(PHONE).matches;
/** On a phone the cursor isn't put into the message box as the page opens: its line is at rest till it's touched. */
export const startsAtRest = () => uiNext() && phone();

const is = (c: string, on?: boolean) => (on === undefined ? document.body.classList.contains(c) : document.body.classList.toggle(c, on));

// ---- the message box: open while it's written in
/** Something that belongs to the message box is open, or listens: it isn't folded under that. */
const busy = () => !!document.querySelector("#mic.rec, .composer .stop-confirm, #send-menu:not([hidden]), .composer #plus-menu:not([hidden]), dialog[open]");
/** What the line says at rest where the message is pictures or files alone: "1 picture". */
function restWords(text: string): string {
  const all = [...text.matchAll(/(!?)\[[^\]]*\]\([^)]*\)/g)];
  if (!all.length || text.replace(/!?\[[^\]]*\]\([^)]*\)/g, "").trim()) return "";
  const n = all.length, w = all.every((m) => m[1]) ? "picture" : "file";
  return `${n} ${w}${n > 1 ? "s" : ""}`;
}
/** `change`, with what is read staying where it is: the chat's end at its end, else the line at its top. */
function still(change: () => void) {
  const log = $("#log"), end = log.scrollHeight - log.scrollTop - log.clientHeight < 4;
  change();
  if (end) log.scrollTop = log.scrollHeight;
}
function writing(text: () => string) {
  let down = false, timer = 0;
  const wrap = $(".composer-wrap"), editor = $("#editor");
  const say = () => { const w = is("box-open") ? "" : restWords(text()); if (w) editor.dataset.rest = w; else delete editor.dataset.rest; };
  const look = () => {
    if (down) return;
    const at = document.activeElement, on = !!at && wrap.contains(at) && (editor.contains(at) || is("box-open")) || (is("box-open") && busy());
    if (on === is("box-open")) return say();
    still(() => { is("box-open", on); say(); if (!on) editor.scrollTop = 0; });
  };
  const soon = () => { clearTimeout(timer); timer = window.setTimeout(look, 60); };
  // (never under a press: what is pressed would move away before its click)
  addEventListener("pointerdown", () => { down = true; }, true);
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { down = false; soon(); }, true);
  // (nor between a tap's focus and its click: a box that grew there would have the click beside it, and nothing to type in)
  document.addEventListener("focusin", soon, true);
  document.addEventListener("focusout", soon, true);
  document.addEventListener("click", soon);
  document.addEventListener("keyup", soon);
  new MutationObserver(soon).observe(wrap, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "class"] });
}

// ---- the keyboard: a phone's lies over the page, which is as tall as before; what's written, and Send, stay above it
function keyboard() {
  const v = window.visualViewport;
  let tall = 0, wide = 0;
  const look = () => {
    const h = Math.round(v?.height ?? innerHeight), box = document.activeElement?.closest("#editor");
    // (turned on its side, or Safari's zoom. Not innerWidth: that grows with whatever is wider than the screen for a moment)
    const w = document.documentElement.clientWidth;
    if (wide !== w) { wide = w; tall = 0; }
    // (enlarged with two fingers: less is seen, and how much of that is the keyboard isn't known; it's gone once nothing is written in)
    if (v && v.scale > 1.01) { if ((document.activeElement ?? document.body) === document.body && document.body.style.height) still(() => { is("keyboard", false); document.body.style.height = ""; }); return; }
    tall = Math.max(tall, h, innerHeight);
    const up = phone() && tall - h > 120;
    const over = phone() && v && innerHeight - h > 120, tallness = over ? `${h}px` : "";
    if (is("keyboard") !== (up && !!box) || document.body.style.height !== tallness) still(() => { is("keyboard", up && !!box); document.body.style.height = tallness; });
    if (over && (v.offsetTop || scrollY)) scrollTo(0, 0);
  };
  v?.addEventListener("resize", look);
  v?.addEventListener("scroll", look);
  addEventListener("resize", look);
  document.addEventListener("focusin", look);
  document.addEventListener("focusout", () => setTimeout(look));
  look();
}

// ---- the header: away while the person reads on, back at the first move up and at the chat's end
function sliding() {
  const log = $("#log"), top = $("main > .top");
  let last = 0, went = 0, by = -1e9, chat = "";
  const away = (on: boolean) => { went = 0; if (is("top-away") !== on) is("top-away", on); };
  for (const t of ["touchmove", "wheel"]) log.addEventListener(t, () => { by = performance.now(); }, { passive: true });
  log.addEventListener("scroll", () => {
    const now = log.scrollTop, room = log.scrollHeight - log.clientHeight, d = now - last;
    last = now;
    if (now <= 44 || room < 88 || room - now < 2) return away(false);
    // (moved by the person, their finger or its swing; never by an answer that comes in)
    const at = performance.now();
    if (at - by > 400) return;
    by = at;
    went = Math.sign(d) === Math.sign(went) ? went + d : d;
    if (went > 12) away(!top.contains(document.activeElement) && !top.querySelector('[aria-expanded="true"]'));
    else if (went < -6) away(false);
  }, { passive: true });
  top.addEventListener("focusin", () => away(false));
  hooks.threadRender.push((t) => { if (t.id !== chat) { chat = t.id; last = log.scrollTop; away(false); } else if (log.scrollHeight - log.clientHeight < 88) away(false); });
}

// ---- the ⋯ menu: what a wider header shows
type Item = { words: string; press: () => void; dot?: boolean; pressed?: boolean };
/** A button of the header that would be seen, were its row there. */
function offered(b: HTMLElement) {
  for (let e: HTMLElement | null = b; e && !e.matches(".top, .top-actions"); e = e.parentElement) if (e.hidden || (e === b || !e.matches(".top-tools")) && getComputedStyle(e).display === "none" && !e.matches("#chat-close, .in-more")) return false;
  return getComputedStyle(b).visibility !== "hidden" || !b.matches(".mark-none");
}
function items(): Item[] {
  const top = $("main > .top"), out: Item[] = [];
  const seg = top.querySelector<HTMLElement>(".rd-toggle");
  if (seg && offered(seg)) { const to = [...seg.querySelectorAll<HTMLElement>("button")].find((b) => b.getAttribute("aria-pressed") !== "true"); if (to) out.push({ words: `Show ${(to.textContent ?? "").replace(/[\d\s]+$/, "").trim().toLowerCase()}`, press: () => to.click() }); }
  const arts = $("#arts-top");
  const rest = [...top.querySelectorAll<HTMLElement>("button, a")].filter((b) => !b.matches("#menu, #who, #new-top, #top-more, .wordmark, #chat-close") && !b.closest("#who-info, .top-menu") && !(seg && seg.contains(b)) && offered(b));
  const rank = (b: HTMLElement) => (b.id === "review" ? 0 : b === arts ? 1 : b.matches(".sb-find-btn") ? 2 : b.matches(".mark-b") ? 3 : 4);
  for (const b of rest.sort((x, y) => rank(x) - rank(y))) {
    const words = b === arts ? (b.textContent ?? "").replace(/^☰\s*/, "") : b.matches(".sb-find-btn") ? "Find in this chat" : b.matches(".mark-b") ? (b.getAttribute("aria-pressed") === "true" ? "Remove the bookmark" : "Bookmark this chat") : b.matches("#lp-term-btn, .ht-open") ? "Terminal" : (b.textContent?.trim() || b.getAttribute("aria-label") || b.title);
    if (words) out.push({ words, press: () => b.click(), dot: b.id === "review" || (b === arts && is("arts-new")) });
  }
  // (one turn shown by itself: the rest of its bar, and what its bar is in the place of)
  if (is("reader-item") && !is("task-shown")) {
    const b = (c: string) => document.querySelector<HTMLButtonElement>(`#reader-bar ${c}`), its: Item[] = [];
    const next = b(".rb-unreadn"), star = b(".rb-star"), mark = b(".rb-mark"), add = $("#new-top");
    if (next && !next.hidden) its.push({ words: "Next unread turn", press: () => next.click() });
    if (star) its.push({ words: star.classList.contains("on") ? "Remove this turn's star" : "Star this turn", press: () => star.click() });
    if (mark) its.push({ words: "Mark this turn unread", press: () => mark.click() });
    out.unshift(...its);
    if (!add.hidden) out.push({ words: "New chat", press: () => add.click() });
  }
  out.push({ words: "Close chat", press: () => $("#chat-close").click() });
  return out;
}
function menu() {
  const b = $<HTMLButtonElement>("#top-more"), top = $("main > .top");
  let box: HTMLElement | null = null;
  const shut = (back = false) => { box?.remove(); box = null; b.setAttribute("aria-expanded", "false"); if (back) b.focus(); };
  b.onclick = () => {
    if (box) return shut();
    box = Object.assign(document.createElement("div"), { className: "top-menu" });
    box.setAttribute("role", "menu"); box.setAttribute("aria-label", "This chat");
    for (const it of items()) {
      const x = Object.assign(document.createElement("button"), { type: "button", textContent: it.words, onclick: () => { shut(true); it.press(); } });
      x.setAttribute("role", "menuitem"); if (it.dot) x.classList.add("dot");
      box.append(x);
    }
    top.append(box);
    b.setAttribute("aria-expanded", "true");
    is("arts-new", false);
    box.querySelector("button")?.focus();
  };
  document.addEventListener("pointerdown", (e) => { if (box && !box.contains(e.target as Node) && !b.contains(e.target as Node)) shut(); }, true);
  document.addEventListener("keydown", (e) => {
    if (!box) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return shut(true); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...box.querySelectorAll<HTMLElement>("button")], i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
  }, true);
  // (a dot on it once the chat has another artifact, till the menu has been opened)
  let chat = "", had = 0, worked = false;
  const count = () => {
    const t = current(), n = t.artifacts.length;
    if (t.id !== chat) { chat = t.id; is("arts-new", false); shut(); } else if (n > had && worked) is("arts-new", true);
    // (one made here, not one of a chat that is still being read in)
    had = n; worked = !$("#stop").hidden;
  };
  hooks.headerRender.push(count); hooks.threadRender.push(count);
}

/** Once, as the page starts (the next UI only). `text`: what is in the message box. */
export function mountPhoneBars(text: () => string) {
  menu(); writing(text); keyboard(); sliding();
}
