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
   *  its key). host: whether a host of theirs works with their others (of: the key of its channel). project: what a
   *  project of theirs is called (of: its id; projects.ts). mark: a bookmark of theirs (of: a hash of what it's on).
   *  seen: what they opened in one browser in one week (of: that browser and week). outside: an agent that runs on none of their hosts,
   *  and the projects it's in (of: the key of its channel; outside.ts). order: the order they gave the agents of a project
   *  or of a host in their list (of: "or-" and its id). */
  kind: "note" | "post" | "claim" | "done" | "decide" | "browser" | "host" | "project" | "mark" | "seen" | "outside" | "order";
  of: string;
  /** The latest there were of it where this one was made: what it answers. */
  after: string[];
  /** one above the highest of those (what's counted where one of them is missing) */
  n: number;
  by: Signed | Said;
  data: Record<string, unknown>;
  sig?: string;
};
/** A record as a copy has it. person: by a browser this copy knows for the person's. since: when it was made, by this
 *  copy's own clock: as it came, less the time that the others say they had had it. */
export type Kept = { id: string; rec: Rec; person: boolean; since: number; /** where it came from (a host's id), or nothing: made here */ from?: string };

export const REC_MAX = 48 * 1024, COPY_MAX = 50_000, COPY_BYTES = 96 * 1024 * 1024, CALL_MAX = 200, CALL_BYTES = 2 * 1024 * 1024, HAVE_MAX = 5000;
/** …and what the person says of their browsers, hosts and agents outside may be so many more (hostword.ts wordRoom) */
export const WORDS_MAX = 1000;
/** When there was one, by this copy's clock, that others say they've had for `age`. */
export const sinceOf = (now: number, age: unknown) => now - (typeof age === "number" && age > 0 && age < now ? Math.floor(age) : 0);
/** unsigned versions of one note, or records of one thread */
export const VERSIONS_MAX = 40, THREAD_MAX = 600;
const N_MAX = 1e9;
/** how many a record names */
export const AFTER_MAX = 16;
/** what a bookmark is of, and a part of a browser's week of history; how large one may be */
export const MARK_ID = /^mk-[0-9a-f]{32}$/, SEEN_ID = /^sn-[0-9a-f]{16}-\d{4}w\d{2}-\d{1,2}$/, MARK_MAX = 16 * 1024, SEEN_ITEMS = 400, SEEN_PARTS = 99, TO_MAX = 4200;
/** Kinds of which only the last version says anything: the older ones are cleared out, but for a note's one before the last. */
const VERSIONED: ReadonlySet<Rec["kind"]> = new Set(["note", "mark", "seen", "order"]);
export const versioned = (kind: Rec["kind"]) => VERSIONED.has(kind);
export const REC_ID = /^[0-9a-f]{40}$/, KEY = /^B[A-Za-z0-9_-]{86}$/, SIG = /^[A-Za-z0-9_-]{86}$/, HOST_KEY = /^[A-Za-z0-9_-]{43}$/;
/** an agent outside's record, whole (a field another version knows is in it) */
const OUTSIDE_BYTES = 4096;
/** a project's id: a tag like any other (messages.ts TAG_RE) */
export const PROJECT_ID = /^pj-[a-z2-7]{16}$/, PROJECT_MAX = 4096;
/** Whose order one is: a project's, or a host's (its id); and how long its list of agents may be, as JSON. */
export const ORDER_ID = /^or-(pj-[a-z2-7]{16}|[a-z2-7]{26})$/, ORDER_BYTES = 40 * 1024;
export const THREAD_ID = /^t[0-9a-f]{10}$/, POST_ID = /^p[0-9a-f]{10}$/;
const PLACE = /^[A-Za-z0-9_-]{4,64}$/, CONV = /^[\w.-]{1,100}$/;
export const isSigned = (b: Rec["by"]): b is Signed => "key" in b;
/** How many bytes a text is, as it's sent and kept (UTF-8). */
export const bytesOf = (s: string) => new TextEncoder().encode(s).length;

const sorted = (x: unknown): unknown => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x as object).filter((k) => (x as any)[k] !== undefined).sort().map((k) => [k, sorted((x as any)[k])])) : x;
/** What is hashed and signed: every field in one order, after a label of its own, so one text is one record and nothing
 *  else that is ever signed can pass for it. */
