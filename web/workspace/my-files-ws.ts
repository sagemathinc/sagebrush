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
// Every write and removal a sync applies is checked against what the sync last saw (`expect`) under the entry's own
// revision, so an edit made here a moment before is refused, kept, and met by the next sync; a removal goes to Trash.
import type { Workspace, Entry } from "./api";
import type { Bytes } from "./cloud-core";
import type { Files, BaseStore } from "./cloud-volume";
import { sha256 } from "./cloud-volume";
import { kindOf, nameOf, normPath, within, TRASH } from "./paths";
import { fromFile, toIpynb } from "../notebook/ipynb.js";
import { canonical, type BoardDoc } from "../board/doc";
import { boardJson } from "./upload";

/** What a sync was refused for: the file changed here since the sync last looked (the next sync meets it). */
export class ChangedHere extends Error {
  constructor(path: string) {
    super(`${path} changed in this browser during the sync; it will be synced next time`);
    this.name = "ChangedHere";
  }
}

const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true });
const abs = (rel: string) => "/" + rel;
/** A DEV ?cloud= drive's folder (cloud-boot.ts cloudFolder: /Cloud/<volume id>): that drive's own sync carries it, so My
 *  files leaves it out (never sent, never taken as removed): one sync on any file, never two. */
export const DRIVE_FOLDER = /^Cloud\/[a-z2-7]{26}(\/|$)/;
const relOf = (p: string) => (p.startsWith("/") && p.length > 1 ? p.slice(1).normalize("NFC") : null);
/** The identity a held file is kept by: its own (a data file's fid, a document's ref), else its path when it has none. */
export const identOf = (e: Pick<Entry, "ident" | "fid" | "ref" | "path">) => e.ident ?? e.fid ?? e.ref ?? "path:" + e.path;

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
  /** whether another account was signed in here at that time (null: not known when): what was changed then isn't the
   *  bound account's change */
  away?: (at: number | null) => boolean;
  /** a file of the bound account's, changed under another: held back from now on */
  disown?: (e: Entry) => Promise<void>;
  /** where the aliases and the unreadable documents are kept (the page's localStorage by default) */
  store?: BaseStore;
  /** this copy's own key in `store` (the volume's id and the workspace's identity: another volume or workspace starts afresh) */
  scope: string;
};

/** Why a file isn't sent: it isn't the bound account's (held back, or another account's). */
export class NotOwned extends Error {
  constructor(path: string) {
    super(`${path} isn't in My files (held back in this browser, or another account's): it is never sent`);
    this.name = "NotOwned";
  }
}

