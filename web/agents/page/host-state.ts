// How a computer is now, said with its name wherever one is chosen (＋ New chat, the clone window): a dot and a word, as
// it changes while the person looks. "connecting" only until it's known: one that didn't answer is tried again every few
// seconds, and stays "offline" till it does. One that answers, but is too old to let this browser in, "needs an update":
// never "offline", wherever it's said; and till that is known, it's "connecting" too.
import { agoWords } from "../../workspace/copied";
import type { HostLink } from "./host-live";

export type HostState = { dot: "on" | "wait" | "off"; word: string };
/** Of a host's files while it isn't connected: why, and what is shown in their place. `old`: it needs an update; `not`:
 *  why the copy in Cloud isn't shown (HostCopy.older). */
export const filesAway = (old: boolean, copied: { time: number } | null | undefined, not: false | "older" | "unsaid" | "waits" | "barred"): string => {
  const why = old ? "needs an update" : "offline";
  return copied ? `${why} · read only copy, ${agoWords(copied.time)}` : not === "older" ? `${why} · Cloud has an older copy than this browser has seen, so it isn't shown until you say so: “Open the older copy…” in its menu`
    : not === "barred" ? `${why} · its copy in Cloud isn't shown, as this browser isn't one of your account's devices. Approve it from another one first`
    : not === "waits" ? `${why} · its copy in Cloud opens here once Sagebrush has been open in a browser paired with it. If there is none: “Look and copy…” in its menu`
    : not ? `${why} · its copy in Cloud was saved by an older version of Sagebrush, so it isn't shown until you say so: “Look and copy…” in its menu` : why;
};
/** It has to be updated before this browser can use it (page/host-follow.ts finds out). */
export const needsUpdate = (l: Pick<HostLink, "client" | "no">): boolean => !l.client && !!l.no?.update;
export const hostState = (l: Pick<HostLink, "client" | "quiet" | "away" | "down" | "opening" | "no" | "unsure">): HostState =>
  // (one that is asked again meanwhile, by itself, still needs it)
  needsUpdate(l) ? { dot: "off", word: "needs an update" } : l.client ? (l.quiet ? { dot: "wait", word: "not answering…" } : { dot: "on", word: "online" })
    : l.away ? { dot: "wait", word: `${l.away}…` } : l.down === undefined && (l.opening || l.unsure !== undefined) ? { dot: "wait", word: "connecting…" } : { dot: "off", word: "offline" };

/** Nothing is known of it yet: it's tried for the first time since the page opened, or it said no and why isn't known
 *  (HostLink.unsure). Never "offline" till that is. */
export const connecting = (l: Pick<HostLink, "client" | "away" | "down">): boolean => !l.client && !l.away && l.down === undefined;
/** What it's doing while it isn't connected, in a word or two, where that is something other than being offline: "connecting…",
 *  "restarting…"; else "". */
export const comingWords = (l: Pick<HostLink, "client" | "away" | "down">): string => (l.client ? "" : l.away ? `${l.away}…` : connecting(l) ? "connecting…" : "");

/** `f`, once `e` is off the page: something put at once in the page's body, or in a menu or a window there, that then goes. */
export function whenGone(e: Element, f: () => void) {
  const look = () => { if (e.isConnected) return; seen.disconnect(); f(); }, seen = new MutationObserver(look);
  queueMicrotask(() => { seen.observe(document.body, { childList: true }); look(); });
}

/** The dot and the word, kept as the computer is until they're off the page (whenGone), and nothing of
 *  them is held then, though the connection stays as it is. `told`: at once, and as it changes. */
export function stateMark(link: HostLink, told: (s: HostState) => void = () => {}): HTMLElement {
  const e = document.createElement("span"), dot = document.createElement("span"), word = document.createElement("span");
  let was = "";
  e.className = "host-state";
  e.append(dot, word);
  const draw = () => {
    const s = hostState(link);
    if (was === (was = s.dot + s.word)) return;
    dot.className = `conn ${s.dot}`; word.textContent = s.word;
    told(s);
  };
  link.state.add(draw); link.tried.add(draw);
  whenGone(e, () => { link.state.delete(draw); link.tried.delete(draw); });
  draw();
  return e;
}