export const textOf = (r: Rec): string => { const { sig: _s, ...rest } = r; return JSON.stringify(["sagebrush global record, v2", sorted(rest)]); };

/** All that's in one but its keys and signature, to look for a credential in: chance letters of theirs look like one now
 *  and then. */
export const wordsIn = (r: Rec): string => JSON.stringify([isSigned(r.by) ? null : r.by, r.kind === "browser" || r.kind === "host" || r.kind === "mark" || r.kind === "seen" || r.kind === "outside" || r.kind === "order" ? null : r.of, r.kind === "host" ? r.data.name : r.kind === "outside" ? { ...r.data, id: null, replaces: null } : r.kind === "order" ? null : r.data]);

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
const DATA: Record<Rec["kind"], { of: RegExp; ok: (d: any) => boolean }> = {
  note: { of: ID_RE, ok: (d) => only(d, ["kind", "description", "body", "age", "triggers", "name", "replaces", "archived", "imported", "upload", "pinned", "confirmed", "approved", "author", "edited", "waits"]) && KINDS.includes(d.kind) && d.kind !== "handoff" && text(d.description, DESC_MAX, true) && !!d.description && text(d.body, NOTE_MAX) && opt(d.age, count) && opt(d.upload, (u) => typeof u === "string" && /^[0-9a-z]{1,40}$/.test(u))
    && opt(d.triggers, (t) => Array.isArray(t) && t.length <= TRIGGERS_MAX && t.every((x) => text(x, 60, true))) && opt(d.name, (n) => typeof n === "string" && BRIEF_NAME.test(n)) && (d.kind === "brief") === (d.name !== undefined) && opt(d.replaces, (r) => typeof r === "string" && ID_RE.test(r))
    && [d.archived, d.imported, d.pinned, d.confirmed, d.waits, d.edited].every((x) => opt(x, flag)) && opt(d.approved, (a) => typeof a === "string" && /^[0-9a-f]{64}$/.test(a)) && opt(d.author, saidOk) },
  post: { of: THREAD_ID, ok: (d) => only(d, ["post", "title", "kind", "text", "until", "ended"]) && typeof d.post === "string" && POST_ID.test(d.post) && opt(d.title, (t) => text(t, 200, true) && !!t) && ["note", "question", "proposal"].includes(d.kind) && text(d.text, NOTE_MAX) && !!d.text.trim() && opt(d.until, (u) => Number.isSafeInteger(u) && u > 0) && opt(d.ended, (e) => e === "withdrawn") },
  claim: { of: THREAD_ID, ok: (d) => only(d, ["release"]) && opt(d.release, flag) },
  done: { of: THREAD_ID, ok: (d) => only(d, ["open"]) && opt(d.open, flag) },
  decide: { of: THREAD_ID, ok: (d) => only(d, ["post", "how", "note"]) && typeof d.post === "string" && POST_ID.test(d.post) && ["kept", "dropped"].includes(d.how) && opt(d.note, (n) => typeof n === "string" && ID_RE.test(n)) },
  browser: { of: KEY, ok: (d) => only(d, ["mine"]) && flag(d.mine) },
  // (a field another version knows is kept and passed on, as it was signed)
  project: { of: PROJECT_ID, ok: (d) => text(d.name, 60, true) && !!d.name && !/[\p{C}]/u.test(d.name) && opt(d.gone, flag) && bytesOf(JSON.stringify(d)) <= PROJECT_MAX },
  outside: { of: HOST_KEY, ok: (d) => typeof d.name === "string" && HANDLE_RE.test(d.name) && d.name.length <= 34 && text(d.computer, 80, true) && !!d.computer && !/[\p{C}]/u.test(d.computer) && typeof d.id === "string" && /^[a-z2-7]{26}$/.test(d.id) && flag(d.on)
    && Array.isArray(d.projects) && d.projects.length <= 10 && new Set(d.projects).size === d.projects.length && d.projects.every((p: unknown) => typeof p === "string" && PROJECT_ID.test(p)) && opt(d.until, (u) => Number.isSafeInteger(u) && u > 0) && opt(d.replaces, (k) => typeof k === "string" && HOST_KEY.test(k)) && bytesOf(JSON.stringify(d)) <= OUTSIDE_BYTES },
  // (taken off: `gone`, with none of its words)
  mark: { of: MARK_ID, ok: (d) => thingOk(d) && opt(d.gone, flag) && !(d.gone && (d.title ?? d.lines ?? d.where ?? d.pic) !== undefined) && opt(d.pic, (p) => typeof p === "string" && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(p)) && bytesOf(JSON.stringify(d)) <= MARK_MAX },
  seen: { of: SEEN_ID, ok: (d) => obj(d.device) && typeof d.device.id === "string" && PLACE.test(d.device.id) && text(d.device.name, 80, true) && Array.isArray(d.items) && d.items.length <= SEEN_ITEMS && d.items.every((i: any) => thingOk(i) && count(i.at) && opt(i.r, count) && opt(i.n, count)) },
  // (no ids: by the latest activity again. A field another version knows is kept and passed on, as it was signed)
  order: { of: ORDER_ID, ok: (d) => Array.isArray(d.ids) && d.ids.every((x: unknown) => typeof x === "string" && /^[\w-]{1,64}$/.test(x)) && new Set(d.ids).size === d.ids.length && bytesOf(JSON.stringify(d)) <= ORDER_BYTES },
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
  if (["decide", "browser", "host", "project", "mark", "seen", "outside", "order"].includes(x.kind as string) && !signed) return no("only the person's own browser says that");
  if (x.kind === "browser" && x.of === (x.by as any).key) return no("a browser can't speak for itself");
  if (x.kind === "outside" && x.data.replaces === x.of) return no("it can't stand in for itself");
  if (bytesOf(JSON.stringify(x)) > REC_MAX) return no("it's too large");
  return { ok: true, rec: x as Rec };
}

