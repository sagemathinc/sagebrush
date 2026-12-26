// Global records (docs/global.md): what the person's agents share across hosts and with the agents in the browser page,
// as small records that never change. This file is the one set of rules, the same in a host and in the page: what a record
// is, its id and what is signed, which version of a note is current, and whose word counts as the person's. No file, no
// Node, no browser here: hashing and signatures are the caller's.
//
//   - A record's id is the hash of its content, so nobody can change one and keep its id. Copies merge as sets.
//   - The person's records are signed with a browser's signing key, which is in the record. An unsigned one is an agent's
//     (or a host's word that the person said so): information, whoever carried it.
//   - `person` on a kept record is the copy's own finding that the key is a browser of the person's (trustedKeys).
//     Everything else asks that, never the record's own words.
import { BRIEF_NAME, byAge, DESC_MAX, HANDLE_RE, ID_RE, type Kind, KINDS, type Note, NOTE_MAX, oneLine, OWN_WORD, TRIGGERS_MAX } from "../memory/read.ts";

/** One by the person: the public half of the signing key it's signed with (P-256, uncompressed, base64url). */
export type Signed = { key: string };
/** One by an agent, as the place it was made says: that place's id and name, and the agent's conversation and handle.
 *  says: that place says that the person said it. */
export type Said = { host: string; name: string; conversation?: string; handle?: string; says?: "person" };
export type NoteData = {
  kind: Kind; description: string; body: string; created: number; triggers?: string[]; name?: string; replaces?: string;
  archived?: boolean; imported?: boolean;
  /** only the person's own mean anything */
  pinned?: boolean; confirmed?: boolean; approved?: string;
  /** a version of the person's of an agent's note: the agent's */
  author?: Said;
  /** …and when they last changed its words, so no newer one of the agent's stands in for it by itself */
  edited?: number;
  /** a version the person made of a note whose signer wasn't known where they made it (put away, say): they didn't take
   *  its words for theirs, so it still waits, unless another version says whose it is */
  waits?: boolean;
};
export type PostData = { post: string; /** the thread's, in its first post */ title?: string; kind: "note" | "question" | "proposal"; text: string; until?: number; ended?: "withdrawn" };
export type Rec = {
  v: 1;
  /** note: a version of a note (of: its id). post: a version of a board post (of: its thread). claim, done: of a thread.
   *  decide: what the person made of a proposal (of: its thread). browser: whether another browser is the person's (of:
   *  its key). */
  kind: "note" | "post" | "claim" | "done" | "decide" | "browser";
  of: string;
  /** one above the highest its maker knew */
  n: number;
  at: number;
  by: Signed | Said;
  data: Record<string, unknown>;
  sig?: string;
};
/** A record as a copy has it. person: by a browser this copy knows for the person's. */
export type Kept = { id: string; rec: Rec; person: boolean; /** where it came from (a host's id), or nothing: made here */ from?: string };

export const REC_MAX = 48 * 1024, COPY_MAX = 20_000, COPY_BYTES = 48 * 1024 * 1024, CALL_MAX = 200, CALL_BYTES = 2 * 1024 * 1024, HAVE_MAX = 5000;
/** unsigned versions of one note, or records of one thread */
export const VERSIONS_MAX = 20, THREAD_MAX = 600;
/** a clock may be this far ahead */
const AHEAD = 86_400_000, N_MAX = 1_000_000;
export const REC_ID = /^[0-9a-f]{40}$/, KEY = /^B[A-Za-z0-9_-]{86}$/, SIG = /^[A-Za-z0-9_-]{86}$/;
export const THREAD_ID = /^t[0-9a-f]{10}$/, POST_ID = /^p[0-9a-f]{10}$/;
const PLACE = /^[A-Za-z0-9_-]{4,64}$/, CONV = /^[\w.-]{1,100}$/;
export const isSigned = (b: Rec["by"]): b is Signed => "key" in b;
/** How many bytes a text is, as it's sent and kept (UTF-8). */
export const bytesOf = (s: string) => new TextEncoder().encode(s).length;

