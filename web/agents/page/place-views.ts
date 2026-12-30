// The next UI's views of a place's file beside the chat (and in Home), ported from the Agents prototype (its
// place-file.ts and page.ts mountPlaceTexFrame): the head every file view has (its name, its place and folder, how it is,
// and Copy address), a .tex of another place in the LaTeX editor's own page (a frame, its document read and written
// through this page: web/latex/place-ws.ts), a board of another place in the board frame (/frame/board/, an opaque
// origin: its code runs there, never as this site), and what isn't text (a picture, a PDF, anything binary) shown as it
// is, read only, with Download.
import { type FileLocation, isGone } from "../../workspace/locations";
import { readOnlyWords } from "../../workspace/copied";
import { addressOf } from "../../workspace/address";
import { downloadButton, MIME, renderShownFile, type ShownFile } from "../../workspace/file-show";
import { toast } from "./dom";
import { md } from "./render";
import { askFrame, TEX_READY, filesTree, type Released } from "./files";
import { hostPlace } from "./host-kernel";
import { texKernel } from "./tex-kernel";
import { FILE_VERBS, type FileOp } from "../../latex/place-ws";
import type { Workspace } from "../../workspace/api";
import { sha256Hex } from "../../workspace/sha256-hex";
import { signedInHere } from "../../workspace/signed-in";

declare const __SB_LATEX__: boolean | undefined;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
/** What a file on the screen says while its place, which it was read from, is away: it stays as it was read. */
const awayWords = (loc: FileLocation) => `Read only · ${loc.label} isn't connected`;
const folderOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

/** Copy a file's address, said. */
export function copyAddress(t: string) {
  void navigator.clipboard.writeText(t).then(() => toast(`Copied ${t}`, 2000), () => toast("Couldn't copy"));
}

const heads = new WeakMap<Element, () => void>();
/** The heads on the page whose place may be called something else now, named again. */
export const nameHeads = () => { for (const h of document.querySelectorAll(".place-head")) heads.get(h)?.(); };
/** A file's head, as the prototype's: its name, "· place · folder", the ✎ Edit / View toggle (hidden until a view
 *  offers it), how it is (`status`), its own buttons, Copy address (its canonical address) and Reload (where given).
 *  `place`: what its place is called; a function where that may change (nameHeads). */
export function placeHead(o: { name: string; place: string | (() => string); path: string; address: string | null; extra?: string; reload?: () => void }) {
  const head = el("div", "file-path place-head");
  const status = el("span", "saved");
  const toggle = Object.assign(el("button", "mode-toggle"), { type: "button", hidden: true }) as HTMLButtonElement;
  const copyB = Object.assign(el("button", "mode-toggle place-copy", "Copy address"), { type: "button", title: o.address ?? "" }) as HTMLButtonElement;
  copyB.setAttribute("aria-label", "Copy address");
  copyB.hidden = !o.address;
  copyB.onclick = () => o.address && copyAddress(o.address);
  const reloadB = Object.assign(el("button", "mode-toggle place-reload", "Reload"), { type: "button", title: "Read it again from where it is" }) as HTMLButtonElement;
  reloadB.hidden = !o.reload;
  if (o.reload) reloadB.onclick = o.reload;
  const name = el("b", "place-name", o.name), where = el("span", "place-where");
  const named = () => { where.textContent = ` · ${typeof o.place === "string" ? o.place : o.place()} · ${folderOf(o.path)}${o.extra ? ` · ${o.extra}` : ""} `; };
  named();
  /** its file has another name now */
  const moved = (path: string, address: string | null) => { o.path = path; o.address = address; name.textContent = path.split("/").pop() || path; named(); copyB.title = address ?? ""; copyB.hidden = !address; };
  head.append(name, where, toggle, " ", status, " ", copyB, " ", reloadB);
  // (named again, where its place's name may have changed)
  if (typeof o.place === "function") heads.set(head, named);
  /** a notebook that can be shared: Share in Copy address's place (that's in its File menu) */
  const shares = (run: () => void) => {
    const b = Object.assign(el("button", "mode-toggle place-share", "Share"), { type: "button", title: "Share this notebook: a link anyone can open", onclick: run });
    b.setAttribute("aria-label", "Share");
    copyB.replaceWith(b);
  };
  return { head, moved, shares, status, toggle, copyB, reloadB, say: (t: string) => { status.textContent = t; } };
}
/** A place's file's address, as shown and copied (null: the place has none). */
export const placeAddress = (loc: FileLocation, path: string) => addressOf(loc, path);

