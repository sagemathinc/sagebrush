// The order the person gave the agents within a part of the chat list ("project:<id>", "host:<id>", "browser"), by dragging a
// row or with Move up and Move down (sidebar.ts). It stays as they made it: nothing an agent does moves its row. One that the
// order doesn't have (a new one, one moved there by other means) stands at the top. A part nobody sorted has no order here.
// A project's and a host's are the person's in every browser: a record of the page's copy of what all their agents share
// (../global/orders.ts). What's here is that, kept for the list as the page starts; one made while that copy isn't open is
// "unsaved", and goes into it once it is. A part that goes by the latest activity again keeps the order it had ("was:<part>"),
// so that turning that off in its menu brings it back. This browser's own chats are only here, and so is their order.
import { AGENT_ORDER_KEY, copyHidden } from "../../workspace/hostlink/sign-out";
import type { GlobalPart } from "../global/index";
import { globalNow, globalPart, onOrders, onProjects } from "./global";

/** `unsaved`: the parts whose order isn't in the copy yet */
type Orders = Record<string, string[]>;
const told = new Set<() => void>();
let was: string | null = null, now: Orders = {}, /** storage is full: what this page has */ kept: Orders | null = null;
function all(): Orders {
  if (kept) return kept;
  let s: string | null = null;
  try { s = localStorage.getItem(AGENT_ORDER_KEY); } catch {}
  if (s !== was) {
    was = s; now = {};
    try { for (const [k, v] of Object.entries(JSON.parse(s ?? "{}"))) if (Array.isArray(v)) now[k] = v.filter((x) => typeof x === "string"); } catch {}
  }
  return now;
}
function put(next: Orders) {
  const o = Object.fromEntries(Object.entries(next).filter(([, l]) => l.length).sort(([a], [b]) => (a < b ? -1 : 1))), s = JSON.stringify(o);
  if (s === JSON.stringify(all())) return;
  try { if (s === "{}") localStorage.removeItem(AGENT_ORDER_KEY); else localStorage.setItem(AGENT_ORDER_KEY, s); kept = null; } catch { kept = o; }
  for (const f of told) f();
}
const wasKey = (part: string) => `was:${part}`;
const shared = (part: string) => /^(project|host):(.+)$/.exec(part)?.[2];
/** The order of a part's agents, if the person made one. (Nobody signed in here: only this browser's own.) */
export const orderOf = (part: string): string[] | undefined => (shared(part) && copyHidden() ? undefined : all()[part]);

/** A part that goes by its agents' names has this first in its order, before the one the person made by hand, if any. (A page
 *  from before that shows the one made by hand.) */
// (an id as the shared record takes them, which no agent has: theirs are 16 letters and digits)
const NAMED = "by-name";
export const namedOrder = (part: string) => orderOf(part)?.[0] === NAMED;
type Row = { id: string; /** what it's called, for the order by name */ name?: string; pinned?: boolean; /** when it was made */ created: number };
/** What each part had as the list was last made, by the latest activity. */
const drawn = new Map<string, string[]>();
/** A part's agents as the list has them: by the latest activity (`l`, as it comes), or as the person sorted them. */
export function arranged<T>(part: string, l: T[], of: (x: T) => Row): T[] {
  const order = orderOf(part);
  drawn.set(part, l.map((x) => of(x).id));
  if (!order) return l;
  if (order[0] === NAMED) return l.map((x) => ({ x, r: of(x) })).sort((a, b) => Number(!!b.r.pinned) - Number(!!a.r.pinned) || (a.r.name ?? "").localeCompare(b.r.name ?? "", undefined, { numeric: true, sensitivity: "base" }) || (a.r.id < b.r.id ? -1 : 1)).map((y) => y.x);
  const at = new Map(order.map((id, i) => [id, i]));
  return l.map((x) => ({ x, r: of(x), i: at.get(of(x).id) ?? -1 }))
    .sort((a, b) => Number(!!b.r.pinned) - Number(!!a.r.pinned) || a.i - b.i || b.r.created - a.r.created || (a.r.id < b.r.id ? -1 : 1)).map((y) => y.x);
}
/** So many are kept in one: 40 KB of a record. The ones that aren't in the list now go first. */
function short(ids: string[], shown: Set<string>): string[] {
  const long = (l: string[]) => JSON.stringify(l).length > 39_000;
  if (!long(ids)) return ids;
  let l = ids.filter((id) => shown.has(id));
  while (long(l)) l = l.slice(0, -Math.ceil(l.length / 20));
  return l;
}
/** Where one is put: right above `before`, or else right below `after` (both in the list, and pinned or not as it is). */
export type Place = { before?: string; after?: string };
/** The order `ids` (all that a part has, as it's drawn) with one of them, or one that comes to it, at another place. Those
 *  of the order before that aren't in this browser's list now keep theirs. */
