// VolumeSync's Files (cloud-volume.ts) over this browser's whole workspace, as My files' local copy (my-files.ts): data
// files, notebooks and boards, each by its path from the workspace's top ("a/b.ipynb", no leading "/"). Trash isn't in
// it (the workspace's list leaves Trash out), nor any file that isn't the bound account's (`owned`, by identity: held
// back until the person moves it, or another account's): such a file is never read for a push, never written over and
// never taken as removed, whatever path it is at (my-files-bind.ts).
//
// A notebook goes to the volume as its .ipynb text, a board as its .board.json text (what Download writes): the volume
// holds files any tool can read, the same bytes a host's folder or the CLI would. A document pulled from the volume is
// written back as a document (an .ipynb read as a notebook, a .board.json as a board). Its text written here again may
// not be byte for byte the bytes pulled (another tool's .ipynb, say): the pair is kept (`aliases`), so a document only
// pulled is never pushed back as if changed here. A document whose bytes this browser can't read as one, or a file whose
// name the workspace doesn't allow, is left in the volume as it is ("unread"), and what is here isn't sent over it.
//
// Names go to the volume in one Unicode form (NFC): the workspace keeps a name as it was typed and holds no two in a folder
// that look the same, so two devices that typed one name in two forms have one file, not two that can't be side by side.
//
// A file may be listed here without its contents (cloud-marks.ts): it is the volume's whose mark it has, whoever made its
// entry, and to the sync its mark's token is its SHA-256. It is never written over, only listed anew (`place`); removed, it
// just goes, for there is nothing of it to keep. Only contents.ts puts such an entry in or changes its mark.
//
// A file of the account's that the notebook page's sync only listed here, and whose contents never came (my-files-bind.ts
// TAKE_OVER), is nothing to this sync but a name: it says nothing of it, and what the volume has at that path takes its place. So is
// the notebook that a first visit made here and nobody has changed (`first`): the volume's is written into it.
//
// Every write, removal and rename a sync applies names the entry and the revision whose contents were just checked against
// what the sync last saw (`expect`), and the workspace checks both again holding its lock: an edit made here a moment
// before, in any tab, a document's too, is kept, the change refused, and the sync looks at the file again. A removal goes
// to Trash.
import type { Workspace, Entry } from "./api";
import type { Bytes } from "./cloud-core";
import type { Files, BaseStore } from "./cloud-volume";
import { EVERY, sha256 } from "./cloud-volume";
import { asRead, changed, codeOf, dropEmpty, makeAt, versionIn } from "./cloud-volume-ws";
import { FIRST_REV, newIdent } from "./ident";
import { tokenOf, type Mark } from "./cloud-marks";
import { isElsewhere, type ContentHere } from "./row-meta";
import { olderHere } from "./older-here";
import { keptAt } from "./sync-kept";
import { MAX_PATH, kindOf, nameOf, normPath, within, TRASH } from "./paths";
import { fromFile, toIpynb } from "../notebook/ipynb.js";
import { canonical, type BoardDoc } from "../board/doc";
import { boardJson } from "./upload";

const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true });
const abs = (rel: string) => "/" + rel;
/** A DEV ?cloud= drive's folder (cloud-boot.ts cloudFolder: /Cloud/<volume id>): that drive's own sync carries it, so My
 *  files leaves it out (never sent, never taken as removed): one sync on any file, never two. */
export const DRIVE_FOLDER = /^Cloud\/[a-z2-7]{26}(\/|$)/;
const relOf = (p: string) => (p.startsWith("/") && p.length > 1 ? p.slice(1).normalize("NFC") : null);
/** The identity a held file is kept by: its own (a data file's fid, a document's ref), else its path when it has none. */
export const identOf = (e: Pick<Entry, "ident" | "fid" | "ref" | "path">) => e.ident ?? e.fid ?? e.ref ?? "path:" + e.path;

/** What is in a document (`c`: as the workspace has it, or its file's bytes), for comparing two: its file's text as it is
 *  written here, but for a notebook's cell ids, which a file without any is given anew each time it is read. */
export function docText(kind: "notebook" | "board", c: unknown): string {
  const text = c instanceof Uint8Array ? dec.decode(c) : kind === "notebook" ? toIpynb(c as Parameters<typeof toIpynb>[0]) : canonical(((c as { doc?: BoardDoc }).doc ?? c) as BoardDoc);
  if (kind === "board") return canonical(boardJson(text) as BoardDoc);
  const { cells, ...rest } = JSON.parse(toIpynb(fromFile("n.ipynb", text))) as { cells: { id?: string }[] };
  return JSON.stringify([rest, cells.map(({ id: _id, ...x }) => x)]);
}

/** How many files `wipe` puts in Trash before it empties it of them: a page closed in between leaves no more there. */
const WIPE_AT_ONCE = 32;

type Aliases = Record<string, { local: string; remote: string }>;

export const MY_FILES_WS = {
  /** a document's record is read again this long after it was, though its entry says nothing changed: a page saves a
   *  notebook more often than it moves its entry's time */
  docCheckMs: 15_000,
};

