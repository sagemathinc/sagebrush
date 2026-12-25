// The Agents page (web/agents/page.ts): where the person was reading in each chat, kept in this tab (a reload too), so a
// chat shown again is where it was left. At its end when left, or never left: its end.
import { $ } from "./dom";
import { renderedEntries, scrollToEnd } from "./render";
import { uiNext } from "./ui-flag";

const KEY = "sb-read-places-v1", MOST = 100;
/** The entry at the top of what was in view, and how far its top was from there. */
type Place = { entry: string; off: number };
const places = new Map<string, Place>();
/** The chat shown whose place isn't drawn yet: a host sends its messages in a while. Till then, or till the person moves
 *  in it, its place stays known. */
let awaited = "";

/** Chat `id`, drawn now, is read here. */
export function keepPlace(id: string) {
  const log = $("#log");
  // (not drawn now, or its messages not here yet: what's known of it stays)
  if (!id || !uiNext() || !log.clientHeight || !renderedEntries().size || id === awaited) return;
  places.delete(id);
  if (log.scrollHeight - log.scrollTop - log.clientHeight < 80) return;
  const top = log.getBoundingClientRect().top;
  for (const [entry, node] of renderedEntries()) {
    const r = node.getBoundingClientRect();
    if (r.height && r.bottom > top) { places.set(id, { entry, off: r.top - top }); break; }
  }
  if (places.size > MOST) places.delete(places.keys().next().value!);
}

/** Chat `id`, just drawn, is shown where it was left; else at its end. */
export function toPlace(id: string) {
  const at = places.get(id), log = $("#log"), node = at && renderedEntries().get(at.entry);
  awaited = at && !node ? id : "";
  if (!node) { scrollToEnd(true); return; }
  // (a message shorter than it was, as with a part of it shut again: its end)
  const r = node.getBoundingClientRect();
  log.scrollTop += r.top - log.getBoundingClientRect().top - Math.max(at.off, 1 - r.height);
}

/** All of chat `id` is here: to its place, if that wasn't drawn before; one left near its end stays there as it grows. */
export function placeCame(id: string) {
  if (awaited === id) toPlace(id);
  else if (!places.has(id)) scrollToEnd(false);
}

export function mountReadPlaces(shown: () => string) {
  if (!uiNext()) return;
  try {
    const l: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(l)) for (const x of l.slice(-MOST)) if (typeof x?.[0] === "string" && typeof x[1]?.entry === "string" && Number.isFinite(x[1].off)) places.set(x[0], { entry: x[1].entry, off: x[1].off });
  } catch { /* (no storage: each chat opens at its end) */ }
  for (const t of ["wheel", "touchmove", "pointerdown", "keydown"]) $("#log").addEventListener(t, () => { awaited = ""; }, { passive: true });
  let timer = 0;
  $("#log").addEventListener("scroll", () => { clearTimeout(timer); timer = window.setTimeout(() => keepPlace(shown()), 150); }, { passive: true });
  addEventListener("pagehide", () => {
    keepPlace(shown());
    try { sessionStorage.setItem(KEY, JSON.stringify([...places])); } catch { /* (as above) */ }
  });
}