const sorted = (x: unknown): unknown => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x as object).filter((k) => (x as any)[k] !== undefined).sort().map((k) => [k, sorted((x as any)[k])])) : x;
/** What is hashed and signed: every field in one order, after a label of its own, so one text is one record and nothing
 *  else that is ever signed can pass for it. */
export const textOf = (r: Rec): string => { const { sig: _s, ...rest } = r; return JSON.stringify(["sagebrush global record, v1", sorted(rest)]); };

/** All that's in one but its keys and signature, to look for a credential in: chance letters of theirs look like one now
 *  and then. */
export const wordsIn = (r: Rec): string => JSON.stringify([isSigned(r.by) ? null : r.by, r.kind === "browser" ? null : r.of, r.data]);

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown, max: number, line = false): x is string => typeof x === "string" && x.length <= max && (!line || oneLine(x) === x);
const only = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const time = (x: unknown, now: number) => Number.isSafeInteger(x) && (x as number) > 1_500_000_000_000 && (x as number) <= now + AHEAD;
const opt = (x: unknown, ok: (x: any) => boolean) => x === undefined || ok(x);
const flag = (x: unknown) => typeof x === "boolean";
const saidOk = (b: unknown) => obj(b) && only(b, ["host", "name", "conversation", "handle", "says"]) && typeof b.host === "string" && PLACE.test(b.host) && text(b.name, 80, true) && opt(b.conversation, (c) => typeof c === "string" && CONV.test(c)) && opt(b.handle, (h) => typeof h === "string" && HANDLE_RE.test(h)) && opt(b.says, (s) => s === "person");
const DATA: Record<Rec["kind"], { of: RegExp; ok: (d: any, now: number) => boolean }> = {
  note: { of: ID_RE, ok: (d, now) => only(d, ["kind", "description", "body", "created", "triggers", "name", "replaces", "archived", "imported", "pinned", "confirmed", "approved", "author", "edited", "waits"]) && KINDS.includes(d.kind) && d.kind !== "handoff" && text(d.description, DESC_MAX, true) && !!d.description && text(d.body, NOTE_MAX) && time(d.created, now)
    && opt(d.triggers, (t) => Array.isArray(t) && t.length <= TRIGGERS_MAX && t.every((x) => text(x, 60, true))) && opt(d.name, (n) => typeof n === "string" && BRIEF_NAME.test(n)) && (d.kind === "brief") === (d.name !== undefined) && opt(d.replaces, (r) => typeof r === "string" && ID_RE.test(r))
    && [d.archived, d.imported, d.pinned, d.confirmed, d.waits].every((x) => opt(x, flag)) && opt(d.edited, (e) => time(e, now)) && opt(d.approved, (a) => typeof a === "string" && /^[0-9a-f]{64}$/.test(a)) && opt(d.author, saidOk) },
  post: { of: THREAD_ID, ok: (d) => only(d, ["post", "title", "kind", "text", "until", "ended"]) && typeof d.post === "string" && POST_ID.test(d.post) && opt(d.title, (t) => text(t, 200, true) && !!t) && ["note", "question", "proposal"].includes(d.kind) && text(d.text, NOTE_MAX) && !!d.text.trim() && opt(d.until, (u) => Number.isSafeInteger(u) && u > 0) && opt(d.ended, (e) => e === "withdrawn") },
  claim: { of: THREAD_ID, ok: (d) => only(d, ["release"]) && opt(d.release, flag) },
  done: { of: THREAD_ID, ok: (d) => only(d, ["open"]) && opt(d.open, flag) },
  decide: { of: THREAD_ID, ok: (d) => only(d, ["post", "how", "note"]) && typeof d.post === "string" && POST_ID.test(d.post) && ["kept", "dropped"].includes(d.how) && opt(d.note, (n) => typeof n === "string" && ID_RE.test(n)) },
  browser: { of: KEY, ok: (d) => only(d, ["mine"]) && flag(d.mine) },
};
/** What came as a record, checked in every part, or why it isn't one. Its signature is still to be checked. */
export function check(x: unknown, now: number): { ok: true; rec: Rec } | { ok: false; why: string } {
  const no = (why: string) => ({ ok: false as const, why });
  if (!obj(x) || !only(x, ["v", "kind", "of", "n", "at", "by", "data", "sig"]) || x.v !== 1) return no("not a record this version reads");
  const k = typeof x.kind === "string" && Object.hasOwn(DATA, x.kind) ? DATA[x.kind as Rec["kind"]] : undefined;
  if (!k || typeof x.of !== "string" || !k.of.test(x.of) || !obj(x.data) || !k.ok(x.data, now)) return no("not a record this version reads");
  if (!Number.isSafeInteger(x.n) || (x.n as number) < 1 || (x.n as number) > N_MAX) return no("its number is out of bounds");
  if (!time(x.at, now)) return no("its time isn't one that has been");
  const signed = obj(x.by) && "key" in x.by;
  if (signed ? !only(x.by as any, ["key"]) || typeof (x.by as any).key !== "string" || !KEY.test((x.by as any).key) || typeof x.sig !== "string" || !SIG.test(x.sig) : !saidOk(x.by) || x.sig !== undefined) return no("who it's by isn't said as it must be");
  if ((x.kind === "decide" || x.kind === "browser") && !signed) return no("only the person's own browser says that");
  if (x.kind === "browser" && x.of === (x.by as any).key) return no("a browser can't speak for itself");
  if (bytesOf(JSON.stringify(x)) > REC_MAX) return no("it's too large");
  return { ok: true, rec: x as Rec };
}

