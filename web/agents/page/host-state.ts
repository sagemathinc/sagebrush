// How a computer is now, said beside its name wherever one is chosen (＋ New chat, the clone window): a dot and a word, as
// it changes while the person looks. "connecting" only until it's known: one that didn't answer is tried again every few
// seconds, and stays "offline" till it does. One that answers, but is too old to let this browser in, "needs an update":
// never "offline", wherever it's said; and till that is known, it's "connecting" too.
import type { HostLink } from "./host-live";

export type HostState = { dot: "on" | "wait" | "off"; word: string };
/** It has to be updated before this browser can use it (page/host-follow.ts finds out). */
export const needsUpdate = (l: Pick<HostLink, "client" | "no">): boolean => !l.client && !!l.no?.update;
/** Nothing is known of it yet: it's tried for the first time, or said no and why isn't known (HostLink.unsure). */
export const connecting = (l: Pick<HostLink, "client" | "away" | "down">): boolean => !l.client && !l.away && l.down === undefined;
/** Why nothing comes from a computer that isn't connected, in a sentence or two. */
export const awayWords = (name: string, l: Pick<HostLink, "client" | "away" | "down" | "no">): string => (l.client ? "" : l.no?.text ?? (connecting(l) ? `Connecting to ${name}…` : `${name} is offline.`));
export const hostState = (l: Pick<HostLink, "client" | "quiet" | "away" | "down" | "opening" | "no" | "unsure">): HostState =>
  // (one that is asked again meanwhile, by itself, still needs it)
  needsUpdate(l) ? { dot: "off", word: "needs an update" } : l.client ? (l.quiet ? { dot: "wait", word: "not answering…" } : { dot: "on", word: "online" })
    : l.away ? { dot: "wait", word: `${l.away}…` } : l.down === undefined && (l.opening || l.unsure !== undefined) ? { dot: "wait", word: "connecting…" } : { dot: "off", word: "offline" };

/** The dot and the word, kept as the computer is until they're off the page. `told`: at once, and as it changes. */
export function stateMark(link: HostLink, told: (s: HostState) => void = () => {}): HTMLElement {
  const e = document.createElement("span"), dot = document.createElement("span"), word = document.createElement("span"), made = Date.now();
  let shown = false, was = "";
  e.className = "host-state";
  e.append(dot, word);
  const draw = () => {
    if (e.isConnected) shown = true;
    else if (shown || Date.now() - made > 5000) { link.state.delete(draw); link.tried.delete(draw); return; }
    const s = hostState(link);
    if (was === (was = s.dot + s.word)) return;
    dot.className = `conn ${s.dot}`; word.textContent = s.word;
    told(s);
  };
  link.state.add(draw); link.tried.add(draw);
  draw();
  return e;
}
