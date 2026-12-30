// The Agents page (web/agents/page.ts): where the person was reading in each chat, kept in this tab (a reload too), so a
// chat shown again is where it was left. At its end when left, or never left: its end.
import { HOSTS_FORGOTTEN, isHostChat, isNewHostChat, READ_PLACES } from "../../workspace/hostlink/sign-out";
import { $ } from "./dom";
import { openAgain, openedIn, shutIn } from "./fold-code";
import { drawAbove, drawnChat, drawnPart, renderedEntries, renderedNode, scrollToEnd } from "./render";
import { session } from "./session";
import { uiNext } from "./ui-flag";

const MOST = 100;
/** The entry at the top of what was in view, and how far its top was from there. */
type Place = { entry: string; off: number };
const places = new Map<string, Place>();
/** The chat drawn that couldn't be shown at its place yet: a host sends its messages in a while, or the chat is hidden
 *  (Home, the board). Till then, or till the person moves in it, what's known of its place stays. */
let awaited = "";
/** The chat shown at its place (none: its end), held there while what's in it still changes its height (formulas,
 *  pictures, code set a moment later), till the person moves; and where that put the log. */
let held: { id: string; at?: Place; top: number; high: number; to?: Shown } | null = null;
/** …or the message in it the person was taken to: only as the log itself changes its size (a phone turned) is that
 *  brought back in sight, where `y` says. What's written under it doesn't move it. */
type Shown = { el: () => HTMLElement | null; y: (r: DOMRect, room: number) => number; w: number; h: number };

/** The same for the part far back in a chat (page/host-past.ts) shown last, on this page alone: that chat's own place
 *  stays what it was, as the part's messages may not be in what's loaded of the chat. */
let part: { id: string; at: Place } | null = null;

/** The chat drawn is read here: kept, as it's about to go, or a moment after it was moved. */
export function keepPlace() {
  const log = $("#log"), id = drawnChat();
  // (not shown now, its messages not here yet, or still held at its place: what's known of it stays; nor one that's gone:
  //  not asked of a part, as asking for a chat only looked at far back would load the whole of it)
  if (!id || !uiNext() || !log.clientHeight || id === awaited || (held?.id === id && !held.to) || (!drawnPart() && !session.chat(id))) return;
  const all = renderedEntries();
  if (!all.size) return;
  if (drawnPart()) part = null; else places.delete(id);
  if (log.scrollHeight - log.scrollTop - log.clientHeight < 80) return;
  const top = log.getBoundingClientRect().top;
  for (const [entry, node] of all) {
    const r = node.getBoundingClientRect();
    if (r.height && r.bottom > top) { const at = { entry, off: r.top - top }; if (drawnPart()) part = { id, at }; else places.set(id, at); break; }
  }
  if (places.size > MOST) places.delete(places.keys().next().value!);
}

/** The log put where `held` says. */
function put() {
  const log = $("#log");
  if (!held || !log.clientHeight) return;
  if (held.to) { putShown(held.to); return; }
  const node = held.at && renderedNode(held.at.entry);
  // (that message isn't drawn now, as in the Turns view)
  if (held.at && !node) return;
  if (node) {
    // (a message shorter than it was, as with a part of it shut again: its end)
    const r = node.getBoundingClientRect();
    log.scrollTop += r.top - log.getBoundingClientRect().top - Math.max(held.at!.off, 1 - r.height);
  } else log.scrollTop = log.scrollHeight;
  held.top = log.scrollTop; held.high = log.scrollHeight;
}

function putShown(to: Shown) {
  const log = $("#log"), n = to.el(), turned = log.clientWidth !== to.w || log.clientHeight !== to.h;
  if (!n) return;
  const r = n.getBoundingClientRect(), L = log.getBoundingClientRect(), by = r.top - L.top;
  if (by < -1 || by + Math.min(r.height, L.height * 0.6) > L.height + 1) {
    // (moved out of sight as the chat goes on: it's let go)
    if (!turned) { held = null; return; }
    log.scrollTop += by - to.y(r, L.height);
  }
  to.w = log.clientWidth; to.h = log.clientHeight;
  held!.top = log.scrollTop; held!.high = log.scrollHeight;
}
/** The message the person was taken to in the chat drawn, kept in sight till they move. */
export function keepShown(el: Shown["el"], y: Shown["y"]) {
  const log = $("#log"), id = drawnChat();
  if (!uiNext() || !id || !log.clientHeight) return;
  held = { id, top: log.scrollTop, high: log.scrollHeight, to: { el, y, w: log.clientWidth, h: log.clientHeight } };
}

/** The person moves in the chat shown, or goes somewhere in it (a match, a turn, a question): it isn't brought back to
 *  its place, also when it's only being shown now. */
