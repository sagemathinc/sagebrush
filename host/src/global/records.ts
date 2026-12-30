// Global records (docs/global.md): what the person's agents share across hosts and with the agents in the browser page,
// as small records that never change. This file is the one set of rules, the same in a host and in the page: what a record
// is, its id and what is signed, which version of a note is current, and whose word counts as the person's. No file, no
// Node, no browser here: hashing and signatures are the caller's.
//
//   - A record's id is the hash of its content, so nobody can change one and keep its id. Copies merge as sets.
//   - The person's records are signed with a browser's signing key, which is in the record. An unsigned one is an agent's:
//     information, whoever carried it and whatever it says.
//   - `person` on a kept record is the copy's own finding that the key is a browser of the person's (trustedKeys).
//     Everything else asks that, never the record's own words.
//   - No clock decides anything between copies. A record names those its maker had seen of the same note, thread or key
//     (`after`), and one is later than another when that one is among those before it. Of two that didn't see each other
//     neither is, and every copy settles it the same way, by what the records are. How long ago one was made is a copy's
//     own count (`since`), for showing it and for what runs out; no time is in a record but a date the person set.
import { BRIEF_NAME, DESC_MAX, HANDLE_RE, ID_RE, type Kind, KINDS, type Note, NOTE_MAX, oneLine, OWN_WORD, TRIGGERS_MAX } from "../memory/read.ts";

/** One by the person: the public half of the signing key it's signed with (P-256, uncompressed, base64url). */
export type Signed = { key: string };
/** One by an agent, as the place it was made says: that place's id and name, and the agent's conversation and handle. */
export type Said = { host: string; name: string; conversation?: string; handle?: string };
export type NoteData = {
  kind: Kind; description: string; body: string; triggers?: string[]; name?: string; replaces?: string;
  /** how long there had been such a note as this version of it was made, in ms */
  age?: number;
  archived?: boolean; imported?: boolean; /** …with which file (upload.ts) */ upload?: string;
  /** only the person's own mean anything */
  pinned?: boolean; confirmed?: boolean; approved?: string;
  /** a version of the person's of an agent's note: the agent's */
  author?: Said;
  /** …and that they changed its words, so no newer one of the agent's stands in for it by itself */
  edited?: boolean;
  /** a version the person made of a note whose signer wasn't known where they made it (put away, say): they didn't take
   *  its words for theirs, so it still waits, unless another version says whose it is */
  waits?: boolean;
};
export type PostData = { post: string; /** the thread's, in its first post */ title?: string; kind: "note" | "question" | "proposal"; text: string; until?: number; ended?: "withdrawn" };
export type Rec = {
  v: 2;
  /** note: a version of a note (of: its id). post: a version of a board post (of: its thread). claim, done: of a thread.
   *  decide: what the person made of a proposal (of: its thread). browser: whether another browser is the person's (of:
   *  its key). host: whether a host of theirs works with their others (of: the key of its channel). mark: a bookmark of
   *  theirs (of: a hash of what it's on). seen: what they opened in one browser in one week (of: that browser and week).
   *  project: a project's name (of: its id). outside: an agent on another computer and the projects it belongs to (of: the
   *  key of its channel). order: how the person sorted the agents of a project or of a host. */
  kind: "note" | "post" | "claim" | "done" | "decide" | "browser" | "host" | "mark" | "seen" | "project" | "outside" | "order";
  of: string;
  /** The latest there were of it where this one was made: what it answers. */
  after: string[];
  /** one above the highest there was in the copy it was made in, of any note, thread or key: so of any two, one made by who
   *  had the other has the higher */
  n: number;
  by: Signed | Said;
  data: Record<string, unknown>;
  sig?: string;
};
/** A record as a copy has it. person: by a browser this copy knows for the person's. since: when it was made, by this
 *  copy's own clock: as it came, less the time that the others say they had had it. */
export type Kept = { id: string; rec: Rec; person: boolean; since: number; /** the person's word still, though the browser that signed it isn't theirs any more */ left?: true; /** where it came from (a host's id), or nothing: made here */ from?: string };

export const REC_MAX = 48 * 1024, COPY_MAX = 50_000, COPY_BYTES = 96 * 1024 * 1024, CALL_MAX = 200, CALL_BYTES = 2 * 1024 * 1024, HAVE_MAX = 5000;
/** …and what the person says of their browsers, hosts and agents outside may be so many more (hostword.ts wordRoom) */
export const WORDS_MAX = 1000;
/** When there was one, by this copy's clock, that others say they've had for `age`. */
export const sinceOf = (now: number, age: unknown) => now - (typeof age === "number" && age > 0 && age < now ? Math.floor(age) : 0);
/** unsigned versions of one note, or records of one thread */
export const VERSIONS_MAX = 20, THREAD_MAX = 600;
const N_MAX = 1e15;
/** An agent's record whose number is so far above all that a copy has isn't counted on from. */
const LEAP = 1_000_000;
/** how many a record names */
export const AFTER_MAX = 16;
/** what a bookmark is of, and a part of a browser's week of history; how large one may be */
export const MARK_ID = /^mk-[0-9a-f]{32}$/, SEEN_ID = /^sn-[0-9a-f]{16}-\d{4}w\d{2}-\d{1,2}$/, MARK_MAX = 16 * 1024, SEEN_ITEMS = 400, SEEN_PARTS = 99, TO_MAX = 4200;
/** Kinds of which only the last version says anything (oldVersions). */
export const versioned = (kind: Rec["kind"]) => kind === "mark" || kind === "seen" || kind === "order";
/** What a browser of the person's said of these stays their word when that browser is taken out; what it says after doesn't
 *  count. (A host has it so for all it keeps: store.ts.) */
export const stays = (kind: Rec["kind"]) => versioned(kind) || kind === "project";
/** a project's id: a tag like any other (messages.ts TAG_RE) */
export const PROJECT_ID = /^pj-[a-z2-7]{16}$/, PROJECT_MAX = 4096;
const OUTSIDE_BYTES = 4096;
/** what an order is of: a project, or a host */
export const ORDER_ID = /^or-(pj-[a-z2-7]{16}|[a-z2-7]{26})$/, ORDER_BYTES = 40 * 1024;
export const REC_ID = /^[0-9a-f]{40}$/, KEY = /^B[A-Za-z0-9_-]{86}$/, SIG = /^[A-Za-z0-9_-]{86}$/, HOST_KEY = /^[A-Za-z0-9_-]{43}$/;
export const THREAD_ID = /^t[0-9a-f]{10}$/, POST_ID = /^p[0-9a-f]{10}$/;
const PLACE = /^[A-Za-z0-9_-]{4,64}$/, CONV = /^[\w.-]{1,100}$/;
export const isSigned = (b: Rec["by"]): b is Signed => "key" in b;
/** How many bytes a text is, as it's sent and kept (UTF-8). */
export const bytesOf = (s: string) => new TextEncoder().encode(s).length;

const sorted = (x: unknown): unknown => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x as object).filter((k) => (x as any)[k] !== undefined).sort().map((k) => [k, sorted((x as any)[k])])) : x;
/** What is hashed and signed: every field in one order, after a label of its own, so one text is one record and nothing
 *  else that is ever signed can pass for it. */
