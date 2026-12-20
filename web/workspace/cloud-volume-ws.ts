// VolumeSync's Files over one folder of the workspace (cloud-volume.ts): paths relative to the folder, data files only
// (a notebook or board in the folder is left out of the volume this week: it has no bytes of its own to sync).
// Removals go to Trash (Workspace.remove), so nothing a remote change removes is gone for good.
import type { Workspace, Entry } from "./api.ts";
import type { Files } from "./cloud-volume.ts";
import { sha256 } from "./cloud-volume.ts";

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
  // (the folders a file's path needs, made first: a remote file may be the first in its folder here)
  const parents = async (rel: string) => {
    const segs = rel.split("/").slice(0, -1);
    for (let i = 1; i <= segs.length; i++) {
      const p = join(root, segs.slice(0, i).join("/"));
      const e = await ws.stat(p);
      if (!e) await ws.mkdir(p);
      else if (e.kind !== "folder") throw new Error(`${p} is a ${e.kind}, not a folder`);
    }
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
    async write(rel, bytes) {
      await here();
      await parents(rel);
      await ws.putFile(join(root, rel), bytes);
    },
    async remove(rel) {
      await here();
      const p = join(root, rel), e = await ws.stat(p);
      if (e) await ws.remove(p, { kind: e.kind, ref: e.ref, fid: e.fid, created: e.created });
    },
    async rename(from, to) {
      await here();
      await parents(to);
      await ws.rename(join(root, from), join(root, to));
    },
    watch(f) {
      return ws.watch((c) => {
        if (c.ops.some((op) => relOf(op.path) !== null || (op.to !== undefined && relOf(op.to) !== null))) f();
      });
    },
  };
}
