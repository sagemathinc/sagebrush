// VolumeSync's Files over one folder of the workspace (cloud-volume.ts): paths relative to the folder, data files only
// (a notebook or board in the folder is left out of the volume this week: it has no bytes of its own to sync; one made
// from a file of the volume is that file's no more, and the volume keeps the file).
// Removals go to Trash (Workspace.remove), so nothing a remote change removes is gone for good.
import type { Workspace, Entry } from "./api.ts";
import type { Files } from "./cloud-volume.ts";
import { sha256 } from "./cloud-volume.ts";
import { kindOf, parentOf } from "./paths.ts";

export const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;
/** An entry as the workspace's changes are told it: this very one, or refused. */
export const asRead = (e: Entry) => ({ kind: e.kind, ref: e.ref, fid: e.fid, created: e.created });
/** Files.version: which entry it is, how often it was written (a document says that itself: a page saves it more often than it
 *  moves its entry's time), and when it was last changed or moved (into Trash and out of it too, which leaves the rest as it
 *  was), or any folder it is in was: what is in one goes with it, and its own entry says nothing of that. `folders`: those
 *  looked at already. */
export async function versionIn(ws: Pick<Workspace, "stat" | "contents">, e: Entry, folders = new Map<string, number>()): Promise<string> {
  const { rev } = e.kind === "file" || e.remote ? e : ((await ws.contents(e)) as { rev?: number } | undefined) ?? {}, is = [e.ident ?? e.fid ?? e.ref, rev ?? 0, e.updated ?? 0];
  for (let d = parentOf(e.path); d !== "/"; d = parentOf(d)) {
    if (!folders.has(d)) folders.set(d, (await ws.stat(d))?.updated ?? 0);
    is.push(folders.get(d)!);
  }
  return is.join(" ");
}
/** Whether a change was refused for the entry isn't, or isn't as, it was. */
export const changed = (e: unknown) => codeOf(e) === "conflict" || codeOf(e) === "missing";
// (a folder left with nothing in it goes to Trash, to make room; looked into as it goes, holding the lock. False if
// there is something in it)
export const dropEmpty = async (ws: Workspace, e: Entry) => {
  const still = async () => (await ws.list(e.path, { recursive: true })).every((x) => x.kind === "folder");
  return ws.remove(e.path, asRead(e), undefined, { still }).then(() => true, (x) => { if (changed(x)) return false; throw x; });
};
// (`make`, which the workspace refuses where a name that looks the same is taken: an empty folder of that name makes
// way, unless `way` is false; anything else is false. An error if the name isn't taken by anything seen here)
export const makeAt = async (ws: Workspace, p: string, make: () => Promise<unknown>, way = true): Promise<boolean> => {
  for (let again = true; ; again = false) {
    try {
      await make();
      return true;
    } catch (x) {
      if (codeOf(x) !== "exists") throw x;
      if (await ws.stat(p)) return false;
      const cut = p.lastIndexOf("/");
      const like = (await ws.list(p.slice(0, cut) || "/")).find((e) => e.path !== p && e.path.lastIndexOf("/") === cut && e.path.normalize("NFC") === p.normalize("NFC"));
      if (!like) throw x;
      if (!way || !again || like.kind !== "folder" || !(await dropEmpty(ws, like))) return false;
    }
  }
};

/** A file's bytes as the workspace takes them for its name: a notebook's or a board's, the document they are, or null if
 *  they aren't one. */
const contentOf = (path: string, bytes: Uint8Array): unknown => {
  if (kindOf(path) === "file") return bytes;
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
};

const join = (folder: string, rel: string) => (folder === "/" ? "/" : folder + "/") + rel;

/** `folder` is the folder's entry as the workspace gives it (stat or mkdir): the base belongs to that folder, so a
 *  folder made again at the same path starts fresh, and one moved or replaced while syncing stops the sync. */
