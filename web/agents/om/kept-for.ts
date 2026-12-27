// The open models' keys that this browser keeps, and the models the person allowed for good to use providers that may train
// on what they're sent: each kept for whoever it is of (signed-in.ts, whoseNow), and neither used nor shown for anybody else.
//   - Of the account that was signed in as it was typed; typed signed out, nobody's, and used while nobody is signed in.
//     Once somebody is, the page asks once whether their account should use it (page/open-models.ts); the key's own row in
//     the picker offers it after that. Taken, it's that account's alone.
//   - While it isn't known who is signed in: none is used, and none is kept.
//   - Kept before they said whose they are (OLD): the one account's that was ever signed in here; nobody's if none was;
//     where there were several nobody can tell, so it's held: not used, not deleted, and the picker says so.
// Storage: { <account's hash, "" or HELD>: what is theirs }.
import { everHere, onWhose, whoseNow } from "../../workspace/signed-in";

const HELD = "?";
/** the accounts asked about the keys typed before */
export const ASKED = "sb-open-model-keys-asked";
type Of<T> = Record<string, T>;
const get = (k: string): any => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** What's kept under `key`, by whose it is, with what a page from before kept under `old` put where it belongs. `join`: the
 *  two of one account; what doesn't fit is held. */
function kept<T>(key: string, old: string, of: (v: unknown) => T | null, join: (was: T | undefined, more: T) => { all: T; rest?: T }): Of<T> {
  const all: Of<T> = Object.create(null), v = get(key);
  if (isMap(v)) for (const [who, x] of Object.entries(v)) { const t = of(x); if (t) all[who] = t; }
  const before = of(get(old));
  if (before) {
    const ever = everHere(), who = ever.length > 1 ? HELD : ever[0] ?? "", j = join(all[who], before);
    all[who] = j.all;
    if (j.rest && who !== HELD) all[HELD] = join(all[HELD], j.rest).all;
    // (a full storage: it stays as it was, and is looked at again)
    if (put(key, all)) try { localStorage.removeItem(old); } catch {}
  }
  return all;
}
function put(key: string, all: Of<unknown>): boolean {
  try { if (Object.keys(all).length) localStorage.setItem(key, JSON.stringify(all)); else localStorage.removeItem(key); return true; } catch { return false; }
}

// ---- keys, by slot (open-model.ts keySlot)
const KEYS = "sb-open-model-keys-v2", OLD_KEYS = "sb-open-model-keys-v1";
type Keys = Record<string, string>;
const keysOf = (v: unknown): Keys | null => { if (!isMap(v)) return null; const l = Object.entries(v).filter((x): x is [string, string] => typeof x[1] === "string" && !!x[1]); return l.length ? Object.fromEntries(l) : null; };
const allOf = () => kept<Keys>(KEYS, OLD_KEYS, keysOf, (was = {}, more) => { const rest = Object.fromEntries(Object.entries(more).filter(([s, k]) => s in was && was[s] !== k)); return { all: { ...more, ...was }, ...(Object.keys(rest).length ? { rest } : {}) }; });
/** kept in this tab only, each with whose it is */
const mem = new Map<string, { key: string; of: string }>();
/** Another account, or nobody, is signed in here now: what this tab had of the last one's goes. */
function forgetOthers() { const now = whoseNow(); if (now !== null) for (const [slot, m] of mem) if (m.of !== now) mem.delete(slot); }
onWhose(forgetOthers);
/** The key for a slot that whoever is here now may use, and whether it's kept in the browser's storage; else null. */
export function theirKey(slot: string): { key: string; stored: boolean } | null {
  forgetOthers();
  const now = whoseNow(), m = mem.get(slot);
  if (now === null) return null;
  if (m) return { key: m.key, stored: false };
  const k = allOf()[now]?.[slot];
  return k ? { key: k, stored: true } : null;
}
/** Kept for whoever is here now, in place of theirs there ("": theirs is forgotten). False while it isn't known who that is. */
export function keepKey(slot: string, key: string, stored: boolean): boolean {
  const now = whoseNow();
  if (now === null) return false;
  const all = allOf(), its = { ...all[now] };
  mem.delete(slot); delete its[slot];
  if (key && stored) its[slot] = key;
  if (Object.keys(its).length) all[now] = its; else delete all[now];
  // (what was kept there goes first, also for a key that is kept in this tab only)
  const done = put(KEYS, all);
  if (key && (!stored || !done)) mem.set(slot, { key, of: now });
  return true;
}
/** Every key there is here, whoever's: only for words to be cleaned of them. */
export const everyKey = (): string[] => [...Object.values(allOf()).flatMap((l) => Object.values(l)), ...[...mem.values()].map((m) => m.key)];
/** The slots with a key typed here while nobody was signed in, which the account that's in now has none for. */
export function typedBefore(): string[] {
  const now = whoseNow();
  if (!now) return [];
  const all = allOf();
  return Object.keys(all[""] ?? {}).filter((s) => !all[now]?.[s] && !mem.has(s));
}
/** The person says that their account uses those: they're its alone from now on. */
export function takeKeys(slots: string[]): void {
  const now = whoseNow(), may = typedBefore();
  if (!now) return;
  const all = allOf(), from = { ...all[""] }, to = { ...all[now] };
  for (const s of slots) if (may.includes(s)) { to[s] = from[s]; delete from[s]; }
  all[now] = to;
  if (Object.keys(from).length) all[""] = from; else delete all[""];
  put(KEYS, all);
}
/** Whether a key is held for a slot, as it can't be told which of this browser's accounts it is of. */
export const heldKey = (slot: string): boolean => !!whoseNow() && !!allOf()[HELD]?.[slot];
/** Whether the account that's in now was asked about the keys typed before (once, whatever they said). */
export const askedBefore = (): boolean => { const l = get(ASKED), now = whoseNow(); return !now || (Array.isArray(l) && l.includes(now)); };
export function nowAsked(): void { const l = get(ASKED), now = whoseNow(); if (now) try { localStorage.setItem(ASKED, JSON.stringify([...new Set([...(Array.isArray(l) ? l : []), now])])); } catch {} }

// ---- the models allowed for good to use providers that may store or train on the prompts
const ALWAYS = "sb-open-model-allow-always-v2", OLD_ALWAYS = "sb-open-model-allow-always";
const idsOf = (v: unknown): string[] | null => { const l = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; return l.length ? l : null; };
const alwaysOf = () => kept<string[]>(ALWAYS, OLD_ALWAYS, idsOf, (was = [], more) => ({ all: [...new Set([...was, ...more])] }));
export const allowedAlways = (): string[] => { const now = whoseNow(); return now === null ? [] : alwaysOf()[now] ?? []; };
export function allowAlways(id: string): void { const now = whoseNow(), all = alwaysOf(); if (now === null) return; all[now] = [...new Set([...(all[now] ?? []), id])]; put(ALWAYS, all); }

/** What a page from before kept is given its place, as the page starts: before anybody else signs in. */
export function placeOld(): void { allOf(); alwaysOf(); }