/** The time of a record made now that answers those: later than each, whichever clock it's from (a host's may be ahead),
 *  and never past what a copy takes. */
export const after = (now: number, l: Kept[]): number => Math.min(now + AHEAD, Math.max(now, ...l.map((k) => k.rec.at + 1)));
/** What there is of a thread that a new record there comes after, whichever clocks those are from. The person's word and an
 *  end: all of it. A claim or its release: the ends and the openings again, each of which clears the claims before it, and
 *  that agent's own claims. A post has the time it's made. */
export const follows = (kind: Rec["kind"], by: Rec["by"], l: Kept[]): Kept[] => (isSigned(by) || kind === "done" ? l : kind === "claim" ? l.filter((k) => (k.rec.kind === "done" && counts(k)) || (k.rec.kind === "claim" && sameAgent(k.rec.by, by))) : []);
/** (an end signed by a browser nobody here knows is nobody's) */
const counts = (k: Kept) => k.person || !isSigned(k.rec.by);
/** Which of two versions is the later one, the same for every copy: the higher number, then the later time, then the id. */
export const later = (a: Kept, b: Kept) => a.rec.n - b.rec.n || a.rec.at - b.rec.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const last = (l: Kept[]): Kept | undefined => l.reduce<Kept | undefined>((a, x) => (!a || later(x, a) > 0 ? x : a), undefined);
const first = (l: Kept[]): Kept | undefined => l.reduce<Kept | undefined>((a, x) => (!a || later(x, a) < 0 ? x : a), undefined);

/** The keys whose word is the person's: `roots` (this copy's own knowledge), and those one of them vouched for, and so
 *  on; a word taken back counts from the latest of them. */
export function trustedKeys(roots: Iterable<string>, all: Iterable<Kept>): Set<string> {
  const own = new Set(roots), said = [...all].filter((k) => k.rec.kind === "browser" && isSigned(k.rec.by));
  let now = new Set(own);
  // (a chain longer than the person has browsers is nobody's)
  for (let i = 0; i < 20; i++) {
    const next = new Set(own), about = new Map<string, Kept[]>();
    for (const k of said) if (now.has((k.rec.by as Signed).key)) about.set(k.rec.of, [...(about.get(k.rec.of) ?? []), k]);
    for (const [key, l] of about) if (last(l)!.rec.data.mine === true) next.add(key);
    if (next.size === now.size && [...next].every((x) => now.has(x))) break;
    now = next;
  }
  return now;
}