export function workspaceFiles(ws: Workspace, folder: Pick<Entry, "path" | "fid">): Files {
  const root = folder.path.replace(/\/+$/, "") || "/";
  const fid = folder.fid;
  if (root !== "/" && !fid) throw new Error(`${root} has no folder id: its sync base couldn't be told from another's`);
  const { workspace, generation } = ws.identity;
  const prefix = root === "/" ? "/" : root + "/";
  const relOf = (p: string) => (p.startsWith(prefix) ? p.slice(prefix.length) : null);
  const bytesOf = async (e: Entry): Promise<Uint8Array> => {
    const b = await ws.contents(e);
    if (b instanceof Uint8Array) return b;
    if (b instanceof ArrayBuffer) return new Uint8Array(b);
    if (typeof b === "string") return new TextEncoder().encode(b);
    throw new Error(`${e.path}: its bytes aren't here`);
  };
  const shaOf = async (e: Entry) => e.sha256 ?? (await sha256(await bytesOf(e)));
  // (the folders a file's path needs, made first: a remote file may be the first in its folder here. False if something
  // else has the name of one)
  const parents = async (rel: string) => {
    for (let i = rel.indexOf("/"); i > 0; i = rel.indexOf("/", i + 1)) {
      const p = join(root, rel.slice(0, i));
      const e = await ws.stat(p);
      if (e ? e.kind !== "folder" : !(await makeAt(ws, p, () => ws.mkdir(p)))) return false;
    }
    return true;
  };
  // (before every read and write: a missing folder reads as "no files", which a sync would push as deletions, and a
  // write would make it again; only the workspace root is always there)
  const here = async () => {
    if (ws.identity.workspace !== workspace || ws.identity.generation !== generation)
      throw new Error("the drive's workspace has changed");
    if (root === "/") return;
    const dir = await ws.stat(root);
    if (!dir || dir.kind !== "folder" || dir.fid !== fid) throw new Error(`the drive's folder is missing or has been replaced: ${root}`);
  };
  // (the entry at rel, if it's a file with these bytes. The change that follows names this very entry and revision, which
  // the workspace checks holding its lock: no edit, from here or another tab, fits in between)
  const still = async (rel: string, sha: string): Promise<Entry | null> => {
    const e = await ws.stat(join(root, rel));
    await here();
    return e && e.kind === "file" && (await shaOf(e)) === sha ? e : null;
  };
  const version = async (rel: string) => {
    await here();
    const e = await ws.stat(join(root, rel));
    return e && e.kind !== "folder" ? versionIn(ws, e) : null;
  };
  return {
    scope: JSON.stringify([workspace, generation, root, fid]),
    lookalikes: true,
    unsynced: (rel) => kindOf(rel) !== "file",
    async list(skipped, others, _apart, _idents, _marks, _empty, _back, bad) {
      const out = new Map<string, string>();
      const entries = await ws.list(root, { recursive: true });
      await here();
      for (const e of entries) {
        const rel = relOf(e.path);
        if (rel === null || e.kind === "folder") continue;
        if (e.kind !== "file") {
          others?.add(rel);
          continue;
        }
        if (e.remote && !e.sha256) {
          skipped?.add(rel);
          continue;
        }
        try { out.set(rel, await shaOf(e)); } catch (x) { if (!bad) throw x; await here(); bad.set(rel, x); skipped?.add(rel); }
      }
      return out;
    },
    async sha(rel) {
      const e = await ws.stat(join(root, rel));
      await here();
      return e && e.kind === "file" ? shaOf(e) : null;
    },
    async read(rel) {
      const e = await ws.stat(join(root, rel));
      await here();
      if (!e || e.kind !== "file") throw new Error(`${rel}: no such file`);
      return bytesOf(e);
    },
    async write(rel, bytes, expect, _ident, is) {
      const p = join(root, rel);
      if (typeof expect === "string") {
        const e = await still(rel, expect);
        // (asked after `e` was read: a save since then is another revision than the one named here)
        if (!e || (is !== undefined && (await version(rel)) !== is)) return false;
        return ws.write(p, bytes, { base: e.rev ?? 0, expect: asRead(e) }).then(() => true, (x) => { if (changed(x)) return false; throw x; });
      }
      await here();
      if (!(await parents(rel))) {
        if (expect === undefined) throw new Error(`a folder of ${p} is something else`);
        return false;
      }
      if (expect === undefined) await ws.putFile(p, bytes);
      else {
        const e = await ws.stat(p);
        if (e && (e.kind !== "folder" || !(await dropEmpty(ws, e)))) return false;
        const content = contentOf(p, bytes);
        if (content === null) return false;
        try {
          return await makeAt(ws, p, () => ws.create(p, { content }));
        } catch (x) {
          // (not the notebook or board their name says: only the volume keeps them)
          if (codeOf(x) === "invalid" && kindOf(p) !== "file") return false;
          throw x;
        }
      }
      return true;
    },
    version,
    async remove(rel, expect, is) {
      const p = join(root, rel);
      if (expect === undefined) {
        await here();
        const e = await ws.stat(p);
        if (e) await ws.remove(p, asRead(e));
        return true;
      }
      const e = await still(rel, expect);
      if (!e) return false;
      // (…and that it is the very file `is`, asked holding that lock)
      return ws.remove(p, { ...asRead(e), rev: e.rev ?? 0 }, undefined, is === undefined ? {} : { still: async () => (await version(rel)) === is }).then(() => true, (x) => { if (changed(x)) return false; throw x; });
    },
    async rename(from, to, expect) {
      const e = await still(from, expect);
      if (!e) return "changed";
      if (!(await parents(to))) return "taken";
      try {
        await ws.rename(join(root, from), join(root, to), { expect: { ...asRead(e), rev: e.rev ?? 0 } });
      } catch (x) {
        if (changed(x)) return "changed";
        if (codeOf(x) === "exists") return "taken";
        throw x;
      }
      return "done";
    },
    watch(f) {
      return ws.watch((c) => {
        if (c.ops.some((op) => relOf(op.path) !== null || (op.to !== undefined && relOf(op.to) !== null))) f();
      });
    },
  };
}