export function letGo() { held = null; awaited = ""; }
/** Whether chat `id` is held at its place from here now. */
export const holds = (id: string) => held?.id === id;
/** The chat drawn goes to its end, as with a message sent: from now on that's its place. */
export function atEnd() {
  const id = drawnChat(), log = $("#log");
  awaited = "";
  places.delete(id);
  held = uiNext() ? { id, top: log.scrollTop, high: log.scrollHeight } : null;
}

/** Chat `id`, just drawn, is shown where it was left; else at its end. */
export function toPlace(id: string) {
  if (!uiNext()) { scrollToEnd(true); return; }
  const at = drawnPart() && drawnChat() === id ? (part?.id === id ? part.at : undefined) : places.get(id), log = $("#log");
  // (further up than a long chat is drawn yet)
  if (at && !drawnPart() && drawnChat() === id) drawAbove(at.entry);
  const here = drawnChat() === id && (at ? !!renderedNode(at.entry) : renderedEntries().size > 0);
  awaited = here && log.clientHeight ? "" : id;
  held = { id, ...(at && here ? { at } : {}), top: 0, high: 0 };
  put();
}

/** The chat drawn is shown where the first paint had it (first-paint.ts): that's its place. */
export function placeAt(entry: string, off: number) {
  const id = drawnChat(), at = { entry, off };
  awaited = "";
  places.delete(id); places.set(id, at);
  held = { id, at, top: 0, high: 0 };
  put();
}

/** All of chat `id` is here: to its place, if that wasn't drawn before; one left near its end stays there as it grows. */
export function placeCame(id: string) {
  if (awaited === id) { toPlace(id); if ($("#log").clientHeight) awaited = ""; }
  else if (!places.has(id)) scrollToEnd(false);
}

/** A chat is gone from this browser: its place too. */
export function forgetPlace(id: string) { places.delete(id); shutIn((x) => x === id); if (part?.id === id) part = null; }

/** (the heights of the log and of what's drawn in it: a chat held stays at its place, one drawn while hidden goes there) */
const sizes = typeof ResizeObserver === "undefined" || !uiNext() ? null : new ResizeObserver(() => {
  const id = drawnChat();
  if (awaited && awaited === id && $("#log").clientHeight && renderedEntries().size) toPlace(id);
  else if (held && held.id !== id) held = null;
  else put();
});
export const watchSize = (node: Element) => sizes?.observe(node);

export function mountReadPlaces() {
  if (!uiNext()) return;
  try {
    const l: unknown = JSON.parse(sessionStorage.getItem(READ_PLACES) ?? "[]");
    if (Array.isArray(l)) for (const x of l.slice(-2 * MOST)) {
      if (typeof x?.[0] !== "string") continue;
      if (typeof x[1]?.entry === "string" && Number.isFinite(x[1].off)) places.set(x[0], { entry: x[1].entry, off: x[1].off });
      // (the long code blocks opened in it: the place is one with them open)
      else if (Array.isArray(x[1]?.open)) openAgain(x[0], x[1].open);
    }
  } catch { /* (no storage: each chat opens at its end) */ }
  const log = $("#log");
  for (const x of [log, ...log.children]) watchSize(x);
  for (const t of ["wheel", "touchmove", "pointerdown", "keydown"]) log.addEventListener(t, letGo, { passive: true });
  // A disclosure can be opened without a pointer or key event, including by assistive technology.
  log.addEventListener("click", (e) => { if (e.target instanceof Element && e.target.closest("summary")) letGo(); });
  // (a press elsewhere by the chat, as on what goes to a question, or a key that moves it from the box or finds in it)
  document.querySelector("main")?.addEventListener("pointerdown", () => { held = null; }, { capture: true, passive: true });
  addEventListener("keydown", (e) => { if (e.ctrlKey || e.metaKey || e.key === "PageUp" || e.key === "PageDown") held = null; }, { capture: true, passive: true });
  let timer = 0;
  log.addEventListener("scroll", () => {
    // (moved by something else than the hold, nothing in it having changed its height: a message found, a question gone to)
    if (held && log.clientHeight && held.id === drawnChat()) {
      if (log.scrollHeight !== held.high || (held.to && (log.clientWidth !== held.to.w || log.clientHeight !== held.to.h))) put(); else if (Math.abs(log.scrollTop - held.top) > 0.5) held = null;
    }
    clearTimeout(timer);
    timer = window.setTimeout(keepPlace, 150);
  }, { passive: true });
  // (a sign-out, here or in another tab: nothing of the hosts' chats stays)
  addEventListener(HOSTS_FORGOTTEN, () => { const theirs = (id: string) => isHostChat(id) || isNewHostChat(id); for (const id of [...places.keys()]) if (theirs(id)) places.delete(id); shutIn(theirs); part = null; });
  addEventListener("pagehide", () => {
    keepPlace();
    try { sessionStorage.setItem(READ_PLACES, JSON.stringify([...places, ...openedIn()])); } catch { /* (as above) */ }
  });
}
