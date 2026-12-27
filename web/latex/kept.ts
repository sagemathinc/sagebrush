// What is typed in a .tex and isn't in its file yet, for the LaTeX editor's saver (autosave.ts DraftStore): kept by the one
// keeper of typed text (agents/page/kept-files.ts: whose it is, how long, by its file and never put into another, an earlier
// text only offered), and beside that in a database of this browser's. The later text wins, whichever has it:
//   - the keeper's record is there at once, but at most 512 KiB, and a browser that ends as a whole loses the last seconds of
//     localStorage;
//   - the database has no such limit and loses nothing written, but what is written as the page goes may not get there.
// A draft has the keeper's id in both, for life; one saved or let go is noted by the keeper as settled, and what the database
// still has of it goes then. Outside the editor's own chunk: the page that opens the editor gives it (boot.ts, boot-place.ts).
// Drafts of version 48 and before (drafts.ts) are found by the document's own id, and put back as they were.
import { claimDraft, draftHere, fileUnkept, follow, isKept, keepFile, keepNow, mayBeLeft, ownLeft, settledSince, settling, signedOutOf, takeLeft, theirs, typedAt, typedOn, whose } from "../agents/page/kept-files";
import type { Kept } from "../agents/page/location-file";
import type { Sent } from "../workspace/location-doc";
import { hostRecords } from "../workspace/hostlink/hosts";
import { TEX_KEPT_DB, UNSAVED_PREFIX } from "../workspace/hostlink/sign-out";
import { mergeLines } from "../workspace/merge-lines";
import { sha256Hex } from "../workspace/sha256-hex";
import { placesIn } from "../workspace/text-place";
import type { Draft, DraftStore } from "./autosave";
import { browserDrafts, LS_PREFIX } from "./drafts";

/** What the editor's page has of it. */
export type KeptDrafts = DraftStore & {
  /** Why the text put back isn't the last one typed, for the bar that asks about it; "": the file was changed elsewhere */
  readonly said: string;
  /** The editor's text and the file's, both made from `base`, as one with all that either changed, and where the selection is
   *  in it, as a file beside a chat has it (location-doc.ts); null: the same or touching lines, or typed and taken back meanwhile, asked; undefined: not now, an
   *  input method is composing */
  join(base: string, mine: string, theirs: string, sel: [number, number]): { text: string; sel: [number, number] } | null | undefined;
};
type File = {
  /** the place's id, as the keeper has it: "browser", or "machine:…" */
  place: string; label?: string;
  /** as it is now; "": asked for with `where` */
  path: string;
  /** this browser's file's id; none: a place whose files have none */
  fid?: string;
  /** where file `fid` of this browser is now */
  where?(fid: string): Promise<string | null>;
};
type Row = { file: string; id: string; at: number; place: string; of?: string; seen?: any; text: string; /** the drafts it was typed on from, each up to when */ was?: { id: string; at: number }[]; base: string | null; sent?: Sent | null; old?: 0 | 1 | 2 | true; /** put back, and undone by the person: only asked about */ down?: 1 };

// (an input method is composing: the text and its selection stay as they are)
let composing = false;
addEventListener("compositionstart", () => { composing = true; }, true);
addEventListener("compositionend", () => { composing = false; }, true);

/** how long a write of a page gone since may still land */
const LATE_MS = 60_000;
const DAYS = 30, LEFT = "left", SMALL = 64 * 1024;
const lf = (t: string) => t.replace(/\r\n/g, "\n"), textOf = (b: Uint8Array) => lf(new TextDecoder("utf-8", { ignoreBOM: true }).decode(b));
const paired = (place: string) => !place.startsWith("machine:") || hostRecords().some((r) => `machine:${r.id}` === place);
const kept = (place: string) => place === "browser" || place.startsWith("machine:");

