// Memory (P6): notes the person's agents keep, as plain Markdown files, one per note (<dir>/notes/<id>.md: a JSON header
// between two "---" lines, then the text), so they're readable, searchable and backed up like any file. Agents never
// write these files: every change comes through the host's attributed verbs (the person's page) and tools (an agent,
// for its own conversation), which stamp who, when and from where.
//
// Kinds: decision, profile, lesson, procedure, fact, task, brief. Scopes: "global", "host", "group:<tag>".
// Who may do what:
//   - the person: any kind; a decision or profile they write is "confirmed", their words; only they pin, confirm a
//     relayed decision, approve a brief, edit a note in place (recorded in the change log, undone exactly);
//   - an agent: any kind but a confirmed one (its decision or profile note is "relayed" until the person confirms it);
//     it archives only notes its own conversation wrote; it changes a note by writing a new version (replaces).
//   - nothing an agent types stamps a note: its id, time, author and source are the host's.
// Notes never hold credentials (refused; a known key of 8 to 15 characters is masked in a note's text, and refused in its
// names: `masked`, below; one learned later is masked in all that's shown of a note, its names too: `shownNote`). A note marked "Not for other people" (private: true) is never
// global, so it isn't copied to other hosts by itself, and an open model isn't given it. An agent that is given one sends it to the service of its model. A brief is given to an agent only as the person approved it (its fingerprint).
// An agent's new version of a note supersedes the old one only when the old one is its own conversation's (the
// person's, one they confirmed, pinned, approved or edited, or another conversation's waits for the person to confirm it).
// Everything shown to an agent is one-line where it's a line (no control, line or paragraph separators) and a note's
// text is quoted line by line, so no note can forge structure in what an agent reads.
// What an agent sees: its standing instructions carry the person's confirmed profile and decisions, pinned notes and
// approved briefs (they change only when one does, so the prompt's start stays cached); each turn's message gets the
// notes that clearly match it, quoted as material, each version once per conversation, with their checks' last results.
//
// Files are written whole and renamed in (state-file.ts). A note is changed in memory only once its file is written.
// A file that isn't a note (bad header, an id that isn't its name) is left as it is and logged, never deleted.
// Each note the host writes carries an HMAC (a key derived from the host's own key). The files are plain, and on a
// shared host an agent's shell can write one with a header claiming "person" and "confirmed": the MAC is a tripwire
// for that. A note whose MAC doesn't match is shown as "not written by this host": never the person's word, never in
// an agent's standing instructions. It doesn't stop an agent that reads the host's key file; the isolation profiles do.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type Check, type CheckResult, type Checker, checkKey, renderCheck, validateCheck, validateChecks } from "../checks/checks.ts";
import { filesIn, openFolder, readState, type StateFormat, writeFileAtomic, writeState } from "../state-file.ts";
import { lately, MEANWHILE, nextAt, SLOW_MS, when } from "../pace.ts";
import { hasCredential, inName, MASKED, scrubCredentials } from "../secrets.ts";
import { BRIEF_NAME, cutLine, DESC_MAX, EVERY, fingerprintOf, forEvery, HANDLE_RE, ID_RE, IMPORT_MAX, inTurn, isFor, type Kind, KINDS, lineKey, type LogEntry, markedIn, type Note, NOTE_MAX, openReader, OWN_WORD, type Places, PRIVATE_GLOBAL, type R, sameTriggers, SCOPE_RE, TRIGGERS_MAX, triggersOf, type Who, wordsOf } from "./read.ts";

export * from "./read.ts";

/** limits that warn (a note's size, an agent's writes an hour, a scope's notes), and the writes an hour past which they go slowly (pace.ts) */
export const NOTE_SOFT = 4000, RATE_SOFT = 30, RATE_HARD = 120, SCOPE_SOFT = 500;
const LOG_MAX = 2000, LOG_BYTES = 4 * 1024 * 1024, EDITS_MAX = 20;
/** Work on many notes, this long at a time: `await breath()` after each lets the host do what else waits. */
const BREATH_MS = 25;
/** (0: after each one, so that a call whose caller has gone is seen to have ended) */
export function breather(ms = BREATH_MS): () => Promise<void> {
  let until = performance.now() + ms;
  return async () => { if (performance.now() < until) return; await new Promise<void>((r) => setImmediate(r)); until = performance.now() + ms; };
}
/** notes kept at most (an agent's write past it is refused; the person's too, past NOTES_MAX + 1000) */
export const NOTES_MAX = 5000;
/** (masked: how many had a key the host knows; entry: undoes it all) */
type Imported = { made: string[]; same: number; confirmed: number; refused: { at: number; why: string }[]; masked?: number; entry?: string };

/** A brief's fingerprint: its description and text, hashed. An approved brief whose text no longer matches isn't given. */
export const fingerprint = (n: { description: string; body: string }) => createHash("sha256").update(fingerprintOf(n)).digest("hex");
/** Whether a note's words look like a credential. */
export const hasSecret = (n: Partial<Note>, known: readonly string[] = []) => hasCredential(JSON.stringify([n.description ?? "", n.body ?? "", n.name ?? "", n.triggers ?? [], n.checks ?? [], n.pr ?? null]), known) || hasCredential(`${n.description ?? ""}\n${n.body ?? ""}`, known);
const SECRET = "it contains what looks like a credential (a key or token); notes never hold secrets";
const NAMED = "its name, its PR or a check has a key Sagebrush knows in it; notes never hold secrets";
/** What a note is called and points at: never masked, so one with a known key in it isn't written. */
const names = (n: Partial<Note>) => [n.name, n.pr, n.checks];
/** A note, or what's given for one, with every known key in its free text replaced by [key]; the very same if there's none. */
function masked<T extends { description?: unknown; body?: unknown; triggers?: unknown }>(n: T, known: readonly string[]): T {
  const m = (x: unknown) => (typeof x === "string" ? scrubCredentials(x, known) : x), out = { ...n };
  let hit = false;
  for (const f of ["description", "body"] as const) { const s = m(n[f]); if (s !== n[f]) { out[f] = s as T[typeof f]; hit = true; } }
  if (Array.isArray(n.triggers)) { const l = n.triggers.map(m); if (l.some((s, i) => s !== (n.triggers as unknown[])[i])) { out.triggers = l; hit = true; } }
  // (what the person's other browser says of it, too)
  const l = (n as { beside?: unknown }).beside;
  if (Array.isArray(l)) { const as = l.map((x) => masked(x, known)); if (as.some((x, i) => x !== l[i])) { (out as { beside?: unknown }).beside = as; hit = true; } }
  return hit ? out : n;
}
/** A kept note, masked. The person's approval of its text stays: the key taken out is the only difference. */
function maskedNote(n: Note, known: readonly string[]): Note {
  const m = masked(n, known);
  return m !== n && n.approved?.fingerprint === fingerprint(n) ? { ...m, approved: { ...n.approved, fingerprint: fingerprint(m) } } : m;
}
const scrubAll = (x: unknown, known: readonly string[]): unknown => typeof x === "string" ? scrubCredentials(x, known) : Array.isArray(x) ? x.map((y) => scrubAll(y, known)) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, scrubAll(y, known)])) : x;
/** A kept note as it's shown: a known key masked in what it's called and points at too, in the small letters of a name as
 *  well (`low`). Only shown so: it's looked up, checked and written by the names it has. */