export type MyFilesOptions = {
  /** which files are the bound account's (my-files.ts): asked afresh at each listing and before a file is read for a
   *  push or written over; absent, every file */
  owned?: (entries: Entry[]) => Promise<(e: Entry) => boolean>;
  /** a file this copy made from the volume (pulled, new here): the bound account's from now on */
  adopt?: (e: Entry) => Promise<void>;
  /** those of these entries that a first visit made here and nobody has changed: nobody's file */
  first?: (entries: Entry[]) => Promise<Set<Entry>>;
  /** whether another account was signed in here at that time (null: not known when): what was changed then isn't the
   *  bound account's change */
  away?: (at: number | null) => Promise<boolean>;
  /** a file of the bound account's, changed under another: held back from now on */
  disown?: (e: Entry) => Promise<void>;
  /** the files the person took back out of the volume, by identity: they stay here, held, and the volume's go (Files.list) */
  back?: () => Promise<ReadonlySet<string>>;
  /** …the volume has none of these any more */
  tookBack?: (idents: string[]) => Promise<void>;
  /** …and one that another device had there too, before this one sent any (Files.met) */
  met?: (ident: string) => Promise<void>;
  /** where the aliases and the unreadable documents are kept (the page's localStorage by default) */
  store?: BaseStore;
  /** this copy's own key in `store` (the volume's id, whose marks are this copy's, and the workspace's identity: another volume or workspace starts afresh) */
  scope: string;
};

/** Why a file isn't sent: it isn't the bound account's (held back, or another account's). */
export class NotOwned extends Error {
  constructor(path: string) {
    super(`${path} isn't in My files (held back in this browser, or another account's): it is never sent`);
    this.name = "NotOwned";
  }
}

/** What a sync never does with this copy: my-files-read.ts and the end of the copy (my-files.ts clear). */
export interface Copy {
  /** the account's file at `path` as it is here: its bytes, and its SHA-256 as it is listed (another than the bytes' own
   *  for a document only pulled) */
  peek(path: string): Promise<{ bytes: Bytes; sha: string } | null>;
  /** Deletes for good each of these files that is still these bytes (path -> SHA-256 as listed), with its history, and the
   *  folders that leaves empty. How many went. `stays`: given those that can't go through Trash, their names being too
   *  long; `trash`: for what is in Trash already. */
  wipe(files: Map<string, string>, stays?: { path: string; trash: boolean }[]): Promise<number>;
}

/** The text the record `c` of a document goes to the volume as. */
export const docBytes = (kind: Entry["kind"], c: unknown): Uint8Array =>
  enc.encode(kind === "notebook" ? toIpynb(c as Parameters<typeof toIpynb>[0]) : canonical(((c as { doc?: BoardDoc }).doc ?? c) as BoardDoc));

