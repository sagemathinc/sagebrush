// The open models' keys that this browser keeps, and the leave a person gave a model's providers to train on what they're
// sent: each is of whoever was signed in here (signed-in.ts, whoseNow) as it was typed or given. This is the one place that
// hands them out, and only ever that one's:
//   - while it isn't known who is signed in, nothing is handed out, and nothing kept;
//   - typed signed out, it's nobody's, and used while nobody is signed in. What a page from before kept says nothing of
//     whose it is, so it stays where it was and is used for no one. Both are offered (page/model-keys.ts asks once, the key's
//     row in the picker any time), and are an account's only once the person says so;
//   - a message goes for who was in as the person sent it (sender), whatever it waits for.
// Storage: { <account's hash, or "">: what is theirs }.
import { onWhose, signedInHere, whoseNow } from "../../workspace/signed-in";
import type { OpenModel } from "./label";

type Keys = Record<string, string>;
const KEYS = "sb-open-model-keys-v2", ALWAYS = "sb-open-model-allow-always-v2";
/** a page from before keeps its own here, by slot, and as a list */
const OLD_KEYS = "sb-open-model-keys-v1", OLD_ALWAYS = "sb-open-model-allow-always";
/** whoever was asked about what is offered */
const ASKED = "sb-open-model-keys-asked";
/** said in the tab that changed any of it (the others have the storage's event) */
const KEPT_EVENT = "sagebrush:model-keys";
export const FULL = "This browser's storage is full. Make some room, then try again.";

const get = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const empty = (v: object) => !Object.keys(v).length;
/** Whether it's written. (What gets smaller fits a full storage too.) */
function put(k: string, v: object): boolean {
  try { if (empty(v)) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
}
const told = () => { if (typeof dispatchEvent === "function") dispatchEvent(new Event(KEPT_EVENT)); };
/** A map's entries that `of` takes, with no name of an object's own in it. */
function mapOf<T>(v: unknown, of: (x: unknown) => T | null): Record<string, T> {
  const m: Record<string, T> = Object.create(null);
  if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) { const t = of(x); if (t !== null) m[k] = t; }
  return m;
}
const keysIn = (v: unknown): Keys => mapOf(v, (x) => (typeof x === "string" && x ? x : null));
const idsIn = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const allKeys = () => mapOf(get(KEYS), keysIn), allAlways = () => mapOf(get(ALWAYS), idsIn);
/** kept in this tab only, by whose they are */
const tab = new Map<string, Keys>();
const tabOf = (who: string): Keys => { let k = tab.get(who); if (!k) tab.set(who, (k = Object.create(null) as Keys)); return k; };

/** `f` is called when what may be shown or used changes: who is here, or what is kept, in this tab or another. */
export function onKept(f: () => void): () => void {
  const off = onWhose(f);
  if (typeof addEventListener !== "function") return off;
  const stored = (e: StorageEvent) => { if (e.key === null || [KEYS, OLD_KEYS, ALWAYS, OLD_ALWAYS, ASKED].includes(e.key)) f(); };
  addEventListener("storage", stored); addEventListener(KEPT_EVENT, f);
  return () => { off(); removeEventListener("storage", stored); removeEventListener(KEPT_EVENT, f); };
}

// ---- who a message is of
/** Who sends something now: who is in, or was last while that isn't known; the first the site names, if nobody ever was
 *  (null till then). */
export type Sender = () => string | null;
export function sender(): Sender {
  let who = whoseNow() ?? signedInHere(), off = () => {};
  const look = (): string | null => { if (who === null && (who = whoseNow()) !== null) off(); return who; };
  if (who === null) off = onWhose(look);
  return look;
}

// ---- keys, by slot (open-model.ts keySlot)
/** The key for a slot that whoever is here now has, and whether it's kept in the browser's storage; else null. */
export function theirKey(slot: string): { key: string; stored: boolean } | null {
  const now = whoseNow();
  if (now === null) return null;
  const here = tabOf(now)[slot], key = here ?? allKeys()[now]?.[slot];
  return key ? { key, stored: !here } : null;
}
/** Kept for whoever is here now, in place of theirs there ("": theirs is forgotten): in the browser's storage (`stored`), or
 *  in this tab where it isn't to be or there's no room. False: nothing was done, as it isn't known who that is. */