export const textOf = (r: Rec): string => { const { sig: _s, ...rest } = r; return JSON.stringify(["sagebrush global record, v2", sorted(rest)]); };

const noKeys = { added: null, last: null, again: null };
/** All that's in one but its keys and signature, to look for a credential in: chance letters of theirs look like one now
 *  and then. */
export const wordsIn = (r: Rec): string => JSON.stringify([isSigned(r.by) ? null : r.by, r.kind === "browser" || r.kind === "host" || r.kind === "outside" || versioned(r.kind) ? null : r.of, r.kind === "host" ? r.data.name : r.kind === "outside" ? { ...r.data, id: null, replaces: null } : r.kind === "order" ? { ...r.data, ids: null, was: null, ...noKeys } : r.kind === "mark" || r.kind === "project" ? { ...r.data, ...noKeys } : r.kind === "seen" ? { ...r.data, device: { ...(r.data.device as object), key: null } } : r.data]);

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown, max: number, line = false): x is string => typeof x === "string" && x.length <= max && (!line || oneLine(x) === x);
const only = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const count = (x: unknown) => Number.isSafeInteger(x) && (x as number) >= 0;
const opt = (x: unknown, ok: (x: any) => boolean) => x === undefined || ok(x);
const flag = (x: unknown) => typeof x === "boolean";
const saidOk = (b: unknown) => obj(b) && only(b, ["host", "name", "conversation", "handle"]) && typeof b.host === "string" && PLACE.test(b.host) && text(b.name, 80, true) && opt(b.conversation, (c) => typeof c === "string" && CONV.test(c)) && opt(b.handle, (h) => typeof h === "string" && HANDLE_RE.test(h));
/** An address as it is: a file's name may have two spaces together, or one at its end. */
export const addressOk = (x: unknown): x is string => typeof x === "string" && !!x && x.length <= TO_MAX && !/[\p{Cc}\u2028\u2029]/u.test(x);
/** What a bookmark or a line of history is of: its kind and address, and what is shown of it. (A field or a kind of thing
 *  that another version knows is kept and passed on, as it was signed.) */
const thingOk = (d: any) => obj(d) && typeof d.kind === "string" && /^[a-z]{1,20}$/.test(d.kind) && addressOk(d.to) && opt(d.title, (t) => text(t, 200, true)) && opt(d.lines, (t) => text(t, 600)) && opt(d.where, (t) => text(t, 300, true)) && opt(d.nth, count) && opt(d.project, (p) => typeof p === "string" && PROJECT_ID.test(p));
/** A browser's key, where there is one. */
const keyOk = (x: unknown) => x === undefined || (typeof x === "string" && KEY.test(x));
/** Which browser added a thing, and which changed it last (marks.ts, Made). */
const madeOk = (d: any) => obj(d) && keyOk(d.added) && keyOk(d.last) && opt(d.again, (x) => typeof x === "string" && REC_ID.test(x)) && opt(d.times, count);
/** The agents in an order, each once. */
const idList = (l: unknown) => Array.isArray(l) && l.every((x) => typeof x === "string" && /^[\w-]{1,64}$/.test(x)) && new Set(l).size === l.length;
const DATA: Record<Rec["kind"], { of: RegExp; ok: (d: any) => boolean }> = {
  note: { of: ID_RE, ok: (d) => only(d, ["kind", "description", "body", "age", "triggers", "name", "replaces", "archived", "imported", "upload", "pinned", "confirmed", "approved", "author", "edited", "waits"]) && KINDS.includes(d.kind) && d.kind !== "handoff" && text(d.description, DESC_MAX, true) && !!d.description && text(d.body, NOTE_MAX) && opt(d.age, count) && opt(d.upload, (u) => typeof u === "string" && /^[0-9a-z]{1,40}$/.test(u))
    && opt(d.triggers, (t) => Array.isArray(t) && t.length <= TRIGGERS_MAX && t.every((x) => text(x, 60, true))) && opt(d.name, (n) => typeof n === "string" && BRIEF_NAME.test(n)) && (d.kind === "brief") === (d.name !== undefined) && opt(d.replaces, (r) => typeof r === "string" && ID_RE.test(r))
    && [d.archived, d.imported, d.pinned, d.confirmed, d.waits, d.edited].every((x) => opt(x, flag)) && opt(d.approved, (a) => typeof a === "string" && /^[0-9a-f]{64}$/.test(a)) && opt(d.author, saidOk) },
  post: { of: THREAD_ID, ok: (d) => only(d, ["post", "title", "kind", "text", "until", "ended"]) && typeof d.post === "string" && POST_ID.test(d.post) && opt(d.title, (t) => text(t, 200, true) && !!t) && ["note", "question", "proposal"].includes(d.kind) && text(d.text, NOTE_MAX) && !!d.text.trim() && opt(d.until, (u) => Number.isSafeInteger(u) && u > 0) && opt(d.ended, (e) => e === "withdrawn") },
  claim: { of: THREAD_ID, ok: (d) => only(d, ["release", "on"]) && opt(d.release, flag) && opt(d.on, flag) },
  done: { of: THREAD_ID, ok: (d) => only(d, ["open"]) && opt(d.open, flag) },
  decide: { of: THREAD_ID, ok: (d) => only(d, ["post", "how", "note"]) && typeof d.post === "string" && POST_ID.test(d.post) && ["kept", "dropped"].includes(d.how) && opt(d.note, (n) => typeof n === "string" && ID_RE.test(n)) },
  // (all: what that browser added goes too)
  browser: { of: KEY, ok: (d) => only(d, ["mine", "all"]) && flag(d.mine) && opt(d.all, (a) => a === true && d.mine === false) },
  // (taken off: `gone`, with none of its words)
  mark: { of: MARK_ID, ok: (d) => madeOk(d) && thingOk(d) && opt(d.gone, flag) && !(d.gone && (d.title ?? d.lines ?? d.where ?? d.pic) !== undefined) && opt(d.pic, (p) => typeof p === "string" && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(p)) && bytesOf(JSON.stringify(d)) <= MARK_MAX },
  seen: { of: SEEN_ID, ok: (d) => obj(d.device) && typeof d.device.id === "string" && PLACE.test(d.device.id) && text(d.device.name, 80, true) && keyOk(d.device.key) && Array.isArray(d.items) && d.items.length <= SEEN_ITEMS && d.items.every((i: any) => thingOk(i) && count(i.at) && opt(i.r, count) && opt(i.n, count)) },
  // (a field that another version knows is kept, up to PROJECT_MAX in all)
  project: { of: PROJECT_ID, ok: (d) => madeOk(d) && text(d.name, 60, true) && !!d.name && !/[\p{C}]/u.test(d.name) && opt(d.gone, flag) && bytesOf(JSON.stringify(d)) <= PROJECT_MAX },
  outside: { of: HOST_KEY, ok: (d) => typeof d.name === "string" && HANDLE_RE.test(d.name) && d.name.length <= 34 && text(d.computer, 80, true) && !!d.computer && !/[\p{C}]/u.test(d.computer) && typeof d.id === "string" && /^[a-z2-7]{26}$/.test(d.id) && flag(d.on)
    && Array.isArray(d.projects) && d.projects.length <= 10 && new Set(d.projects).size === d.projects.length && d.projects.every((p: unknown) => typeof p === "string" && PROJECT_ID.test(p)) && opt(d.until, (u) => Number.isSafeInteger(u) && u > 0) && opt(d.replaces, (k) => typeof k === "string" && HOST_KEY.test(k)) && bytesOf(JSON.stringify(d)) <= OUTSIDE_BYTES },
  order: { of: ORDER_ID, ok: (d) => madeOk(d) && idList(d.ids) && opt(d.was, idList) && bytesOf(JSON.stringify(d)) <= ORDER_BYTES },
  host: { of: HOST_KEY, ok: (d) => only(d, ["id", "name", "linked"]) && typeof d.id === "string" && /^[a-z2-7]{26}$/.test(d.id) && text(d.name, 80, true) && !!d.name && flag(d.linked) },
};
/** What came as a record, checked in every part, or why it isn't one. Its signature is still to be checked. */
export function check(x: unknown): { ok: true; rec: Rec } | { ok: false; why: string } {
  const no = (why: string) => ({ ok: false as const, why });
  if (!obj(x) || !only(x, ["v", "kind", "of", "after", "n", "by", "data", "sig"]) || x.v !== 2) return no("not a record this version reads");
  const k = typeof x.kind === "string" && Object.hasOwn(DATA, x.kind) ? DATA[x.kind as Rec["kind"]] : undefined;
  if (!k || typeof x.of !== "string" || !k.of.test(x.of) || !obj(x.data) || !k.ok(x.data)) return no("not a record this version reads");
  if (!Number.isSafeInteger(x.n) || (x.n as number) < 1 || (x.n as number) > N_MAX) return no("its number is out of bounds");
  if (!Array.isArray(x.after) || x.after.length > AFTER_MAX || new Set(x.after).size !== x.after.length || !x.after.every((a) => typeof a === "string" && REC_ID.test(a))) return no("what it comes after isn't said as it must be");
  const signed = obj(x.by) && "key" in x.by;
  if (signed ? !only(x.by as any, ["key"]) || typeof (x.by as any).key !== "string" || !KEY.test((x.by as any).key) || typeof x.sig !== "string" || !SIG.test(x.sig) : !saidOk(x.by) || x.sig !== undefined) return no("who it's by isn't said as it must be");
  if (["decide", "browser", "host", "project", "outside", "mark", "seen", "order"].includes(x.kind as string) && !signed) return no("only the person's own browser says that");
  if (x.kind === "outside" && x.data.replaces === x.of) return no("it can't stand in for itself");
  if (x.kind === "browser" && x.of === (x.by as any).key) return no("a browser can't speak for itself");
  if (bytesOf(JSON.stringify(x)) > REC_MAX) return no("it's too large");
  return { ok: true, rec: x as Rec };
}

