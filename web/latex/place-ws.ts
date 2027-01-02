// A .tex in a place (a host's folders, or Cloud's My files) in the LaTeX editor's own page (William, Dec 19: "I just
// tried latex and again all the controls are missing"): the page (page.ts mount) binds to a workspace, and this is one,
// for the one document, over the Agents page's own connection to that place. The editor's page runs in a frame of the
// Agents page (/tex-frame/?tex=<fid>&place=1&embed=1, this site's own); each read, write, stat and listing is asked of the
// page around it by message (placeBridge below), which does it with the place's own verbs (fs.read, fs.write with
// etags, ... on a host; My files' volume) and only for the document's folder and what is under it. Compiling stays here,
// in this browser: the files a document reads (\input, \include, its pictures, its results) are read the same way, from
// its folder on that host or in Cloud.
//
// The workspace's terms, as the page uses them: an entry's `fid` (the document's as the page around gives it, the same
// each time it's opened: the editor's drafts are found by it; another path's one per page), its `rev` (a number per
// version: of the place's etag, or, where it has none, of the bytes' hash, so a version has the same one in every page:
// a draft names the version it was made on) and its `updated` (the same); a write over a revision that isn't the place's
// now is a conflict, as a workspace's is.

import type { TextHistoryOptions } from "../timetravel/text-history";

/** The frame and the page are of the same origin. The page supplies just this document's history
 *  on its frame so it can check ownership synchronously and wait for the editor to close an old history. */
export type PlaceHistory = Pick<TextHistoryOptions, "key" | "ready" | "another" | "who" | "earlier" | "had" | "saved" | "mine" | "clearCheck">;
export type PlaceFrame = HTMLIFrameElement & { placeHistory?: PlaceHistory };

/** The place's verbs, asked of the page around the frame. */
export type PlaceBridge = {
  /** what the page knows of the document: its path in the place, and the File menu's items there */
  hello(): Promise<PlaceInfo>;
  /** `now`: as the place itself has it now, never from anything kept (the place away: an error) */
  read(path: string, now?: boolean): Promise<{ bytes: Uint8Array; etag?: string } | null>;
  stat(path: string): Promise<{ etag?: string; size?: number; kind?: string } | null>;
  write(path: string, bytes: Uint8Array, o: { etag?: string; create?: boolean }): Promise<{ etag?: string; conflict?: boolean; exists?: boolean }>;
  list(path: string): Promise<{ name: string; kind: string; size?: number }[]>;
  /** an action of the page around (its terminal, its Files, its History, a copy of the address) */
  act(what: string): void;
  /** told when a file of the place changed (by anyone: this page's own writes too) */
  onChange(f: (path: string) => void): () => void;
  /** a verb of this browser's own files' workspace, and what changes there (pageWorkspace) */
  files(verb: string, args: unknown[]): Promise<any>;
  onOps(f: (ops: FileOp[]) => void): () => void;
};
export type PlaceInfo = {
  path: string; address: string; place: string; label: string;
  /** the actions the page offers for it: "terminal", "files", "history" */
  acts: { key: string; label: string; title: string }[];
  /** the document's own id (16 hex), the same each time it's opened there (none: the frame's stands for it) */
  doc?: string;
  /** a file of this browser's own: its id in the workspace there, which is asked for it by that id (pageWorkspace) */
  file?: string;
};
/** What a change did, of an operation of the workspace's (api.ts Op), as much as the editor asks */
export type FileOp = { path: string; to?: string; fid?: string; by?: string; origin?: string };
/** The workspace's verbs the page around does for the editor of a file of this browser's own. */
export const FILE_VERBS = ["pathOfFile", "stat", "readUpTo", "write", "createByPerson", "keepVersion", "list"] as const;

const err = (code: string, message: string) => Object.assign(new Error(message), { code });
const hash = (b: Uint8Array) => { let h = 2166136261 >>> 0; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619) >>> 0; return `h:${b.length}:${h.toString(16)}`; };