/** The agent a version is by, or whose words it has; none: the person's own. */
const writer = (r: Rec): Said | undefined => (isSigned(r.by) ? (r.data as { author?: Said }).author : r.by);
/** Whether two records are by the same agent, as their places say. */
const sameAgent = (a: Rec["by"], b: Rec["by"]) => !isSigned(a) && !isSigned(b) && a.host === b.host && a.conversation === b.conversation;
/** The version of a note that is current in this copy: the person's latest, if they have one; else its agent's latest (the
 *  agent of the first version: nobody else's changes it); else, of what says it's the person's, the latest. */
export function currentOf(l: Kept[]): Kept | undefined {
  const theirs = last(l.filter((k) => k.person));
  if (theirs) return theirs;
  const said = l.filter((k) => !isSigned(k.rec.by)), one = first(said);
  return one ? last(said.filter((k) => sameAgent(k.rec.by, one.rec.by))) : last(l);
}
/** The number a new version has: above the versions that count against it. For the person's these are all the signed ones,
 *  also by a key that isn't known here: it may be another browser of theirs. (An absurd number in somebody else's can't
 *  use theirs up: at the highest there is, the time decides, see `answers`.) */
export const nextN = (l: Kept[], person: boolean) => Math.min(N_MAX, 1 + Math.max(0, ...l.filter((k) => isSigned(k.rec.by) === person).map((k) => k.rec.n)));
/** The versions that a new one of the person's, with that number, must be later than. */
export const answers = (l: Kept[], n: number) => l.filter((k) => k.person || (isSigned(k.rec.by) && k.rec.n >= n));
/** The version that says whose a note is: the current one, but for one that says it doesn't know (`waits`): then the
 *  person's latest that does. */
const whose = (l: Kept[], c: Kept): Kept | undefined => (c.person && c.rec.data.waits === true ? last(l.filter((k) => k.person && k.rec.data.waits !== true)) : c);

/** The notes the records make, by id, each as whoever reads memory has it (memory/read.ts), its version a number that grows
 *  with each change of it, and as one turns out to be the person's. */