function shownNote(n: Note, known: readonly string[], low: readonly string[]): Note {
  const m = maskedNote(n, known), as: Record<string, unknown> = {};
  for (const f of ["scope", "name", "to", "from", "pr", "checks"] as const) if (m[f] !== undefined) { const x = scrubAll(m[f], low); if (JSON.stringify(x) !== JSON.stringify(m[f])) as[f] = x; }
  return Object.keys(as).length ? { ...m, ...as } : m;
}
/** An entry of the change log, masked. In a note it holds, a name with a key in it is masked too: an entry with one in a
 *  note as it was before isn't undone, so that name is never a note's. */
function maskedEntry(e: LogEntry, known: readonly string[]): LogEntry {
  const summary = scrubCredentials(e.summary, known);
  let hit: LogEntry["masked"] = summary === e.summary ? e.masked : e.masked ?? "text";
  const one = (n: Note | null, before = false) => {
    if (!n) return n;
    const m = maskedNote(n, known), bad = inName(names(n), known);
    if (bad && before) hit = "name"; else if (bad || m !== n) hit ??= "text";
    return bad ? scrubAll(m, known) as Note : m;
  };
  const changes = e.changes.map((c) => ({ id: c.id, before: one(c.before, true), after: one(c.after) }));
  return hit ? { ...e, summary, changes, masked: hit } : e;
}

const enc = (n: Note) => { const { body, untrusted: _u, ...head } = n; return `---\n${JSON.stringify(head, null, 1)}\n---\n${body}\n`; };
/** What a note's MAC covers: its fields in a fixed order (not its MAC, not the in-memory mark). */
const macText = (n: Note) => { const { mac: _m, untrusted: _u, ...rest } = n; return JSON.stringify(sortedDeep(rest)); };
const sortedDeep = (x: unknown): unknown => Array.isArray(x) ? x.map(sortedDeep) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, sortedDeep((x as any)[k])])) : x;
/** A note file's text as a note, or null if it isn't one (a shape the host can't trust is never loaded). */
export function dec(text: string): Note | null {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!m) return null;
  let h: any;
  try { h = JSON.parse(m[1]); } catch { return null; }
  if (!h || typeof h !== "object" || Array.isArray(h)) return null;
  const n = { ...h, body: m[2].replace(/\n$/, "") } as Note;
  const okStr = (s: unknown, max: number) => typeof s === "string" && s.length <= max;
  if (typeof n.id !== "string" || !ID_RE.test(n.id) || !KINDS.includes(n.kind) || typeof n.scope !== "string" || !SCOPE_RE.test(n.scope)) return null;
  if (!okStr(n.description, DESC_MAX) || !okStr(n.body, NOTE_MAX) || !Number.isSafeInteger(n.version) || n.version < 1) return null;
  if (!Number.isFinite(n.created) || !Number.isFinite(n.updated) || !n.author || (n.author.by !== "person" && n.author.by !== "agent")) return null;
  if (!["confirmed", "agent", "relayed"].includes(n.provenance)) return null;
  if (n.checks !== undefined && !validateChecks(n.checks).ok) return null;
  if (typeof n.author.host !== "string" || (n.source !== undefined && (!n.source || typeof n.source.conversation !== "string"))) return null;
  if (n.triggers !== undefined && (!Array.isArray(n.triggers) || n.triggers.length > TRIGGERS_MAX || !n.triggers.every((t) => typeof t === "string" && t.length <= 60))) return null;
  if (n.pr !== undefined && !validateCheck({ kind: "gh-pr", repo: n.pr?.repo, number: n.pr?.number }).ok) return null;
  if (n.name !== undefined && (typeof n.name !== "string" || !BRIEF_NAME.test(n.name))) return null;
  if (n.approved !== undefined && (!n.approved || typeof n.approved.fingerprint !== "string" || !Number.isFinite(n.approved.at))) return null;
  if (n.edits !== undefined && (!Array.isArray(n.edits) || !n.edits.every((e) => e && Number.isFinite(e.at) && Array.isArray(e.fields)))) return null;
  for (const k of ["replaces", "superseded_by"] as const) if (n[k] !== undefined && (typeof n[k] !== "string" || !ID_RE.test(n[k]!))) return null;
  for (const k of ["pinned", "archived", "private", "claims", "imported", "signed"] as const) if (n[k] !== undefined && typeof n[k] !== "boolean") return null;
  if (n.upload !== undefined && (typeof n.upload !== "string" || !/^[0-9a-z]{1,40}$/.test(n.upload))) return null;
  if (n.beside !== undefined && (!Array.isArray(n.beside) || !n.beside.every((b) => b && okStr(b.description, DESC_MAX) && okStr(b.body, NOTE_MAX) && (b.triggers === undefined || (Array.isArray(b.triggers) && b.triggers.every((t) => okStr(t, 60)))) && Number.isFinite(b.at) && (b.archived === undefined || b.archived === true)))) return null;
  if (n.mac !== undefined && (typeof n.mac !== "string" || !/^[0-9a-f]{64}$/.test(n.mac))) return null;
  if (n.for !== undefined && (typeof n.for !== "string" || !/^[a-z2-7]{16}$/.test(n.for))) return null;
  if (n.to !== undefined && (typeof n.to !== "string" || !HANDLE_RE.test(n.to))) return null;
  if (n.from !== undefined && (typeof n.from !== "string" || !HANDLE_RE.test(n.from))) return null;
  delete (n as any).untrusted;
  return n;
}

/** A note's task link and checks, as given, validated. */
function extras(input: { pr?: unknown; checks?: unknown }, kind: Kind): R<{ pr?: Note["pr"]; checks?: Check[] }> {
  let pr: Note["pr"];
  if (input.pr !== undefined && input.pr !== null) {
    if (kind !== "task") return { ok: false, why: "pr is for a task note (kind task)" };
    const p = input.pr as any;
    const v = validateCheck({ kind: "gh-pr", repo: p?.repo, number: p?.number });
    if (!v.ok) return { ok: false, why: `pr: ${v.why}` };
    pr = { repo: (v.value as any).repo, number: (v.value as any).number };
  }
  let checks: Check[] | undefined;
  if (input.checks !== undefined && input.checks !== null) {
    const v = validateChecks(input.checks);
    if (!v.ok) return { ok: false, why: `checks: ${v.why}` };
    if (v.value.length) checks = v.value;
  }
  return { ok: true, ...(pr ? { pr } : {}), ...(checks ? { checks } : {}) };
}

const UNDONE_FORMAT: StateFormat<string[]> = {
  name: "memory undone keys", version: 1, initial: () => [],
  check: (d) => { if (!Array.isArray(d) || !d.every((k) => typeof k === "string" && k.length <= 200)) throw new Error("not a list of keys"); return d as string[]; },
};
const LOG_FORMAT: StateFormat<LogEntry[]> = {
  name: "memory change log", version: 1, initial: () => [],
  check: (d) => { if (!Array.isArray(d)) throw new Error("not a list"); return d as LogEntry[]; },
};

/** Whether a new note by `who` supersedes `old` at once: the person's does; an agent's only when `old` is its own
 *  conversation's and nobody vouched for it (not confirmed, pinned or an approved brief) nor changed its words. */
export function supersedesAtOnce(old: Note, who: Who): boolean {
  if (who.by === "person") return true;
  return !old.untrusted && old.author.by === "agent" && old.source?.conversation === who.conversation && old.provenance !== "confirmed" && !old.pinned && !(old.kind === "brief" && old.approved) && !old.edits?.length;
}
/** What a note, once the person confirms it, takes the place of: the note it replaces, or, where that one was over as the
 *  next was written and never held, what that one was to replace, and so on. Each step stays with one conversation's
 *  notes of one scope; the first that holds is the one, and none is passed over that the person confirmed, pinned,
 *  changed or wrote. `far`: it isn't the one the note itself names. */