export function myFilesFiles(ws: Workspace, o: MyFilesOptions): Files {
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
  const docSha = new Map<string, { entry: number; rev: string; at: number; sha: string }>();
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
    if (e.kind === "notebook") return enc.encode(toIpynb(c as Parameters<typeof toIpynb>[0]));
    if (e.kind === "board") return enc.encode(canonical(((c as { doc?: BoardDoc }).doc ?? c) as BoardDoc));
    return null;
  };
  // (an entry's SHA-256 as the volume should see it: an alias's remote one for a document only pulled; null when its
  //  contents aren't in this browser)
  const shaOf = async (e: Entry): Promise<string | null> => {
    if (e.kind === "file" && e.sha256) return e.sha256;
    const k = identOf(e), was = e.kind === "file" ? undefined : docSha.get(k), now = Date.now();
    let s: string;
    if (was && was.entry === e.updated && now >= was.at && now - was.at < MY_FILES_WS.docCheckMs) s = was.sha;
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
      if (e.kind !== "file") docSha.set(k, { entry: e.updated, rev, at: now, sha: s });
    }
    const rel = relOf(e.path), a = rel === null ? undefined : load<Aliases>("aliases")[rel];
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
    return e && e.kind !== "folder" ? e : null;
  };
  // (the folders a path needs, made first: a pulled file may be the first in its folder here)
  const parents = async (rel: string) => {
    const parts = rel.split("/").slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const d = at(parts.slice(0, i).join("/")), x = await ws.stat(d);
      if (!x) await ws.mkdir(d);
      else if (x.kind !== "folder") throw new Error(`${d} is a ${x.kind}, not a folder`);
    }
  };
  const check = async (rel: string, e: Entry | null, expect: string | null | undefined) => {
    if (expect === undefined) return;
    const now = e ? await shaOf(e) : null;
    if (now !== expect) throw new ChangedHere(rel);
  };
  // (a document's text as the volume should see it, from a read of it: an alias's remote SHA-256 for one only pulled)
  const docShaOf = async (rel: string, kind: Entry["kind"], content: unknown) => {
    const text = enc.encode(kind === "notebook" ? toIpynb(content as Parameters<typeof toIpynb>[0]) : canonical(content as BoardDoc));
    const s = await sha256(text), al = load<Aliases>("aliases")[rel.normalize("NFC")];
    return al && al.local === s ? al.remote : s;
  };
  return {
    scope: JSON.stringify(["my-files", workspace, generation, o.scope]),
    async list(skipped) {
      const out = new Map<string, string>();
      const entries = await ws.list("/", { recursive: true });
      here();
      const mine = await owned(entries);
      odd = new Map(entries.filter((e) => e.path.normalize("NFC") !== e.path).map((e) => [e.path.normalize("NFC"), e.path]));
      for (const e of entries) {
        const rel = relOf(e.path);
        if (rel === null || e.kind === "folder" || e.trashed) continue;
        if (DRIVE_FOLDER.test(rel)) { skipped?.add(rel); continue; }
        // (not the account's (held, another account's), or not here: neither sent nor taken as removed, and its name
        //  never taken by a conflict copy)
        // (a file whose contents are on another device (the workspace sync's, never fetched) or missing here: not here
        //  to send, and never taken as removed either)
        if (!mine(e) || e.remote || e.missing) { skipped?.add(rel); continue; }
        const s = await shaOf(e);
        if (s === null) { skipped?.add(rel); continue; }
        out.set(rel, s);
      }
      return out;
    },
    async sha(rel) {
      const e = await statFile(rel);
      return e ? shaOf(e) : null;
    },
    fresh() { docSha.clear(); },
    listed: (rel) => rel.normalize("NFC"),
    refuses(rel) {
      const p = abs(rel.normalize("NFC"));
      try { return normPath(p) !== p || within(p, TRASH) || DRIVE_FOLDER.test(p.slice(1)); } catch { return true; }
    },
    async foreign(rel) {
      if (!o.away || !o.away(null)) return false;
      const e = await statFile(rel);
      if (e) return o.away(e.updated);
      // (removed: when it, or a folder it was in, was put in Trash; not in Trash any more: when isn't known)
      const p = at(rel);
      let when: number | null = null;
      for (const x of await ws.list(TRASH)) if (x.trashed && within(p, x.trashed.from)) when = Math.max(when ?? 0, x.trashed.at);
      return o.away(when);
    },
    async disown(rel) {
      const e = await statFile(rel);
      if (e) await o.disown?.(e);
    },
    async owned(rel) {
      const e = await statFile(rel);
      return !e || (await owned([e]))(e);
    },
    async kind(rel) {
      const e = await ws.stat(at(rel));
      here();
      return !e || e.trashed ? null : e.kind === "folder" ? "folder" : "file";
    },
    async rmdir(rel) {
      here();
      const p = at(rel), e = await ws.stat(p);
      if (!e || e.kind !== "folder") return;
      // (only a folder with no file left in it, its folders' included: nothing of the person's goes with it)
      if ((await ws.list(p, { recursive: true })).some((x) => x.kind !== "folder")) throw new Error(`${p} isn't empty`);
      await ws.remove(p, { kind: e.kind, ref: e.ref, fid: e.fid, created: e.created });
    },
    async read(rel) {
      const e = await statFile(rel);
      if (!e) throw new Error(`${rel}: no such file`);
      // (every read for a push asks again: a file that isn't the account's is never sent, whatever asked for it)
      if (!(await owned([e]))(e)) throw new NotOwned(rel);
      const b = await textOf(e);
      if (b === null) throw new Error(`${rel}: its contents aren't in this browser`);
      return b;
    },
    async write(rel, bytes, expect) {
      here();
      rel = rel.normalize("NFC");
      const p = at(rel), kind = kindOf(p);
      const e = await statFile(rel);
      // (a document's own check is against the revision it writes over, below)
      if (kind === "file" || !e) await check(rel, e, expect);
      if (!e) await parents(rel);
      if (kind === "file") {
        if (e && e.kind !== "file") throw new Error(`${p} is a ${e.kind}, not a file`);
        if (e) {
          // (never over a file that isn't the account's: the sync moves such a file aside first)
          if (!(await owned([e]))(e)) throw new NotOwned(rel);
          await ws.write(p, bytes, { base: e.rev ?? 0, ...(e.fid ? { fid: e.fid } : {}), keepEmpty: true });
        }
        // (new here: made only if nothing is at its path, never over a file another tab made meanwhile; the account's)
        else await o.adopt?.(await ws.create(p, { content: bytes }));
        return;
      }
      // (a document: read as one, or left in the volume, out of this copy, if it can't be)
      let doc: unknown;
      try {
        const text = dec.decode(bytes);
        doc = kind === "notebook" ? fromFile(nameOf(p), text) : boardJson(text);
      } catch (err) {
        console.warn(`my files: ${p} isn't a ${kind} this browser can read; left in Cloud as it is:`, err);
        return "unread";
      }
      // (the revision this write made: the alias below is of that revision's text, never of a later one)
      let written: Entry, rev: number | null;
      if (e) {
        if (e.kind !== kind) throw new Error(`${p} is a ${e.kind}, not a ${kind}`);
        if (!(await owned([e]))(e)) throw new NotOwned(rel);
        // (the revision written over is the one whose text was just checked: a change since is refused by the workspace)
        const r = await ws.read(p);
        here();
        if (expect !== undefined && (await docShaOf(rel, kind, r.content)) !== expect) throw new ChangedHere(rel);
        ({ entry: written, rev } = await ws.write(p, doc, { base: r.rev, expect: { kind: e.kind, fid: e.fid, created: e.created, ref: e.ref } }));
      } else {
        written = await ws.create(p, { content: doc });
        await o.adopt?.(written);
        rev = null;
      }
      // (its text as written here, against the bytes pulled: the pair kept when they differ. Read back as this write left
      //  it: if the person saved an edit in between (another revision, or another document there), no pair is kept, so
      //  that edit counts as a change here and goes up, never taken for the text pulled)
      const a = load<Aliases>("aliases");
      delete a[rel];
      const r = await ws.read(p).catch(() => null);
      const same = !!r && r.entry.ref === written.ref && r.entry.created === written.created && (rev !== null ? r.rev === rev : r.entry.updated === written.updated);
      if (same) {
        const local = await sha256(enc.encode(kind === "notebook" ? toIpynb(r!.content) : canonical(r!.content as BoardDoc))), remote = await sha256(bytes);
        if (local !== remote) a[rel] = { local, remote };
      }
      save("aliases", a);
    },
    async remove(rel, expect) {
      here();
      const p = at(rel), e = await statFile(rel);
      if (!e) return;
      // (never a file that isn't the account's)
      if (!(await owned([e]))(e)) throw new NotOwned(rel);
      // (removed only at the revision whose text was just checked, a document's too: a change since is refused by the
      //  workspace, kept, and met by the next sync)
      let rev: number | undefined;
      if (e.kind === "file") { await check(rel, e, expect); rev = e.rev ?? 0; }
      else {
        const r = await ws.read(p);
        here();
        if (r.entry.ref !== e.ref || r.entry.created !== e.created) throw new ChangedHere(rel);
        if (expect !== undefined && (await docShaOf(rel, e.kind, r.content)) !== expect) throw new ChangedHere(rel);
        rev = r.rev;
      }
      try { await ws.remove(p, { kind: e.kind, ref: e.ref, fid: e.fid, created: e.created, rev }); }
      catch (err) { if ((err as { code?: string })?.code === "conflict") throw new ChangedHere(rel); throw err; }
    },
    async rename(from, to) {
      here();
      await parents(to);
      await ws.rename(at(from), at(to));
      [from, to] = [from.normalize("NFC"), to.normalize("NFC")];
      const a = load<Aliases>("aliases");
      if (from in a) { a[to] = a[from]; delete a[from]; save("aliases", a); }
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