// ---- which is later
/** The highest number a copy counts on from, with this one in it. */
export const topOf = (top: number, k: Pick<Kept, "rec" | "person">) => (k.person || k.rec.n <= top + LEAP ? Math.max(top, k.rec.n) : top);
/** The number each of those (all there are of one note, thread or key) counts with among them: its own, or one above the
 *  highest it names, if that's more. */
function numbers(l: Kept[]): Map<string, number> {
  const by = new Map(l.map((k) => [k.id, k])), d = new Map<string, number>(), open = new Set<string>();
  for (const k0 of l) {
    const todo = [k0];
    while (todo.length) {
      const k = todo.at(-1)!;
      if (d.has(k.id)) { todo.pop(); continue; }
      const up = k.rec.after.flatMap((a) => by.get(a) ?? []), left = open.has(k.id) ? [] : up.filter((x) => !d.has(x.id));
      open.add(k.id);
      if (left.length) { todo.push(...left); continue; }
      todo.pop();
      d.set(k.id, Math.max(k.rec.n, ...up.map((x) => 1 + (d.get(x.id) ?? 0))));
    }
  }
  return d;
}
/** The place of one record among all others, whatever they're of, as a text to compare: its number, then its id. Whatever
 *  says which of two is the later asks this. d: the numbers of all there are of what it's of. */
const placeOf = (k: Kept, d: Map<string, number>) => `${String(d.get(k.id)).padStart(16, "0")} ${k.id}`;
/** …of the first record of something, and of its last. */
export type Place = readonly [first: string, last: string];
/** Those in an order that has each after all it names, and is the same in every copy that has the same ones: by their
 *  places. all: all there are of the same note, thread or key, if l is only some of them. */
export function inOrder(l: Kept[], all = l): Kept[] {
  if (l.length < 2) return [...l];
  const d = numbers(all), at = new Map(l.map((k) => [k, placeOf(k, d)]));
  return [...l].sort((a, b) => (at.get(a)! < at.get(b)! ? -1 : 1));
}
/** Those that no other of them comes after, in their order: the last is the one that counts. More than one: made by some
 *  who didn't see each other's. `all`: of the same, if l is only some of them: one of l may come after another by way of
 *  one that isn't in it. */
export function tips(l: Kept[], all = l): Kept[] {
  const before = beforeThem(l, all);
  return inOrder(l, all).filter((k) => !before.has(k.id));
}
/** The ids of all that those come after, by way of what is in `all`. */
export function beforeThem(l: Kept[], all: Kept[]): Set<string> {
  const by = new Map(all.map((k) => [k.id, k])), before = new Set<string>(), todo = l.flatMap((k) => k.rec.after);
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) if (!before.has(id)) { before.add(id); todo.push(...(by.get(id)?.rec.after ?? [])); }
  return before;
}
const last = (l: Kept[], all?: Kept[]): Kept | undefined => tips(l, all).at(-1);
/** Where each note, thread ("thread") and post ("thread post") stands among all there are, for whoever lists them: the
 *  places, in the one order, of the record that began it and of the last that changed it (of a thread: the last post or
 *  end). Of what the person signed only their own records count, so nobody else moves it. */
export function placesOf(records: Iterable<Kept>): Map<string, Place> {
  const out = new Map<string, Place>(), own = new Set<string>(), by = new Map<string, Kept[]>();
  for (const k of records) if (k.rec.kind !== "browser") { const l = by.get(k.rec.of); if (l) l.push(k); else by.set(k.rec.of, [k]); }
  const put = (id: string, at: Place, person?: boolean) => {
    const was = out.get(id);
    if (was && own.has(id) && person === false) return;
    out.set(id, was && (person === undefined || own.has(id) === person) ? [was[0] < at[0] ? was[0] : at[0], was[1] > at[1] ? was[1] : at[1]] : at);
    if (person) own.add(id);
  };
  for (const [of, l] of by) {
    const d = numbers(l), ends: string[] = [], posts = new Set<string>();
    for (const k of l) {
      const p = placeOf(k, d);
      if (k.rec.kind === "note") put(of, [p, p], k.person);
      else if (k.rec.kind === "post") { const id = `${of} ${k.rec.data.post}`; posts.add(id); put(id, [p, p], k.person); }
      else if (k.rec.kind === "done" && counts(k)) ends.push(p);
    }
    for (const id of posts) put(of, out.get(id)!);
    if (out.has(of)) for (const p of ends) put(of, [out.get(of)![0], p]);
  }
  return out;
}
/** What a record made now names of those there are (l), and its number (top: the highest there is, of all). The person's: first the latest of the person's
 *  own, so theirs hang together whatever others there are, or aren't. In a thread, the latest of all. A version of a note
 *  names those of its own sort: the person's what is signed, an agent's what isn't. A word on a host or an agent outside names the latest nos
 *  itself: a yes counts over those it names (hostword.ts). First those that no word of the person's names yet: with more
 *  than one can name, the next names the rest (`openNos`). `ever`: the keys that ever were the person's, whose no counts
 *  too (hostword.ts, everTheirs). */