const fnv = (t: string, h: number) => { for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619) >>> 0; return h >>> 0; };

/** The workspace the LaTeX page binds to, for the document `fid` at `info.path` in the place `bridge` reaches. */
export function placeWorkspace(bridge: PlaceBridge, fid: string, info: PlaceInfo) {
  const docPath = info.path;
  const folder = docPath.slice(0, docPath.lastIndexOf("/")) || "/";
  const inside = (p: string) => p === docPath || p.startsWith(folder === "/" ? "/" : folder + "/");
  // (each path's own fid: the document's the page was given; another's, made once here)
  const fids = new Map<string, string>([[docPath, fid]]);
  const fidOf = (p: string) => { let f = fids.get(p); if (!f) { f = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, "0")).join(""); fids.set(p, f); } return f; };
  // (each version seen, its number: of the place's etag (or hash) alone, and back)
  const revs = new Map<string, number>(), tags = new Map<number, string>();
  const revOf = (tag: string) => {
    let r = revs.get(tag);
    if (r === undefined) { r = (fnv(tag, 2166136261) & 0xfffff) * 2 ** 32 + fnv(tag, 3339675911) + 1; while (tags.has(r)) r++; revs.set(tag, r); tags.set(r, tag); }
    return r;
  };
  const entryOf = (p: string, tag: string, size: number) => ({ path: p, kind: "file" as const, ref: p, size, created: 0, updated: revOf(tag), rev: revOf(tag), fid: fidOf(p) });
  // (the version each path was last read or written as: its etag, for a write over it)
  const lastTag = new Map<string, string>();
  // (every path this page asked about, there or not: a file made where the document looked for one is noticed too)
  const looked = new Set<string>([docPath]);
  const watchers = new Set<(c: { ops: { path: string; fid?: string; by?: string; origin?: string }[] }) => void>();
  // (a change told of a file, or of its folder (a host tells a folder's): an op for it, or for each file of that folder,
  //  and of those in it, this page has read, so what reads them (the document, its inputs, its pictures) looks again)
  bridge.onChange((p) => {
    const paths = looked.has(p) ? [p] : [...looked].filter((x) => x.startsWith(p === "/" ? p : p + "/"));
    if (!paths.length) return;
    const ops = paths.map((x) => ({ path: x, fid: fids.get(x), by: "agent:elsewhere" })); // (it doesn't say who)
    for (const f of watchers) f({ ops });
  });
  const tagOfRead = (r: { bytes: Uint8Array; etag?: string }) => r.etag ?? hash(r.bytes);
  return {
    // (no agent of its own in the pane: the Agents page's is the one)
    async agentGrants() { return {}; },
    async pathOfFile(f: string) {
      if (f !== fid) return { ok: false as const, why: "missing" };
      const st = await bridge.stat(docPath).catch(() => null);
      if (!st) return { ok: false as const, why: "missing" };
      return { ok: true as const, path: docPath, entry: entryOf(docPath, st.etag ?? "s:" + (st.size ?? 0), st.size ?? 0) };
    },
    async stat(p: string) {
      if (!inside(p)) return undefined;
      looked.add(p);
      const st = await bridge.stat(p).catch(() => null);
      if (!st) return undefined;
      if (st.kind === "dir") return { path: p, kind: "folder" as const, ref: null, created: 0, updated: 0, fid: fidOf(p) };
      // (no etag from the place (My files): its size, the same for each look at it until it changes)
      return entryOf(p, st.etag ?? "s:" + (st.size ?? 0), st.size ?? 0);
    },
    async readUpTo(p: string, max: number) {
      if (!inside(p)) throw err("forbidden", `${p} isn't in this document's folder`);
      looked.add(p);
      const r = await bridge.read(p);
      if (!r) throw err("missing", `${p} isn't there`);
      if (r.bytes.length > max) throw err("limit", `${p} is larger than ${max} bytes`);
      const tag = tagOfRead(r);
      lastTag.set(p, tag);
      return { entry: entryOf(p, tag, r.bytes.length), content: r.bytes };
    },
    async write(p: string, bytes: Uint8Array, o: { fid?: string; base?: number } = {}) {
      if (!inside(p)) throw err("forbidden", `${p} isn't in this document's folder`);
      const tag = o.base !== undefined ? tags.get(o.base) : undefined;
      const etag = tag && !tag.startsWith("h:") && !tag.startsWith("s:") ? tag : undefined;
      // (a place without etags: the version read is compared here, by its bytes' hash, before it's written over)
      if (o.base !== undefined && !etag && tag?.startsWith("h:")) {
        const now = await bridge.read(p);
        if (now && hash(now.bytes) !== tag) throw err("conflict", "changed since it was read");
      }
      const w = await bridge.write(p, bytes, etag ? { etag } : {});
      if (w.conflict) throw err("conflict", "changed since it was read");
      const t = w.etag ?? hash(bytes);
      lastTag.set(p, t);
      return { ...entryOf(p, t, bytes.length) };
    },
    async createByPerson(p: string, o: { content?: Uint8Array } = {}) {
      if (!inside(p)) throw err("forbidden", `${p} isn't in this document's folder`);
      const bytes = o.content ?? new Uint8Array();
      const w = await bridge.write(p, bytes, { create: true });
      if (w.exists) throw err("exists", `${p} is there already`);
      if (w.conflict) throw err("conflict", "changed meanwhile");
      const t = w.etag ?? hash(bytes);
      lastTag.set(p, t);
      return entryOf(p, t, bytes.length);
    },
    async list(p: string) {
      // (the document's own folder is listed too: a Run is given what its code names there, and the .tex itself, so that the
      //  folder it runs in is there)
      if (!inside(p) && p !== folder && p !== "/") return [];
      const at = p === "/" ? folder : p;
      return (await bridge.list(at).catch(() => [])).map((e) => ({ path: (at === "/" ? "" : at) + "/" + e.name, kind: e.kind === "dir" ? "folder" : "file", ref: null, size: e.size, created: 0, updated: 0 }));
    },
    // (a rename of the document from its title: not here (the pane has the Files tree for that))
    async rename() { throw err("unsupported", "rename it in Files"); },
    // (a text kept as a version of the file: a place takes none of this page's, so it's a file beside it: its name)
    async keepVersion(e: { path: string }, bytes: Uint8Array): Promise<string> {
      const ext = /\.[^./]*$/.exec(e.path)?.[0] ?? "", stem = e.path.slice(0, e.path.length - ext.length);
      for (let k = 1; k <= 50; k++) {
        const p = `${stem} (unsaved${k > 1 ? " " + k : ""})${ext}`;
        const w = await bridge.write(p, bytes, { create: true });
        if (!w.exists && !w.conflict) return p.slice(p.lastIndexOf("/") + 1);
      }
      throw err("exists", "no free name beside it");
    },
    /** The file's bytes as they are at `rev`, in a file beside it, "NAME (theirs).tex", else "(theirs 2)", … "(theirs 20)",
     *  made, never written over; one of these that has the same bytes already is that copy. Its path, once the place has
     *  said that it's there. The file at another revision by now: a conflict, and nothing is written. */
    async keepTheirs(p: string, rev: number): Promise<string> {
      const r = await bridge.read(p, true);
      if (!r || tagOfRead(r) !== tags.get(rev)) throw err("conflict", "changed since it was read");
      const ext = /\.[^./]*$/.exec(p)?.[0] ?? "", stem = p.slice(0, p.length - ext.length), same = (b: Uint8Array) => b.length === r.bytes.length && b.every((x, i) => x === r.bytes[i]);
      for (let k = 1; k <= 20; k++) {
        const to = `${stem} (theirs${k > 1 ? " " + k : ""})${ext}`, w = await bridge.write(to, r.bytes, { create: true });
        if (!w.exists && !w.conflict) return to;
        const is = await bridge.read(to, true).catch(() => null);
        // (the file itself by another name, a link: no copy of it)
        if (is && !(is.etag !== undefined && is.etag === r.etag) && same(is.bytes)) return to;
      }
      const name = stem.slice(stem.lastIndexOf("/") + 1);
      throw err("exists", `${name} (theirs)${ext} to (theirs 20) are all taken`);
    },
    watch(f: (c: any) => void) { watchers.add(f); return () => watchers.delete(f); },
    async mkdir() { throw err("unsupported", "not here"); },
    identity: { workspace: "place:" + info.place },
  };
}