export function placeOf(n: Note, get: (id: string) => Note | undefined): { old: Note; far: boolean } | null {
  const seen = new Set([n.id]);
  for (let x = n; x.replaces; ) {
    const old = get(x.replaces);
    if (!old || seen.has(old.id)) return null;
    if (!old.superseded_by) return { old, far: x !== n };
    if (old.superseded_by !== x.id || old.scope !== n.scope || !n.source?.conversation || !supersedesAtOnce(old, { by: "agent", conversation: n.source.conversation })) return null;
    seen.add(old.id); x = old;
  }
  return null;
}
/** …and doesn't: one that isn't the one it names, and was put away, is of another scope or changed since it was written. */
const leftBeside = (n: Note, p: { old: Note; far: boolean }) => p.far && (!!p.old.archived || p.old.updated > n.created || p.old.scope !== n.scope);
/** A note, once that newer one stands in for it. */
const supersededBy = (old: Note, id: string, at: number): Note => ({ ...old, superseded_by: id, updated: at, version: old.version + 1 });

export type MemoryOptions = {
  dir: string;
  host: string;
  checker?: Checker;
  /** a file check's path, as an agent names it (files/agent-path.ts) */
  showPath?: (path: string) => string;
  /** the key of the notes' MACs (the host's derived key); without one, every note counts as the host's (tests) */
  macKey?: Uint8Array;
  log?: (s: string) => void;
  /** the host's own secrets (its relay token, its open models' keys, its agents' tool tokens): a note carrying one is
   *  refused; one shorter than 16 characters is masked in its text */
  known?: () => readonly string[];
  /** whether a note for every host is on the others too, or can be (global/memory.ts): not one that's too large for that */
  shared?: (id: string) => boolean;
  /** where a note for every host stands among them (global/store.ts, place) */
  place?: Places;
  /** a scope as it's told: a project by its name (global/projects.ts) */
  called?: (scope: string) => string;
  /** the conversations with a handle that a scope reaches (a handoff's `to`; messages.ts) */
  agentsNamed?: (handle: string, scope: string) => readonly string[];
  /** whose a handle was before handles could change */
  whoseWas?: (handle: string) => string | undefined;
  /** the conversation an agent means by a handle, if it may hand off to it (it has a handle and they share a tag) */
  handOffTo?: (conversation: string, to: string, scope: string) => string | undefined;
  /** a conversation's tags: a handoff in a group both must be in */
  tagsOf?: (conversation: string) => readonly string[];
  now?: () => number;
};
export type Memory = ReturnType<typeof openMemory>;