export function afterOf(kind: Rec["kind"], by: Rec["by"], l: Kept[], top = Math.max(0, ...l.map((k) => k.rec.n)), ever?: ReadonlySet<string>): Pick<Rec, "after" | "n"> {
  const signed = isSigned(by), all = kind === "note" ? l.filter((k) => isSigned(k.rec.by) === signed) : versioned(kind) ? l.filter((k) => k.person) : l;
  const no = (k: Kept) => saysNo(k.rec);
  // (named first is what others mustn't be able to crowd out: the person's nos, one's own, the person's, and how the thread stands)
  const first = [all.filter((k) => no(k) && everBy(k, ever)), signed ? all.filter((k) => k.person) : all.filter((k) => sameAgent(k.rec.by, by)), ...(kind === "note" ? [] : [all.filter((k) => k.person), all.filter((k) => no(k) || (k.rec.kind === "done" && counts(k)))]), all];
  const names = [...new Map([...inOrder(openNos(all, ever), all).reverse(), ...first.flatMap((x) => tips(x, all).reverse())].map((k) => [k.id, k])).values()].slice(0, AFTER_MAX);
  // (and of history what those came after, though it went from here: a copy that was away may still have it)
  const before = kind === "seen" ? names.flatMap((k) => k.rec.after) : [];
  return { after: [...new Set([...names.map((k) => k.id), ...before])].slice(0, AFTER_MAX), n: Math.min(N_MAX, 1 + top) };
}
/** A no to a host, or to an agent outside. */
const saysNo = (r: Rec) => (r.kind === "host" ? r.data.linked === false : r.kind === "outside" && r.data.on === false);
/** The nos about one host or agent outside (l: all there is on it) that count (by a browser that ever was the
 *  person's) and that no word of the person's comes after. Told by the person's words alone, as what others say between them doesn't
 *  count. */
function openNos(l: Kept[], ever?: ReadonlySet<string>): Kept[] {
  const nos = l.filter((k) => saysNo(k.rec) && everBy(k, ever));
  if (!nos.length) return [];
  const own = l.filter((k) => k.person), before = beforeThem(own, own);
  return nos.filter((k) => !before.has(k.id));
}
const everBy = (k: Kept, ever?: ReadonlySet<string>) => k.person || (isSigned(k.rec.by) && !!ever?.has(k.rec.by.key));
/** Whether one word made now is enough: a yes names all the nos that count, or it's said once more, after the first. */
export const wordIsWhole = (kind: Rec["kind"], data: object, l: Kept[], ever: ReadonlySet<string>) => saysNo({ kind, data } as Rec) || openNos(l, ever).length <= AFTER_MAX;
// ---- a bookmark, an order, or a week of history: only what its last version says counts
/** Of a bookmark's or an order's versions the one that counts: the highest number, then the highest id. One made after others is above
 *  them all, so it's the same in every copy, whichever of the versions between it has seen. */
const above = (a: Kept, b: Kept) => {
  if (a === b || a.rec.n !== b.rec.n) return a.rec.n > b.rec.n;
  const x = a.rec.data as Again, y = b.rec.data as Again, i = x.again ?? a.id, j = y.again ?? b.id;
  return i !== j ? i > j : (x.times ?? 0) !== (y.times ?? 0) ? (x.times ?? 0) > (y.times ?? 0) : a.id > b.id;
};
/** A version that only says again what one said before (web/agents/global/copy.ts, takeOver): that one's id, and how many times it's been. It has
 *  that one's number and stands in its place, so it's above that one, and above no other that wasn't below it. */
export type Again = { again?: string; times?: number };
/** Of a project, whose versions go by what comes after what: those said again are the ones they say, each once. */
export function asFirst(l: Kept[]): Kept[] {
  const first = new Map(l.flatMap((k): [string, string][] => { const a = (k.rec.data as Again).again; return a ? [[k.id, a]] : []; }));
  if (!first.size) return l;
  const out = new Map<string, Kept>();
  for (const k of l) { const id = first.get(k.id) ?? k.id, after = [...new Set(k.rec.after.map((a) => first.get(a) ?? a))].filter((a) => a !== id); if (!out.has(id) || id === k.id) out.set(id, { ...k, id, rec: { ...k.rec, after } }); }
  return [...out.values()];
}
export const latestOf = (l: Kept[]): Kept | undefined => l.reduce<Kept | undefined>((t, k) => (!t || above(k, t) ? k : t), undefined);
/** Those of a bookmark's, an order's or a week's versions (l: all there are here) that say nothing any more, and go. Told by the
 *  versions alone: one that went and comes again, from a copy that was away, is among them again, and isn't kept.
 *  - Of a bookmark or an order: all below the one that counts, whichever of the person's browsers signed them. So what was taken off in
 *    one leaves the words another one wrote, also where that one missed the versions between.
 *  - Of history: what a later one names as before it. Two tabs may each have written without the other's: both hold, and the
 *    next names both.
 *  - What a browser signed that isn't known for the person's leaves out only its own, and none that counts. */
export function oldVersions(l: Kept[]): Kept[] {
  if (l.length < 2 || !versioned(l[0].rec.kind)) return [];
  const keyOf = (k: Kept) => (k.rec.by as Signed).key, after = (x: Kept, k: Kept) => (k.rec.kind !== "seen" ? above(x, k) : x.rec.after.includes(k.id));
  return l.filter((k) => l.some((x) => after(x, k) && (x.person || (!k.person && keyOf(x) === keyOf(k)))));
}

/** Whether an end made now would name all the latest there are in its thread: with more than it can name, it's said in
 *  several, each after the one before, and the last comes after all. */
export const namesAll = (l: Kept[]) => tips(l).length <= AFTER_MAX;
/** (an end signed by a browser nobody here knows is nobody's) */
const counts = (k: Kept) => k.person || !isSigned(k.rec.by);

/** The keys whose word is the person's: `roots` (this copy's own knowledge), and those one of them vouched for, and so
 *  on. That one isn't theirs holds until a yes that comes after it: a yes by a browser that hadn't seen the no doesn't
 *  undo it. A no counts from every browser that was ever let in, so one that is taken back can't bring itself back through
 *  another it vouched for; but not from one that a root itself said isn't the person's, until it's let in after that, nor
 *  from one that came in only through that one: what they said no to has to be said again, from a browser that stays.
 *  What comes after what is told by all the words there are on that browser, also by those that don't count themselves. */