// ---- the database: a sign-out deletes the one with a host's or an account's texts; nobody's own are in another
const OWN_DB = TEX_KEPT_DB + "-own", dbs = new Map<string, Promise<IDBDatabase>>();
const open = (name: string) => {
  let p = dbs.get(name);
  if (!p) {
    dbs.set(name, (p = new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open(name, 1), again = () => { if (dbs.get(name) === p) dbs.delete(name); };
      r.onupgradeneeded = () => { r.result.createObjectStore("drafts", { keyPath: ["file", "id"] }); };
      r.onsuccess = () => { r.result.onversionchange = () => { again(); r.result.close(); }; r.result.onclose = again; ok(r.result); };
      r.onerror = r.onblocked = () => { again(); no(r.error ?? new Error("the browser's database is blocked")); };
    })));
    p.catch(() => {});
  }
  return p;
};
const tx = async <T>(name: string, mode: IDBTransactionMode, f: (st: IDBObjectStore, out: (v: T) => void) => void) => {
  const d = await open(name);
  return new Promise<T>((ok, no) => {
    const t = d.transaction("drafts", mode);
    let out: T;
    f(t.objectStore("drafts"), (v) => (out = v));
    t.oncomplete = () => ok(out); t.onerror = t.onabort = () => no(t.error ?? new Error("aborted"));
  });
};
/** Every row of `name`, those of `file` if given; none where there is no database. */
const rowsOf = (name: string, file: string) => tx<Row[]>(name, "readonly", (st, out) => { const q = st.getAll(IDBKeyRange.bound([file, ""], [file, "\uffff"])); q.onsuccess = () => out(q.result); }).catch(() => [] as Row[]);
const dropRow = (name: string, file: string, id: string, upTo: number) => tx<void>(name, "readwrite", (st) => { const q = st.get([file, id]); q.onsuccess = () => { if (q.result && !(q.result.at > upTo)) st.delete([file, id]); }; }).catch(() => {});
/** Those too old, and of a host not paired any more, go; version 48's too old ones too. */
function sweep() {
  const old = Date.now() - DAYS * 86_400_000;
  for (const name of [TEX_KEPT_DB, OWN_DB]) void tx<void>(name, "readwrite", (st) => { const q = st.openCursor(); q.onsuccess = () => { const c = q.result; if (!c) return; if (!(c.value.at > old) || !paired(c.value.place)) c.delete(); c.continue(); }; }).catch(() => {});
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(LS_PREFIX)) { let t: unknown; try { t = JSON.parse(localStorage.getItem(k)!)?.t; } catch {} if (!(typeof t === "number" && t > old)) localStorage.removeItem(k); } } catch {}
}

