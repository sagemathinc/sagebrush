// VolumeSync's Files (cloud-volume.ts) over this browser's whole workspace, as My files' local copy (my-files.ts): data
// files, notebooks and boards, each by its path from the workspace's top ("a/b.ipynb", no leading "/"). Trash isn't in
// it (the workspace's list leaves Trash out), nor what the person hasn't moved into My files yet (`held`, by identity).
//
// A notebook goes to the volume as its .ipynb text, a board as its .board.json text (what Download writes): the volume
// holds files any tool can read, the same bytes a host's folder or the CLI would. A document pulled from the volume is
// written back as a document (an .ipynb read as a notebook, a .board.json as a board). Its text written here again may
// not be byte for byte the bytes pulled (another tool's .ipynb, say): the pair is kept (`aliases`), so a document only
// pulled is never pushed back as if changed here. A document whose bytes this browser can't read as one is left in the
// volume as it is and out of this copy (`unreadable`), never taken as removed here.
//
// Every write and removal a sync applies is checked against what the sync last saw (`expect`) under the entry's own
// revision, so an edit made here a moment before is refused, kept, and met by the next sync; a removal goes to Trash.
import type { Workspace, Entry } from "./api";
import type { Bytes } from "./cloud-core";
import type { Files, BaseStore } from "./cloud-volume";
import { sha256 } from "./cloud-volume";
import { kindOf, nameOf } from "./paths";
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
const relOf = (p: string) => (p.startsWith("/") && p.length > 1 ? p.slice(1) : null);
/** The identity a held file is kept by: its own (a data file's fid, a document's ref), else its path when it has none. */
export const identOf = (e: Pick<Entry, "ident" | "fid" | "ref" | "path">) => e.ident ?? e.fid ?? e.ref ?? "path:" + e.path;

type Aliases = Record<string, { local: string; remote: string }>;
type Unreadable = Record<string, string>;

export type MyFilesOptions = {
  /** identities not in My files yet (the files from before, until the person moves them) */
  held?: () => ReadonlySet<string>;
  /** where the aliases and the unreadable documents are kept (the page's localStorage by default) */
  store?: BaseStore;
  /** this copy's own key in `store` (the volume's id and the workspace's identity: another volume or workspace starts afresh) */
  scope: string;
};