export function trustedKeys(roots: Iterable<string>, all: Iterable<Kept>): Set<string> {
  const own = new Set(roots), about = new Map<string, Map<string, Kept>>();
  for (const k of all) if (k.rec.kind === "browser" && isSigned(k.rec.by)) { const l = about.get(k.rec.of); if (l) l.set(k.id, k); else about.set(k.rec.of, new Map([[k.id, k]])); }
  const signer = (k: Kept) => (k.rec.by as Signed).key, yes = (k: Kept) => k.rec.data.mine === true;
  /** Whether those of one browser's words that count say yes: each of them that no other of them comes after. */
  const says = (l: Map<string, Kept>, counts: (k: Kept) => boolean) => {
    const some = [...l.values()].filter(counts), before = new Set<string>(), todo = some.flatMap((k) => k.rec.after);
    for (let id = todo.pop(); id !== undefined; id = todo.pop()) if (!before.has(id)) { before.add(id); todo.push(...(l.get(id)?.rec.after ?? [])); }
    return some.length > 0 && some.every((k) => yes(k) || before.has(k.id));
  };
  /** the roots, and every key that is let in by those already in, until there are no more: one more in only ever adds a yes,
   *  so it's the same in whatever order they're looked at */
  const grow = (lets: (l: Map<string, Kept>, now: Set<string>) => boolean) => {
    const now = new Set(own);
    for (let more = true; more; ) { more = false; for (const [key, l] of about) if (!now.has(key) && lets(l, now)) { now.add(key); more = true; } }
    return now;
  };
  const ever = grow((l, now) => says(l, (k) => (yes(k) ? now : own).has(signer(k))));
  return grow((l, now) => says(l, (k) => (yes(k) ? now : ever).has(signer(k))));
}

/** The browsers that were taken out with all they added: those that a browser of the person's now (`keys`) said so of, with
 *  no yes after it; and those that only such ones let in. */
export function outWithAll(keys: ReadonlySet<string>, all: Iterable<Kept>): Set<string> {
  const about = new Map<string, Kept[]>(), out = new Set<string>(), by = (k: Kept) => (k.rec.by as Signed).key, theirs = (k: Kept) => keys.has(by(k)), yes = (k: Kept) => k.rec.data.mine === true;
  for (const k of all) if (k.rec.kind === "browser" && isSigned(k.rec.by) && !keys.has(k.rec.of)) about.set(k.rec.of, [...(about.get(k.rec.of) ?? []), k]);
  for (const [key, l] of about) if (l.some((k) => theirs(k) && k.rec.data.all === true && !l.some((y) => theirs(y) && yes(y) && beforeThem([y], l).has(k.id)))) out.add(key);
  // (all that were let in by way of those; then none that somebody else let in as well, nor whom such a one let in)
  const said = new Set(out);
  for (let more = out.size > 0; more; ) { more = false; for (const [key, l] of about) if (!out.has(key) && !l.some((k) => theirs(k) && !yes(k)) && l.some((k) => yes(k) && out.has(by(k)))) { out.add(key); more = true; } }
  for (let more = true; more; ) { more = false; for (const key of out) if (!said.has(key) && about.get(key)!.some((k) => yes(k) && !out.has(by(k)))) { out.delete(key); more = true; } }
  return out;
}

/** The agent a version is by, or whose words it has; none: the person's own. */
const writer = (r: Rec): Said | undefined => (isSigned(r.by) ? (r.data as { author?: Said }).author : r.by);
/** Whether two records are by the same agent, as their places say. */
const sameAgent = (a: Rec["by"], b: Rec["by"]) => !isSigned(a) && !isSigned(b) && a.host === b.host && a.conversation === b.conversation;
/** The version of a note that is current in this copy: the person's latest, if they have one; else its agent's latest (the
 *  agent of the first version: nobody else's changes it); else, of those signed by who isn't known here, the latest. */
export function currentOf(l: Kept[]): Kept | undefined {
  const theirs = last(l.filter((k) => k.person), l);
  if (theirs) return theirs;
  const said = l.filter((k) => !isSigned(k.rec.by)), one = said.length > 1 ? inOrder(said, l)[0] : said[0];
  return one ? last(said.filter((k) => sameAgent(k.rec.by, one.rec.by)), l) : last(l);
}
/** (as many are shown) */
const BESIDE_MAX = 3;
/** The person's other versions of a note that say something else and that the current one doesn't come after: changed in
 *  two browsers at once. The next version comes after both. */
export function besideOf(l: Kept[]): Kept[] {
  const t = tips(l.filter((k) => k.person), l), c = t.pop(), words = (k: Kept) => JSON.stringify([k.rec.data.description, k.rec.data.body, k.rec.data.triggers ?? [], k.rec.data.archived === true]);
  return c ? t.filter((k) => words(k) !== words(c)).slice(-BESIDE_MAX) : [];
}
/** The version that says whose a note is: the current one, but for one that says it doesn't know (`waits`): then the
 *  person's latest that does. */
const whose = (l: Kept[], c: Kept): Kept | undefined => (c.person && c.rec.data.waits === true ? inOrder(l.filter((k) => k.person && k.rec.data.waits !== true), l).at(-1) : c);

/** The notes the records make, by id, each as whoever reads memory has it (memory/read.ts), its version a number that grows
 *  with each change of it, and as one turns out to be the person's. */