export function keepKey(slot: string, key: string, stored: boolean): boolean {
  const now = whoseNow();
  if (now === null) return false;
  const all = allKeys(), its = (all[now] ??= Object.create(null) as Keys), had = slot in its;
  delete tabOf(now)[slot];
  if (key && stored) its[slot] = key;
  let done = !!key && stored && put(KEYS, all);
  if (!done) {
    // (the one that was there goes all the same)
    delete its[slot];
    if (empty(its)) delete all[now];
    done = !had || put(KEYS, all);
    if (key) tabOf(now)[slot] = key;
  }
  told();
  return done;
}
const everybodys = (): Keys[] => [...Object.values(allKeys()), keysIn(get(OLD_KEYS)), ...tab.values()];
/** Every key there is here, whoever's: only for words to be cleaned of them. */
export const everyKey = (): string[] => everybodys().flatMap((k) => Object.values(k));
/** Whether there is a key for a slot here, whoever's: its server takes one. */
export const takesKey = (slot: string): boolean => everybodys().some((k) => !!k[slot]);

// ---- a model's providers may store or train on the prompts: one model always, or one chat's (its record says for whom)
/** The models whoever is here now always allows it. */
export const allowedAlways = (): string[] => { const now = whoseNow(); return now === null ? [] : allAlways()[now] ?? []; };
/** False: not kept. */
export function allowAlways(id: string): boolean {
  const now = whoseNow(), all = allAlways();
  if (now === null) return false;
  all[now] = [...new Set([...(all[now] ?? []), id])];
  return put(ALWAYS, all);
}
type Leave = Pick<OpenModel, "model" | "allowCollection" | "allowBy">;
/** Whether whoever is here now allows it in a chat with this model. */
export const mayTrain = (m: Leave): boolean => { const now = whoseNow(); return now !== null && !!m.allowCollection && (!!m.allowBy?.includes(now) || allowedAlways().includes(m.model)); };
/** They allow it for the chat, or it's off there. */
export function allowTraining(m: Leave, yes: boolean): void {
  const now = whoseNow();
  if (yes && now === null) return;
  m.allowCollection = yes;
  if (yes) m.allowBy = [...new Set([...(m.allowBy ?? []), now!])]; else delete m.allowBy;
}

// ---- offered: what was typed or given signed out, or before it said whose it is, and whoever is here now has none of
export function offered(): { keys: string[]; always: string[] } {
  const now = whoseNow();
  if (now === null) return { keys: [], always: [] };
  const keys = { ...keysIn(get(OLD_KEYS)), ...(now ? { ...allKeys()[""], ...tab.get("") } : {}) }, ids = [...idsIn(get(OLD_ALWAYS)), ...(now ? allAlways()[""] ?? [] : [])], has = allowedAlways();
  return { keys: Object.keys(keys).filter((s) => !theirKey(s)), always: [...new Set(ids)].filter((id) => !has.includes(id)) };
}
/** The person says that those are theirs: whoever is here now has them, and nobody else any more. False: not all could be
 *  kept, and what couldn't is offered still. */
export function take(what: { keys?: string[]; always?: string[] }): boolean {
  const now = whoseNow(), may = offered();
  if (now === null) return false;
  const slots = (what.keys ?? []).filter((s) => may.keys.includes(s)), ids = (what.always ?? []).filter((id) => may.always.includes(id));
  const all = allKeys(), old = keysIn(get(OLD_KEYS)), its = (all[now] ??= Object.create(null) as Keys), out = now ? all[""] ?? {} : {}, here = now ? tabOf("") : {};
  for (const s of slots) {
    if (here[s]) { tabOf(now)[s] = here[s]; delete here[s]; continue; }
    const from = out[s] ? out : old;
    its[s] = from[s]; delete from[s];
  }
  if (now && empty(out)) delete all[""];
  if (empty(its)) delete all[now];
  // (written where it goes to first: no room there, and it stays where it is)
  let done = !slots.length || (put(KEYS, all) && put(OLD_KEYS, old));
  if (ids.length) {
    const lists = allAlways(), rest = (l: string[]) => l.filter((id) => !ids.includes(id));
    lists[now] = [...(lists[now] ?? []), ...ids];
    if (now && lists[""] && !(lists[""] = rest(lists[""])).length) delete lists[""];
    done = put(ALWAYS, lists) && put(OLD_ALWAYS, rest(idsIn(get(OLD_ALWAYS)))) && done;
  }
  told();
  return done;
}
/** Whether whoever is here now was asked about it (once, whatever they said; not known who: no question now). */
export const askedBefore = (): boolean => { const now = whoseNow(); return now === null || idsIn(get(ASKED)).includes(now); };
export function nowAsked(): void { const now = whoseNow(); if (now !== null && !askedBefore()) { put(ASKED, [...idsIn(get(ASKED)), now]); told(); } }