// ---- which is later
/** How far down each of those (all there are of one note, thread or key) stands: one below the lowest of those it names.
 *  Where one that it names isn't here, its own number counts too. */
function depths(l: Kept[]): Map<string, number> {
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
      d.set(k.id, Math.max(up.length < k.rec.after.length ? k.rec.n : 1, ...up.map((x) => 1 + (d.get(x.id) ?? 0))));
    }
  }
  return d;
}
/** Those in an order that has each after all it names, and is the same in every copy that has the same ones: by how far
 *  down they stand, then by id. */
export function inOrder(l: Kept[]): Kept[] {
  if (l.length < 2) return [...l];
  const d = depths(l);
  return [...l].sort((a, b) => d.get(a.id)! - d.get(b.id)! || (a.id < b.id ? -1 : 1));
}
/** Those that no other of them names, in their order: the last is the one that counts. More than one: made by some who
 *  didn't see each other's. */
export function tips(l: Kept[]): Kept[] {
  const named = new Set(l.flatMap((k) => k.rec.after));
  return inOrder(l).filter((k) => !named.has(k.id));
}
const last = (l: Kept[]): Kept | undefined => tips(l).at(-1);
/** Of a bookmark's versions, or an order's, the one that counts: the highest number, then the highest id. A version made after others is
 *  above them all, so this is the same in every copy, whichever of the versions between it has seen. */
const above = (a: Kept, b: Kept) => a !== b && (a.rec.n > b.rec.n || (a.rec.n === b.rec.n && a.id > b.id));
export const topOf = (l: Kept[]): Kept | undefined => l.reduce<Kept | undefined>((t, k) => (!t || above(k, t) ? k : t), undefined);
const writerOf = (r: Rec) => (isSigned(r.by) ? r.by.key : `${r.by.host}/${r.by.conversation ?? ""}`);
/** Whether one is by the same one as another, and made after it. (Whoever makes a version names their own last, and counts on from it.) */
const later = (a: Kept, b: Kept) => a !== b && (a.rec.n > b.rec.n || a.rec.after.includes(b.id));
/** What a record made now names of those there are (l), and its number. The person's: first the latest of the person's
 *  own, so theirs hang together whatever others there are, or aren't. In a thread, the latest of all. A version of a note
 *  names those of its own sort: the person's what is signed, an agent's what isn't. */
