// sb cloud in the browser (prototype): the page's side of a worker's mediated file operations
// (web/term-sync.ts, web/shims/fs.ts mediate()) for an sb cloud volume, read-only. No change to the protocol or to
// fs.ts: the worker asks the page, as it does for a cocalc.ai project's files, and the page answers these paths from
// the volume (client.mjs: the trees on the path, then only the chunks under each read), asynchronously, while the
// worker waits.
//
// routeByMount(mount, volumeHandler, fallback): requests whose paths are under `mount` go to the volume; all others to
// `fallback` (the handler there today), unchanged. A rename, or any change, touching the mount is refused: read-only.
import type { Handler, Handled, Header } from "../term-sync.ts";

type Volume = {
  head: { snapshot: string };
  node(rel: string): Promise<any>;
  read(rel: string, offset: number, length: number): Promise<Uint8Array>;
};

const err = (code: string, message: string): Handled => ({ error: { code, message } });
const under = (p: unknown, mount: string): p is string => typeof p === "string" && (p === mount || p.startsWith(mount + "/"));

/** A stable file identity for the protocol's fid (at most 128 characters): the snapshot and the path. */
async function fidOf(snapshot: string, rel: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(snapshot + "\0" + rel)));
  return "sb:" + [...h.slice(0, 24)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The read-only handler for a volume mounted at `mount` (an absolute path, no trailing slash). */
export function volumeHandler(mount: string, v: Volume): Handler {
  const relOf = (p: string) => (p === mount ? "" : p.slice(mount.length + 1));
  const nodeAt = async (p: string): Promise<any | null> => {
    try {
      return await v.node(relOf(p));
    } catch {
      return null;
    }
  };
  return async (h: Header): Promise<Handled> => {
    const a = h.args as any;
    const p: string = a.path ?? a.from;
    switch (h.op) {
      case "stat": {
        const n = await nodeAt(p);
        if (!n) return err("ENOENT", `no ${p}`);
        const dir = n.type === "dir";
        return { json: { kind: dir ? "folder" : "file", size: dir ? 0 : n.size ?? 0, mtime: Date.parse(n.mtime) || 0, fid: await fidOf(v.head.snapshot, relOf(p)), rev: 0 } };
      }
      case "list": {
        const n = await nodeAt(p);
        if (!n) return err("ENOENT", `no ${p}`);
        if (n.type !== "dir") return err("ENOTDIR", `${p} isn't a folder`);
        const kids = await (v as any).tree(n.subtree);
        return { json: kids.nodes.filter((x: any) => x.type === "dir" || x.type === "file").map((x: any) => x.name) };
      }
      case "open": {
        const n = await nodeAt(p);
        if (!n) return err("ENOENT", `no ${p}`);
        if (n.type === "dir") return err("EISDIR", `${p} is a folder`);
        if (n.type !== "file") return err("EACCES", `${p} isn't a regular file`);
        return { json: { fid: await fidOf(v.head.snapshot, relOf(p)), rev: 0, size: n.size ?? 0 } };
      }
      case "read": {
        // (the fid names the version opened: this view is one snapshot, so it holds while the path does)
        if (a.fid !== (await fidOf(v.head.snapshot, relOf(p)))) return err("EBADF", `${p}: not the file opened`);
        const n = await nodeAt(p);
        if (!n || n.type !== "file") return err("EBADF", `${p}: the file was removed`);
        return { bytes: await v.read(relOf(p), a.pos, a.max) };
      }
      default:
        // (openw, write, mkdir, remove, rename, access for writing: a volume mounted here is read-only for now)
        return err("EROFS", `${p}: the sb cloud volume is mounted read-only`);
    }
  };
}

/** Route a worker's requests: paths under `mount` to `volume`, all others to `fallback`, unchanged. */
export function routeByMount(mount: string, volume: Handler, fallback: Handler): Handler {
  return async (h: Header): Promise<Handled> => {
    const a = h.args as any;
    const inside = [a?.path, a?.from, a?.to].filter((x) => x !== undefined).map((x) => under(x, mount));
    if (inside.length > 0 && inside.every(Boolean)) return volume(h);
    if (inside.some(Boolean)) return err("EROFS", "a change between the sb cloud volume and other files: the volume is mounted read-only");
    return fallback(h);
  };
}