/** Download, for a file of a place that gives them in parts (null: it doesn't): how far it is on the button itself, and in
 *  Files, where it's cancelled. */
export function placeDownload(loc: FileLocation, path: string): HTMLButtonElement | null {
  if (!loc.readInParts) return null;
  const b = Object.assign(el("button", "host-dl", "Download"), { type: "button" });
  b.onclick = async () => {
    b.style.minWidth = `${b.offsetWidth}px`;
    b.disabled = true;
    try { await filesTree()?.download({ place: loc.id, path }, false, (x) => { b.textContent = `${Math.floor(100 * x)}%`; }); }
    catch (e) { toast(`Not downloaded: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 6000); }
    finally { b.disabled = false; b.textContent = "Download"; }
  };
  return b;
}
/** A file too large to show: said, with Download. */
export function drawTooLarge(box: HTMLElement, loc: FileLocation, path: string, why: string) {
  // (said already: its Download may be on its way)
  if ((box.firstElementChild as HTMLElement | null)?.dataset.large === why) return;
  const d = placeDownload(loc, path), p = el("div", "host-pdf");
  p.dataset.large = why;
  p.append(el("p", "muted place-large", `${why[0].toUpperCase()}${why.slice(1)}.`), ...(d ? [d] : []));
  box.replaceChildren(p);
}
/** The same over a view of its own (a notebook, a frame), which stays under it as it is; `why` null: the view again. */
export function tooLargeOver(box: HTMLElement, loc: FileLocation, path: string, why: string | null) {
  const over = box.querySelector<HTMLElement>(":scope > .place-over");
  box.classList.toggle("too-large", why !== null);
  if (why === null) { over?.remove(); return; }
  const p = over ?? el("div", "place-over");
  if (!over) box.append(p);
  drawTooLarge(p, loc, path, why);
}
const isLarge = (e: unknown) => (e as { code?: string } | null)?.code === "too_large";

/** A file read to be shown: what this browser keeps of it first (locations.ts recent), then the place's if that's
 *  another. `give` is called once or twice; rejects if neither could be had, or the place says it can't be read (unless
 *  the place is only out of reach, and there's a kept one). `kept` false: the place's alone (what's kept is known to be older). */
async function readToShow(loc: FileLocation, path: string, kept: boolean, give: (r: { bytes: Uint8Array; version: string; copied?: true }, kept?: boolean) => void): Promise<void> {
  const k = kept ? (await loc.recent?.(path).catch(() => null)) ?? null : null;
  if (k) {
    give(k, true);
    try {
      const v = (await loc.versions([path]))[0];
      if (v && !("missing" in v) && v.version === k.version) return;
    } catch (e) { if ((e as { code?: string })?.code === "offline") return; throw e; }
  }
  give(await loc.read(path));
}

type FileHost = { text: () => string; flush: () => Promise<void>; leave?: () => Promise<boolean>; saved?: () => Promise<boolean>; release: () => Promise<Released>; dispose: () => Promise<void>; download: () => { name: string; text: string; type: string } | null };

/** how long an answer about a file of the place stands before the place is asked again, where nothing says it changed */
const STANDS_MS = 2_000;

const TEX_PAGE = "/tex-frame/";

// The editor's page takes a moment to load however small the file, so one is kept ready, out of sight: loaded when the
// page has nothing else to do, given the next .tex opened (its hello answered then), and another made after it. Moving a
// loaded frame to where it's shown needs moveBefore (elsewhere a move loads the frame again): a browser without it
// loads a page for each file, as does a file opened before the kept one is ready.
type TexFrame = { frame: HTMLIFrameElement; fid: string; asked: unknown[]; stop(): void };
let spare: { f: TexFrame; at: HTMLElement } | null = null, spareWanted = false;
const canMove = typeof Element !== "undefined" && "moveBefore" in Element.prototype;
function texFrame(): TexFrame {
  const fid = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const frame = document.createElement("iframe");
  frame.className = "tex-frame";
  frame.style.cssText = "display:block;width:100%;height:100%;border:0;background:var(--bg)";
  // (the source and the PDF side by side, beside a chat as in Home, as the prototype has it; the person's choice of view
  //  in the frame's own buttons)
  frame.src = `${TEX_PAGE}?tex=${fid}&place=1&embed=1&view=both`;
  // (what it asks before a file is given to it: hello, once)
  const asked: unknown[] = [];
  const on = (e: MessageEvent) => { if (e.source === frame.contentWindow && e.origin === location.origin && e.data?.t === "place" && e.data.fid === fid && e.data.op === "hello") asked.push(e.data.id); };
  addEventListener("message", on);
  return { frame, fid, asked, stop: () => removeEventListener("message", on) };
}
/** Keep an editor's page ready, from when the page is next idle on (host-files.ts: once a host is paired here). */
export function keepTexReady() {
  spareWanted = true;
  if (!canMove || spare || !__SB_LATEX__) return;
  const make = () => {
    if (spare || !spareWanted) return;
    const at = el("div", "tex-spare");
    at.setAttribute("aria-hidden", "true");
    at.inert = true;
    at.style.cssText = "position:fixed;left:-20000px;top:0;width:900px;height:700px;visibility:hidden";
    const f = texFrame();
    f.frame.tabIndex = -1;
    at.append(f.frame);
    document.body.append(at);
    spare = { f, at };
  };
  // (Safari has no requestIdleCallback)
  setTimeout(() => (globalThis.requestIdleCallback ?? ((f: () => void, _?: object) => setTimeout(f, 0)))(make, { timeout: 5_000 }), 1_000);
}
/** An editor's page in `host`: the one kept ready, if it has loaded and can be moved there; else a new one. */
function texFrameIn(host: HTMLElement): TexFrame {
  const s = spare;
  if (s && s.f.asked.length && host.isConnected) {
    try {
      (host as unknown as { moveBefore(n: Node, before: Node | null): void }).moveBefore(s.f.frame, null);
      spare = null;
      s.at.remove();
      s.f.frame.removeAttribute("tabindex");
      keepTexReady();
      return s.f;
    } catch { /* (loaded afresh) */ }
  }
  const f = texFrame();
  host.append(f.frame);
  if (spareWanted) keepTexReady();
  return f;
}

/** A file or folder renamed; those open that have a file by its id (mountPlaceTexFrame), told of each in turn; and the
 *  changes they were told of. */
type Move = { path: string; to?: string; fid?: string };
const goings = new Set<(m: Move) => void>(), movesTold = new WeakSet<object>();

// A .tex of another place in the pane: the LaTeX editor on its own page, /tex-frame/?tex=<fid>&place=1&embed=1
// (latex/frame.ts), in a frame of this site, with its toolbar and its File menu. The file is
// read and written here, for it, through the place's own verbs (its FileLocation: read with its sha, writeIfUnchanged on
// that sha), asked by message ({t: "place", fid, id, op}) and answered only to that frame, of this very origin; only
// within the document's folder (reads: it and what's under it, as \input and pictures need; writes: the document and
// the files beside it, its results and comments). A change to the place's files is told to the frame.
// A .tex of this browser's own (`ws`, its files): that file, by its id, wherever it is renamed or moved to, and never another
// put at its name; the workspace's own verbs are asked for it ({op: "files", verb, args}: latex/place-ws.ts pageWorkspace).
export function mountPlaceTexFrame(box: HTMLElement, o: { loc: FileLocation; path: string; address: string; edited?: () => void; ws?: Workspace; renamed?: (from: string, to: string) => void }): FileHost & { settle: () => Promise<void>; stay: () => void; follow: () => Promise<boolean>; named: (path: string) => void } {
  let alive = true;
  const writing = new Set<Promise<boolean>>(); // (each: whether it was written)
  const loc = o.loc, ws = o.ws;
  const folder = folderOf(o.path);
  // (its id, if it has one yet: one from before there were ids is known by its name till it does)
  let own: string | undefined;
  const found = ws?.stat(o.path).then((e) => { own = e?.kind === "file" ? e.fid : undefined; }, () => {});
  const ok = (p: unknown): p is string => typeof p === "string" && p.startsWith("/") && !p.split("/").some((x) => x === "." || x === "..");
  const inside = (p: unknown): p is string => ok(p) && (p === o.path || p.startsWith(folder === "/" ? "/" : folder + "/"));
  const beside = (p: unknown): p is string => inside(p) && p.slice(0, p.lastIndexOf("/")) === (folder === "/" ? "" : folder);
  const host = el("div", "tex-host");
  box.append(host);
  const { frame, fid, asked, stop } = texFrameIn(host);
  frame.title = o.path.split("/").pop()!;
  // (typed in the frame's page: said at once, before its own save; one kept ready has loaded already)
  const typing = () => { try { frame.contentDocument?.addEventListener("input", (e) => { if ((e.target as Element | null)?.closest?.(".tex-src, .tex-main")) o.edited?.(); }, true); } catch {} };
  if (asked.length) typing(); else frame.addEventListener("load", typing);
  const reply = (id: unknown, r: { value?: unknown; error?: string; code?: string }) => frame.contentWindow?.postMessage({ t: "place-reply", fid, id, ...r }, location.origin);
  const changed = (path: string) => { if (alive) frame.contentWindow?.postMessage({ t: "place-changed", fid, path }, location.origin); };
  const missing = (e: unknown) => isGone(e) || /no such|not found|isn't there|missing/i.test(String((e as Error)?.message ?? e));
  // (what the frame is told of the place's files stands for a moment, or until the place says something changed: the
  //  editor looks at a file several times as it opens, and each look needn't cross the network)
  const stands = new Map<string, { at: number; v: Promise<unknown> }>();
  let since = 0; // (counted at each change, ours or another's: an answer from before one is never kept after it)
  const askAgain = () => { since++; stands.clear(); };
  const standing = <T>(k: string, f: () => Promise<T>): Promise<T> => {
    const s = stands.get(k);
    if (s && performance.now() - s.at < STANDS_MS) return s.v as Promise<T>;
    const n = { at: performance.now(), v: f() };
    stands.set(k, n);
    n.v.then(() => { n.at = performance.now(); }, () => { if (stands.get(k) === n) stands.delete(k); });
    return n.v;
  };
  const listing = (dir: string) => standing("list " + dir, () => loc.list(dir));
  /** the entry at `p` in its folder's listing (a folder or a file), or null */
  // (a listing that fails, the place away, says nothing about the file: thrown, never read as "it's gone")
  const entryAt = async (p: string) => (await listing(folderOf(p))).find((e) => e.path === p) ?? null;
  // (a file this browser keeps (locations.ts recent) is given as kept the first time, the place asked meanwhile: another
  //  version there, or none, and the frame is told it changed, and asks again)
  const lookedAt = new Set<string>();
  type Now = { bytes: Uint8Array; version: string; sha256: string };
  const versionNow = async (p: string, k: Now): Promise<Now | null> => {
    const v = (await loc.versions([p]))[0];
    if (!v || "missing" in v) return null;
    return v.version === k.version ? k : loc.read(p);
  };
  /** the file as the place has it, or as this browser keeps it (above); null: not there */
  const fileAt = (p: string): Promise<Now | null> => standing("file " + p, async () => {
    const k = (await loc.recent?.(p).catch(() => null)) ?? null;
    const first = !lookedAt.has(p);
    lookedAt.add(p);
    if (k && first) {
      const from = since;
      void versionNow(p, k).then((v) => {
        if (v?.version === k.version) return;
        if (since === from) stands.set("file " + p, { at: performance.now(), v: Promise.resolve(v) });
        changed(p);
      }, () => {});
      return k;
    }
    // (compared, and sent only if it's another; the place out of reach: as it was last)
    if (k) return versionNow(p, k).catch((e) => { if ((e as { code?: string })?.code === "offline") return k; throw e; });
    // (the document itself was in a listing just now: read at once; another it asks for (its results, comments, inputs)
    //  is often not there, and one listing answers for them all)
    if (p !== o.path) { const e = await entryAt(p); if (!e || e.kind === "folder") return null; }
    try { return await loc.read(p); } catch (err) { if (missing(err)) return null; throw err; }
  });
  // (the document itself, too large to be opened: said over the editor, which has nothing to show; opened once it's
  //  smaller. One that was open keeps its text, and its own word for it)
  let opened = false, large = false;
  const readOf = async (p: string) => {
    try { const r = await fileAt(p); if (p === o.path && r) opened = true; return r; }
    catch (e) { if (alive && p === o.path && !opened && isLarge(e)) { large = true; tooLargeOver(box, loc, o.path, (e as Error).message); } throw e; }
  };
  const smaller = async () => {
    try { if (!(await readOf(o.path))) return; } catch { return; }
    if (!alive || !large) return;
    large = false;
    tooLargeOver(box, loc, o.path, null);
    frame.contentWindow?.location.reload();
  };
  // (a host's: its code runs there. What it wrote beside the document, a picture say, is looked at again)
  const onHost = ws ? null : hostPlace(loc);
  const kernel = onHost && texKernel({ place: onHost, path: o.path, shown: () => alive && !!box.offsetParent, ran: () => { askAgain(); changed(folder); }, pressed: () => o.edited?.(), tell: (m) => frame.contentWindow?.postMessage({ ...m, t: "place-code", fid }, location.origin) });
  const ops: Record<string, (d: any) => Promise<unknown>> = {
    cut: async () => kernel?.cut() ?? false,
    // (`doc`: the same each time the file of this name is opened, for this account: what was typed and not saved is found again
    //  by it, also when the sync has meanwhile kept both versions, and the file of this name is the other one. The frame's own
    //  fid is another each time: it may have been loaded before the file was chosen)
    hello: async () => {
      await found;
      const doc = (await sha256Hex(new TextEncoder().encode(`${signedInHere() ?? ""}\0${loc.id}\0${o.path}`))).slice(0, 16);
      if (own) (frame.contentWindow as any).__sbOthersWhy = () => ws!.othersWhy;
      // (kernel.hello() last, with nothing awaited after it: what it says of this document is told to the frame if it changes
      //  from then on, and the frame hears that only once it has this answer)
      return { path: o.path, address: o.address, place: loc.id, label: loc.label, acts: [], ...(own ? { file: own } : {}), ...(kernel ? { runs: kernel.hello() } : {}), doc };
    },
    read: async (d) => {
      if (!inside(d.path)) throw new Error("not in this document's folder");
      const r = await readOf(d.path);
      return r && { bytes: r.bytes, etag: r.sha256 };
    },
    stat: async (d) => {
      if (!inside(d.path)) return null;
      // (its version as the place's etag: the sha a write is based on, so a change there is a conflict, never written over)
      const r = await readOf(d.path);
      if (r) return { etag: r.sha256, size: r.bytes.length, kind: "file" };
      return (await entryAt(d.path))?.kind === "folder" ? { kind: "dir" } : null;
    },
    write: async (d) => {
      if (!beside(d.path) || !(d.bytes instanceof Uint8Array)) throw new Error("not beside this document");
      if (!loc.writable()) throw new Error(`${loc.label} is read only here`);
      // (asked again after this, whatever it answers)
      askAgain();
      try { return await writeAt(d); } finally { askAgain(); }
    },
    list: async (d) => { if (!inside(d.path) && d.path !== folder) return []; return (await listing(d.path)).map((e) => ({ name: e.path.slice(e.path.lastIndexOf("/") + 1), kind: e.kind === "folder" ? "dir" : "file", size: e.size })); },
    files: async (d) => {
      if (!own || !FILE_VERBS.includes(d.verb) || !Array.isArray(d.args)) throw new Error("not here");
      return (ws as any)[d.verb](...d.args);
    },
    act: async (d) => {
      const at = own ? await ws!.pathOfFile(own).catch(() => null) : null;
      if (d.what === "copy") copyAddress((at?.ok && placeAddress(loc, at.path)) || o.address);
      return true;
    },
  };
  const writeAt = async (d: any): Promise<unknown> => {
    if (d.create === true) {
      try { await loc.create(d.path, d.bytes); } catch (e) { if ((e as { code?: string }).code === "exists" || /exist/i.test(String((e as Error)?.message ?? e))) return { exists: true }; throw e; }
      return { etag: (await loc.read(d.path)).sha256 };
    }
    let base = typeof d.etag === "string" ? d.etag : undefined;
    if (base === undefined) {
      try { base = (await loc.read(d.path)).sha256; } catch (e) { if (!missing(e) && (await entryAt(d.path))) throw e; if (!alive) throw new Error("this document was closed"); await loc.create(d.path, d.bytes); return { etag: (await loc.read(d.path)).sha256 }; }
    }
    const r = await loc.writeIfUnchanged(d.path, d.bytes, base);
    if ("ok" in r) return { etag: r.sha256 };
    if ("conflict" in r) return { conflict: true };
    // (gone meanwhile: made again, but never by a page let go (its file renamed, or closed))
    if (!alive) throw new Error("this document was closed");
    await loc.create(d.path, d.bytes);
    return { etag: (await loc.read(d.path)).sha256 };
  };
  const onMessage = (e: MessageEvent) => {
    const d = e.data;
    if (alive && e.source === frame.contentWindow && e.origin === location.origin && d?.t === "place-code" && d.fid === fid) return kernel?.got(d);
    if (!alive || e.source !== frame.contentWindow || e.origin !== location.origin || d?.t !== "place" || d.fid !== fid || !Object.hasOwn(ops, d.op)) return;
    answer(d);
  };
  const answer = (d: any) => {
    // (the document written: the person edited it)
    const verb = d.op === "files" ? d.verb : d.op;
    if (verb === "write" && (d.op === "files" ? d.args?.[2]?.fid === own : d.path === o.path)) o.edited?.();
    const p = ops[d.op](d);
    if (/^(write|createByPerson|keepVersion)$/.test(verb)) { const w: Promise<boolean> = p.then((v) => !(v as { conflict?: boolean })?.conflict, () => false).finally(() => writing.delete(w)); writing.add(w); }
    p.then((value) => reply(d.id, { value }), (err) => reply(d.id, { error: String((err as Error)?.message ?? err).slice(0, 300), ...((err as any)?.code ? { code: String((err as any).code) } : {}) }));
  };
  addEventListener("message", onMessage);
  stop();
  for (const id of asked) answer({ op: "hello", id });
  // (the place says something changed, not which file: the document's folder told, so what the page read there is looked
  //  at again)
  const told = (ops: FileOp[]) => { if (alive) frame.contentWindow?.postMessage({ t: "place-ops", fid, ops: ops.map(({ path, to, fid, by, origin }) => ({ path, to, fid, by, origin })) }, location.origin); };
  // (renamed elsewhere, or a folder it's in: its tab goes with it. All that are open told of one rename before the next, so
  //  none takes a name another still has. In the Trash it keeps its name)
  let at = o.path;
  const isAt = (path: string) => { if (alive && path !== at && !/^\/Trash(\/|$)/.test(path)) o.renamed?.(at, path); };
  const goes = (m: Move) => {
    if (!own || !m.to) return;
    if (m.fid === own) isAt(m.to); else if (at.startsWith(m.path + "/")) isAt(m.to + at.slice(m.path.length));
  };
  const follow = async () => {
    await found;
    const r = own && (await ws!.pathOfFile(own).catch(() => null));
    if (!r) return true;
    if (r.ok) { isAt(r.path); return true; }
    const there = await ws!.stat(at).catch(() => undefined);
    return !there || there.fid === own;
  };
  if (ws) { goings.add(goes); void found!.then(follow); }
  const unwatchOps = ws?.watch((c) => {
    if (!movesTold.has(c)) {
      movesTold.add(c);
      for (const m of [...(c.renamed ?? []).map((r) => ({ path: r.from, to: r.to, fid: r.fid })), ...c.ops]) for (const f of [...goings]) f(m);
    }
    if (own) told(c.ops as FileOp[]);
  });
  const unwatch = loc.onChange(() => { if (own) return; askAgain(); if (large) void smaller(); else if (loc.status() === "online") changed(folder); }, o.path);
  const mayClose = () => askFrame(frame, TEX_READY);
  const dispose = async () => { alive = false; kernel?.dispose(); goings.delete(goes); removeEventListener("message", onMessage); unwatch(); unwatchOps?.(); frame.remove(); };
  let releasing: Promise<Released> | null = null;
  return {
    text: () => frame.contentDocument?.querySelector<HTMLTextAreaElement>(".tex-src")?.value ?? "",
    flush: async () => {},
    settle: async () => { if (!(await mayClose())) throw new Error(`${o.path.split("/").pop()}'s last edit isn't written yet`); await Promise.all(writing); },
    // (kept: the editor says so, and what it was still writing through this page is written, not only sent)
    leave: async () => (await mayClose()) && (await Promise.all(writing)).every(Boolean),
    saved: async () => (await askFrame(frame, TEX_READY, "saved")) && (await Promise.all(writing)).every(Boolean),
    stay: () => frame.contentWindow?.postMessage({ t: "stay" }, location.origin),
    release: () => (releasing ??= mayClose().then(async (ok): Promise<Released> => {
      if (!ok) return { ok: false, why: `${o.address}: the LaTeX editor didn't confirm it could close (its last edit isn't written yet, you chose to stay, or it didn't answer within 30 seconds).` };
      await dispose();
      return { ok: true };
    }).finally(() => (releasing = null))),
    dispose,
    follow,
    named: (path) => { at = path; frame.title = path.split("/").pop()!; },
    download: () => null,
  };
}