export function afterOf(kind: Rec["kind"], by: Rec["by"], l: Kept[]): Pick<Rec, "after" | "n"> {
  const signed = isSigned(by), its = versioned(kind), all = kind === "note" ? l.filter((k) => isSigned(k.rec.by) === signed) : its ? l.filter((k) => k.person) : l;
  // (named first is what others mustn't be able to crowd out: one's own, the person's, and how the thread stands)
  const first = [signed ? all.filter((k) => k.person) : all.filter((k) => sameAgent(k.rec.by, by)), ...(its ? [] : [all.filter((k) => k.person), all.filter((k) => k.rec.kind === "done" && counts(k))]), all];
  // (and of a note all that is kept: what lies between may be cleared out (oldVersions), and it comes after these all the same)
  const old = new Set(its ? oldVersions(all) : []), lasts = its ? inOrder(all).reverse().filter((k) => !old.has(k)) : [];
  const names = [...new Map([...first.flatMap((x) => tips(x).reverse()), ...lasts].map((k) => [k.id, k])).values()].slice(0, AFTER_MAX);
  // (and of history what those came after, though it's cleared out here: a copy that was away may still have it)
  const before = kind === "seen" ? names.flatMap((k) => k.rec.after) : [];
  return { after: [...new Set([...names.map((k) => k.id), ...before])].slice(0, AFTER_MAX), n: Math.min(N_MAX, 1 + Math.max(0, ...names.map((k) => k.rec.n))) };
}
/** (an end signed by a browser nobody here knows is nobody's) */
const counts = (k: Kept) => k.person || !isSigned(k.rec.by);

/** The keys whose word is the person's: `roots` (this copy's own knowledge), and those one of them vouched for, and so
 *  on. That one isn't theirs holds until a yes that comes after it: a yes by a browser that hadn't seen the no doesn't
 *  undo it. A no counts from every browser that was ever let in, so one that is taken back can't bring itself back through
 *  another it vouched for; but not from one that a root itself said isn't the person's, until it's let in after that.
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

/** The agent a version is by, or whose words it has; none: the person's own. */
const writer = (r: Rec): Said | undefined => (isSigned(r.by) ? (r.data as { author?: Said }).author : r.by);
/** Whether two records are by the same agent, as their places say. */
const sameAgent = (a: Rec["by"], b: Rec["by"]) => !isSigned(a) && !isSigned(b) && a.host === b.host && a.conversation === b.conversation;
/** The version of a note that is current in this copy: the person's latest, if they have one; else its agent's latest (the
 *  agent of the first version: nobody else's changes it); else, of those signed by who isn't known here, the latest. */
export function currentOf(l: Kept[]): Kept | undefined {
  const theirs = last(l.filter((k) => k.person));
  if (theirs) return theirs;
  const said = l.filter((k) => !isSigned(k.rec.by)), one = said.length > 1 ? inOrder(said)[0] : said[0];
  return one ? last(said.filter((k) => sameAgent(k.rec.by, one.rec.by))) : last(l);
}
/** (as many are shown) */
const BESIDE_MAX = 3;
/** The person's other versions of a note that say something else and that the current one doesn't come after: changed in
 *  two browsers at once. The next version comes after both. */
export function besideOf(l: Kept[]): Kept[] {
  const t = tips(l.filter((k) => k.person)), c = t.pop(), words = (k: Kept) => JSON.stringify([k.rec.data.description, k.rec.data.body, k.rec.data.archived === true]);
  return c ? t.filter((k) => words(k) !== words(c)).slice(-BESIDE_MAX) : [];
}
// ---- what isn't kept any more
/** Of a note's versions, those nothing hangs on: of each one who wrote any, all but the last two (the one before the last is
 *  what an undo goes back to), and of a browser's the last two that say whose words they are. The rule looks at nothing but
 *  the versions, so a copy that has these and the later ones clears the same whenever it does. What a browser signed that
 *  isn't known for the person's clears nothing: one that was removed goes on signing. Nor does what came from elsewhere
 *  clear what an agent wrote here (made in this copy, so without `from`): who wrote it is only what its record says.
 *  (Of a bookmark, or an order: all below the one that counts, whichever of the person's browsers signed them: what was taken off in one
 *  leaves the words another one wrote, also where that one missed the versions between. Of history: only what a later one
 *  names as before it. Two tabs of one browser may each have written without the other's: both hold, and the next names both.)
 *  `any`: both do too (for what isn't given to others any more, which is the same in every copy, whoever it knows). */