export function myFilesFiles(ws: Workspace, o: MyFilesOptions): Files & { held(): ReadonlySet<string> } {
  const { workspace, generation } = ws.identity;
  const store: BaseStore | null = o.store ?? (typeof localStorage === "undefined" ? null : { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) });
  const held = o.held ?? (() => new Set<string>());
  const key = (what: string) => `sagebrush-myfiles-${what}:${o.scope}`;
  const load = <T extends object>(what: string): T => {
    try { const v = JSON.parse(store?.get(key(what)) ?? "null"); return v && typeof v === "object" ? Object.assign(Object.create(null), v) : Object.create(null); }
    catch { return Object.create(null); }
  };
  const save = (what: string, v: object) => { try { store?.set(key(what), JSON.stringify(v)); } catch (e) { console.warn("my files:", e); } };
  // (a document's text's SHA-256 by its identity and last change: read once per change, not at every sync)
  const docSha = new Map<string, string>();
  const here = () => {
    if (ws.identity.workspace !== workspace || ws.identity.generation !== generation) throw new Error("this browser's workspace has changed");
    if (ws.quarantined) throw new Error("this browser's storage needs attention first (see Storage)");
  };
  const textOf = async (e: Entry): Promise<Uint8Array | null> => {
    const c = await ws.contents(e);
    if (c === undefined) return null;
    if (e.kind === "file") {
      if (c instanceof Uint8Array) return c;
      if (c instanceof ArrayBuffer) return new Uint8Array(c);
      if (typeof c === "string") return enc.encode(c);
      throw new Error(`${e.path}: its bytes aren't here`);
    }
    if (e.kind === "notebook") return enc.encode(toIpynb(c));
    if (e.kind === "board") return enc.encode(canonical(((c as { doc?: BoardDoc }).doc ?? c) as BoardDoc));
    return null;
  };
  // (an entry's SHA-256 as the volume should see it: an alias's remote one for a document only pulled; null when its
  //  contents aren't in this browser)
  const shaOf = async (e: Entry): Promise<string | null> => {
    if (e.kind === "file" && e.sha256) return e.sha256;
    const k = `${identOf(e)}\u0000${e.updated}\u0000${e.rev ?? ""}`;
    let s = docSha.get(k) ?? null;
    if (s === null) {
      const b = await textOf(e);
      if (b === null) return null;
      s = await sha256(b);
      if (e.kind !== "file") docSha.set(k, s);
    }
    const rel = relOf(e.path), a = rel === null ? undefined : load<Aliases>("aliases")[rel];
    return a && a.local === s ? a.remote : s;
  };
  const statFile = async (rel: string): Promise<Entry | null> => {
    const e = await ws.stat(abs(rel));
    here();
    return e && e.kind !== "folder" ? e : null;
  };
  // (the folders a path needs, made first: a pulled file may be the first in its folder here)
  const parents = async (rel: string) => {
    const parts = rel.split("/").slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const d = abs(parts.slice(0, i).join("/")), x = await ws.stat(d);
      if (!x) await ws.mkdir(d);
      else if (x.kind !== "folder") throw new Error(`${d} is a ${x.kind}, not a folder`);
    }
  };
  const check = async (rel: string, e: Entry | null, expect: string | null | undefined) => {
    if (expect === undefined) return;
    const now = e ? await shaOf(e) : null;
    if (now !== expect) throw new ChangedHere(rel);
  };
  return {
    scope: JSON.stringify(["my-files", workspace, generation, o.scope]),
    held,
    async list(skipped) {
      const out = new Map<string, string>();
      const entries = await ws.list("/", { recursive: true });
      here();
      const h = held();
      for (const e of entries) {
        const rel = relOf(e.path);
        if (rel === null || e.kind === "folder" || e.trashed) continue;
        if (DRIVE_FOLDER.test(rel)) { skipped?.add(rel); continue; }
        // (held, or not here: neither sent nor taken as removed, and its name never taken by a conflict copy)
        // (a file whose contents are on another device (the workspace sync's, never fetched) or missing here: not here
        //  to send, and never taken as removed either)
        if (h.has(identOf(e)) || e.remote || e.missing) { skipped?.add(rel); continue; }
        const s = await shaOf(e);
        if (s === null) { skipped?.add(rel); continue; }
        out.set(rel, s);
      }
      for (const rel of Object.keys(load<Unreadable>("unreadable"))) if (!out.has(rel)) skipped?.add(rel);
      return out;
    },
    async sha(rel) {
      const e = await statFile(rel);
      if (e) return shaOf(e);
      return load<Unreadable>("unreadable")[rel] ?? null;
    },
    async read(rel) {
      const e = await statFile(rel);
      if (!e) throw new Error(`${rel}: no such file`);
      const b = await textOf(e);
      if (b === null) throw new Error(`${rel}: its contents aren't in this browser`);
      return b;
    },
    async write(rel, bytes, expect) {
      here();
      const p = abs(rel), kind = kindOf(p);
      const e = await statFile(rel);
      // (a document's own check is against the revision it writes over, below)
      if (kind === "file" || !e) await check(rel, e, expect);
      if (!e) await parents(rel);
      if (kind === "file") {
        if (e && e.kind !== "file") throw new Error(`${p} is a ${e.kind}, not a file`);
        if (e) await ws.write(p, bytes, { base: e.rev ?? 0, ...(e.fid ? { fid: e.fid } : {}), keepEmpty: true });
        // (new here: made only if nothing is at its path, never over a file another tab made meanwhile)
        else await ws.create(p, { content: bytes });
        return;
      }
      // (a document: read as one, or left in the volume, out of this copy, if it can't be)
      let doc: unknown;
      try {
        const text = dec.decode(bytes);
        doc = kind === "notebook" ? fromFile(nameOf(p), text) : boardJson(text);
      } catch (err) {
        console.warn(`my files: ${p} isn't a ${kind} this browser can read; left in Cloud as it is:`, err);
        const u = load<Unreadable>("unreadable");
        u[rel] = await sha256(bytes);
        save("unreadable", u);
        return;
      }
      let written: Entry;
      if (e) {
        if (e.kind !== kind) throw new Error(`${p} is a ${e.kind}, not a ${kind}`);
        // (the revision written over is the one whose text was just checked: a change since is refused by the workspace)
        const r = await ws.read(p);
        here();
        if (expect !== undefined) {
          const text = enc.encode(kind === "notebook" ? toIpynb(r.content) : canonical(r.content as BoardDoc));
          const s = await sha256(text), al = load<Aliases>("aliases")[rel];
          if ((al && al.local === s ? al.remote : s) !== expect) throw new ChangedHere(rel);
        }
        written = (await ws.write(p, doc, { base: r.rev, expect: { kind: e.kind, fid: e.fid, created: e.created, ref: e.ref } })).entry;
      } else written = await ws.create(p, { content: doc });
      const u = load<Unreadable>("unreadable");
      if (rel in u) { delete u[rel]; save("unreadable", u); }
      // (its text as written here, against the bytes pulled: the pair kept when they differ)
      const now = await textOf((await ws.stat(p)) ?? written);
      const local = now ? await sha256(now) : null, remote = await sha256(bytes);
      const a = load<Aliases>("aliases");
      if (local && local !== remote) a[rel] = { local, remote };
      else delete a[rel];
      save("aliases", a);
    },
    async remove(rel, expect) {
      here();
      const p = abs(rel), e = await statFile(rel);
      if (!e) {
        const u = load<Unreadable>("unreadable");
        if (rel in u) { delete u[rel]; save("unreadable", u); }
        return;
      }
      await check(rel, e, expect);
      const rev = e.kind === "file" ? e.rev : undefined;
      await ws.remove(p, { kind: e.kind, ref: e.ref, fid: e.fid, created: e.created, ...(rev !== undefined ? { rev } : {}) });
    },
    async rename(from, to) {
      here();
      await parents(to);
      await ws.rename(abs(from), abs(to));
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
