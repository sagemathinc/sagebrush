// VolumeSync's Files over one folder of the workspace (cloud-volume.ts): paths relative to the folder, data files only
// (a notebook or board in the folder is left out of the volume this week: it has no bytes of its own to sync).
// Removals go to Trash (Workspace.remove), so nothing a remote change removes is gone for good.
import type { Workspace, Entry } from "./api.ts";
import type { Files } from "./cloud-volume.ts";
import { sha256 } from "./cloud-volume.ts";

const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;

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
  // (the folders a file's path needs, made first: a remote file may be the first in its folder here. False if a file has
  // the name of one)
  const parents = async (rel: string) => {
    const segs = rel.split("/").slice(0, -1);
    for (let i = 1; i <= segs.length; i++) {
      const p = join(root, segs.slice(0, i).join("/"));
      const e = await ws.stat(p);
      if (!e) await ws.mkdir(p);
      else if (e.kind === "file") return false;
      else if (e.kind !== "folder") throw new Error(`${p} is a ${e.kind}, not a folder`);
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
  const asRead = (e: Entry) => ({ kind: e.kind, ref: e.ref, fid: e.fid, created: e.created });
  const changed = (e: unknown) => codeOf(e) === "conflict" || codeOf(e) === "missing";
  return {
    scope: JSON.stringify([workspace, generation, root, fid]),
    async list(skipped) {
      const out = new Map<string, string>();
      const entries = await ws.list(root, { recursive: true });
      await here();
      for (const e of entries) {
        const rel = relOf(e.path);
        if (rel === null || e.kind !== "file") continue;
        if (e.remote && !e.sha256) {
          skipped?.add(rel);
          continue;
        }
        out.set(rel, await shaOf(e));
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
    async write(rel, bytes, expect) {
      const p = join(root, rel);
      if (typeof expect === "string") {
        const e = await still(rel, expect);
        if (!e) return false;
        return ws.write(p, bytes, { base: e.rev ?? 0, expect: asRead(e) }).then(() => true, (x) => { if (changed(x)) return false; throw x; });
      }
      await here();
      if (!(await parents(rel))) {
        if (expect === undefined) throw new Error(`a folder of ${p} is a file`);
        return false;
      }
      if (expect === undefined) await ws.putFile(p, bytes);
      else {
        // (a folder left with nothing in it goes to Trash, to make room; looked into as it goes, holding the lock)
        const e = await ws.stat(p);
        if (e?.kind === "folder") {
          const empty = async () => (await ws.list(p, { recursive: true })).every((x) => x.kind === "folder");
          try {
            await ws.remove(p, asRead(e), undefined, { still: empty });
          } catch (x) {
            if (changed(x)) return false;
            throw x;
          }
        }
        try {
          await ws.create(p, { content: bytes });
        } catch (x) {
          // (a file or folder made there meanwhile; a name taken in any other way is an error, as before)
          if (codeOf(x) === "exists" && ["file", "folder"].includes((await ws.stat(p))?.kind as string)) return false;
          throw x;
        }
      }
      return true;
    },
    async remove(rel, expect) {
      const p = join(root, rel);
      if (expect === undefined) {
        await here();
        const e = await ws.stat(p);
        if (e) await ws.remove(p, asRead(e));
        return true;
      }
      const e = await still(rel, expect);
      if (!e) return false;
      return ws.remove(p, { ...asRead(e), rev: e.rev ?? 0 }).then(() => true, (x) => { if (changed(x)) return false; throw x; });
    },
    async rename(from, to, expect) {
      const e = await still(from, expect);
      if (!e) return "changed";
      if (!(await parents(to))) return "taken";
      try {
        await ws.rename(join(root, from), join(root, to), { expect: { ...asRead(e), rev: e.rev ?? 0 } });
      } catch (x) {
        if (changed(x)) return "changed";
        if (codeOf(x) === "exists" && (await ws.stat(join(root, to)))) return "taken";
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