export function oldVersions(l: Kept[], any = false): Kept[] {
  const kind = l[0]?.rec.kind, speaks = (x: Kept, k: Kept) => (x.person && isSigned(x.rec.by)) || writerOf(x.rec) === writerOf(k.rec);
  if (kind === "mark" || kind === "order") return l.filter((k) => l.some((x) => above(x, k) && speaks(x, k)));
  if (kind === "seen") return l.filter((k) => l.some((x) => x.rec.after.includes(k.id) && speaks(x, k)));
  const by = new Map<string, Kept[]>();
  for (const k of l) { const w = writerOf(k.rec), x = by.get(w); if (x) x.push(k); else by.set(w, [k]); }
  return [...by.values()].flatMap((own) => own.filter((k) => own.filter((x) => later(x, k) && (any || (isSigned(x.rec.by) ? x.person : !x.from || !!k.from)) && !(x.rec.data.waits === true && k.rec.data.waits !== true && isSigned(k.rec.by))).length >= 2));
}
/** A thread in which nobody has said anything for so long is cleared out: one that was ended, and any other. */
export const DONE_KEEP_MS = 14 * 86_400_000, QUIET_KEEP_MS = 60 * 86_400_000;
/** …and a week of history that nothing was added to for so long. */
export const SEEN_KEEP_MS = 365 * 86_400_000;
/** How long a copy has lived, as it was looked at last: `wall` is what the clock said then. That alone is counted for what
 *  goes, never a date: between two looks at most a day, and never less than nothing. So a clock that is wrong, or is set,
 *  makes nothing old; a copy that was off for months is a day older. */
export type Lived = { lived: number; wall: number };
export const LOOK_MS = 86_400_000;
export const livedAt = (l: Lived, now: number): Lived => ({ lived: l.lived + Math.min(Math.max(now - l.wall, 0), LOOK_MS), wall: now });
/** Whether nobody else posted after a question there. (Every copy clears by this same rule, so it stays as it is, whatever is
 *  shown of a question: board/words.ts askedIn) */
const waitsIn = (t: GThread): boolean => !t.done && t.posts.some((p, i) => p.kind === "question" && !t.posts.slice(i + 1).some((q) => !sameBy(q.by, p.by)));
const rulesIn = (t: GThread): boolean => t.posts.some((p) => p.kind === "proposal" && !p.decided && p.by !== "person");
/** Whether a thread is over for good; `had`: for how long this copy has had a record, of the time it has lived. Never one in
 *  which the person said something they haven't ended (that it was to hold until a day is no end: a clock may be wrong), also
 *  where this copy doesn't know the browser that signed it; nor one that asks something that wasn't answered. */
export function threadOver(l: Kept[], had: (k: Kept) => number): boolean {
  const quiet = l.reduce((t, k) => Math.min(t, had(k)), Infinity);
  if (!l.length || !(quiet >= DONE_KEEP_MS)) return false;
  const o = inOrder(l), before = seenBy(o), at = new Map(o.map((k, i) => [k.id, 1n << BigInt(i)])), sees = (a: Kept, b: Kept) => ((before.get(a.id) ?? 0n) & at.get(b.id)!) !== 0n;
  const whose = (k: Kept) => (k.person ? "" : isSigned(k.rec.by) ? k.rec.by.key : undefined), ends = o.filter((k) => k.rec.kind === "done" && k.rec.data.open !== true), said = new Map<string, Kept[]>();
  for (const k of o) if (k.rec.kind === "post" && whose(k) !== undefined) { const id = `${whose(k)} ${k.rec.data.post}`, x = said.get(id); if (x) x.push(k); else said.set(id, [k]); }
  for (const v of said.values()) {
    const c = last(v)!, d = c.rec.data as unknown as PostData;
    if (!d.ended && !ends.some((e) => whose(e) === whose(c) && sees(e, c))) return false;
  }
  const words = o.filter((k) => (k.rec.kind === "post" && k.rec.data.ended === undefined) || (k.rec.kind === "done" && k.rec.data.open === true));
  if (quiet < QUIET_KEEP_MS && !ends.some((e) => words.every((w) => sees(e, w)))) return false;
  return ![...boardOf(l, 0).values()].some((t) => waitsIn(t) || rulesIn(t));
}
/** Which of those a copy has by what they're of (a note, a thread, a key, a project) aren't kept any more. */
export function overOf(l: Kept[], had: (k: Kept) => number): Kept[] {
  const kind = l[0]?.rec.kind;
  if (kind === "seen" && l.every((k) => had(k) >= SEEN_KEEP_MS)) return l;
  return !kind || kind === "browser" || kind === "host" || kind === "project" || kind === "outside" ? [] : versioned(kind) ? oldVersions(l) : threadOver(l, had) ? l : [];
}
/** …and which aren't given to others. */
export const notGiven = (l: Kept[]): Kept[] => (l[0] && versioned(l[0].rec.kind) ? oldVersions(l, true) : []);
/** The threads that went from a copy, with their records' ids: one of those that comes again (from a copy that was away, or
 *  counts slower) is had. Once there's something else in the thread it's a thread again, and all of it is taken. As many
 *  ids as a copy holds records, the latest. */