// (web/pdf/view.ts's viewer, as it's used here)
type PdfAt = { page: number; mode: "fit" | "zoom"; zoom: number };
type PdfPages = { dispose(): void; at(): PdfAt };
type PdfView = { mountPdfViewer(host: HTMLElement, bytes: Uint8Array, signal?: AbortSignal, from?: PdfAt): Promise<PdfPages> };
/** the largest PDF drawn here, as in the Files preview (web/workspace/preview.ts) */
const PDF_MAX = 50 * 2 ** 20;
// What isn't text (a picture, a PDF, anything binary), or a file shown to read as it is: read from its place, shown,
// read only, with Download; drawn again when the place says its bytes changed.
export function mountShownFile(box: HTMLElement, o: { loc: FileLocation; path: string; head: ReturnType<typeof placeHead> }): FileHost {
  // (`live`: what's shown is the file as the place itself has it, which its saved copy, an older one, never replaces)
  let alive = true, bytes: Uint8Array | null = null, drawing = 0, live = false, large = false;
  const name = o.path.split("/").pop() || o.path;
  const ext = (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? "").toLowerCase();
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
  // (a PDF: its pages, drawn by the Files preview's viewer (web/pdf/view.ts), a chunk of its own; a newer version of it
  //  takes the place of the pages shown once it's drawn, at the same page and zoom, and one that can't be read (half
  //  written, say) doesn't. Where there's no viewer, or it can't draw it: Open, a tab of its own)
  let pages: PdfPages | null = null, loading: AbortController | null = null, at: PdfAt | undefined;
  /** the pages let go, also those still being drawn, as what's shown now isn't them; where they were is kept */
  const noPages = () => { loading?.abort(); loading = null; at = pages?.at() ?? at; pages?.dispose(); pages = null; };
  const drawPages = async (f: ShownFile, else_: () => void) => {
    loading?.abort();
    const mine = (loading = new AbortController()), next = el("div", "place-view host-file host-pages");
    if (pages) next.classList.add("next");
    try {
      const m: PdfView = await import(new URL("../sagebrush-pdf.js", import.meta.url).href);
      mine.signal.throwIfAborted();
      if (pages) box.append(next); else box.replaceChildren(next);
      const v = await m.mountPdfViewer(next, f.bytes, mine.signal, pages?.at() ?? at);
      if (mine.signal.aborted) { v.dispose(); next.remove(); return; }
      const was = pages;
      pages = v;
      loading = null; // (drawn: a later version's load that is given up takes nothing from it)
      next.classList.remove("next");
      box.replaceChildren(next);
      was?.dispose();
    } catch {
      next.remove();
      if (mine.signal.aborted) return;
      if (pages) o.head.say("The newest version can't be shown: these pages are the one before"); else else_();
    }
  };
  /** the pictures drawn now, let go */
  const letGo = () => { for (const img of box.querySelectorAll<HTMLImageElement>("img[src^='blob:']")) URL.revokeObjectURL(img.src); };
  const draw = async () => {
    const n = ++drawing;
    // (`live` stays till the place itself says otherwise: out of reach, what it gave last isn't replaced by an older copy)
    const stays = () => o.head.say(awayWords(o.loc));
    if (live && o.loc.copied?.()) return stays();
    try { await readToShow(o.loc, o.path, !large && !(live && o.loc.status() !== "online"), (r, kept) => { if (n === drawing) { large = false; show(r, kept); } }); } catch (e) { if (alive && n === drawing) { if (live && o.loc.status() !== "online") return stays(); live = false; bytes = null; noPages(); o.head.say(""); /* (the head's Download has the bytes it had) */ o.head.head.querySelector(".host-dl")?.remove(); if ((large = isLarge(e))) drawTooLarge(box, o.loc, o.path, (e as Error).message); else box.replaceChildren(el("p", "muted place-offline", `Couldn't read it: ${String((e as Error)?.message ?? e).slice(0, 200)}`)); } }
  };
  const show = (r: { bytes: Uint8Array; copied?: true }, kept = false) => {
    if (!alive) return;
    if (live && r.copied) return o.head.say(awayWords(o.loc));
    const as = !!bytes && same(bytes, r.bytes);
    // (one kept here is as the place had it: if it's what's shown, nothing is known anew)
    if (!kept || !as) live = !kept && !r.copied;
    // (also where the bytes are the same: where they're from may not be)
    o.head.say(`${(r.bytes.length / 1024).toFixed(1)} KB · ${readOnlyWords(o.loc, o.path).replace(/^R/, "r")}`);
    if (as) return;
    bytes = r.bytes;
    const f: ShownFile = { path: o.path, name, bytes: r.bytes, mime: MIME[ext] ?? "application/octet-stream", size: r.bytes.length, mtime: 0 };
    const plain = () => {
      noPages();
      const view = el("div", "place-view host-file");
      renderShownFile(view, f, md);
      letGo();
      box.replaceChildren(view);
    };
    if (ext === "pdf" && f.size <= PDF_MAX) void drawPages(f, plain); else plain();
    o.head.head.querySelector(".host-dl")?.remove();
    o.head.head.append(" ", downloadButton(f));
  };
  o.head.say("Reading…");
  const unwatch = o.loc.onChange(() => void draw(), o.path);
  void draw();
  const dispose = async () => { alive = false; unwatch(); letGo(); noPages(); };
  return { text: () => "", flush: async () => {}, release: async () => { await dispose(); return { ok: true }; }, dispose, download: () => null };
}