export function notesOf(records: Iterable<Kept>): Map<string, Note> {
  const by = new Map<string, Kept[]>(), cur = new Map<string, Said | undefined>(), at = new Map<string, string>(), out = new Map<string, Note>();
  for (const k of records) if (k.rec.kind === "note") { const l = by.get(k.rec.of); if (l) l.push(k); else by.set(k.rec.of, [k]); }
  for (const [id, l] of by) {
    const c = currentOf(l)!, d = c.rec.data as unknown as NoteData, person = c.person, by1 = c.rec.by, w = whose(l, c), own = (w ?? c).rec.data as unknown as NoteData, said = w && writer(w.rec), beside = besideOf(l);
    cur.set(id, said);
    if (d.replaces) at.set(id, placeOf(c, numbers(l)));
    // (signed, and this copy doesn't know by whom: shown as nobody's word yet)
    const claims = !w || (!person && isSigned(by1));
    const theirs = person && !!w && !said, edited = person && !!(d.edited || own.edited), approved = d.approved ?? own.approved;
    out.set(id, {
      id, kind: d.kind, scope: "global", description: d.description, body: d.body, created: c.since - (d.age ?? 0), updated: c.since, version: l.length + l.filter((k) => k.person).length,
      author: { by: theirs ? "person" : "agent", host: said?.name ?? "" },
      ...(said?.conversation ? { source: { conversation: said.conversation } } : {}),
      ...(said?.handle ? { from: said.handle } : {}),
      provenance: person && !!w && (theirs || own.confirmed) ? "confirmed" : OWN_WORD(d.kind) ? "relayed" : "agent",
      ...(d.replaces ? { replaces: d.replaces } : {}),
      ...(d.triggers?.length ? { triggers: [...d.triggers] } : {}),
      ...(d.name ? { name: d.name } : {}),
      ...(d.archived ? { archived: true } : {}),
      ...(d.imported ? { imported: true } : {}),
      ...(d.upload ? { upload: d.upload } : {}),
      ...(person && (d.pinned || own.pinned) ? { pinned: true } : {}),
      ...(person && approved ? { approved: { fingerprint: approved, at: c.since } } : {}),
      ...(edited ? { edits: [{ at: c.since, fields: ["text"] }] } : {}),
      ...(claims ? { claims: true } : {}),
      ...(person ? { signed: true } : {}),
      ...(beside.length ? { beside: beside.map((k) => ({ description: String(k.rec.data.description), body: String(k.rec.data.body), ...(Array.isArray(k.rec.data.triggers) && k.rec.data.triggers.length ? { triggers: k.rec.data.triggers as string[] } : {}), at: k.since, ...(k.rec.data.archived ? { archived: true } : {}) })) } : {}),
    });
  }
  // (what a newer one stands in for: at once when the newer one is the person's, or they confirmed it; an agent's only
  //  for one of its own that nobody vouched for, nor changed the words of. Of several the latest)
  for (const [id] of [...at].sort(([, a], [, b]) => (a > b ? -1 : 1))) {
    const n = out.get(id)!, old = n.replaces !== n.id ? out.get(n.replaces!) : undefined;
    if (!old || old.superseded_by || old.kind !== n.kind || n.superseded_by === old.id) continue;
    const by = cur.get(n.id), was = cur.get(old.id);
    // (pinned or put away by the person since, it's still that agent's)
    if ((n.signed && n.provenance === "confirmed") || (!n.claims && !old.claims && old.provenance !== "confirmed" && !old.pinned && !old.approved && !old.edits && by && was && sameAgent(by, was))) old.superseded_by = n.id;
  }
  return out;
}
/** A note as the data of a version made at `now`. */
export function dataOf(n: Note, person: boolean, now: number, author?: Said): NoteData {
  return {
    kind: n.kind, description: n.description, body: n.body, ...(now > n.created ? { age: Math.floor(now - n.created) } : {}),
    ...(n.triggers?.length ? { triggers: n.triggers } : {}), ...(n.name ? { name: n.name } : {}), ...(n.replaces ? { replaces: n.replaces } : {}),
    ...(n.archived ? { archived: true } : {}), ...(n.imported ? { imported: true } : {}), ...(n.upload ? { upload: n.upload } : {}),
    ...(person && n.pinned ? { pinned: true } : {}), ...(person && n.provenance === "confirmed" ? { confirmed: true } : {}), ...(person && n.approved ? { approved: n.approved.fingerprint } : {}),
    ...(person && author ? { author } : {}), ...(person && n.edits?.length ? { edited: true } : {}), ...(person && n.claims ? { waits: true } : {}),
  };
}
/** The agent a note is by, as its records say; none when it's the person's own. */
export function agentOf(l: Kept[]): Said | undefined {
  const c = currentOf(l), w = c && whose(l, c);
  return w && writer(w.rec);
}

// ---- the board's threads
/** an agent's claim lapses this long after its last word in the thread */
export const CLAIM_MS = 4 * 3_600_000;
/** by: an agent, as its place says; the person ("person"); or who says they're the person, with a key nobody here knows. */
export type GBy = Said | "person" | { unknown: string };
export type GPost = {
  id: string; at: number; by: GBy; kind: PostData["kind"]; text: string;
  /** the person's: how many versions of it there are, when it was changed, until when it holds, and that it holds no more */
  version: number; changed?: number; until?: number; ended?: { how: "withdrawn" | "done"; at: number };
  /** a proposal: what the person made of it (note: as which) */
  decided?: { how: "kept" | "dropped"; at: number; note?: string };
};
/** at: their last claim */
export type GClaim = { by: Said; at: number; until: number };
export type GThread = { id: string; title: string; /** its first post isn't here, so nor is its title: what is here of it, which may be no post at all */ noStart?: true; created: number; updated: number; posts: GPost[]; /** what the person made of proposals that aren't here, by the post */ decides?: Map<string, NonNullable<GPost["decided"]>>; claim?: GClaim; /** who claimed it at the same time, and has to leave it */ beaten?: GClaim[]; done?: { by: "person" | Said; at: number } };
/** What the person made of a proposal, as those of its thread say. */
function decidedIn(l: Kept[], post: string): GPost["decided"] {
  const k = last(l.filter((x) => x.rec.kind === "decide" && x.person && x.rec.data.post === post));
  return k && { how: k.rec.data.how as "kept" | "dropped", at: k.since, ...(k.rec.data.note ? { note: k.rec.data.note as string } : {}) };
}
const byOf = (k: Kept): GBy => (k.person ? "person" : isSigned(k.rec.by) ? { unknown: k.rec.by.key } : k.rec.by);
const agentIs = (a: Said) => `${a.host}/${a.conversation ?? ""}`;
/** (the title such a thread is shown with) */
export const NO_START = "(the start of this thread isn't here yet)";
/** The threads the records make, by id. One whose first post isn't here (it's on its way, or it went from the copy that gave
 *  the rest) is among them with what there is, as `noStart`: somebody wrote that, and the person's word in it may hold.
 *  - Its first post is the one with its title; the others follow in the one order, each after all that its maker had seen.
 *  - Only the person's own later version changes or withdraws a post of theirs (one signed with a key that isn't known: a
 *    later one with that key); an agent's post never changes. Of several posts with one id the person's counts, then a signed
 *    one, then the first.
 *  - A claim holds for CLAIM_MS from that agent's last word in the thread, by this copy's own clock. One
 *    that lapsed is over once another agent claims the thread after it (that agent's place saw it lapse). Two that claimed without seeing each other: the first in the
 *    records' order has it, everywhere the same, and as that one lapses the next.
 *  - An end clears the claims it doesn't come before, and so does the person's opening it again: neither brings one back.
 *  - A claim by one who still has it says so (`on`): it goes on from the first, whose place in the order it keeps, and takes
 *    the thread from nobody.
 *  - An end holds unless the person posted there, changed a post that holds, or opened it again, without its maker having
 *    seen that.
 *  - Done by the person: their posts it comes after no longer hold. An agent's done ends the thread, not those. */