export function notesOf(records: Iterable<Kept>): Map<string, Note> {
  const by = new Map<string, Kept[]>(), cur = new Map<string, Said | undefined>(), out = new Map<string, Note>();
  for (const k of records) if (k.rec.kind === "note") { const l = by.get(k.rec.of); if (l) l.push(k); else by.set(k.rec.of, [k]); }
  for (const [id, l] of by) {
    const c = currentOf(l)!, d = c.rec.data as unknown as NoteData, person = c.person, by1 = c.rec.by, w = whose(l, c), own = (w ?? c).rec.data as unknown as NoteData, said = w && writer(w.rec);
    cur.set(id, said);
    // (what says it's the person's, and this copy can't tell: shown as nobody's word yet)
    const claims = !w || (!person && (isSigned(by1) || by1.says === "person"));
    const theirs = person && !!w && !said, edited = person ? Math.max(d.edited ?? 0, own.edited ?? 0) : 0, approved = d.approved ?? own.approved;
    out.set(id, {
      id, kind: d.kind, scope: "global", description: d.description, body: d.body, created: d.created, updated: c.rec.at, version: l.length + l.filter((k) => k.person).length,
      author: { by: theirs ? "person" : "agent", host: said?.name ?? "" },
      ...(said?.conversation ? { source: { conversation: said.conversation } } : {}),
      ...(said?.handle ? { from: said.handle } : {}),
      provenance: person && !!w && (theirs || own.confirmed) ? "confirmed" : OWN_WORD(d.kind) ? "relayed" : "agent",
      ...(d.replaces ? { replaces: d.replaces } : {}),
      ...(d.triggers?.length ? { triggers: [...d.triggers] } : {}),
      ...(d.name ? { name: d.name } : {}),
      ...(d.archived ? { archived: true } : {}),
      ...(d.imported ? { imported: true } : {}),
      ...(person && (d.pinned || own.pinned) ? { pinned: true } : {}),
      ...(person && approved ? { approved: { fingerprint: approved, at: c.rec.at } } : {}),
      ...(edited ? { edits: [{ at: edited, fields: ["text"] }] } : {}),
      ...(claims ? { claims: true } : {}),
      ...(person ? { signed: true } : {}),
    });
  }
  // (what a newer one stands in for: at once when the newer one is the person's, or they confirmed it; an agent's only
  //  for one of its own that nobody vouched for, nor changed the words of)
  for (const n of [...out.values()].sort(byAge)) {
    const old = n.replaces && n.replaces !== n.id ? out.get(n.replaces) : undefined;
    if (!old || old.superseded_by || old.kind !== n.kind || n.superseded_by === old.id) continue;
    const by = cur.get(n.id), was = cur.get(old.id);
    // (pinned or put away by the person since, it's still that agent's)
    if ((n.signed && n.provenance === "confirmed") || (!n.claims && !old.claims && old.provenance !== "confirmed" && !old.pinned && !old.approved && !old.edits && by && was && sameAgent(by, was))) old.superseded_by = n.id;
  }
  return out;
}
/** A note as the data of its next version. */
export function dataOf(n: Note, person: boolean, author?: Said): NoteData {
  return {
    kind: n.kind, description: n.description, body: n.body, created: n.created,
    ...(n.triggers?.length ? { triggers: n.triggers } : {}), ...(n.name ? { name: n.name } : {}), ...(n.replaces ? { replaces: n.replaces } : {}),
    ...(n.archived ? { archived: true } : {}), ...(n.imported ? { imported: true } : {}),
    ...(person && n.pinned ? { pinned: true } : {}), ...(person && n.provenance === "confirmed" ? { confirmed: true } : {}), ...(person && n.approved ? { approved: n.approved.fingerprint } : {}),
    ...(person && author ? { author } : {}), ...(person && n.edits?.length ? { edited: n.edits.at(-1)!.at } : {}), ...(person && n.claims ? { waits: true } : {}),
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
/** since: when it became theirs; at: their last claim */
export type GClaim = { by: Said; since: number; at: number; until: number };
export type GThread = { id: string; title: string; created: number; updated: number; posts: GPost[]; claim?: GClaim; /** who claimed it too, later */ beaten?: GClaim[]; done?: { by: "person" | Said; at: number } };
const byOf = (k: Kept): GBy => (k.person ? "person" : isSigned(k.rec.by) ? { unknown: k.rec.by.key } : k.rec.by);
const agentIs = (a: Said) => `${a.host}/${a.conversation ?? ""}`;
/** The threads the records make, by id. A thread whose first post hasn't come yet isn't among them.
 *  - Its first post is the one with its title, whatever the clocks of those that answer say; the others follow by time.
 *  - Only the person's own later version changes or withdraws a post of theirs (one signed with a key that isn't known: a
 *    later one with that key); an agent's post never changes. Of several posts with one id the person's counts, then a signed
 *    one, then the first.
 *  - Of the claims that hold now, the one that began first has the thread (then the lower id), so agents that couldn't
 *    see each other's claims agree once they can. As it lapses, the next of them has it.
 *  - An end clears the claims before it, and so does the person's opening it again: neither brings one back.
 *  - Done by the person: their posts in it before then no longer hold. An agent's done ends the thread, not those. */
export function boardOf(records: Iterable<Kept>, now: number, only?: string): Map<string, GThread> {
  const by = new Map<string, Kept[]>(), out = new Map<string, GThread>();
  for (const k of records) if (["post", "claim", "done", "decide"].includes(k.rec.kind) && (only === undefined || k.rec.of === only)) { const l = by.get(k.rec.of); if (l) l.push(k); else by.set(k.rec.of, [k]); }
  const early = (a: Kept, b: Kept) => a.rec.at - b.rec.at || a.rec.n - b.rec.n || (a.id < b.id ? -1 : 1);
  for (const [id, l] of by) {
    l.sort(early);
    const posts = new Map<string, Kept[]>(), titles = l.filter((k) => k.rec.kind === "post" && k.rec.data.title !== undefined), opener = titles.find((k) => k.person) ?? titles[0];
    if (!opener) continue;
    for (const k of l) if (k.rec.kind === "post") { const p = k.rec.data.post as string; posts.set(p, [...(posts.get(p) ?? []), k]); }
    const ends = l.filter((k) => k.rec.kind === "done" && counts(k));
    const theirEnd = last(ends.filter((k) => k.person)), endedAt = ends.filter((k) => k.person && k.rec.data.open !== true).at(-1)?.rec.at ?? 0;
    const made: GPost[] = [];
    for (const [pid, v] of posts) {
      const own = v.filter((k) => k.person), one = (v.find((k) => isSigned(k.rec.by)) ?? v[0]).rec.by, c = last(own) ?? (isSigned(one) ? last(v.filter((k) => isSigned(k.rec.by) && k.rec.by.key === one.key))! : v[0]), d = c.rec.data as unknown as PostData, first = own.length ? own[0] : c;
      const decided = last(l.filter((k) => k.rec.kind === "decide" && k.person && k.rec.data.post === pid));
      const over = d.ended ? { how: "withdrawn" as const, at: c.rec.at } : endedAt >= c.rec.at ? { how: "done" as const, at: endedAt } : undefined;
      made.push({
        id: pid, at: first.rec.at, by: byOf(c), kind: d.kind, text: d.text, version: own.length || 1,
        ...(own.length > 1 && !d.ended ? { changed: c.rec.at } : {}), ...(d.until !== undefined ? { until: d.until } : {}), ...(over && (own.length || (isSigned(one) && d.ended)) ? { ended: over } : {}),
        ...(decided && d.kind === "proposal" ? { decided: { how: decided.rec.data.how as "kept" | "dropped", at: decided.rec.at, ...(decided.rec.data.note ? { note: decided.rec.data.note as string } : {}) } } : {}),
      });
    }
    // (of one moment: as their records are, by number)
    const top = opener.rec.data.post, begun = made.find((p) => p.id === top)!;
    made.sort((a, b) => Number(b === begun) - Number(a === begun) || a.at - b.at);
    // (open again: the person's word, or a post of theirs, after the end)
    const end = ends.filter((k) => k.rec.data.open !== true && !(theirEnd && theirEnd.rec.data.open === true && theirEnd.rec.at >= k.rec.at) && !made.some((p) => p.by === "person" && p.at > k.rec.at)).at(-1);
    const claims = new Map<string, GClaim & { id: string }>(), plain = ({ id: _id, ...x }: GClaim & { id: string }): GClaim => x;
    for (const k of l) {
      if (k.rec.kind === "done" && (k.person || (counts(k) && k.rec.data.open !== true))) { claims.clear(); continue; }
      if (isSigned(k.rec.by) || (k.rec.kind !== "claim" && k.rec.kind !== "post")) continue;
      const a = agentIs(k.rec.by), c = claims.get(a), holds = !!c && k.rec.at < c.until;
      if (k.rec.kind === "post") { if (holds) c!.until = k.rec.at + CLAIM_MS; }
      else if (k.rec.data.release === true) claims.delete(a);
      else claims.set(a, { by: k.rec.by, since: holds ? c!.since : k.rec.at, at: k.rec.at, until: k.rec.at + CLAIM_MS, id: k.id });
    }
    const [c, ...beaten] = end ? [] : [...claims.values()].filter((x) => x.until > now).sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1));
    out.set(id, {
      id, title: opener.rec.data.title as string, created: begun.at, updated: Math.max(...made.map((p) => p.at), ...ends.map((k) => k.rec.at)), posts: made,
      ...(c ? { claim: plain(c) } : {}), ...(beaten.length ? { beaten: beaten.map(plain) } : {}),
      ...(end ? { done: { by: end.person ? "person" as const : end.rec.by as Said, at: end.rec.at } } : {}),
    });
  }
  return out;
}
