// What the agents of a chat in this browser may use of the person's files (the next UI's + ▸ What it may use…,
// page/plus-menu.ts draws it): each place in Files (this browser's files, each Cloud volume, each host) is off, read, or
// read and write. Kept per chat, in this browser, by the person's hand alone: nothing an agent says or calls, no message
// and no link sets it. It is read again at each tool call (page/linux.ts, page/open-models.ts), so a change made while a
// turn runs holds from the next one, in whichever tab it was made.
//
// Not chosen: this browser's files, read and written; everything else off. A chat keeps what it started with: its
// default is written down with its first turn, or when the default for new chats is changed. What's kept but can't be
// read means nothing is open.
import type { FileLocation } from "../../workspace/locations";
import { locations } from "../../workspace/locations";

export type Level = "off" | "read" | "write";
export const LEVELS: readonly Level[] = ["off", "read", "write"];
/** `all`: every place, new ones too; else each by its location's id; one not named: this browser's files read and
 *  written, any other read if `others` says so (the classic page's checkbox), else off. */
export type Places = { all: Level } | { at: Record<string, Level>; others?: "read" };
/** This browser's files: their location's id. */
export const MINE = "browser";
const notNamed = (id: string): Level => (id === MINE ? "write" : "off");

const KEY = "sb-may-use:", NEW = "sb-may-use-new";
const isLevel = (v: unknown): v is Level => v === "off" || v === "read" || v === "write";
const rank = (l: Level) => LEVELS.indexOf(l);
export const least = (a: Level, b: Level): Level => (rank(a) <= rank(b) ? a : b);

/** What's kept, read: null if nothing is; all off for what isn't as written here. */
export function parsePlaces(text: string | null): Places | null {
  if (text === null) return null;
  try {
    const v = JSON.parse(text);
    if (isLevel(v?.all)) return { all: v.all };
    if (v?.at && typeof v.at === "object" && !Array.isArray(v.at)) {
      const at: Record<string, Level> = Object.create(null);
      for (const [id, l] of Object.entries(v.at)) at[id] = isLevel(l) ? l : "off";
      return { at, ...(v.others === "read" ? { others: "read" as const } : {}) };
    }
  } catch {}
  return { all: "off" };
}
export const chosen = (p: Places | null, id: string): Level => (!p ? notNamed(id) : "all" in p ? p.all : p.at[id] ?? (id !== MINE && p.others ? p.others : notNamed(id)));

// (where storage takes nothing, this page's own copy: the choice holds here until the page goes)
const here = new Map<string, string>(), watchers = new Set<() => void>();
const get = (k: string): string | null => { const m = here.get(k); if (m !== undefined) return m; try { return localStorage.getItem(k); } catch { return null; } };
function put(k: string, p: Places): boolean {
  const s = JSON.stringify(p);
  try { localStorage.setItem(k, s); here.delete(k); return true; } catch { here.set(k, s); return false; }
}
const tell = () => { for (const f of [...watchers]) f(); };
/** Told when a chat's choice may have changed, here or in another tab; returns the unsubscribe. */
export function onMayUse(f: () => void): () => void { watchers.add(f); return () => void watchers.delete(f); }
if (typeof window !== "undefined") addEventListener("storage", (e) => { if (e.key === null || e.key.startsWith("sb-may-use")) tell(); });

/** The default for new chats. */
const forNew = () => parsePlaces(get(NEW));
const kept = (chat: string) => parsePlaces(get(KEY + chat));
/** Whether a choice was made for this chat. */
export const hasPlaces = (chat: string): boolean => get(KEY + chat) !== null;
/** What a chat has. */
export const placesOf = (chat: string): Places | null => kept(chat) ?? forNew();
/** The chat's own from here on, whatever the default becomes (its first turn). */
export function pinPlaces(chat: string) { if (!kept(chat)) put(KEY + chat, forNew() ?? { at: { [MINE]: notNamed(MINE) } }); }
/** The person's choice for one place (`known`: the places there are, each kept as it is now; one that comes later is
 *  off), or for all. False if it couldn't be stored: it holds in this page only. */