export function boardOf(records: Iterable<Kept>, now: number, only?: string): Map<string, GThread> {
  const by = new Map<string, Kept[]>(), out = new Map<string, GThread>();
  for (const k of records) if (["post", "claim", "done", "decide"].includes(k.rec.kind) && (only === undefined || k.rec.of === only)) { const l = by.get(k.rec.of); if (l) l.push(k); else by.set(k.rec.of, [k]); }
  for (const [id, l0] of by) {
    const l = inOrder(l0), titles = l.filter((k) => k.rec.kind === "post" && k.rec.data.title !== undefined), opener = titles.find((k) => k.person) ?? titles[0];
    const before = seenBy(l), sees = (a: Kept, b: Kept) => ((before.get(a.id) ?? 0n) & bit(b)) !== 0n, bits = new Map(l.map((k, i) => [k.id, 1n << BigInt(i)])), bit = (k: Kept) => bits.get(k.id)!;
    const posts = new Map<string, Kept[]>();
    for (const k of l) if (k.rec.kind === "post") { const p = k.rec.data.post as string, was = posts.get(p); if (was) was.push(k); else posts.set(p, [k]); }
    const ends = l.filter((k) => k.rec.kind === "done" && counts(k) && (k.person || k.rec.data.open !== true)), opened = ends.filter((k) => k.rec.data.open === true), over1 = ends.filter((k) => k.rec.data.open !== true);
    const made: GPost[] = [], said: Kept[] = [], at = new Map<GPost, number>(), order = new Map(l.map((k, i) => [k.id, i]));
    for (const [pid, v] of posts) {
      const own = v.filter((k) => k.person), one = (v.find((k) => isSigned(k.rec.by)) ?? v[0]).rec.by, c = last(own, l) ?? (isSigned(one) ? last(v.filter((k) => isSigned(k.rec.by) && k.rec.by.key === one.key))! : v[0]), d = c.rec.data as unknown as PostData, first = own.length ? own[0] : c;
      if (own.length) said.push(d.ended ? first : c);
      const decided = decidedIn(l, pid), end = over1.filter((k) => k.person && sees(k, c)).at(-1);
      const over = d.ended ? { how: "withdrawn" as const, at: c.since } : end ? { how: "done" as const, at: end.since } : undefined;
      made.push({
        id: pid, at: first.since, by: byOf(c), kind: d.kind, text: d.text, version: own.length || 1,
        ...(own.length > 1 && !d.ended ? { changed: c.since } : {}), ...(d.until !== undefined ? { until: d.until } : {}), ...(over && (own.length || (isSigned(one) && d.ended)) ? { ended: over } : {}),
        ...(decided && d.kind === "proposal" ? { decided } : {}),
      });
      at.set(made.at(-1)!, order.get((own[0] ?? v[0]).id)!);
    }
    // (the first, then as their first records are in order: of a post of the person's, their own)
    const top = opener?.rec.data.post, begun = made.find((p) => p.id === top);
    made.sort((a, b) => Number(b === begun) - Number(a === begun) || at.get(a)! - at.get(b)!);
    const end = over1.filter((k) => [...said, ...opened].every((p) => sees(k, p))).at(-1);
    // ---- who has it: of each agent the last claim, unless it gave it back, an end cleared it, or another took it once it had lapsed
    const claims: (GClaim & { k: Kept })[] = [], own = new Map<string, Kept[]>();
    if (!end) {
      for (const k of l) if (!isSigned(k.rec.by) && (k.rec.kind === "claim" || k.rec.kind === "post")) { const a = agentIs(k.rec.by), was = own.get(a); if (was) was.push(k); else own.set(a, [k]); }
      const holds = l.filter((k) => k.rec.kind === "claim" && !isSigned(k.rec.by) && k.rec.data.release !== true && ends.every((e) => sees(k, e)));
      for (const [a, words] of own) {
        const mine = words.filter((w) => w.rec.kind === "claim"), last1 = mine.at(-1);
        if (!last1 || last1.rec.data.release === true) continue;
        const from = mine.findLastIndex((w, i) => w.rec.data.on !== true || !i || mine[i - 1].rec.data.release === true), k = mine[from];
        if (!holds.includes(k)) continue;
        // (taken: by one who had seen all this agent said there but what it said after hearing of that)
        if (holds.some((x) => agentIs(x.rec.by as Said) !== a && x.rec.data.on !== true && sees(x, k) && words.every((w) => sees(x, w) || sees(w, x)))) continue;
        let until = k.since + CLAIM_MS;
        for (const w of words) if (sees(w, k) && (w.rec.kind === "claim" || w.since < until)) until = Math.max(until, w.since + CLAIM_MS);
        claims.push({ by: last1.rec.by as Said, at: last1.since, until, k });
      }
    }
    const plain = ({ k: _k, ...x }: GClaim & { k: Kept }): GClaim => x;
    const [c, ...beaten] = claims.filter((x) => x.until > now).sort((a, b) => order.get(a.k.id)! - order.get(b.k.id)!);
    const decides = new Map(l.flatMap((k) => { const p = k.rec.data.post as string, d = k.rec.kind === "decide" && !posts.has(p) ? decidedIn(l, p) : undefined; return d ? [[p, d] as const] : []; }));
    out.set(id, {
      id, title: opener ? opener.rec.data.title as string : NO_START, ...(opener ? {} : { noStart: true as const }), created: begun?.at ?? made[0]?.at ?? 0, updated: Math.max(0, ...made.map((p) => p.at), ...ends.map((k) => k.since)), posts: made, ...(decides.size ? { decides } : {}),
      ...(c ? { claim: plain(c) } : {}), ...(beaten.length ? { beaten: beaten.map(plain) } : {}),
      ...(end ? { done: { by: end.person ? "person" as const : end.rec.by as Said, at: end.since } } : {}),
    });
  }
  return out;
}

// ---- threads that go, once nobody has said anything in them for long
/** …in one that was ended, and in any other. */
export const DONE_KEEP_MS = 14 * 86_400_000, QUIET_KEEP_MS = 60 * 86_400_000;
/** How long a copy has lived, as it was looked at last: `wall` is what the clock said then. That alone is counted for what
 *  goes, never a date: between two looks at most a day, never less than nothing, and nothing at all for a month or more. So
 *  a clock that is wrong by months, or is set right again, makes nothing old, nor does a computer that was off. */
export type Lived = { lived: number; wall: number };
export const LOOK_MS = 86_400_000, AWAY_MS = 30 * LOOK_MS;
export const livedAt = (l: Lived, now: number): Lived => { const by = now - l.wall; return { lived: l.lived + (by > 0 && by < AWAY_MS ? Math.min(by, LOOK_MS) : 0), wall: now }; };
/** …and a browser's week of history that nothing was added to. */
export const SEEN_KEEP_MS = 365 * 86_400_000;
/** Whether a record is of a thread. */
export const inThread = (r: Rec) => r.kind !== "note" && r.kind !== "browser" && r.kind !== "host" && r.kind !== "project" && r.kind !== "outside" && !versioned(r.kind);
/** Whether it goes one day, so that a copy counts for how long it has had it. */
export const goesOnce = (r: Rec) => inThread(r) || r.kind === "seen";
export const sameBy = (a: GBy, b: GBy) => { const [x, y] = [a, b].map((w) => (w === "person" ? w : "unknown" in w ? `key ${w.unknown}` : agentIs(w))); return x === y; };
/** Whether nobody else posted after a question there. (Every copy clears by this same rule, so it stays as it is, whatever is
 *  shown of a question: board/words.ts askedIn) */
const waitsIn = (t: GThread): boolean => !t.done && t.posts.some((p, i) => p.kind === "question" && !t.posts.slice(i + 1).some((q) => !sameBy(q.by, p.by)));
const rulesIn = (t: GThread): boolean => t.posts.some((p) => p.kind === "proposal" && !p.decided && p.by !== "person");
const ends = (k: Kept) => k.rec.kind === "done" && k.rec.data.open !== true;
/** Whether one comes after another by way of those in l alone (in their order). */
const seesIn = (l: Kept[]) => { const before = seenBy(l), at = new Map(l.map((k, i) => [k.id, 1n << BigInt(i)])); return (a: Kept, b: Kept) => ((before.get(a.id) ?? 0n) & at.get(b.id)!) !== 0n; };
/** Whether all that was signed in a thread was ended by who signed it, as the signed records alone say (they're what stays:
 *  `staysOf`). That something was to hold until a day is no end: a clock may be wrong. Nor is it ended where they changed a
 *  post in two browsers at once: a board shows one of the two. */