export class Gone {
  private of = new Map<string, string[]>();
  private ids = new Set<string>();
  constructor(l: [string, string[]][] = []) { for (const [of, ids] of l) this.add(of, ids); }
  add(of: string, ids: string[]) {
    this.back(of);
    this.of.set(of, ids);
    for (const id of ids) this.ids.add(id);
    for (const old of this.of.keys()) { if (this.ids.size <= COPY_MAX) break; this.back(old); }
  }
  has(id: string): boolean { return this.ids.has(id); }
  /** the thread is here again: what was known of it */
  back(of: string): string[] | undefined {
    const l = this.of.get(of);
    if (l) { this.of.delete(of); for (const id of l) this.ids.delete(id); }
    return l;
  }
  list(): [string, string[]][] { return [...this.of]; }
  static check(d: unknown): [string, string[]][] {
    if (!Array.isArray(d) || !d.every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === "string" && Array.isArray(x[1]) && x[1].every((id: unknown) => typeof id === "string" && REC_ID.test(id)))) throw new Error("not threads and their records");
    return d as [string, string[]][];
  }
}

/** The version that says whose a note is: the current one, but for one that says it doesn't know (`waits`): then the
 *  person's latest that does. */
const whose = (l: Kept[], c: Kept): Kept | undefined => (c.person && c.rec.data.waits === true ? inOrder(l.filter((k) => k.person && k.rec.data.waits !== true)).at(-1) : c);

/** A note's number: it grows with every version that is kept, also as older ones are cleared out for it (two at most), and
 *  when one comes late. By each who wrote any: how far the last two go, and the last two that say whose words they are.
 *  Those that are to go and are still here don't count, so that it stays as they go. */
function numberOf(l0: Kept[]): number {
  const old = new Set(l0.length > 2 ? oldVersions(l0) : []), l = l0.filter((k) => !old.has(k));
  const by = new Map<string, Kept[]>(), two = (x: Kept[]) => x.map((k) => k.rec.n).sort((a, b) => b - a).slice(0, 2).reduce((s, n) => s + n, 0);
  for (const k of l) { const w = writerOf(k.rec), x = by.get(w); if (x) x.push(k); else by.set(w, [k]); }
  return [...by.values()].reduce((s, x) => s + 3 * (two(x) + two(x.filter((k) => k.rec.data.waits !== true))), -6) + l.length + l.filter((k) => k.person).length;
}
/** The notes the records make, by id, each as whoever reads memory has it (memory/read.ts), its version a number that grows
 *  with each change of it, and as one turns out to be the person's. */
