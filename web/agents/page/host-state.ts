// How a computer is now, said with its name wherever one is chosen (＋ New chat, the clone window): a dot and a word, as
// it changes while the person looks. "connecting" only until it's known: one that didn't answer is tried again every few
// seconds, and stays "offline" till it does. One that answers, but is too old to let this browser in, "needs an update":
// never "offline", wherever it's said.
import type { HostLink } from "./host-live";

export type HostState = { dot: "on" | "wait" | "off"; word: string };
/** It has to be updated before this browser can use it (page/host-follow.ts finds out). */
export const needsUpdate = (l: Pick<HostLink, "client" | "no">): boolean => !l.client && !!l.no?.update;
/** …in a sentence or two, with where it can be done; "": it needn't. */
export const updateWords = (l: Pick<HostLink, "client" | "no">): string => (needsUpdate(l) ? l.no!.text : "");
export const hostState = (l: Pick<HostLink, "client" | "quiet" | "away" | "down" | "opening" | "no">): HostState =>
  // (one that's asked again meanwhile, by itself, still needs it)
  needsUpdate(l) ? { dot: "off", word: "needs an update" } : l.client ? (l.quiet ? { dot: "wait", word: "not answering…" } : { dot: "on", word: "online" })
    : l.away ? { dot: "wait", word: `${l.away}…` } : l.down === undefined && l.opening ? { dot: "wait", word: "connecting…" } : { dot: "off", word: "offline" };

/** Those whose chats this browser hasn't been told of since the page opened: asked now, not reached, or too old to let it in.
 *  Each with its id: two may have the same name. */
export type Unheard = Record<"asked" | "away" | "old", { id: string; name: string }[]>;
export function unheardOf(hosts: { id: string; name: string }[], link: (id: string) => Pick<HostLink, "client" | "down" | "no"> | undefined): Unheard {
  const u: Unheard = { asked: [], away: [], old: [] };
  for (const { id, name } of [...hosts].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) { const l = link(id); u[l && needsUpdate(l) ? "old" : l?.down && !l.client ? "away" : "asked"].push({ id, name }); }
  return u;
}
const names = (l: { name: string }[]) => (l.length > 2 ? `${l.length} hosts` : l.map((x) => x.name).join(" and "));
/** What to say of a chat that may be on one of them; "": on none that can't be asked now. */
export const mayHave = (u: Unheard): string => {
  const l = [u.old.length ? `${names(u.old)} ${u.old.length > 1 ? "need" : "needs"} an update` : "", u.away.length ? `${names(u.away)} ${u.away.length > 1 ? "are" : "is"} offline` : ""].filter(Boolean);
  return l.length ? `${l.join(", and ")}. The chat may be there.` : "";
};
/** What's wrong with that one, in a few words and in full; {}: it's being asked; null: it has said what it has. */
export function whyUnheard(u: Unheard, id: string): { gone?: string; why?: string } | null {
  const at = (l: { id: string }[]) => l.some((x) => x.id === id), name = [...u.old, ...u.away].find((x) => x.id === id)?.name;
  return at(u.asked) ? {} : at(u.old) ? { gone: `${name} needs an update`, why: `${name} needs an update before this browser can use it.` } : at(u.away) ? { gone: `${name} is offline`, why: `${name} is offline.` } : null;
}

/** Nothing is known of it yet: it's tried for the first time since the page opened. Never "offline" till that has failed. */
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