/** The workspace the LaTeX page binds to, for a file of this browser's own: the one the page around has open. So the editor
 *  has the file by its id, wherever it is now, and never another that has its name; every file there, as \\input{../x}
 *  needs; and each change as it is. */
export function pageWorkspace(bridge: PlaceBridge) {
  const call = (verb: (typeof FILE_VERBS)[number]) => (...args: unknown[]) => bridge.files(verb, args);
  // (a Run's own checks, and its Stop, are functions of this page: asked as the write is sent)
  const sent = (o: any = {}) => { const { admit, signal, ...rest } = o; signal?.throwIfAborted(); admit?.(); return rest; };
  const shut = (): string | null => (globalThis as any).__sbOthersWhy?.() ?? null;
  return {
    pathOfFile: call("pathOfFile"), stat: call("stat"), readUpTo: call("readUpTo"), list: call("list"), keepVersion: call("keepVersion"),
    async write(p: string, bytes: Uint8Array, o?: object) { return bridge.files("write", [p, bytes, sent(o)]); },
    async createByPerson(p: string, o?: object) { return bridge.files("createByPerson", [p, sent(o)]); },
    watch: (f: (c: { ops: FileOp[] }) => void) => bridge.onOps((ops) => f({ ops })),
    // (as a place's, above)
    async agentGrants() { return {}; },
    async rename() { throw err("unsupported", "rename it in Files"); },
    // (another account in since that page opened them: nothing more is kept or written from here)
    get othersWhy() { return shut(); },
    get others() { return shut() !== null; },
  };
}