export function notesOf(records: Iterable<Kept>): Map<string, Note> {
  const by = new Map<string, Kept[]>(), cur = new Map<string, Said | undefined>(), out = new Map<string, Note>();
  for (const k of records) if (k.rec.kind === "note") { const l = by.get(k.rec.of); if (l) l.push(k); else by.set(k.rec.of, [k]); }
  for (const [id, l] of by) {
    const c = currentOf(l)!, d = c.rec.data as unknown as NoteData, person = c.person, by1 = c.rec.by, w = whose(l, c), own = (w ?? c).rec.data as unknown as NoteData, said = w && writer(w.rec), beside = besideOf(l);
    cur.set(id, said);
    // (signed, and this copy doesn't know by whom: shown as nobody's word yet)
    const claims = !w || (!person && isSigned(by1));
    const theirs = person && !!w && !said, edited = person && !!(d.edited || own.edited), approved = d.approved ?? own.approved;
    out.set(id, {
      id, kind: d.kind, scope: "global", description: d.description, body: d.body, created: c.since - (d.age ?? 0), updated: c.since, version: numberOf(l), shown: w && w !== c ? `${c.id} ${w.id}` : c.id,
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
      ...(beside.length ? { beside: beside.map((k) => ({ description: String(k.rec.data.description), body: String(k.rec.data.body), at: k.since, ...(k.rec.data.archived ? { archived: true } : {}) })) } : {}),
    });
  }
  // (what a newer one stands in for: at once when the newer one is the person's, or they confirmed it; an agent's only
  //  for one of its own that nobody vouched for, nor changed the words of)
  for (const n of [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const old = n.replaces && n.replaces !== n.id ? out.get(n.replaces) : undefined;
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
export type GThread = { id: string; title: string; created: number; updated: number; posts: GPost[]; claim?: GClaim; /** who claimed it at the same time, and has to leave it */ beaten?: GClaim[]; done?: { by: "person" | Said; at: number } };
const byOf = (k: Kept): GBy => (k.person ? "person" : isSigned(k.rec.by) ? { unknown: k.rec.by.key } : k.rec.by);
const agentIs = (a: Said) => `${a.host}/${a.conversation ?? ""}`;
export const sameBy = (a: GBy, b: GBy) => { const [x, y] = [a, b].map((w) => (w === "person" ? w : "unknown" in w ? `key ${w.unknown}` : agentIs(w))); return x === y; };
/** The threads the records make, by id. A thread whose first post hasn't come yet isn't among them.
 *  - Its first post is the one with its title; the others follow, each after all that its maker had seen.
 *  - Only the person's own later version changes or withdraws a post of theirs (one signed with a key that isn't known: a
 *    later one with that key); an agent's post never changes. Of several posts with one id the person's counts, then a signed
 *    one, then the first.
 *  - A claim holds for CLAIM_MS from that agent's last word in the thread, by this copy's own clock. One
 *    that lapsed is over once another agent claims the thread after it (that agent's place saw it lapse). Two that claimed without seeing each other: the first in the
 *    records' order has it, everywhere the same, and as that one lapses the next.
 *  - An end clears the claims it doesn't come before, and so does the person's opening it again: neither brings one back.
 *  - An end holds unless the person posted there, or opened it again, without its maker having seen that.
 *  - Done by the person: their posts it comes after no longer hold. An agent's done ends the thread, not those. */
export function boardOf(records: Iterable<Kept>, now: number, only?: string): Map<string, GThread> {
  const by = new Map<string, Kept[]>(), out = new Map<string, GThread>();
  for (const k of records) if (["post", "claim", "done", "decide"].includes(k.rec.kind) && (only === undefined || k.rec.of === only)) { const l = by.get(k.rec.of); if (l) l.push(k); else by.set(k.rec.of, [k]); }
  for (const [id, l0] of by) {
    const l = inOrder(l0), titles = l.filter((k) => k.rec.kind === "post" && k.rec.data.title !== undefined), opener = titles.find((k) => k.person) ?? titles[0];
    if (!opener) continue;
    const before = seenBy(l), sees = (a: Kept, b: Kept) => ((before.get(a.id) ?? 0n) & bit(b)) !== 0n, bits = new Map(l.map((k, i) => [k.id, 1n << BigInt(i)])), bit = (k: Kept) => bits.get(k.id)!;
    const posts = new Map<string, Kept[]>();
    for (const k of l) if (k.rec.kind === "post") { const p = k.rec.data.post as string, was = posts.get(p); if (was) was.push(k); else posts.set(p, [k]); }
    const ends = l.filter((k) => k.rec.kind === "done" && counts(k) && (k.person || k.rec.data.open !== true)), opened = ends.filter((k) => k.rec.data.open === true), over1 = ends.filter((k) => k.rec.data.open !== true);
    const made: GPost[] = [], firsts: Kept[] = [];
    for (const [pid, v] of posts) {
      const own = v.filter((k) => k.person), one = (v.find((k) => isSigned(k.rec.by)) ?? v[0]).rec.by, c = last(own) ?? (isSigned(one) ? last(v.filter((k) => isSigned(k.rec.by) && k.rec.by.key === one.key))! : v[0]), d = c.rec.data as unknown as PostData, first = own.length ? own[0] : c;
      if (own.length) firsts.push(first);
      const decided = last(l.filter((k) => k.rec.kind === "decide" && k.person && k.rec.data.post === pid)), end = over1.filter((k) => k.person && sees(k, c)).at(-1);
      const over = d.ended ? { how: "withdrawn" as const, at: c.since } : end ? { how: "done" as const, at: end.since } : undefined;
      made.push({
        id: pid, at: first.since, by: byOf(c), kind: d.kind, text: d.text, version: own.length || 1,
        ...(own.length > 1 && !d.ended ? { changed: c.since } : {}), ...(d.until !== undefined ? { until: d.until } : {}), ...(over && (own.length || (isSigned(one) && d.ended)) ? { ended: over } : {}),
        ...(decided && d.kind === "proposal" ? { decided: { how: decided.rec.data.how as "kept" | "dropped", at: decided.since, ...(decided.rec.data.note ? { note: decided.rec.data.note as string } : {}) } } : {}),
      });
    }
    // (the first, then as their first records are in order)
    const top = opener.rec.data.post, begun = made.find((p) => p.id === top)!;
    made.sort((a, b) => Number(b === begun) - Number(a === begun));
    const end = over1.filter((k) => [...firsts, ...opened].every((p) => sees(k, p))).at(-1);
    // ---- who has it: of each agent the last claim, unless it gave it back, an end cleared it, or another took it once it had lapsed
    const claims: (GClaim & { k: Kept })[] = [], own = new Map<string, Kept[]>();
    if (!end) {
      for (const k of l) if (!isSigned(k.rec.by) && (k.rec.kind === "claim" || k.rec.kind === "post")) { const a = agentIs(k.rec.by), was = own.get(a); if (was) was.push(k); else own.set(a, [k]); }
      const holds = l.filter((k) => k.rec.kind === "claim" && !isSigned(k.rec.by) && k.rec.data.release !== true && ends.every((e) => sees(k, e)));
      for (const [a, words] of own) {
        const k = words.filter((w) => w.rec.kind === "claim").at(-1);
        if (!k || !holds.includes(k)) continue;
        // (taken: by one who had seen all this agent said there but what it said after hearing of that)
        if (holds.some((x) => agentIs(x.rec.by as Said) !== a && sees(x, k) && words.every((w) => sees(x, w) || sees(w, x)))) continue;
        let until = k.since + CLAIM_MS;
        for (const w of words) if (w.rec.kind === "post" && sees(w, k) && w.since < until) until = Math.max(until, w.since + CLAIM_MS);
        claims.push({ by: k.rec.by as Said, at: k.since, until, k });
      }
    }
    const order = new Map(l.map((k, i) => [k.id, i])), plain = ({ k: _k, ...x }: GClaim & { k: Kept }): GClaim => x;
    const [c, ...beaten] = claims.filter((x) => x.until > now).sort((a, b) => order.get(a.k.id)! - order.get(b.k.id)!);
    out.set(id, {
      id, title: opener.rec.data.title as string, created: begun.at, updated: Math.max(...made.map((p) => p.at), ...ends.map((k) => k.since)), posts: made,
      ...(c ? { claim: plain(c) } : {}), ...(beaten.length ? { beaten: beaten.map(plain) } : {}),
      ...(end ? { done: { by: end.person ? "person" as const : end.rec.by as Said, at: end.since } } : {}),
    });
  }
  return out;
}
/** For each of those, in their order: which of them it comes after, as bits by their places. */
function seenBy(l: Kept[]): Map<string, bigint> {
  const at = new Map(l.map((k, i) => [k.id, 1n << BigInt(i)])), out = new Map<string, bigint>();
  for (const k of l) { let b = 0n; for (const a of k.rec.after) { const one = at.get(a); if (one) b |= one | (out.get(a) ?? 0n); } out.set(k.id, b); }
  return out;
}