export function myFilesFiles(ws: Workspace, o: MyFilesOptions): Files & Copy {
  const { workspace, generation } = ws.identity;
  const store: BaseStore | null = o.store ?? (typeof localStorage === "undefined" ? null : { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) });
  const owned = o.owned ?? (async () => () => true);
  const key = (what: string) => `sagebrush-myfiles-${what}:${o.scope}`;
  const load = <T extends object>(what: string): T => {
    try { const v = JSON.parse(store?.get(key(what)) ?? "null"); return v && typeof v === "object" ? Object.assign(Object.create(null), v) : Object.create(null); }
    catch { return Object.create(null); }
  };
  const save = (what: string, v: object) => { try { store?.set(key(what), JSON.stringify(v)); } catch (e) { console.warn("my files:", e); } };
  // (a document's text's SHA-256 at its record's revision, by its identity: hashed once per change, not at every sync.
  //  The record is read again when its entry changed, and every docCheckMs: the notebook page saves without moving the
  //  entry's time (at most every 30 s), and such a save must not be missed)
  const docSha = new Map<string, { entry: number; rev: string; at: number; sha: string; saves: number }>();
  // (how often each document was saved, as this page heard, by its ref: what was read before the last save doesn't count,
  //  however late that read ends)
  const saves = new Map<string, number>();
  const here = () => {
    if (ws.identity.workspace !== workspace || ws.identity.generation !== generation) throw new Error("this browser's workspace has changed");
    if (ws.quarantined) throw new Error("this browser's storage needs attention first (see Storage)");
  };
  const textOf = async (e: Entry, c?: unknown): Promise<Uint8Array | null> => {
    c ??= await ws.contents(e);
    if (c === undefined) return null;
    if (e.kind === "file") {
      if (c instanceof Uint8Array) return c;
      if (c instanceof ArrayBuffer) return new Uint8Array(c);
      if (typeof c === "string") return enc.encode(c);
      throw new Error(`${e.path}: its bytes aren't here`);
    }
    return e.kind === "folder" ? null : docBytes(e.kind, c);
  };
  // (an entry's SHA-256 as the volume should see it: an alias's remote one for a document only pulled; null when its
  //  contents aren't in this browser)
  const shaOf = async (e: Entry): Promise<string | null> => {
    if (e.remote && e.cloud) return tokenOf(e.cloud);
    if (e.kind === "file" && e.sha256) return e.sha256;
    const k = identOf(e), was = e.kind === "file" ? undefined : docSha.get(k), now = Date.now(), nth = (e.ref && saves.get(e.ref)) || 0;
    let s: string;
    if (was && was.saves === nth && was.entry === e.updated && now >= was.at && now - was.at < MY_FILES_WS.docCheckMs) s = was.sha;
    else {
      const c = (await ws.contents(e)) as { rev?: number; updated?: number } | undefined;
      if (c === undefined) return null;
      const rev = `${c.rev ?? ""} ${c.updated ?? ""}`;
      if (was && was.rev === rev) s = was.sha;
      else {
        const b = await textOf(e, c);
        if (b === null) return null;
        s = await sha256(b);
      }
      if (e.kind !== "file") docSha.set(k, { entry: e.updated, rev, at: now, sha: s, saves: nth });
    }
    return asPulled(relOf(e.path), e, s);
  };
  // (a document's text here has SHA-256 `s`: what the bytes it came from had, if it is still only what was pulled. Fetched
  //  by any page (contents.ts install), its mark says so until the sync takes the mark off)
  const asPulled = (rel: string | null, e: Pick<Entry, "cloud">, s: string): string => {
    if (rel === null) return s;
    const m = e.cloud, a = load<Aliases>("aliases")[rel];
    if (m?.sha !== undefined && m.as === s && m.vid === o.scope && m.at === rel && !m.out) return m.sha;
    return a && a.local === s ? a.remote : s;
  };
  // (the entries here whose path isn't in NFC, by the path that is: usually none)
  let odd = new Map<string, string>();
  /** Where the volume's `rel` is here: under the names as they are kept here, whatever their form. */
  const at = (rel: string): string => {
    const p = abs(rel.normalize("NFC"));
    if (odd.size) for (let i = p.length; i > 0; i = p.lastIndexOf("/", i - 1)) {
      const real = odd.get(p.slice(0, i));
      if (real !== undefined) return real + p.slice(i);
    }
    return p;
  };
  const statFile = async (rel: string): Promise<Entry | null> => {
    const e = await ws.stat(at(rel));
    here();
    return e && e.kind !== "folder" && !(await bare([e])).has(e) ? e : null;
  };
  /** Those of these entries that a first visit made. */
  const firstOf = async (entries: Entry[]): Promise<Set<Entry>> => { const some = o.first ? entries.filter((e) => keptAt(e)) : []; return some.length ? o.first!(some) : new Set(); };
  /** Those of these entries that aren't files to this sync: the account's that are only names, with no contents here nor
   *  known in the volume, and what a first visit made. */
  const bare = async (entries: Entry[], ours?: (e: Entry) => boolean): Promise<Set<Entry>> => {
    const some = entries.filter((e) => e.remote && !e.cloud && e.kind !== "folder" && !e.trashed);
    const firsts = await firstOf(entries);
    if (!some.length) return firsts;
    ours ??= await owned(some);
    const known: ContentHere = some.some((e) => e.kind !== "file") ? await ws.contentIds() : { notebook: new Set<string>(), board: new Set<string>() };
    // (a data file whose newer version never came has the older one here still: more than a name)
    // (nor is a notebook, while the synced histories here can't be read: one that nobody opened has its contents only there)
    const older = await olderHere(ws, some);
    return new Set([...firsts, ...some.filter((e) => ours!(e) && isElsewhere(e, known) && !(known.unread && e.kind === "notebook") && !older.has(identOf(e)))]);
  };
  /** The notebooks of other devices that a sync here moved to another name (by identity, where to) because what is in them
   *  couldn't be known: one that turns out to be only a name, and is still there, goes. */
  const ASIDE = `aside:${workspace}`; // (a browser may have two workspaces of one volume)
  const nameOnly = async () => {
    for (const [id, to] of Object.entries(load<Record<string, string>>(ASIDE))) {
      // (as it is now: a listing may be older than the move)
      const e = await ws.stat(at(to));
      if (e && identOf(e) === id && e.remote && (!(await bare([e])).has(e) || !(await (await ws.cloudFiles()).unname(ws, e.path, id)))) continue;
      // (gone, or the person's by now)
      const { [id]: _, ...rest } = load<Record<string, string>>(ASIDE);
      save(ASIDE, rest);
    }
  };
  /** (…such a name at `rel`, or at a folder of its path, makes way for what comes; so does a folder at `rel` that holds
   *  nothing but such names, which is left empty: dropEmpty) */
  const makeRoom = async (rel: string) => {
    const gone = async (e: Entry) => {
      if (e.remote) await (await ws.cloudFiles()).unname(ws, e.path, identOf(e));
      else { const was = await still(relOf(e.path)!, e, undefined); if (was && (await firstOf([e])).has(e)) await unless(ws.remove(e.path, was)); }
    };
    for (let i = rel.indexOf("/"); ; i = rel.indexOf("/", i + 1)) {
      const e = await ws.stat(at(i < 0 ? rel : rel.slice(0, i)));
      if (i < 0 && e?.kind === "folder") {
        const inside = (await ws.list(e.path, { recursive: true })).filter((x) => x.kind !== "folder"), names = await bare(inside);
        if (names.size === inside.length) for (const x of inside) await gone(x);
      } else if (e && (await bare([e])).has(e)) await gone(e);
      if (i < 0) return;
    }
  };
  // (whether the last listing had any such name: no more come once this browser is My files' copy)
  let anyBare = true;
  // (how many entries there were at the last listing, in all and in each folder: `fits`. Counted when first asked)
  let last: { entries: Entry[]; total: number; trash: boolean } | null = null, room: { left: number; folders: Set<string>; in: Map<string, number> } | null = null;
  const up = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
  const fits = (rel: string): boolean => {
    if (last) {
      // (Trash isn't listed, and has a place at the top)
      room = { left: ws.limits.maxEntries - last.total, folders: new Set(["/"]), in: new Map([["/", last.trash ? 1 : 0]]) };
      for (const e of last.entries) { room.in.set(up(e.path), (room.in.get(up(e.path)) ?? 0) + 1); if (e.kind === "folder") room.folders.add(e.path); }
      last = null;
    }
    if (!room) return true;
    const { folders, in: held } = room, p = at(rel), made: string[] = [];
    if (folders.has(p)) return true; // (in a folder's place: it takes that one)
    let d = up(p);
    for (; !folders.has(d); d = up(d)) made.push(d);
    // (its folders that aren't there yet have room for it)
    if (made.length + 1 > room.left || (held.get(d) ?? 0) + 1 > ws.limits.maxFolderEntries) return false;
    room.left -= made.length + 1;
    for (const f of made) folders.add(f);
    for (const x of [p, ...made]) held.set(up(x), (held.get(up(x)) ?? 0) + 1);
    return true;
  };
  /** each file in Trash, and when it was put there, by its identity; as read since the last listing */
  let binned: Promise<Map<string, { e: Entry; at: number }>> | null = null;
  const inTrash = async () => {
    const all = await ws.list(TRASH, { recursive: true }), tops = new Map(all.flatMap((e) => (e.trashed ? [[e.path, e.trashed.at] as const] : []))), out = new Map<string, { e: Entry; at: number }>();
    for (const e of all) {
      const next = e.path.indexOf("/", TRASH.length + 1), at = tops.get(next < 0 ? e.path : e.path.slice(0, next));
      if (e.kind !== "folder" && at !== undefined) out.set(identOf(e), { e, at });
    }
    return out;
  };
  /** Refused for how many are here, in all or in a folder: not for what it is. */
  const full = (x: unknown) => { const c = (x as { current?: { folderFull?: unknown; workspaceFull?: unknown } } | null)?.current; return codeOf(x) === "limit" && !!(c?.folderFull || c?.workspaceFull); };
  // (the folders a path needs, made first: a pulled file may be the first in its folder here. False if something else has
  //  the name of one)
  const parents = async (rel: string) => {
    for (let i = rel.indexOf("/"); i > 0; i = rel.indexOf("/", i + 1)) {
      const d = at(rel.slice(0, i)), x = await ws.stat(d);
      if (x ? x.kind !== "folder" : !(await makeAt(ws, d, () => ws.mkdir(d)))) return false;
    }
    return true;
  };
  // (a document's text as the volume should see it, from a read of it: an alias's remote SHA-256 for one only pulled)
  const docShaOf = async (rel: string, e: Entry, content: unknown) => {
    const text = enc.encode(e.kind === "notebook" ? toIpynb(content as Parameters<typeof toIpynb>[0]) : canonical(content as BoardDoc));
    return asPulled(rel.normalize("NFC"), e, await sha256(text));
  };
  // (whether the file `e` is the account's, and its contents this browser's to give: read afresh)
  const mine = async (e: Entry) => (!e.remote || away(e) !== undefined) && (await owned([e]))(e);
  // (the mark of a file of this volume's that is listed here without its contents)
  const away = (e: Entry): Mark | undefined => (e.remote && e.cloud?.vid === o.scope ? e.cloud : undefined);
  /** `e`, as it is here now, if its contents are `expect`: with the revision that has them, which the change that follows
   *  names. (null: a data file whose bytes this browser lost has none) */
  const still = async (rel: string, e: Entry, expect: string | null | undefined): Promise<(ReturnType<typeof asRead> & { rev?: number }) | null> => {
    if (e.remote) return expect === undefined || (await shaOf(e)) === expect ? asRead(e) : null;
    if (e.kind === "file") return expect === undefined || (e.missing ? null : await shaOf(e)) === expect ? { ...asRead(e), rev: e.rev ?? 0 } : null;
    const r = await ws.read(e.path, { here: true }).catch((x) => { if (changed(x)) return null; throw x; });
    here();
    if (!r || r.entry.kind !== e.kind || r.entry.ref !== e.ref || r.entry.created !== e.created) return null;
    return expect === undefined || (await docShaOf(rel, r.entry, r.content)) === expect ? { ...asRead(e), rev: r.rev } : null;
  };
  // (`f`, false if it was refused for the file is another, or another revision, now)
  const unless = (f: Promise<unknown>) => f.then(() => true, (x) => { if (changed(x)) return false; throw x; });
  const version = async (rel: string) => { const e = await statFile(rel); return e && versionIn(ws, e); };
  return {
    scope: JSON.stringify(["my-files", workspace, generation, o.scope]),
    async list(skipped, _others, apart, idents, marks, empty, back, bad) {
      const out = new Map<string, string>();
      const all = await ws.list("/", { recursive: true, trash: !!marks });
      const entries = marks ? all.filter((e) => !within(e.path, TRASH)) : all;
      binned = null; // (what is gone from these went before Trash is read)
      if (empty) {
        for (const e of entries) if (e.kind === "folder") empty.add(relOf(e.path)!);
        // (one taken off already, the folders it is in are too)
        for (const e of entries) if (e.kind !== "folder") for (let d = up(e.path); d !== "/" && empty.delete(relOf(d)!); d = up(d));
      }
      last = { entries, total: await ws.entryCount(), trash: !!(await ws.stat(TRASH)) };
      here();
      const ours = await owned(all), names = await bare(entries, ours);
      // (a sync's own listing: what it notes is written under its lock, never by two tabs at once)
      if (empty) await nameOnly();
      anyBare = names.size > 0;
      const taken = back && o.back ? await o.back() : null;
      odd = new Map(entries.filter((e) => e.path.normalize("NFC") !== e.path).map((e) => [e.path.normalize("NFC"), e.path]));
      for (const e of entries) {
        const rel = relOf(e.path);
        if (rel === null || e.kind === "folder" || e.trashed || names.has(e)) continue;
        if (DRIVE_FOLDER.test(rel)) { skipped?.add(rel); continue; }
        // (not the account's (held, another account's), or its contents on another device (the workspace sync's, never
        //  fetched): never sent, never taken as removed, and moved aside where the volume needs its name)
        if (!ours(e) || (e.remote && !away(e))) { apart?.add(rel); if (taken?.has(identOf(e)) && !ours(e)) back!.set(rel, identOf(e)); continue; }
        if (e.cloud?.vid === o.scope) marks?.push({ id: identOf(e), path: rel, trashed: false, mark: e.cloud });
        if (e.remote) { out.set(rel, tokenOf(e.cloud!)); continue; }
        // (its bytes lost here: not here to send, and never taken as removed either)
        if (e.missing) { skipped?.add(rel); continue; }
        const s = await shaOf(e).catch((x) => { if (!bad) throw x; here(); bad.set(rel, x); return null; });
        if (s === null) { skipped?.add(rel); continue; }
        out.set(rel, s);
        idents?.set(rel, identOf(e));
      }
      // (taken back too, and in Trash here, or gone from it: its removal goes to the volume as any, and with that it is done)
      if (taken?.size) { const there = new Set(entries.filter((e) => !e.trashed).map(identOf)); for (const id of taken) if (!there.has(id)) back!.set("/" + id, id); }
      // (those in Trash as they were at that same moment: one put back while two listings were read would be in neither)
      if (marks) for (const e of all) if (within(e.path, TRASH) && e.cloud?.vid === o.scope && ours(e)) marks.push({ id: identOf(e), path: e.path, trashed: true, mark: e.cloud });
      // (and those gone from Trash too, read after: one that goes in between is in both, and said once)
      if (marks) { const there = new Set(marks.map((m) => m.id)); for (const m of await (await ws.cloudFiles()).emptied(ws)) if (m.mark.vid === o.scope && !there.has(m.id)) marks.push({ ...m, gone: true }); }
      return out;
    },
    async tookBack(idents) { await o.tookBack?.(idents); },
    async met(ident) { await o.met?.(ident); },
    async place(files) {
      here();
      const C = await ws.cloudFiles(), l = files.map((f) => ({ ...f, path: at(f.path.normalize("NFC")) }));
      if (anyBare) for (const f of files) if (f.now === null) await makeRoom(f.path.normalize("NFC"));
      const out = await C.place(ws, o.scope, l);
      // (nothing seen there, and refused: an empty folder may have the name, or a folder of its path be another's)
      for (const [i, f] of l.entries()) {
        if (out[i] || f.now !== null) continue;
        try { if (!(await parents(files[i].path))) continue; }
        catch (x) {
          if (codeOf(x) !== "limit") throw x;
          out[i] = (x as { current?: { folderFull?: string } }).current?.folderFull === undefined ? "all" : "full";
          continue;
        }
        const x = await ws.stat(f.path);
        if (x && (x.kind !== "folder" || !(await dropEmpty(ws, x)))) continue;
        out[i] = (await makeAt(ws, f.path, async () => { [out[i]] = await C.place(ws, o.scope, [f]); if (!out[i]) throw Object.assign(new Error(`${f.path} is taken`), { code: "exists" }); })) ? out[i] : false;
      }
      return out;
    },
    async letGo(files, since) {
      here();
      return (await ws.cloudFiles()).letGo(ws, o.scope, files.map((f) => ({ ...f, path: at(f.path) })), since);
    },
    async full(folder) { return (await ws.cloudFiles()).isFull(ws, folder === EVERY ? null : folder ? at(folder) : "/"); },
    async mark(changes) {
      here();
      // (contents fetched for a file that was listed here are the account's, as those a pull writes are: said before the
      //  mark that says so goes)
      // (by its identity: it may have been moved since it was listed)
      const took = new Map(changes.filter((c) => !c.mark && c.was.mark.sha !== undefined).map((c) => [c.was.id, c.was.mark]));
      if (took.size) for (const e of await ws.list("/", { recursive: true, trash: true })) {
        const m = took.get(identOf(e));
        if (!m || e.remote) continue;
        await o.adopt?.(e);
        // (a document's two SHA-256s are this copy's to know from now on)
        const p = relOf(e.path);
        if (p !== null && m.as !== undefined && p === m.at) { const a = load<Aliases>("aliases"); a[p] = { local: m.as, remote: m.sha! }; save("aliases", a); }
      }
      return (await ws.cloudFiles()).mark(ws, changes);
    },
    async sha(rel) {
      const e = await statFile(rel);
      return e && !e.missing ? shaOf(e) : null;
    },
    fresh() { docSha.clear(); },
    saved(ref) { saves.set(ref, (saves.get(ref) ?? 0) + 1); },
    listed: (rel) => rel.normalize("NFC"),
    fits,
    maxPath: MAX_PATH - 1, // (without its leading "/")
    refuses(rel) {
      const p = abs(rel.normalize("NFC"));
      try { return normPath(p) !== p || within(p, TRASH) || DRIVE_FOLDER.test(p.slice(1)); } catch { return true; }
    },
    async foreign(rel, idents = []) {
      if (!o.away || !(await o.away(null))) return false;
      const e = await statFile(rel);
      if (e) return o.away(e.updated);
      // (removed: when that file, by itself or in a folder, was put in Trash. Not there, as when it was renamed, or Trash
      //  emptied since: when isn't known. What else had its name says nothing)
      const bin = await (binned ??= inTrash()), at = idents.map((id) => bin.get(id)?.at).find((x) => x !== undefined);
      return o.away(at ?? null);
    },
    async trashed(idents, rel) {
      const bin = await (binned ??= inTrash()), ident = idents.find((id) => bin.has(id));
      if (ident === undefined) return null;
      const { e } = bin.get(ident)!;
      return { ident, sha: rel === undefined || e.missing || e.remote ? null : await shaOf({ ...e, path: at(rel) }) };
    },
    // (by the identity of the entry whose contents these are: one put there meanwhile is left as it was)
    async disown(rel, sha) {
      const e = await statFile(rel);
      if (!e || e.missing || (await shaOf(e)) !== sha) return false;
      await o.disown?.(e);
      return true;
    },
    async owned(rel) {
      const e = await statFile(rel);
      return !e || (await mine(e));
    },
    ident: (rel) => newIdent(kindOf(at(rel))),
    async which(rel, idents) {
      const e = await statFile(rel), ident = e && identOf(e);
      return ident && (!idents || idents.includes(ident)) ? ident : null;
    },
    async adopt(rel, idents) {
      const e = await statFile(rel), ident = e && identOf(e);
      if (!e || e.remote || e.missing || !idents.includes(ident!)) return null;
      await o.adopt?.(e);
      return ident!;
    },
    async read(rel) {
      const e = await statFile(rel);
      if (!e) throw new Error(`${rel}: no such file`);
      if (e.remote) throw new Error(`${rel}: its contents aren't in this browser`);
      // (every read for a push asks again: a file that isn't the account's is never sent, whatever asked for it)
      if (!(await mine(e))) throw new NotOwned(rel);
      const nth = (e.ref && saves.get(e.ref)) || 0, c = (await ws.contents(e)) as { rev?: number; updated?: number } | undefined, b = await textOf(e, c);
      if (b === null) throw new Error(`${rel}: its contents aren't in this browser`);
      // (a document: known by this text from now on, not by one hashed a moment ago, nor, put back as it was pulled, by the
      //  bytes it came from: this is what the volume is to have)
      if (e.kind !== "file") {
        const s = await sha256(b), a = load<Aliases>("aliases"), k = rel.normalize("NFC");
        docSha.set(identOf(e), { entry: e.updated, rev: `${c!.rev ?? ""} ${c!.updated ?? ""}`, at: Date.now(), sha: s, saves: nth });
        if (a[k]?.local === s) { delete a[k]; save("aliases", a); }
        const m = e.cloud;
        if (m?.sha !== undefined && m.as === s) await (await ws.cloudFiles()).mark(ws, [{ was: { id: identOf(e), path: e.path, trashed: false, mark: m }, mark: { ...m, as: undefined } }]);
      }
      return b;
    },
    // (`way`: an empty folder of that name makes way, as for a file of the volume's)
    async write(rel, bytes, expect, ident, is, copy, way = true) {
      here();
      rel = rel.normalize("NFC");
      const p = at(rel), kind = kindOf(p);
      // (a document: read as one, or left in the volume, out of this copy, if it can't be)
      let content: unknown = bytes;
      if (kind !== "file") try {
        const text = dec.decode(bytes);
        content = kind === "notebook" ? fromFile(nameOf(p), text) : boardJson(text);
      } catch (err) {
        console.warn(`my files: ${p} isn't a ${kind} this browser can read; left in Cloud as it is:`, err);
        return "unread";
      }
      // (the entry and the revision this write made: the alias below is of that revision's text, never of a later one)
      let written: Entry, rev: number;
      let e = await statFile(rel), first = false;
      if (!e && typeof expect !== "string") {
        // (what a first visit made there: written into, so a page that has it open goes on with it; the account's from now on)
        const f = await ws.stat(p);
        if (f && (await firstOf([f])).has(f)) { e = f; first = true; }
      }
      if (e) {
        // (something of another kind has the name: what the volume has there isn't for this copy)
        if (e.kind !== kind) return "unread";
        // (never over a file that isn't the account's: the sync moves such a file aside first; nor over one listed without
        //  its contents, which is listed anew)
        if (!first && (e.remote || !(await mine(e)))) return false;
        // (another file there by now, if with just the same bytes: not the one the sync looked at)
        if (!first && ident !== undefined && identOf(e) !== ident) return false;
        const was = await still(rel, e, first ? undefined : expect);
        // (asked after `was` was read: a save since then is another revision than the one named here)
        if (!was || (first && !(await firstOf([e])).has(e)) || (is !== undefined && (await version(rel)) !== is)) return false;
        // (an editor may have saved to the copy while we checked this notebook. Read the actual document, even
        //  if its cached hash is recent. This check and the write are still two operations)
        if (copy !== undefined) {
          const other = await statFile(copy);
          if (!other || other.remote || !(await mine(other))) return false;
          docSha.delete(identOf(other));
          if (!(await still(copy, other, expect))) return false;
        }
        const { rev: base, ...expected } = was;
        const w = await ws.write(p, content, { base, expect: expected, keepEmpty: true }).catch((x) => { if (changed(x)) return null; throw x; });
        if (!w) return false;
        ({ entry: written, rev } = w);
        if (first) await o.adopt?.(written);
      } else {
        if (typeof expect === "string") return false;
        if (way) await makeRoom(rel);
        try { if (!(await parents(rel))) return false; } catch (x) { if (full(x)) return "full"; throw x; }
        const folder = await ws.stat(p);
        if (folder && (!way || folder.kind !== "folder" || !(await dropEmpty(ws, folder)))) return false;
        // (new here: made only if nothing is at its path, never over a file another tab made meanwhile; the account's)
        let made: Entry | null = null;
        try {
          if (!(await makeAt(ws, p, async () => { made = await ws.create(p, { content, ...(ident === undefined ? {} : { ident }) }); }, way))) return false;
        } catch (x) {
          if (codeOf(x) === "invalid" && kind !== "file") return "unread";
          if (full(x)) return "full";
          if (codeOf(x) === "limit" && kind !== "file") return "unread"; // (itself larger than one may be here)
          throw x;
        }
        written = made!;
        rev = FIRST_REV;
        await o.adopt?.(written);
      }
      if (kind === "file") return true;
      // (its text as written here, against the bytes pulled: the pair kept when they differ. Read back as this write left
      //  it: if the person saved an edit in between (another revision, or another document there), no pair is kept, so
      //  that edit counts as a change here and goes up, never taken for the text pulled)
      const a = load<Aliases>("aliases");
      delete a[rel];
      const r = await ws.read(p).catch(() => null);
      const same = !!r && r.entry.ref === written.ref && r.entry.created === written.created && r.rev === rev;
      if (same) {
        const local = await sha256(enc.encode(kind === "notebook" ? toIpynb(r!.content) : canonical(r!.content as BoardDoc))), remote = await sha256(bytes);
        if (local !== remote) a[rel] = { local, remote };
      }
      save("aliases", a);
      return true;
    },
    version,
    async remove(rel, expect, is) {
      here();
      const e = await statFile(rel);
      if (!e) return expect === undefined;
      // (never a file that isn't the account's)
      if (!(await mine(e))) return false;
      const was = await still(rel, e, expect), c = away(e);
      // (one that was moved or put back here, and waits to be sent, is no copy of what the volume has at its path)
      if (c) return !!was && c.at === rel.normalize("NFC") && !c.out && (await (await ws.cloudFiles()).unlist(ws, o.scope, [{ path: e.path, now: tokenOf(c) }]))[0];
      return !!was && unless(ws.remove(at(rel), was, undefined, is === undefined ? {} : { still: async () => (await version(rel)) === is }));
    },
    async renameEmpty(from, to) {
      here();
      const p = at(from), e = await ws.stat(p);
      if (e?.kind !== "folder") return "changed";
      try {
        const moved = await ws.rename(p, at(to), { expect: asRead(e), still: async () => (await ws.list(p, { recursive: true })).every((x) => x.kind === "folder") });
        return moved ? "done" : "changed";
      } catch (x) {
        if (changed(x)) return "changed";
        if (codeOf(x) === "exists") return "taken";
        throw x;
      }
    },
    async removeFolder(folder, files, is) {
      here();
      const f = await ws.stat(at(folder));
      if (f?.kind !== "folder") return false;
      // (each as it is now, if its contents are those: that revision is what may go)
      // (null: a folder in it holds none of `files`, and the volume says nothing of that one: somebody made it here)
      const theirs = new Set<string>();
      for (const p of files.keys()) for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) theirs.add(p.slice(0, i));
      const inIt = async () => {
        const all = await ws.list(f.path, { recursive: true });
        return all.every((e) => e.kind !== "folder" || theirs.has(relOf(e.path) ?? "")) ? all.filter((e) => e.kind !== "folder") : null;
      };
      const l = await inIt(), ours = await owned(l ?? []);
      if (l?.length !== files.size) return false;
      const was = new Map<string, ReturnType<typeof asRead> & { rev: number }>();
      for (const e of l) {
        const rel = relOf(e.path), sha = rel === null ? undefined : files.get(rel), r = sha === undefined || e.remote || e.missing || !ours(e) ? null : await still(rel!, e, sha);
        if (!r) return false;
        was.set(e.path, { ...r, rev: r.rev ?? 0 });
      }
      // (asked again as it goes, holding the lock that every change of them waits for)
      const same = async () => {
        const now = await inIt(), folders = new Map<string, number>();
        if (now?.length !== was.size) return false;
        for (const e of now) {
          const w = was.get(e.path);
          if (!w || e.kind !== w.kind || e.ref !== w.ref || e.fid !== w.fid || e.created !== w.created || (e.kind === "file" ? e.rev ?? 0 : ((await ws.contents(e)) as { rev?: number } | undefined)?.rev ?? 0) !== w.rev) return false;
          if (is && (await versionIn(ws, e, folders)) !== is.get(relOf(e.path)!)) return false;
        }
        return true;
      };
      // (Trash can't take it whole: too deep there, or its name with " (2)" too long. Refused before anything moved: its
      //  files then go one by one)
      return unless(ws.remove(f.path, asRead(f), undefined, { still: same })).catch((x) => { if (["invalid", "limit"].includes(codeOf(x) ?? "")) return false; throw x; });
    },
    async rename(from, to, expect) {
      here();
      const e = await statFile(from);
      // (moved whole, whatever is in it, when nothing is expected of it: a file that isn't the account's isn't read. The
      //  account's own, there by now, isn't moved for one that isn't)
      const was = !e ? null : expect === undefined ? ((await mine(e)) ? null : asRead(e)) : await still(from, e, expect);
      if (!was) return "changed";
      if (!(await parents(to))) return "taken";
      try {
        await ws.rename(at(from), at(to), { expect: was });
      } catch (x) {
        if (changed(x)) return "changed";
        if (codeOf(x) === "exists") return "taken";
        throw x;
      }
      if (e?.remote && e.kind === "notebook" && !e.cloud) save(ASIDE, { ...load<Record<string, string>>(ASIDE), [identOf(e)]: to });
      // (the pair is of the bytes the volume has at `from`: under another name it is this copy's own text)
      const a = load<Aliases>("aliases");
      if (from.normalize("NFC") in a) { delete a[from.normalize("NFC")]; save("aliases", a); }
      return "done";
    },
    async peek(rel) {
      const e = await statFile(rel);
      if (!e || e.missing || e.remote || !(await mine(e))) return null;
      // (its SHA-256 is these bytes' own: the entry may be of an earlier revision than what is read now)
      const bytes = await textOf(e);
      if (bytes === null) return null;
      const s = await sha256(bytes), a = e.kind === "file" ? undefined : load<Aliases>("aliases")[rel.normalize("NFC")];
      return { bytes, sha: a && a.local === s ? a.remote : s };
    },
    async wipe(files, stays) {
      here();
      // (what went to Trash here, each as it was put there: Trash is emptied of these alone, whatever has their names by then)
      let gone: (Entry & { rev: number })[] = [], n = 0;
      const folders = new Set<string>();
      const empty = async () => { const l = gone; gone = []; if (l.length) await ws.emptyTrash(l.map((e) => e.path), l); };
      // (what is still in Trash is the person's: one of this name, or as many as it holds)
      const inTheWay = async (file: string, x: unknown) => (x as { current?: { folderFull?: string } }).current?.folderFull === TRASH
        || (await ws.list(TRASH)).some((e) => nameOf(e.path).normalize("NFC") === nameOf(file).normalize("NFC"));
      // (Trash has no room for its name beside what went there before: once more with that gone; then it stays)
      const toTrash = async (put: () => Promise<Entry>, file?: string): Promise<Entry | null> => {
        for (let again = false; ; again = true) {
          try { return await put(); } catch (x) {
            if (changed(x)) return null;
            if (!["invalid", "limit"].includes((x as { code?: string })?.code ?? "")) throw x;
            if (again) { console.warn("my files: stays here", x); if (file) stays?.push({ path: file, trash: await inTheWay(file, x).catch(() => false) }); return null; } // (Trash not to be read: nothing said of it, and the rest goes on)
            await empty();
          }
        }
      };
      try {
        for (const [rel, sha] of files) {
          let e = await statFile(rel);
          if (!e || e.remote || !(await mine(e))) continue;
          // (fetched, and its mark still there: in Trash, that would say that the person deleted it)
          if (e.cloud) {
            await o.adopt?.(e);
            await (await ws.cloudFiles()).mark(ws, [{ was: { id: identOf(e), path: e.path, trashed: false, mark: e.cloud }, mark: null }]);
            e = await statFile(rel);
            if (!e || e.cloud) continue;
          }
          const was = await still(rel, e, sha);
          if (!was) continue;
          const went = await toTrash(() => ws.remove(e.path, was), e.path);
          if (!went) continue;
          gone.push({ ...went, rev: was.rev }); n++;
          if (gone.length === WIPE_AT_ONCE) await empty();
          for (let i = rel.lastIndexOf("/"); i > 0; i = rel.lastIndexOf("/", i - 1)) folders.add(rel.slice(0, i));
        }
        // (and what is only listed here: but for what the person did to it that the volume hasn't yet)
        const entries = await ws.list("/", { recursive: true }), ours = await owned(entries), listed: { path: string; now: string; e: Entry }[] = [];
        for (const e of entries) {
          const c = away(e), rel = relOf(e.path);
          if (!c || rel === null || c.at !== rel || c.out || !ours(e)) continue;
          listed.push({ path: e.path, now: tokenOf(c), e });
          for (let i = rel.lastIndexOf("/"); i > 0; i = rel.lastIndexOf("/", i - 1)) folders.add(rel.slice(0, i));
        }
        if (listed.length) {
          const C = await ws.cloudFiles();
          await C.dropHistory(ws, listed.map((l) => l.e));
          await C.unlist(ws, o.scope, listed);
        }
        for (const d of [...folders].sort((a, b) => b.length - a.length)) {
          const e = await ws.stat(at(d));
          if (e?.kind !== "folder" || (await ws.list(e.path)).length) continue;
          const none = async () => (await ws.list(e.path)).length === 0;
          const went = await toTrash(() => ws.remove(e.path, asRead(e), undefined, { still: none }));
          if (went) gone.push({ ...went, rev: 0 });
        }
      } finally { await empty(); } // (stopped half way too: what went is in no Trash)
      return n;
    },
    watch(f) {
      return ws.watch((c) => {
        if (c.ops.some((op) => relOf(op.path) !== null)) f();
      });
    },
  };
}

/** For tests and the first sync's count: the bytes a document goes to the volume as. */
export { toIpynb };
export type { Bytes };