/** The bridge to the page around this frame (the Agents page), by message: each request answered by its id, only by
 *  that page, of this very origin; changes told by it. */
export function frameBridge(target: Window, fid: string): PlaceBridge {
  let seq = 0;
  const waiting = new Map<number, (v: any) => void>();
  const changes = new Set<(p: string) => void>(), watching = new Set<(ops: FileOp[]) => void>();
  addEventListener("message", (e: MessageEvent) => {
    if (e.source !== target || e.origin !== location.origin) return;
    const d = e.data;
    if (d?.t === "place-reply" && d.fid === fid && waiting.has(d.id)) { const f = waiting.get(d.id)!; waiting.delete(d.id); f(d); }
    else if (d?.t === "place-changed" && d.fid === fid && typeof d.path === "string") for (const f of changes) f(d.path);
    else if (d?.t === "place-ops" && d.fid === fid && Array.isArray(d.ops)) for (const f of watching) f(d.ops);
  });
  const ask = (op: string, args: Record<string, unknown> = {}): Promise<any> => new Promise((ok, no) => {
    const id = ++seq;
    waiting.set(id, (d) => (d.error ? no(Object.assign(new Error(d.error), d.code ? { code: d.code } : {})) : ok(d.value)));
    target.postMessage({ t: "place", fid, id, op, ...args }, location.origin);
  });
  return {
    hello: () => ask("hello"),
    read: (path, now) => ask("read", now ? { path, now } : { path }),
    stat: (path) => ask("stat", { path }),
    write: (path, bytes, o) => ask("write", { path, bytes, ...o }),
    list: (path) => ask("list", { path }),
    act: (what) => void ask("act", { what }).catch(() => {}),
    onChange: (f) => { changes.add(f); return () => changes.delete(f); },
    files: (verb, args) => ask("files", { verb, args }),
    onOps: (f) => { watching.add(f); return () => watching.delete(f); },
  };
}
