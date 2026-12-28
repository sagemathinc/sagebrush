// The open models' keys that this browser keeps, and the leave a person gave a model's providers to train on what they're
// sent: each is of whoever was signed in here (signed-in.ts, whoseNow) as it was typed or given. This is the one place that
// hands them out, and only ever that one's:
//   - while it isn't known who is signed in, nothing is handed out, and nothing kept;
//   - typed signed out, it's nobody's, and used while nobody is signed in. What a page from before kept says nothing of
//     whose it is, so it stays where it was and is used for no one. Both are offered (page/model-keys.ts asks once, the key's
//     row in the picker any time), and are an account's only once the person says so;
//   - a message goes for who was in as the person sent it (sender), whatever it waits for.
// Storage: { <account's hash, or "">: what is theirs }.
import { accountDeleted, deletionMark, DELETED_PREFIX, onWhose, signedInHere, whoseNow } from "../../workspace/signed-in";
import type { OMThread, OpenModel } from "./label";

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
/** kept in this tab only, by whose they are. The page and the open models' chunk each have this module: the page gives the
 *  chunk its own (page/open-models.ts load), so what is typed in the picker is what the page asks about. */
// A tab may be asleep when another tab deletes the account. Keep a generation with its in-memory
// keys and check it on read too. Only the random marker, never a tab key, goes in local storage.
type Tab = { keys: Keys; mark: string | null };
let tab = new Map<string, Tab>();
export const tabKeys = () => tab;
export function shareTabKeys(of: Map<string, Tab>): void {
  if (of === tab) return;
  const had = tab;
  tab = of;
  for (const [who, k] of had) if (k.mark === deletionMark(who)) Object.assign(tabOf(who), k.keys);
}
function tabOf(who: string): Keys {
  const mark = deletionMark(who), old = tab.get(who);
  if (old && old.mark === mark) return old.keys;
  const keys = Object.create(null) as Keys;
  tab.set(who, { keys, mark });
  return keys;
}

/** `f` is called when what may be shown or used changes: who is here, or what is kept, in this tab or another. */
export function onKept(f: () => void): () => void {
  const off = onWhose(f);
  if (typeof addEventListener !== "function") return off;
  const stored = (e: StorageEvent) => {
    if (e.key?.startsWith(DELETED_PREFIX)) {
      const who = e.key.slice(DELETED_PREFIX.length);
      if (tab.get(who)?.mark !== deletionMark(who)) tab.delete(who);
      f();
    } else if (e.key === null || [KEYS, OLD_KEYS, ALWAYS, OLD_ALWAYS, ASKED].includes(e.key)) f();
  };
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
const everybodys = (): Keys[] => [...Object.values(allKeys()), keysIn(get(OLD_KEYS)), ...[...tab.keys()].map(tabOf)];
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
  if (all[now]?.includes(id)) return true;
  all[now] = [...(all[now] ?? []), id];
  return put(ALWAYS, all);
}
export type Leave = Pick<OpenModel, "model" | "allowCollection" | "allowBy" | "refusedBy">;
/** Whether whoever is here now said no to it in this chat: that counts there, also for a model they always allow. */
const refused = (m: Leave): boolean => { const now = whoseNow(); return now !== null && !!m.refusedBy?.includes(now); };
/** Whether whoever is here now allows it in a chat with this model. */
export const mayTrain = (m: Leave): boolean => { const now = whoseNow(); return now !== null && !!m.allowCollection && !refused(m) && (!!m.allowBy?.includes(now) || allowedAlways().includes(m.model)); };
/** The transcript goes with the request. The current person's answer controls their checkbox and
 *  question, but cannot grant permission on behalf of anyone else who wrote in this chat. */