/** The document's workspace as the editor's page is to use it, and its drafts: file `file`, which the page knows as `fid`. */
export function keptTex<W extends { readUpTo: any; write: any }>(ws: W, fid: string, file: File): { ws: W; drafts: KeptDrafts } {
  // (the versions of the file seen: each one's SHA-256, as its place names it, by the number the page has for it)
  const shas = new Map<number, string>();
  let now: { rev: number; sha: string; text: string } | null = null, sent: Sent | null = null;
  // (what was put back over a version it wasn't typed on: that isn't its base till the person has said so and it's written)
  let asked: { rev: number; base: string | null } | null = null;
  const baseOf = (rev: number) => (asked?.rev === rev ? asked.base : shas.get(rev) ?? null);
  const saw = (rev: number, sha: string, text: string) => { shas.set(rev, sha); now = { rev, sha, text }; };
  const read0 = ws.readUpTo, write0 = ws.write;
  const read = async (p: string, max: number) => {
    const r = await read0.call(ws, p, max);
    if (r.entry.fid === fid) saw(r.entry.rev ?? 0, await sha256Hex(r.content), textOf(r.content));
    return r;
  };
  const again = (rev: number) => { try { void Promise.resolve(put({ ...last!, baseRev: rev })).catch(() => {}); } catch {} };
  const write = async (p: string, bytes: any, o: any = {}) => {
    if (o.fid !== fid || !(bytes instanceof Uint8Array)) return write0.call(ws, p, bytes, o);
    const sha = await sha256Hex(bytes), text = textOf(bytes);
    // (noted before it goes: the page may be gone before its answer comes, and the file has this text then)
    sent = { text, on: shas.get(o.base) ?? null };
    if (last) again(o.base);
    try {
      const w = await write0.call(ws, p, bytes, o);
      saw(w.rev ?? 0, sha, text); sent = asked = since = null; said = "";
      // (typed on meanwhile: that is over this version now)
      if (last && last.text !== text) again(w.rev ?? 0);
      return w;
    }
    catch (e) { if ((e as { code?: string })?.code === "conflict") sent = null; throw e; }
  };
  // (what a test put in the place of one of these is what's called)
  const wrapped = new Proxy(ws, { get(t: any, p) {
    if (p === "readUpTo" && t[p] === read0) return read;
    if (p === "write" && t[p] === write0) return write;
    const v = Reflect.get(t, p, t);
    return typeof v === "function" ? v.bind(t) : v;
  } }) as W;

  const before = browserDrafts(), mine = file.place === "browser", rowFile = JSON.stringify([file.place, file.fid ?? file.path]);
  const keyAt = (path: string) => UNSAVED_PREFIX + JSON.stringify([file.place, path]);
  let late: string | null = null, lateTill = 0;
  let k = keyAt(file.path), last: Draft | null = null, since: string | null = null, said = "";
  // (a file moved here from a host: what was typed there is still that host's)
  const dbOf = (its: { of?: string }) => (its.of || !mine || typedOn(k) ? TEX_KEPT_DB : OWN_DB);
  // (one write to the database at a time, the newest text next)
  let next: { db: string; row: Row } | null = null, storing: Promise<void> | null = null;
  // (in the place of the texts it was typed on from)
  const putRow = (st: IDBObjectStore, row: Row) => {
    st.put(row);
    for (const w of row.was ?? []) { const q = st.get([row.file, w.id]); q.onsuccess = () => { if (q.result && !(q.result.at > w.at)) st.delete([row.file, w.id]); }; }
  };
  const store = (db: string, row: Row) => {
    next = { db, row };
    return (storing ??= (async () => {
      try {
        while (next) { const n: { db: string; row: Row } = next; next = null; try { await tx<void>(n.db, "readwrite", (st) => putRow(st, n.row)); } catch (e) { if (!next) throw e; } }
      } finally { storing = null; }
    })());
  };
  /** `d` kept: true, at once; or once the database has it. Rejects, saying why, if neither has room. */
  const put = (d: Draft): true | Promise<void> => {
    last = d;
    // (renamed or moved: under its new name, and no more under the old one)
    if (keyAt(d.path) !== k) { forget(); k = keyAt(d.path); last = d; }
    if (!kept(file.place)) return before.put(d) as true | Promise<void>;
    const v: Kept = { text: d.text, base: baseOf(d.baseRev), sent, old: since === null ? 0 : since === d.text ? 1 : 2, ...(file.label ? { place: file.label } : {}), ...(file.fid ? { fid: file.fid } : {}) };
    // (only typing makes it a later text: one put back, or kept again with what is known of its base since, was typed when it was)
    const its = whose(k), at = typedAt(k, v), { id, from: was, others } = draftHere(k)!;
    // (shown again by the Back button, and another page's since)
    if (others) return true;
    if (signedOutOf(k) || !paired(file.place)) return Promise.reject(new Error("this computer was forgotten in this browser"));
    keepFile(k, v, at);
    // (at once; a long text within half a second, or as the page goes)
    const there = d.text.length <= SMALL && isKept(k);
    // (another account was in: the keeper says so, and nothing is kept)
    if (!its) return isKept(k) || Promise.reject(new Error(fileUnkept(k)));
    const row: Row = { file: rowFile, id, at, place: file.place, ...its, text: v.text, ...(was ? { was } : {}), base: v.base, sent, old: v.old };
    const stored = store(dbOf(its), row).catch(() => { if (!isKept(k)) throw new Error(fileUnkept(k) || "this browser has no room"); });
    if (!there) return stored;
    stored.catch(() => {});
    return true;
  };
  /** A text put back and undone: a row of its own from then on, which no later text of the file replaces. */
  let turned: Row | null = null;
  const turnDown = async (text: string) => {
    const its = whose(k);
    if (!its || !paired(file.place)) throw new Error(fileUnkept(k) || "nothing is kept of it here");
    const row: Row = { file: rowFile, id: "down-" + (await sha256Hex(new TextEncoder().encode(text))).slice(0, 24), at: Date.now(), place: file.place, ...its, text, base: null, down: 1 };
    turned = row;
    await tx<void>(dbOf(its), "readwrite", (st) => { st.put(row); });
  };
  /** Nothing of this page's draft is kept any more: it's in the file, or let go. */
  const forget = async () => {
    const d = draftHere(k);
    last = since = asked = null; said = "";
    keepFile(k, null);
    if (d?.text === undefined) return;
    if (next && next.row.at <= d.at) next = null;
    await storing?.catch(() => {});
    await Promise.all([TEX_KEPT_DB, OWN_DB].flatMap((db) => [d, ...(d.from ?? [])].map((x) => dropRow(db, rowFile, x.id, x.at))));
  };
  /** What pages gone before this one left of the file, the later text of it: this page's from here on. */
  const left = async (): Promise<Kept | null> => {
    await settling();
    if (mine && file.fid && file.where) {
      const at = last ? null : await file.where(file.fid).catch(() => null);
      if (at) k = keyAt(at);
      await follow(k, file.fid, file.where).catch(() => {});
    }
    // (this very page's, whose editor of the file was closed for another file's; or a page's that is gone)
    const own = draftHere(k), here = own?.text !== undefined, mineRow = here ? ownLeft(k) : null;
    let v: Kept | null = here ? mineRow : mayBeLeft(k) ? await takeLeft(k, "text") : null;
    let at = here ? mineRow?.at ?? 0 : v ? draftHere(k)!.at : 0;
    // (whether `row` is a later text of that very draft, or typed on from it)
    const later = (row: Row) => {
      const d = draftHere(k)!;
      return row.at > at && (row.id === d.id || (here ? !!d.from?.some((w) => w.id === row.id && row.at <= w.at) : !!row.was?.some((w) => w.id === d.id)));
    };
    const all = (await Promise.all([TEX_KEPT_DB, OWN_DB].map(async (db) => (await rowsOf(db, rowFile)).map((row) => ({ db, row }))))).flat().sort((a, b) => b.row.at - a.row.at);
    let down: Row | null = null;
    for (const { db, row } of all) {
      if (!(row.at > Date.now() - DAYS * 86_400_000) || settledSince(k, row.id, row.at)) { void dropRow(db, rowFile, row.id, row.at); continue; }
      if (!theirs(row.place, row)) continue;
      if (row.down) { down ??= row; continue; }
      if (here ? later(row) : (!v || later(row)) && await claimDraft(k, row)) at = row.at, v = { text: row.text, base: row.old ? null : row.base, sent: row.old ? null : row.sent, old: row.old, ...(file.fid ? { fid: file.fid } : {}) };
    }
    // (asked about when there's nothing else of it)
    if (!v && down) { turned = down; return { text: (down as Row).text, base: null, old: 1 }; }
    return v;
  };
  const drop = async (r: Row) => { turned = null; await Promise.all([TEX_KEPT_DB, OWN_DB].map((db) => dropRow(db, rowFile, r.id, r.at))); };
  setTimeout(sweep, 3000);

  return { ws: wrapped, drafts: {
    get said() { return said; },
    // (these are one file's: a text of another never gets in)
    put: (d) => (d.fid !== fid ? before.put(d) : d.down && d.writerId === LEFT ? turnDown(d.text) : d.down ? before.put(d) : put(d)),
    async all(f) {
      const old = await before.all(f);
      if (f !== fid) return old;
      const v = kept(file.place) ? await left() : null;
      if (!v || !now) return old;
      if (v.text === now.text) { if (turned) await drop(turned); await forget(); return old; }
      // (written as an edit only over the version it was typed on, or over the page's own last write, which landed as it went)
      const same = !v.old && ((v.fid ?? undefined) === file.fid && v.base === now.sha || (!!v.sent && v.sent.text === now.text && v.sent.on !== now.sha));
      asked = same ? null : { rev: now.rev, base: v.old ? null : v.base };
      if (v.sent) { late = v.sent.text; lateTill = Date.now() + LATE_MS; }
      since = v.old && !turned ? (v.old === 2 ? "\0" : v.text) : null;
      said = turned ? "You typed this here before and took it back, so it isn't in the file." : !v.old ? "" : v.old === 2 ? "You typed on from an earlier text of yours, and it isn't saved here: what you had typed after that one couldn't be kept." : "This is an earlier text of yours, not saved here: what you typed after it couldn't be kept.";
      return [...old, { fid, writerId: LEFT, gen: 1, path: file.path, baseRev: same ? now.rev : -1, text: v.text, t: Date.now(), ...(turned ? { down: 1 as const } : {}) }];
    },
    async drop(f, writer, upTo) {
      // (what was put back is this page's own draft from then on: it goes with that, or, put in no editor, now)
      if (f !== fid) return before.drop(f, writer, upTo);
      if (writer === LEFT) { if (turned) await drop(turned); if (!last) await forget(); return; }
      if (last && last.writerId === writer && last.gen <= upTo) await forget();
      await before.drop(f, writer, upTo);
    },
    join(base, a, b, sel) {
      if (composing) return undefined;
      // (theirs is this text, or a write of this page's, or of the one before it, that landed with no answer: the person's text
      //  since is over that)
      const text = b === a || b === base || b === sent?.text || (b === late && Date.now() < lateTill) ? a : a === base ? null : mergeLines(base, a, b);
      return text === null ? null : { text, sel: placesIn(a, text).range(...sel) };
    },
  } };
}