export function setPlace(chat: string, id: string | null, level: Level, known: readonly string[]): boolean {
  let next: Places;
  if (id === null) next = { all: level };
  else {
    const p = placesOf(chat), at: Record<string, Level> = Object.create(null);
    if (p && "at" in p) Object.assign(at, p.at);
    for (const k of [MINE, ...known]) at[k] = chosen(p, k);
    at[id] = level;
    next = { at };
  }
  const ok = put(KEY + chat, next);
  tell();
  return ok;
}
/** This chat's choice, the one new chats start with (`others`: the chats there are, which keep what they have). */
export function useForNew(chat: string, others: readonly string[]): boolean {
  for (const c of [chat, ...others]) pinPlaces(c);
  const ok = put(NEW, kept(chat)!);
  tell();
  return ok;
}
/** Whether new chats start with what this chat has, for the places there are. */
export function isForNew(chat: string, known: readonly string[]): boolean {
  const a = placesOf(chat), b = forNew();
  return (!!a && "all" in a) === (!!b && "all" in b) && (!!a && "others" in a) === (!!b && "others" in b) && [MINE, ...known].every((k) => chosen(a, k) === chosen(b, k));
}
/** A clone has what its chat has. */
export function copyPlaces(from: string, to: string) { put(KEY + to, placesOf(from) ?? { at: { [MINE]: notNamed(MINE) } }); }
export function forgetPlacesOf(chat: string) { here.delete(KEY + chat); try { localStorage.removeItem(KEY + chat); } catch {} }

/** Whether agents can change files there at all: only where the place keeps history of what they change (the file
 *  tools' own rule); for now that is this browser's files. */
export const canChange = (l: Pick<FileLocation, "kind" | "caps">) => l.caps?.history === true;

/** This browser's folder where Cloud volumes are mounted (cloud-boot.ts cloudFolder: /Cloud/<volume>): a volume's files,
 *  so as that volume is, never as this browser's files are. */
const MOUNTS = "/Cloud";
/** What `chat`'s agents may do with `path` of a place, now. */
export function mayUse(chat: string, loc: Pick<FileLocation, "id" | "kind" | "caps">, path = "/"): Level {
  const p = placesOf(chat), l = least(canChange(loc) ? "write" : "read", chosen(p, loc.id));
  const vid = loc.kind === "browser" ? mountOf(path) : null;
  return vid ? least(l, chosen(p, `cloud:${vid}`)) : l;
}
/** Those of the Cloud volumes mounted in this browser's files that may be read: a run of code is given no other. */
export function openMounts(chat: string, volumes: readonly string[]): string[] {
  const p = placesOf(chat);
  return volumes.filter((v) => chosen(p, `cloud:${v}`) !== "off");
}
/** The Cloud volume a path of this browser's files is in, or null. */
export const mountOf = (path: string): string | null => (path.startsWith(`${MOUNTS}/`) ? path.slice(MOUNTS.length + 1).split("/")[0] || null : null);

/** The classic page's one choice, a checkbox by the message box: the person's hosts and Cloud read too, whichever there
 *  are and will be, or this browser's files alone (which stay as they are). */
export function readsOthers(chat: string, known: readonly string[]): boolean {
  const p = placesOf(chat);
  return !!p && (("all" in p ? p.all : p.others ?? "off") !== "off" || known.some((k) => k !== MINE && chosen(p, k) !== "off"));
}
export function setOthers(chat: string, on: boolean): boolean {
  const ok = put(KEY + chat, { at: { [MINE]: chosen(placesOf(chat), MINE) }, ...(on ? { others: "read" as const } : {}) });
  tell();
  return ok;
}

/** What an agent is told of a place that isn't open to its chat, or is only read. */
export const ask = () => (typeof document !== "undefined" && document.body?.classList?.contains("ui-classic") ? "Ask the person to allow it: \"Also read my computers and Cloud\" under the message box." : "Ask the person to allow it: the + under the message box, then \"What it may use\".");
/** The file tools' side of it, for a chat (om/file-tools.ts FileToolsDeps). */
export function placesFor(chat: string, all: () => FileLocation[] = locations) {
  return {
    locations: () => all().filter((l) => mayUse(chat, l) !== "off"),
    closed: () => ({ labels: all().filter((l) => mayUse(chat, l) === "off").map((l) => l.label), how: ask() }),
    may: (l: FileLocation, path: string) => mayUse(chat, l, path),
  };
}