export function maySendTraining(m: Leave, writers: readonly string[] = []): boolean {
  if (!mayTrain(m) || m.refusedBy?.length || writers.includes("?")) return false;
  const always = allAlways();
  return writers.every((w) => m.allowBy?.includes(w) || always[w]?.includes(m.model));
}
// Settings can open before the next send records the writer. Treat older messages
// and summaries the same way then, without changing the chat on display.
export function writersOf(t: OMThread | undefined): string[] {
  if (t?.omWriters?.length) return t.omWriters;
  const earlier = t?.entries.some((e) => (e.kind === "user" && e.mode !== "note") || (e.kind === "turn" && e.outcome));
  return earlier || t?.openModel?.preamble || t?.omSession?.messages.length ? ["?"] : [];
}
export function recordWriter(t: OMThread, who: string): boolean {
  const writers = writersOf(t);
  if (t.omWriters?.includes(who)) return false;
  if (!writers.includes(who)) writers.push(who);
  t.omWriters = writers;
  return true;
}
/** Whether to ask them: somebody allowed it in this chat, and they have said neither yes nor no. */
export const toAskTraining = (m: Leave): boolean => !!m.allowCollection && !mayTrain(m) && !refused(m);
/** Whoever is here now allows it for the chat, or doesn't: nobody else's answer changes. */
export function allowTraining(m: Leave, yes: boolean): void {
  const now = whoseNow();
  if (now === null) return;
  const but = (l?: string[]) => (l ?? []).filter((x) => x !== now), by = but(m.allowBy), no = but(m.refusedBy);
  (yes ? by : no).push(now);
  if (yes) m.allowCollection = true;
  if (by.length) m.allowBy = by; else delete m.allowBy;
  if (no.length) m.refusedBy = no; else delete m.refusedBy;
}
/** Picking the same model (e.g. to replace a key) is not a change of model. Only an explicit
 *  answer from the picker can change the current person's answer. */
export function keepTraining(m: Leave, was: Leave): void {
  const yes = m.allowBy;
  m.allowCollection ||= was.allowCollection;
  if (was.allowBy) m.allowBy = was.allowBy;
  if (was.refusedBy) m.refusedBy = was.refusedBy;
  if (yes?.length) allowTraining(m, true);
}
/** The chat goes on with another model: nobody has said anything about that one. */
export function forgetTraining(m: Leave): void { delete m.allowCollection; delete m.allowBy; delete m.refusedBy; }

// ---- offered: what was typed or given signed out, or before it said whose it is, and whoever is here now has none of
export function offered(): { keys: string[]; always: string[] } {
  const now = whoseNow();
  if (now === null) return { keys: [], always: [] };
  const keys = { ...keysIn(get(OLD_KEYS)), ...(now ? { ...allKeys()[""], ...tabOf("") } : {}) }, ids = [...idsIn(get(OLD_ALWAYS)), ...(now ? allAlways()[""] ?? [] : [])], has = allowedAlways();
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

/** An account is deleted (not signed out of): all of it here goes, by its hash (accountHash): its keys, also this tab's, what
 *  it always allows, that it was asked, and its answers in the chats given (their models). What is nobody's stays. True: a
 *  chat's model has changed, to be saved. */
export function forgetAccount(hash: string, chats: Leave[] = [], threads: OMThread[] = []): boolean {
  if (!hash) return false;
  for (const [k, all] of [[KEYS, allKeys()], [ALWAYS, allAlways()]] as const) if (hash in all) { delete all[hash]; put(k, all); }
  tab.delete(hash);
  accountDeleted(hash);
  const asked = idsIn(get(ASKED));
  if (asked.includes(hash)) put(ASKED, asked.filter((x) => x !== hash));
  let changed = false;
  for (const t of threads) if (t.omWriters?.includes(hash)) {
    t.omWriters = [...new Set(t.omWriters.map((w) => w === hash ? "?" : w))];
    changed = true;
  }
  for (const m of chats) for (const l of ["allowBy", "refusedBy"] as const) {
    if (!m[l]?.includes(hash)) continue;
    const left = m[l].filter((x) => x !== hash);
    if (left.length) m[l] = left; else delete m[l];
    changed = true;
  }
  told();
  return changed;
}