function saidEnded(l: Kept[]): boolean {
  const own = inOrder(l.filter((k) => isSigned(k.rec.by)), l), sees = seesIn(own), signer = (k: Kept) => (k.person ? "" : (k.rec.by as Signed).key), said = new Map<string, Kept[]>();
  for (const k of own) if (k.rec.kind === "post") { const id = `${signer(k)} ${k.rec.data.post}`, x = said.get(id); if (x) x.push(k); else said.set(id, [k]); }
  return [...said.values()].every((v) => { const t = tips(v, own); return t.every((k) => k.rec.data.text === t[0].rec.data.text && (k.rec.data.ended !== undefined || own.some((e) => ends(e) && signer(e) === signer(k) && sees(e, k)))); });
}
/** Whether an agent's post there has the id of another one: a board shows one of the two, so only the records have both. */
function hidden(l: Kept[]): boolean {
  const posts = l.filter((k) => k.rec.kind === "post"), n = new Map<unknown, number>();
  for (const { rec: { data } } of posts) n.set(data.post, (n.get(data.post) ?? 0) + 1);
  return posts.some((k) => !isSigned(k.rec.by) && n.get(k.rec.data.post)! > 1);
}
/** Whether a thread is over for good. l: all there is of it here; `had`: for how long this copy has had a record, of the
 *  time it has lived. Never one in which the person said something they haven't ended, also where this copy doesn't know
 *  the browser that signed it; nor one that asks something that wasn't answered, or suggests a rule the person hasn't
 *  decided on. One that lacks a part here (its start, or something that another of its records answers) counts as not
 *  ended: that part may be on its way. */
export function threadOver(l: Kept[], had: (k: Kept) => number): boolean {
  const quiet = l.reduce((t, k) => Math.min(t, had(k)), Infinity);
  if (!l.length || !(quiet >= DONE_KEEP_MS) || !saidEnded(l) || hidden(l)) return false;
  const o = inOrder(l), sees = seesIn(o), here = new Set(o.map((k) => k.id));
  const words = o.filter((k) => (k.rec.kind === "post" && k.rec.data.ended === undefined) || (k.rec.kind === "done" && k.rec.data.open === true));
  const whole = o.some((k) => k.rec.kind === "post" && k.rec.data.title !== undefined) && o.every((k) => k.rec.after.every((a) => here.has(a)));
  if (quiet < QUIET_KEEP_MS && !(whole && o.some((e) => ends(e) && counts(e) && words.every((w) => sees(e, w))))) return false;
  return ![...boardOf(l, 0).values()].some((t) => waitsIn(t) || rulesIn(t));
}
/** What stays in every copy of a thread that goes, out of sight: what was signed there, and an agent's end of it. So a copy
 *  that was away, with a part of the thread and no end, still learns that it ended, from what was signed and not from
 *  anybody's say; and a thread that comes back comes back ended. */
const staysOf = (l: Kept[]): Kept[] => { const end = inOrder(l).filter((k) => ends(k) && !isSigned(k.rec.by)).at(-1); return l.filter((k) => isSigned(k.rec.by) || k === end); };
/** as many agents' ends stay, the latest (what was signed stays for good) */
export const ENDS_MAX = 10_000;
/** A thread, or a week of history, that went: the ids of its records that did, and of those that stayed. */
export type Went = [thread: string, went: string[], stayed: string[]];
/** What goes from a copy now. all: what it has, by what it's of; gone: what went already; may: asked of each thread that
 *  would go. */
export function goesNow(all: ReadonlyMap<string, Kept[]>, gone: Gone, had: (k: Kept) => number, may: (thread: string, l: Kept[]) => boolean): Went[] {
  const out: Went[] = [], left: [string, string][] = [];
  const agents = (of: string, l: Kept[]) => { for (const k of l) if (!isSigned(k.rec.by)) left.push([of, k.id]); };
  for (const [of] of gone.list()) agents(of, all.get(of) ?? []);
  for (const [of, l] of all) if (inThread(l[0].rec) && !gone.over(of) && threadOver(l, had) && may(of, l)) {
    const stays = staysOf(l);
    out.push([of, l.filter((k) => !stays.includes(k)).map((k) => k.id), stays.map((k) => k.id)]);
    agents(of, stays);
  } else if (l[0].rec.kind === "seen" && l.every((k) => had(k) >= SEEN_KEEP_MS)) out.push([of, l.map((k) => k.id), []]);
  for (const [of, id] of left.slice(0, -ENDS_MAX)) out.push([of, [id], []]);
  return out;
}
/** The threads that went from a copy: one of their records that comes again (from a copy that was away, or counts slower) is
 *  had. Once there's something else in the thread it's a thread again, and all of it is taken. As many ids as a copy holds
 *  records, the latest. */
export class Gone {
  private of = new Map<string, { ids: string[]; stayed: string[] }>();
  private ids = new Set<string>();
  constructor(l: Went[] = []) { for (const x of l) this.add(...x); }
  add(of: string, ids: string[], stayed: string[]) {
    const was = this.of.get(of);
    this.of.set(of, was ? { ids: [...was.ids, ...ids], stayed: was.stayed } : { ids, stayed });
    for (const id of ids) this.ids.add(id);
    for (const old of this.of.keys()) { if (this.ids.size <= COPY_MAX) break; this.back(old); }
  }
  has(id: string): boolean { return this.ids.has(id); }
  over(of: string): boolean { return this.of.has(of); }
  /** that one stayed of a thread that went */
  stayed(of: string, id: string): boolean { return !!this.of.get(of)?.stayed.includes(id); }
  /** the thread is here again: what was known of it */
  back(of: string): Went | undefined {
    const x = this.of.get(of);
    if (!x) return undefined;
    this.of.delete(of);
    for (const id of x.ids) this.ids.delete(id);
    return [of, x.ids, x.stayed];
  }
  list(): Went[] { return [...this.of].map(([of, x]) => [of, x.ids, x.stayed]); }
  static check(d: unknown): Went[] {
    if (!Array.isArray(d) || !d.every((x) => Array.isArray(x) && x.length === 3 && typeof x[0] === "string" && [x[1], x[2]].every((l) => Array.isArray(l) && l.every((id: unknown) => typeof id === "string" && REC_ID.test(id))))) throw new Error("not threads and their records");
    return d as Went[];
  }
}
/** For each of those, in their order: which of them it comes after, as bits by their places. */
function seenBy(l: Kept[]): Map<string, bigint> {
  const at = new Map(l.map((k, i) => [k.id, 1n << BigInt(i)])), out = new Map<string, bigint>();
  for (const k of l) { let b = 0n; for (const a of k.rec.after) { const one = at.get(a); if (one) b |= one | (out.get(a) ?? 0n); } out.set(k.id, b); }
  return out;
}