export function openMemory(o: MemoryOptions) {
  const log = o.log ?? (() => {});
  const now = o.now ?? Date.now;
  const known = () => o.known?.() ?? [];
  const notesDir = join(o.dir, "notes"), logPath = join(o.dir, "changes.json");
  const macOf = (n: Note) => createHmac("sha256", Buffer.from(o.macKey!)).update(macText(n)).digest("hex");
  const macOk = (n: Note) => { if (!o.macKey) return true; if (!n.mac) return false; const a = Buffer.from(macOf(n), "hex"), b = Buffer.from(n.mac, "hex"); return a.length === b.length && timingSafeEqual(a, b); };
  openFolder(notesDir, log);
  const notes = new Map<string, Note>();
  /** whether a note is this host's alone, so what replaces it is said here: else the records say it */
  const here = (n: Note) => !forEvery(n) || o.shared?.(n.id) === false;
  for (const f of filesIn(notesDir)) {
    if (!f.endsWith(".md")) continue;
    const id = f.slice(0, -3);
    let n: Note | null = null;
    try { n = dec(readFileSync(join(notesDir, f), "utf8")); } catch {}
    if (!n || n.id !== id) { log(`[memory] ${f} isn't a note Sagebrush can read: left as it is`); continue; }
    if (!macOk(n)) { n.untrusted = true; log(`[memory] ${f} wasn't written by Sagebrush (its MAC doesn't match): shown as such, never as the person's word`); }
    notes.set(id, n);
  }
  // (a new version written whose old one wasn't marked (a crash between the two writes): marked now; one the host
  //  didn't write waits for the person's confirm. Of those for every host the records say it: global/memory.ts)
  for (const n of [...notes.values()]) {
    const old = n.replaces ? notes.get(n.replaces) : undefined;
    const by: Who = n.author.by === "person" ? { by: "person" } : { by: "agent", conversation: n.source?.conversation ?? "" };
    if (old && !forEvery(old) && !n.untrusted && !old.superseded_by && supersedesAtOnce(old, by)) {
      try { save(supersededBy(old, n.id, now())); } catch (e) { log(`[memory] ${old.id} couldn't be marked superseded: ${(e as Error).message}`); }
    }
  }
  let history: LogEntry[] = [];
  // (what the person undid of the gardener's, kept apart from the log so it outlives the log's rotation)
  const undonePath = join(o.dir, "undone.json");
  let undoneKeys = new Set<string>();
  // (a file this host can't read (a newer version, damage) is left as it is, never written over)
  let undoneWritable = true;
  try { undoneKeys = new Set(readState(undonePath, UNDONE_FORMAT)); } catch (e) { undoneWritable = false; log(`[memory] the undone list can't be read (${(e as Error).message}): left as it is`); }
  try { history = readState(logPath, LOG_FORMAT); } catch (e) { log(`[memory] the change log can't be read (${(e as Error).message}): edits work, earlier ones can't be undone`); }
  /** (one that answers with words has something to say to who changed the note) */
  const listeners: ((n: Note) => unknown)[] = [];
  const writesBy = new Map<string, number[]>();

  /** The keys the host knows, looked up once for each thing that's asked (`fresh`, at the end), and the notes as they're
   *  shown (shownNote), each made once and again only when a key learned since is in it. */
  let keys: readonly string[] = [], low: readonly string[] = [], views = new WeakMap<Note, Note>();
  const small = (l: readonly string[]) => [...new Set([...l, ...l.map((k) => k.toLowerCase())])];
  function learn() {
    const all = [...new Set(known().filter((k) => k.length >= 8))], had = new Set(keys), more = all.filter((k) => !had.has(k));
    const gone = all.length - more.length < had.size;
    if (!more.length && !gone) return;
    keys = all; low = small(all);
    if (gone) views = new WeakMap();
    else { const l = small(more); for (const n of notes.values()) if (views.has(n) && inName(n, l)) views.delete(n); }
  }
  const shown = (n: Note): Note => { let m = views.get(n); if (!m) views.set(n, (m = shownNote(n, keys, low))); return m; };
  const shownEntry = (e: LogEntry): LogEntry => { const m = maskedEntry(e, keys), as = (n: Note | null) => n && shownNote(n, keys, low); return { ...m, changes: m.changes.map((c) => ({ id: c.id, before: as(c.before), after: as(c.after) })) }; };

  /** Write a note's file (with the host's MAC), then keep it: memory changes only once the file is written. A known key in
   *  its text is masked here, whoever changes it and whenever it was kept; says whether there was one. A note that
   *  wasn't the host's stays so through every change of it, but those in which the person takes its words for their own:
   *  an edit, a confirm, an approval, which take the mark off it (`vouched`). */
  function save(asked: Note): boolean {
    const n = maskedNote(asked, known());
    const { untrusted: _u, mac: _m, ...clean } = n;
    const keep = !!n.untrusted;
    const out: Note = o.macKey && !keep ? { ...clean, mac: macOf(clean) } : clean;
    writeFileAtomic(join(notesDir, `${n.id}.md`), enc(out));
    notes.set(n.id, keep ? { ...out, untrusted: true } : out);
    return n !== asked;
  }
  /** (An approval in a file the host didn't write isn't the person's: it goes, and only their approving gives one. Nor
   *  is what it says it replaces, but when they confirm it, which is what they're asked, or did before: the host's own
   *  note says so.) */
  const recorded = (n: Note) => { const old = n.replaces ? notes.get(n.replaces) : undefined; return !!old && !old.untrusted && old.superseded_by === n.id; };
  const vouched = (n: Note, confirmed = false): Note => { if (!n.untrusted) return n; const { untrusted: _u, approved: _a, replaces, ...own } = n; return replaces && (confirmed || recorded(n)) ? { ...own, replaces } : own; };
  /** Tell the listeners of a note, as it was saved. */
  const tell = (n: Note): string[] => { const saved = notes.get(n.id) ?? n; return listeners.flatMap((f) => { try { const x = f(saved); return typeof x === "string" ? [x] : []; } catch (e) { log(`[memory] a listener failed: ${(e as Error).message}`); return []; } }); };
  const newId = () => {
    for (;;) { const id = `${now().toString(36)}-${randomBytes(4).toString("hex")}`; if (!notes.has(id)) return id; }
  };

  /** The log's newest entries within LOG_MAX entries and about LOG_BYTES (older ones can't be undone). */
  function trimLog(l: LogEntry[]) {
    let out = l.slice(-LOG_MAX), bytes = 0, keep = 0;
    for (let i = out.length - 1; i >= 0; i--) { bytes += JSON.stringify(out[i]).length; if (bytes > LOG_BYTES && keep) break; keep++; }
    return out.slice(out.length - keep);
  }
  /** Write the change log, every entry of it masked, then keep it. */
  function writeLog(l: LogEntry[]) {
    const kn = known(), next = trimLog(l.map((e) => maskedEntry(e, kn)));
    writeState(logPath, LOG_FORMAT, next);
    history = next;
  }
  /** (a note in the log without its text, where there are many) */
  const bare = (n: Note): Note => ({ ...n, body: "" });
  /** Rewrites the person makes (an edit, an undo), as one entry in the change log. Each note's file is written, then
   *  the entry; if the entry can't be written, the notes are put back as they were. */
  function apply(e: Omit<LogEntry, "id" | "at">): R<{ entry: LogEntry; warn?: string }> {
    if (e.key && (undoneKeys.has(e.key) || history.some((x) => x.key === e.key && x.undone))) return { ok: false, why: "the person undid this once: it isn't done again" };
    const kn = known();
    for (const c of e.changes) if (c.after && (hasSecret(c.after, kn) || inName(names(c.after), kn))) return { ok: false, why: `it would keep what looks like a credential in ${c.id}; notes never hold secrets` };
    // (a rewrite made from a note that has changed since (another edit came first) would overwrite that change)
    for (const c of e.changes) if (c.before && notes.get(c.id)?.version !== c.before.version) return { ok: false, why: `${c.id} changed meanwhile; nothing was rewritten` };
    const done: { id: string; before: Note | null }[] = [];
    try {
      for (const c of e.changes) { if (c.after) { save(c.after); done.push({ id: c.id, before: c.before }); } }
      const entry: LogEntry = { id: `c-${randomBytes(6).toString("hex")}`, at: now(), ...e };
      writeLog([...history, entry]);
      const made = history.at(-1)!, said = e.changes.flatMap((c) => (c.after ? tell(c.after) : []));
      return { ok: true, entry: made, ...(said.length ? { warn: said.join("; ") } : {}) };
    } catch (err) {
      for (const d of done.reverse()) { if (d.before) { try { save(d.before); } catch {} } }
      return { ok: false, why: `it couldn't be saved: ${(err as Error).message}` };
    }
  }

  /** A new note, or why not. The host stamps it. */
  function write(given: Record<string, unknown>, who: Who): R<{ note: Note; warn?: string }> {
    // (masked before anything is cut to its length, so no part of a key is left)
    const kn = known(), input = masked(given, kn);
    if (hasSecret(given, kn)) return { ok: false, why: SECRET };
    const w = wordsOf(input);
    if (!w.ok) return w;
    const { kind, description, body, triggers, name } = w;
    // (a new version's scope, as its note's is shown: the one it has)
    const prior = typeof input.replaces === "string" ? notes.get(input.replaces) : undefined;
    const scope = input.scope === undefined ? "host" : prior && input.scope === shown(prior).scope ? prior.scope : input.scope;
    if (typeof scope !== "string" || !SCOPE_RE.test(scope)) return { ok: false, why: "scope is global, host or group:<tag>" };
    const ex = extras(input, kind);
    if (!ex.ok) return ex;
    if (hasSecret({ description, body, name, triggers, checks: ex.checks, pr: ex.pr }, kn)) return { ok: false, why: SECRET };
    if (inName([name && input.name, name, ex.pr, ex.checks], kn)) return { ok: false, why: NAMED };
    if (input.private === true && scope === "global") return { ok: false, why: PRIVATE_GLOBAL };
    if (input.private !== undefined && typeof input.private !== "boolean") return { ok: false, why: "private is true or false" };
    let replaces = typeof input.replaces === "string" ? input.replaces : undefined;
    if (kind === "brief") {
      replaces ??= inTurn([...notes.values()].filter((x) => x.kind === "brief" && x.name === name && x.scope === scope && !x.superseded_by && !x.archived), o.place).at(-1)?.id;
    }
    let to: string | undefined, whose: string | undefined;
    if (kind === "handoff") {
      to = typeof input.to === "string" ? input.to.trim().replace(/^@/, "").toLowerCase() : "";
      if (!HANDLE_RE.test(to)) return { ok: false, why: "a handoff needs to: the name of the agent it's for" };
      const there = o.agentsNamed?.(to, "host"), here = scope.startsWith("group:") ? o.agentsNamed?.(to, scope) : there;
      if (there && !there.length) return { ok: false, why: `no agent @${to} here (list_agents shows them)` };
      // (in a group: its recipient must be in it, and an agent writing it too, or one of them could never read it)
      if (scope.startsWith("group:")) {
        const g = scope.slice(6), called = o.called?.(g) ?? g, G = called === g ? `group ${g}` : called;
        if (here && !here.length) return { ok: false, why: `@${to} isn't in ${G} (its tags), so it could never read a handoff there; use scope host, or a group it's in` };
        if (who.by === "agent" && o.tagsOf && !o.tagsOf(who.conversation).includes(g)) return { ok: false, why: `you aren't in ${G} (your tags), so you could never read that handoff; use scope host, or a group you're in` };
      }
      if (who.by === "person" && here && here.length > 1) return { ok: false, why: `there are ${here.length} agents called @${to} here: write it in the group of the one you mean` };
      // (kept for the conversation: another agent may have that name later, or in another group)
      whose = who.by === "person" ? here?.[0] : who.handle ? o.handOffTo?.(who.conversation, to, scope) : undefined;
      if (who.by === "agent" && whose === undefined) return { ok: false, why: who.handle && (here?.length ?? 0) > 1 ? `two agents you share a project or tag with are called @${to}, so it isn't known which you mean: the person can give one another name` : who.handle ? `you and @${to} share no project or tag, so you can't hand off to it` : "you have no name yet, so you can't hand off: try again" };
    } else if (input.to !== undefined) return { ok: false, why: "to is for a handoff (kind handoff)" };
    if (replaces !== undefined && (!ID_RE.test(replaces) || !notes.has(replaces))) return { ok: false, why: `no note ${String(replaces).slice(0, 40)} to replace` };
    const old = replaces ? notes.get(replaces)! : undefined;
    if (old && (old.kind !== kind || old.scope !== scope)) return { ok: false, why: `a new version keeps its note's kind and scope (${old.kind}, ${o.called?.(old.scope) ?? old.scope})` };
    const priv = input.private === true || !!old?.private;
    // (what other hosts wrote for every host never uses up this host's own room)
    const held = heldIn(scope);
    if (held >= NOTES_MAX + (who.by === "person" ? 1000 : 0)) return { ok: false, why: `memory holds ${held} notes, its limit; archive or replace some first` };
    const dup = [...notes.values()].find((x) => x.kind === kind && x.scope === scope && !x.archived && !x.superseded_by && (input === given ? x : masked(x, kn)).description.toLowerCase() === description.toLowerCase() && x.to === to && x.for === (whose || undefined) && x.id !== replaces);
    if (dup) return { ok: false, why: `that's already kept as ${dup.id}; to change it, write it again with replaces: "${dup.id}"` };
    // (an agent's writes an hour: past the backstop, refused and the person told; past the soft limit, a warning)
    const warns: string[] = input === given ? [] : [MASKED];
    if (who.by === "agent") {
      const k = who.conversation, t = now();
      const recent = lately(writesBy.get(k), t), next = nextAt(recent, RATE_HARD, t);
      if (next !== null) return { ok: false, why: `not written: that's ${recent.length} notes from you in the last hour, and past ${RATE_HARD} one goes every ${SLOW_MS / 1000} seconds. The next can go ${when(next, t)}. ${MEANWHILE}` };
      writesBy.set(k, [...recent, t]);
      if (recent.length + 1 > RATE_SOFT) warns.push(`that's ${recent.length + 1} notes from you in the last hour (more than ${RATE_SOFT}); keep notes few and worth reading`);
    }
    if (body.length + description.length > NOTE_SOFT) warns.push(`it's ${(body.length + description.length).toLocaleString("en")} characters; a note over ${NOTE_SOFT.toLocaleString("en")} is hard to use: keep the essentials and put the rest in a file`);
    const inScope = [...notes.values()].filter((x) => x.scope === scope && !x.archived && !x.superseded_by).length;
    if (inScope + 1 > SCOPE_SOFT) warns.push(`${o.called?.(scope) ?? scope} holds ${inScope + 1} current notes (more than ${SCOPE_SOFT}); archive the ones that are done`);
    const t = now();
    const n: Note = {
      id: newId(), kind, scope, description, body, created: t, updated: t, version: 1,
      author: { by: who.by, host: o.host },
      ...(who.by === "agent" ? { source: { conversation: who.conversation } } : {}),
      provenance: who.by === "person" ? "confirmed" : OWN_WORD(kind) ? "relayed" : "agent",
      ...(replaces ? { replaces } : {}),
      ...(name ? { name } : {}),
      ...(to ? { to, ...(whose ? { for: whose } : {}), ...(who.by === "agent" && who.handle ? { from: who.handle } : {}) } : {}),
      ...(triggers.length ? { triggers } : {}),
      ...(ex.pr ? { pr: ex.pr } : {}),
      ...(ex.checks ? { checks: ex.checks } : {}),
      ...(priv ? { private: true } : {}),
      ...(who.by === "person" && input.pinned === true ? { pinned: true } : {}),
    };
    try { save(n); } catch (e) { return { ok: false, why: `it couldn't be saved: ${(e as Error).message}` }; }
    warns.push(...tell(n));
    // (the note it replaces stays, marked superseded: never deleted. A confirmed one is superseded by a relayed one only
    //  once the person confirms it. Of those for every host the records say it (global/memory.ts), and have by now)
    if (old && !notes.get(old.id)!.superseded_by) {
      if (here(old) && supersedesAtOnce(old, who)) {
        try { const o2 = supersededBy(old, n.id, t); if (save(o2)) warns.push(`in the note it replaces, ${MASKED}`); tell(o2); }
        catch (e) { warns.push(`the note it replaces couldn't be marked yet (${(e as Error).message}); it will be at Sagebrush's next start`); }
      } else if (forEvery(old) && here(old)) warns.push(`${old.id} is on this computer only, so the person can't confirm there that this replaces it: ask them to hide it in the Memory window`);
      else warns.push(`it replaces ${old.id} only once the person confirms it${supersedesAtOnce(old, who) ? "" : ` (that note is ${old.author.by === "person" ? "the person's" : old.provenance === "confirmed" || old.pinned || old.approved ? "one the person vouched for" : old.edits?.length ? "one the person edited" : "another conversation's"})`}`);
    }
    if (kind === "lesson" && !triggers.length) warns.push("it has no triggers, so it's found by search but not shown at the moment it matters; give triggers (a command, or edit:<part of a path>) with replaces to add them");
    if (kind === "task" && !n.pr) warns.push("a task note with no pr isn't tied to its work; give pr: {repo, number} with replaces");
    return { ok: true, note: notes.get(n.id)!, ...(warns.length ? { warn: warns.join("; ") } : {}) };
  }

  /** The person's edit of a note in place: recorded on the note and in the change log, so it's undone exactly. */
  function edit(id: string, given: Record<string, unknown>): R<{ note: Note; entry: LogEntry; warn?: string }> {
    const n = notes.get(id);
    if (!n) return { ok: false, why: `no note ${String(id).slice(0, 40)}` };
    const kn = known();
    if (hasSecret(given, kn)) return { ok: false, why: SECRET };
    // (what's asked, and what the note held already, each masked; but a text of it with a key of 16 characters or more is
    //  left as it is, so it's refused below unless this edit replaces it)
    const patch = masked(given, kn), was = { ...maskedNote(n, kn) };
    if (hasSecret({ description: n.description }, kn)) was.description = n.description;
    if (hasSecret({ body: n.body }, kn)) was.body = n.body;
    if (hasSecret({ triggers: n.triggers }, kn)) was.triggers = n.triggers;
    let hit = patch !== given;
    const next: Note = { ...was };
    const fields: string[] = [];
    if (patch.description !== undefined) {
      if (typeof patch.description !== "string") return { ok: false, why: "description is text" };
      const d = cutLine(patch.description, DESC_MAX);
      if (!d) return { ok: false, why: "a one-line description is required" };
      if (d !== n.description) { next.description = d; fields.push("description"); }
    }
    if (patch.body !== undefined) {
      if (typeof patch.body !== "string") return { ok: false, why: "body is text" };
      const b = patch.body.trim();
      if (b !== n.body) { next.body = b; fields.push("body"); }
    }
    if (patch.triggers !== undefined) {
      if (n.kind !== "lesson") return { ok: false, why: "triggers are for lessons" };
      if (!Array.isArray(patch.triggers)) return { ok: false, why: "triggers is a list" };
      const t = triggersOf(patch.triggers);
      if (JSON.stringify(t) !== JSON.stringify(n.triggers ?? [])) { if (t.length) next.triggers = t; else delete next.triggers; fields.push("triggers"); }
    }
    if (patch.checks !== undefined || patch.pr !== undefined) {
      const ex = extras({ checks: patch.checks === undefined ? n.checks : patch.checks, pr: patch.pr === undefined ? n.pr : patch.pr }, n.kind);
      if (!ex.ok) return ex;
      if (JSON.stringify(ex.checks ?? null) !== JSON.stringify(n.checks ?? null)) { if (ex.checks) next.checks = ex.checks; else delete next.checks; fields.push("checks"); }
      if (JSON.stringify(ex.pr ?? null) !== JSON.stringify(n.pr ?? null)) { if (ex.pr) next.pr = ex.pr; else delete next.pr; fields.push("pr"); }
    }
    if (patch.private !== undefined) {
      if (typeof patch.private !== "boolean") return { ok: false, why: "private is true or false" };
      if (patch.private !== !!n.private) {
        if (patch.private && n.scope === "global") return { ok: false, why: PRIVATE_GLOBAL };
        if (patch.private) next.private = true; else delete next.private;
        fields.push("private");
      }
    }
    for (const f of ["description", "body", "triggers"] as const) if (was[f] !== n[f] && next[f] === was[f]) { hit = true; if (!fields.includes(f)) fields.push(f); }
    if (!fields.length) return { ok: false, why: "nothing changed" };
    if (next.body.length + next.description.length > NOTE_MAX) return { ok: false, why: `a note is at most ${NOTE_MAX.toLocaleString("en")} characters` };
    if (hasSecret(next, kn)) return { ok: false, why: SECRET };
    if (inName(names(next), kn)) return { ok: false, why: NAMED };
    const t = now();
    next.updated = t; next.version = n.version + 1;
    next.edits = [...(n.edits ?? []), { at: t, fields }].slice(-EDITS_MAX);
    const r = apply({ action: "edit", summary: `edited ${n.kind} ${n.id} (${fields.join(", ")}): ${next.description.slice(0, 80)}`, changes: [{ id, before: n, after: vouched(next) }] });
    if (!r.ok) return r;
    const warns: string[] = [...(hit ? [MASKED] : []), ...(r.warn ? [r.warn] : [])];
    if (n.untrusted && n.replaces && !recorded(n)) warns.push(`its file said it replaces ${n.replaces}, which you hadn't confirmed: it no longer does`);
    if (n.untrusted && n.approved) warns.push("the approval in its file wasn't given here: agents don't get it until you approve it");
    else if (n.kind === "brief" && n.approved && fingerprint(next) !== fingerprint(was)) warns.push("its text changed, so its approval no longer matches: agents don't get it until you approve it again");
    return { ok: true, note: notes.get(id)!, entry: r.entry, ...(warns.length ? { warn: warns.join("; ") } : {}) };
  }

  /** Undo one entry of the change log: each note back as it was (its version moves on). Refused if a note changed since. */
  function undo(entryId: string): R<{ entry: LogEntry; warn?: string }> {
    const e = history.find((x) => x.id === entryId);
    if (!e) return { ok: false, why: `no entry ${String(entryId).slice(0, 40)} in the log` };
    if (e.undone) return { ok: false, why: "it was already undone" };
    if (e.undoes) return { ok: false, why: "an undo isn't undone; do the edit again instead" };
    if (e.action === "import") return { ok: false, why: "an upload is undone in parts" };
    if (e.masked === "name") return { ok: false, why: "a name, a PR or a check in it had a key Sagebrush knows, so it wasn't kept: change the note by hand instead" };
    for (const c of e.changes) {
      const cur = notes.get(c.id);
      if (c.after && (!cur || cur.version !== c.after.version)) return { ok: false, why: `${c.id} changed since (version ${cur?.version ?? "none"}, not ${c.after.version}); undoing would overwrite that` };
    }
    const changes = e.changes.filter((c) => c.before).map((c) => {
      const cur = notes.get(c.id) ?? null;
      return { id: c.id, before: cur, after: { ...c.before!, version: Math.max(cur?.version ?? 0, c.before!.version) + 1, updated: now() } };
    });
    const r = apply({ action: "undo", summary: `undid: ${e.summary}`, changes, undoes: e.id });
    if (!r.ok) return r;
    // (said when it's in what was put back, not when the undo took it out)
    const back = changes.map((c) => notes.get(c.id)).some((n) => n && JSON.stringify([n.description, n.body, n.triggers]).includes("[key]"));
    const warns = [...(back && (e.masked || r.entry.masked) ? [MASKED] : []), ...(r.warn ? [r.warn] : [])], warn = warns.length ? { warn: warns.join("; ") } : {};
    // (the undone mark: kept in the log; if it can't be written, the undo stands and the entry stays undoable-looking,
    //  but its notes no longer match, so a second undo is refused)
    if (e.key) { const next = new Set(undoneKeys); next.add(e.key); if (!undoneWritable) undoneKeys = next; else try { writeState(undonePath, UNDONE_FORMAT, [...next].slice(-50_000)); undoneKeys = next; } catch (err) { log(`[memory] an undone key wasn't written: ${(err as Error).message}`); } }
    try { writeLog(history.map((x) => (x.id === e.id ? { ...x, undone: now() } : x))); } catch (err) { log(`[memory] an undo's mark wasn't written: ${(err as Error).message}`); }
    return { ...r, ...warn };
  }

  /** How many notes there are, as the limit counts them: those put away or replaced don't, until there are very many of
   *  them too. (Notes for every host and this host's own are counted apart.) */
  function heldIn(scope: string): number { let n = 0, old = 0; for (const x of notes.values()) if ((x.scope === "global") === (scope === "global")) { if (x.archived || x.superseded_by) old++; else n++; } return Math.max(n, n + old - 3 * NOTES_MAX); }
  const undoing = new Set<string>();
  /** An upload undone: what it made is put away, but for what was changed since, which is the person's now. A little at a
   *  time, so the host goes on with its other work however many there are. One that stopped midway goes on when it's
   *  undone again. */
  async function undoImport(id: string): Promise<R<{ entry: LogEntry; warn?: string }>> {
    let e = history.find((x) => x.id === id);
    if (!e || e.action !== "import") return { ok: false, why: `no upload ${id.slice(0, 40)} in the log` };
    if (e.undone) return { ok: false, why: "it was already undone" };
    if (undoing.has(id)) return { ok: false, why: "it's being undone now" };
    undoing.add(id);
    const changes: LogEntry["changes"] = [], breath = breather();
    let stopped = "", pages = 0;
    try {
      // (a last part of the upload may come meanwhile: it's read again each time)
      for (let at = 0; at < e.changes.length; at++, await breath(), e = history.find((x) => x.id === id) ?? e) {
        const c = e.changes[at], n = notes.get(c.id);
        if (!n || n.archived) continue;
        // (only the page has the person's word on these)
        if (!here(n)) { pages++; continue; }
        if (n.version !== c.after?.version) continue;
        const after = { ...n, archived: true, version: n.version + 1, updated: now() };
        try { save(after); } catch (err) { stopped = (err as Error).message; break; }
        // (the notes themselves are in their files, and an undo isn't undone: only which they were)
        changes.push({ id: c.id, before: null, after: null });
        tell(after);
      }
      if (!changes.length) return { ok: false, why: stopped ? `it couldn't be saved: ${stopped}` : pages ? EVERY : "every note of it was changed or put away since" };
      const entry: LogEntry = { id: `c-${randomBytes(6).toString("hex")}`, at: now(), action: "undo", summary: `undid: ${e.summary}`, changes, undoes: id };
      try { writeLog([...history.map((x) => (x.id === id && !stopped ? { ...x, undone: now() } : x)), entry]); } catch (err) { log(`[memory] an undo wasn't written to the log: ${(err as Error).message}`); }
      return stopped ? { ok: false, why: `${changes.length} of its notes are put away, the rest couldn't be saved: ${stopped}. Undo it again to go on` } : { ok: true, entry, ...(pages ? { warn: `${pages} of its notes ${pages === 1 ? "is" : "are"} for every computer: hide ${pages === 1 ? "it" : "them"} under Every computer` } : {}) };
    } finally { undoing.delete(id); }
  }
  /** Notes from a file the person chose. What a file says of who confirmed or approved a note is the person's word only
   *  if they say so as they upload it (`confirmed`, which only the verb gives, for a paired device): else each is kept as
   *  nobody's word yet. Either way it's marked as from a file. One that is there already is skipped (and confirmed, if
   *  that is what they said and it waits). All that were made are undone (put away) by one undo; `entry`: they go on with
   *  an upload whose earlier part had that one. A note for every host is uploaded in the page. */
  let importing: Promise<unknown> = Promise.resolve();
  /** signal: whoever asked has gone: no more of them are made, and what was made is one upload in the log, to be undone or
   *  gone on with. */
  function importNotes(list: unknown[], opts: { confirmed?: boolean; entry?: string; signal?: AbortSignal } = {}): Promise<Imported> {
    // (one after another, so two of them never keep the same note twice)
    const r = importing.then(() => importPart(list, opts));
    importing = r.catch(() => {});
    return r;
  }
  async function importPart(list: unknown[], opts: { confirmed?: boolean; entry?: string; signal?: AbortSignal }): Promise<Imported> {
    const breath = breather(opts.signal ? 0 : undefined);
    const made: Note[] = [], refused: { at: number; why: string }[] = [], there = new Map<string, Note[]>();
    const put = (n: Note) => { const k = lineKey(n), l = there.get(k); if (l) l.push(n); else there.set(k, [n]); };
    const kn = known();
    for (const n of notes.values()) if (!n.archived && !n.superseded_by) put(masked(n, kn));
    let same = 0, confirmed = 0, hits = 0;
    let held = heldIn("host");
    const one = (x: unknown, at: number) => {
      const no = (why: string) => { refused.push({ at, why }); };
      if (!x || typeof x !== "object" || Array.isArray(x)) return no("not a note");
      const i = masked(x as Record<string, unknown>, kn), w = wordsOf(i), scope = i.scope ?? "host";
      if (!w.ok) return no(w.why);
      if (typeof scope !== "string" || !SCOPE_RE.test(scope)) return no("scope is global, host or group:<tag>");
      if (w.kind === "handoff") return no("a handoff is between two agents: it isn't imported");
      if (i.private !== undefined && typeof i.private !== "boolean") return no("private is true or false");
      if (scope === "global") return no(i.private === true ? PRIVATE_GLOBAL : EVERY);
      const { kind, description, body, triggers, name } = w, own = opts.confirmed === true && markedIn(i, fingerprint);
      if (hasSecret(x as Partial<Note>, kn) || hasSecret({ description, body, name, triggers }, kn)) return no(SECRET);
      if (inName([name && i.name, name], kn)) return no(NAMED);
      const l = there.get(lineKey({ kind, scope, description, name })) ?? [], alike = l.find((n) => n.description === description && n.body === body), twin = l.find((n) => n.description === description && n.body === body && sameTriggers(n.triggers, triggers));
      // (kept once already, and for more than the file says it may be: said, not passed over)
      if (twin && i.private === true && !twin.private) return no(`it's there already, as ${twin.id}, without the mark "Not for other people": mark it there`);
      if (twin) {
        same++;
        if (!own || !change(twin.id, kind === "brief" ? { approve: true } : { confirm: true }, { by: "person" }).ok) return;
        confirmed++;
        // (one of this file's own, there twice: as the mark on either says, and still undone with the others)
        const m = made.findIndex((n) => n.id === twin.id);
        if (m >= 0) made[m] = notes.get(twin.id)!;
        return;
      }
      if (alike) return no(`there's the same note with other triggers, ${alike.id}`);
      if (l.length) return no(`there's a note with the same line and other words, ${l[0].id}`);
      if (held >= NOTES_MAX) return no(`memory holds ${held} notes, its limit`);
      const t = now();
      const n: Note = { id: newId(), kind, scope, description, body, created: t, updated: t, version: 1, author: { by: "agent", host: o.host }, imported: true, provenance: !OWN_WORD(kind) ? "agent" : own ? "confirmed" : "relayed", ...(name ? { name } : {}), ...(triggers.length ? { triggers } : {}), ...(i.private === true ? { private: true } : {}), ...(own && kind === "brief" ? { approved: { fingerprint: fingerprint({ description, body }), at: t } } : {}) };
      try { save(n); } catch (e) { return no(`it couldn't be saved: ${(e as Error).message}`); }
      made.push(n); put(n); held++; if (own) confirmed++; if (i !== x) hits++;
    };
    for (const [at, x] of list.slice(0, IMPORT_MAX).entries()) { if (opts.signal?.aborted) break; one(x, at); await breath(); }
    for (let at = IMPORT_MAX; at < list.length; at++) refused.push({ at, why: `at most ${IMPORT_MAX} notes at a time` });
    const was = opts.entry === undefined ? undefined : history.find((e) => e.id === opts.entry && e.action === "import" && !e.undone);
    let entry = was?.id;
    // (without the notes' texts, which are in their files: a large import doesn't push every older change out of the log)
    if (made.length) {
      const changes = [...(was?.changes ?? []), ...made.map((n) => ({ id: n.id, before: null, after: bare(n) }))];
      const e: LogEntry = { id: was?.id ?? `c-${randomBytes(6).toString("hex")}`, at: now(), action: "import", summary: `imported ${changes.length} ${changes.length === 1 ? "note" : "notes"} from a file`, changes };
      try { writeLog([...history.filter((x) => x !== was), e]); entry = e.id; } catch (err) { log(`[memory] an import wasn't written to the log, so it can't be undone at once: ${(err as Error).message}`); }
    }
    for (const n of made) { tell(n); await breath(); }
    return { made: made.map((n) => n.id), same, confirmed, refused, ...(hits ? { masked: hits } : {}), ...(entry ? { entry } : {}) };
  }

  /** A global note as the records say it is (global/memory.ts), which decide everything about it: kept as this host's
   *  copy of it. Never one over a note that isn't global: an id from elsewhere touches nothing of this host's own. */
  function adopt(said: Note): boolean {
    // (masked as it's kept, or it would seem changed every time)
    const n = maskedNote(said, known());
    const was = notes.get(n.id);
    if (n.scope !== "global" || (was && was.scope !== "global")) return false;
    const { version: _v, mac: _m, untrusted: _u, ...next } = n;
    if (was) { const { version: _w, mac: _x, untrusted, ...had } = was; if (!untrusted && JSON.stringify(sortedDeep(had)) === JSON.stringify(sortedDeep(next))) return false; }
    save({ ...next, version: (was?.version ?? 0) + 1 });
    tell(notes.get(n.id)!);
    return true;
  }
  /** Its records went from this host, all of them, to make room (global/shares.ts): so does its copy. */
  function drop(id: string): void {
    if (notes.get(id)?.scope !== "global") return;
    rmSync(join(notesDir, `${id}.md`), { force: true });
    notes.delete(id);
  }

  /** A change the person makes (pin, confirm, archive, unarchive, approve a brief), or an agent's archive of a note its
   *  own conversation wrote. */
  function change(id: string, what: { pinned?: boolean; confirm?: boolean; archived?: boolean; approve?: boolean }, who: Who): R<{ note: Note; warn?: string }> {
    const n = notes.get(id);
    if (!n) return { ok: false, why: `no note ${String(id).slice(0, 40)}` };
    if (who.by === "agent") {
      if (what.pinned !== undefined || what.confirm !== undefined || what.approve !== undefined) return { ok: false, why: "only the person pins notes, confirms decisions or approves briefs" };
      const forMe = isFor(n, who, o.whoseWas) && what.archived === true;
      if (n.provenance === "confirmed" && !forMe) return { ok: false, why: "a note the person confirmed is theirs to change" };
      // (a handoff is the recipient's to archive once it's done: never its writer's, so it can't vanish before delivery)
      if (n.scope === "global" && (n.pinned || n.approved)) return { ok: false, why: "a note the person pinned or approved for every computer is theirs to change" };
      if ((n.signed || n.edits?.length) && !forMe) return { ok: false, why: "a note the person changed is theirs to put away" };
      const own = n.kind !== "handoff" && n.author.by === "agent" && n.author.host === o.host && n.source?.conversation === who.conversation;
      if (!own && !forMe) return { ok: false, why: `an agent archives only notes its own conversation wrote; ${n.id} is ${n.author.by === "person" ? "the person's" : "another conversation's"}` };
    }
    const waiting = n.replaces ? notes.get(n.replaces) : undefined;
    const pendingReplace = !!waiting && !waiting.superseded_by;
    if (what.confirm === true && !OWN_WORD(n.kind) && !pendingReplace) return { ok: false, why: "only a decision or profile note, or a new version waiting to replace another, is confirmed" };
    if (what.approve !== undefined && n.kind !== "brief") return { ok: false, why: "only a brief is approved" };
    // (what gives a note more weight, or brings it back, isn't done with a known key in its name; it can still be put away,
    //  and a pin or an approval taken off)
    if ((what.pinned || what.confirm || what.approve || what.archived === false) && inName(names(n), known())) return { ok: false, why: NAMED };
    // (their confirm or approval makes it the host's; pinned, put away or brought back, it's still what it was)
    const own = !!n.untrusted && (what.confirm === true || what.approve === true);
    const next: Note = { ...(own ? vouched(n, what.confirm === true) : n), updated: now(), version: n.version + 1 };
    let changed = own;
    if (what.pinned !== undefined && !!n.pinned !== what.pinned) { if (what.pinned) next.pinned = true; else delete next.pinned; changed = true; }
    if (what.archived !== undefined && !!n.archived !== what.archived) { if (what.archived) next.archived = true; else delete next.archived; changed = true; }
    if (what.confirm === true && OWN_WORD(n.kind) && n.provenance !== "confirmed") { next.provenance = "confirmed"; changed = true; }
    if (what.confirm === true && pendingReplace) changed = true;
    if (what.approve !== undefined) {
      const fp = fingerprint(n);
      if (what.approve && next.approved?.fingerprint !== fp) { next.approved = { fingerprint: fp, at: now() }; changed = true; }
      if (!what.approve && n.approved) { delete next.approved; changed = true; }
    }
    if (!changed) return { ok: false, why: "nothing changed" };
    let hit = false;
    try { hit = save(next); } catch (e) { return { ok: false, why: `it couldn't be saved: ${(e as Error).message}` }; }
    const said = tell(next);
    // (a relayed note, confirmed: now it supersedes the one it replaces, or the one that holds behind that)
    const place = what.confirm ? placeOf(next, (x) => notes.get(x)) : null;
    if (place && leftBeside(next, place)) said.push(`${place.old.id}, which an earlier version was to replace, ${place.old.archived ? "is put away" : place.old.scope !== next.scope ? "is of another scope" : "changed since this one was written"}: it's left as it is`);
    else if (place) {
      const old = place.old;
      try { const o2 = supersededBy(old, next.id, now()); hit = save(o2) || hit; tell(o2); } catch (e) { log(`[memory] ${old.id} couldn't be marked superseded: ${(e as Error).message}`); }
    }
    if (hit) said.unshift(MASKED);
    return { ok: true, note: notes.get(id)!, ...(said.length ? { warn: said.join("; ") } : {}) };
  }

  /** Which note is over once the person confirms this one; null: none. */
  const ending = (id: string): Note | null => { const n = notes.get(id), p = n ? placeOf(n, (x) => notes.get(x)) : null; return n && p && !leftBeside(n, p) ? p.old : null; };

  /** The person takes back a confirm of theirs: what an agent said they said waits for them again. Only in the version it
   *  has by that confirm, looked at and written in one step. One that replaced another by it isn't: the older one is over. */
  function unconfirm(id: string, version: number): R<{ note: Note }> {
    const n = notes.get(id);
    if (!n) return { ok: false, why: `no note ${String(id).slice(0, 40)}` };
    if (n.version !== version) return { ok: false, why: `the note changed since (version ${n.version}, not ${version})` };
    if (!OWN_WORD(n.kind) || n.provenance !== "confirmed" || n.author.by !== "agent" || n.untrusted || n.archived || n.superseded_by) return { ok: false, why: "only what an agent said the person said, and they confirmed, waits again" };
    // (what an agent replaced of its own, before anybody confirmed it, was over as this one was written, and stays so)
    const by: Who = { by: "agent", conversation: n.source?.conversation ?? "" };
    if ([...notes.values()].some((x) => x.superseded_by === id && !supersedesAtOnce(x, by))) return { ok: false, why: "it replaced another note as it was confirmed: write or hide it instead" };
    if (inName(names(n), known())) return { ok: false, why: NAMED };
    const next: Note = { ...n, provenance: "relayed", updated: now(), version: n.version + 1 };
    try { save(next); } catch (e) { return { ok: false, why: `it couldn't be saved: ${(e as Error).message}` }; }
    tell(next);
    return { ok: true, note: notes.get(id)! };
  }

  const reader = openReader({
    all: () => [...notes.values()], now, fingerprint, place: o.place, whoseWas: o.whoseWas, called: o.called,
    checks: { line: (c, results) => scrubCredentials(renderCheck(c, results?.get(checkKey(c)) ?? o.checker?.last(c), "  ", o.showPath), low), refresh: (cs) => o.checker?.refresh(cs) },
    shown,
  });
  /** What's asked of memory, with the keys the host knows now. */
  const fresh = <A extends unknown[], T>(f: (...a: A) => T) => (...a: A): T => { learn(); return f(...a); };
  /** The same, its refusal or warning masked: it can say a group's name. */
  const told = <A extends unknown[], T extends R<object>>(f: (...a: A) => T) => fresh((...a: A): T => {
    const r = f(...a), x = r as { why?: string; warn?: string };
    return { ...r, ...(x.why === undefined ? {} : { why: scrubCredentials(x.why, low) }), ...(x.warn === undefined ? {} : { warn: scrubCredentials(x.warn, low) }) } as T;
  });

  return {
    ...reader, search: fresh(reader.search), standing: fresh(reader.standing), given: fresh(reader.given), forTurn: fresh(reader.forTurn), brief: told(reader.brief), render: fresh(reader.render), line: fresh(reader.line), index: fresh(reader.index),
    write: told(write), edit: told(edit), undo: told(undo), undoImport, isImport: (id: string) => history.some((x) => x.id === id && x.action === "import"), change: told(change), ending, unconfirm: told(unconfirm), importNotes, adopt, drop,
    /** Notes, and entries of the change log, as whoever reads them is shown them. All that's given here otherwise (get,
     *  all, changes, onChange, what a change made) is as it's kept, for the host itself. */
    shown: fresh(shown), shownAll: fresh((l: readonly Note[]) => l.map(shown)), shownEntries: fresh((l: readonly LogEntry[]) => l.map(shownEntry)),
    get: (id: string) => notes.get(id), place: (id: string) => o.place?.(id),
    /** the gardener's rewrites (memory/gardener.ts), through the change log, undone exactly like the person's edits */
    garden: (summary: string, changes: LogEntry["changes"], key: string) => apply({ action: "garden", by: "gardener", summary, changes, key }),
    all: () => [...notes.values()],
    changes: () => history,
    onChange: (f: (n: Note) => unknown) => { listeners.push(f); },
    /** a conversation was removed */
    forget: (conversation: string) => { reader.forget(conversation); writesBy.delete(conversation); },
    /** its agent's context was compacted */
    compacted: reader.forget,
  };
}