export function movedIn(order: string[] | undefined, ids: string[], id: string, to: Place): string[] {
  const had = new Set(order ?? []), all = [...ids.filter((x) => !had.has(x)), ...(order ?? [])].filter((x) => x !== id);
  const i = to.before !== undefined ? all.indexOf(to.before) : to.after !== undefined ? all.indexOf(to.after) + 1 : 0;
  all.splice(Math.max(0, i), 0, id);
  return short(all, new Set([...ids, id]));
}
/** One agent put elsewhere in a part. What takes that back, if nobody has changed it since. */
export function place(part: string, ids: string[], id: string, to: Place): () => void {
  const had = orderOf(part), was = all()[wasKey(part)], next = movedIn(had?.[0] === NAMED ? [...ids, ...had.slice(1).filter((x) => !ids.includes(x))] : had, ids, id, to);
  set(part, next);
  return () => { if (JSON.stringify(orderOf(part)) === JSON.stringify(next)) set(part, had ?? [], was); };
}
/** A part goes by the latest activity again, and keeps the order it had for later. */
export const byActivity = (part: string) => set(part, [], orderOf(part));
/** No longer by the latest activity: in the order it had before, or as it is now. True: that is what it is now. */
export function byHand(part: string, /** as the list shows them (none: it's folded) */ rows: string[]): boolean {
  const was = all()[wasKey(part)], seen = new Set(rows), now = [...rows, ...(drawn.get(part) ?? []).filter((id) => !seen.has(id))];
  set(part, was ?? short(now, new Set(now)));
  return !was;
}

/** A part goes by its agents' names, or no longer: in the order the person made, else by the latest activity. */
export function byName(part: string, on: boolean) {
  const hand = (orderOf(part) ?? all()[wasKey(part)] ?? []).filter((x) => x !== NAMED);
  set(part, on ? [NAMED, ...hand] : hand);
}

/** `was`: the order it had, for one that goes by the latest activity now. */
function set(part: string, ids: string[], was: string[] = []) {
  const o = all(), later = shared(part) ? [...new Set([...(o.unsaved ?? []), part])] : o.unsaved ?? [];
  // (none left of one that's still to be written: that is written too)
  put({ ...o, [part]: ids, [wasKey(part)]: ids.length ? [] : was, unsaved: later });
  if (shared(part)) void globalPart().then((p) => { if (p) return save(p); }).catch(() => {});
}
/** A new chat is made on its host now, and has that one's id: it keeps the place it was given before. */
export function nowCalled(was: string, id: string) {
  for (const [k, l] of Object.entries(all())) {
    if (k === "unsaved" || !l.includes(was)) continue;
    const part = k.replace(/^was:/, ""), as = (x: string[] = []) => [...new Set(x.map((y) => (y === was ? id : y)))];
    set(part, as(all()[part]), as(all()[wasKey(part)]));
  }
}
/** What isn't in the copy yet goes there, one after another. */
let saving: Promise<void> | null = null;
const save = (p: GlobalPart): Promise<void> => (saving ??= (async () => {
  // (what couldn't be kept: it stays this browser's, and is tried again as it's changed, or as the page is next opened)
  const failed = new Map<string, string>(), says = (part: string) => JSON.stringify([all()[part] ?? [], all()[wasKey(part)] ?? []]);
  try {
    // (looked at anew each time: another part, or this one again, may be changed while one is written)
    for (let part: string | undefined; (part = (all().unsaved ?? []).find((x) => failed.get(x) !== says(x))) !== undefined; ) {
      const what = says(part), no = await p.orders.set(shared(part)!, all()[part] ?? [], all()[wasKey(part)]);
      if (no !== null) { console.warn("The order of the agents isn't kept for your other browsers:", no); failed.set(part, what); continue; }
      const o = all();
      if (says(part) === what) put({ ...o, unsaved: (o.unsaved ?? []).filter((x) => x !== part) });
    }
  } catch { /* (signed out) */ } finally { saving = null; }
  mirror();
})());
/** The copy's orders, as they are now, but for those this page is about to write. */
function mirror(p: GlobalPart | null = globalNow()) {
  if (!p) return;
  const o = all(), mine = new Set(o.unsaved ?? []), next: Orders = {};
  for (const [k, l] of Object.entries(o)) { const part = k.replace(/^was:/, ""); if (!shared(part) || mine.has(part)) next[k] = l; }
  for (const [id, d] of p.orders.all()) { const k = `${id.startsWith("pj-") ? "project" : "host"}:${id}`; if (!mine.has(k)) { next[k] = d.ids; next[wasKey(k)] = d.was ?? []; } }
  put(next);
}
/** `f` whenever an order is changed: here, in another tab, or in another browser of theirs. */
export function onAgentOrder(f: () => void) {
  told.add(f);
  if (told.size > 1) return;
  onOrders.add(() => mirror());
  onProjects.add((p) => { mirror(p); if (p && all().unsaved?.length) void save(p); });
  addEventListener("storage", (e) => { if (e.key === AGENT_ORDER_KEY || e.key === null) for (const g of told) g(); });
}
