// The next UI's views of a place's file beside the chat (and in Home), ported from the Agents prototype (its
// place-file.ts and page.ts mountPlaceTexFrame): the head every file view has (its name, its place and folder, how it is,
// and Copy address), a .tex of another place in the LaTeX editor's own page (a frame, its document read and written
// through this page: web/latex/place-ws.ts), a board of another place in the board frame (/frame/board/, an opaque
// origin: its code runs there, never as this site), and what isn't text (a picture, a PDF, anything binary) shown as it
// is, read only, with Download.
import type { FileLocation } from "../../workspace/locations";
import { readOnlyWords } from "../../workspace/copied";
import { addressOf } from "../../workspace/address";
import { downloadButton, MIME, renderShownFile, type ShownFile } from "../../workspace/file-show";
import { toast } from "./dom";
import { md } from "./render";
import { askFrame, filesTree, type Released } from "./files";
import { sha256Hex } from "../../workspace/sha256-hex";
import { signedInHere } from "../../workspace/signed-in";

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
  return { head, moved, status, toggle, copyB, reloadB, say: (t: string) => { status.textContent = t; } };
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

type FileHost = { text: () => string; flush: () => Promise<void>; leave?: () => Promise<boolean>; release: () => Promise<Released>; dispose: () => Promise<void>; download: () => { name: string; text: string; type: string } | null };

// A .tex of another place in the pane: the LaTeX editor's own page, /?tex=<fid>&place=1&embed=1, in a frame of this
// site, as a workspace .tex is (files.ts mountTexFrame), the same page with its toolbar and its File menu. The file is
// read and written here, for it, through the place's own verbs (its FileLocation: read with its sha, writeIfUnchanged on
// that sha), asked by message ({t: "place", fid, id, op}) and answered only to that frame, of this very origin; only
// within the document's folder (reads: it and what's under it, as \input and pictures need; writes: the document and
// the files beside it, its results and comments). A change to the place's files is told to the frame.
export function mountPlaceTexFrame(box: HTMLElement, o: { loc: FileLocation; path: string; address: string; edited?: () => void }): FileHost & { settle: () => Promise<void>; stay: () => void } {
  let alive = true;
  const writing = new Set<Promise<boolean>>(); // (each: whether it was written)
  const loc = o.loc;
  // (the same each time the file of this name is opened, for this account: what was typed and not saved is found again by
  //  it, also when the sync has meanwhile kept both versions, and the file of this name is the other one)
  let fid = "";
  const folder = folderOf(o.path);
  const ok = (p: unknown): p is string => typeof p === "string" && p.startsWith("/") && !p.split("/").some((x) => x === "." || x === "..");
  const inside = (p: unknown): p is string => ok(p) && (p === o.path || p.startsWith(folder === "/" ? "/" : folder + "/"));
  const beside = (p: unknown): p is string => inside(p) && p.slice(0, p.lastIndexOf("/")) === (folder === "/" ? "" : folder);
  const host = el("div", "tex-host");
  box.append(host);
  const frame = document.createElement("iframe");
  frame.className = "tex-frame";
  frame.title = o.path.split("/").pop()!;
  frame.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fff";
  // (the source and the PDF side by side, beside a chat as in Home, as the prototype has it; the person's choice of view
  //  in the frame's own buttons)
  host.append(frame);
  void sha256Hex(new TextEncoder().encode(`${signedInHere() ?? ""}\0${loc.id}\0${o.path}`)).then((h) => {
    if (!alive) return;
    fid = h.slice(0, 16);
    frame.src = `/?tex=${fid}&place=1&latex=1&embed=1&view=both`;
  });
  // (typed in the frame's page: said at once, before its own save)
  frame.addEventListener("load", () => { try { frame.contentDocument?.addEventListener("input", (e) => { if ((e.target as Element | null)?.closest?.(".tex-src, .tex-main")) o.edited?.(); }, true); } catch {} });
  const reply = (id: unknown, r: { value?: unknown; error?: string; code?: string }) => frame.contentWindow?.postMessage({ t: "place-reply", fid, id, ...r }, location.origin);
  const missing = (e: unknown) => (e as { code?: string })?.code === "missing" || (e as { code?: string })?.code === "not_found" || /no such|not found|isn't there|missing/i.test(String((e as Error)?.message ?? e));
  /** the entry at `p` in its folder's listing (a folder or a file), or null */
  // (a listing that fails, the place away, says nothing about the file: thrown, never read as "it's gone")
  const entryAt = async (p: string) => (await loc.list(folderOf(p))).find((e) => e.path === p) ?? null;
  // (the document itself, too large to be opened: said over the editor, which has nothing to show; opened once it's
  //  smaller. One that was open keeps its text, and its own word for it)
  let opened = false, large = false;
  const readOf = async (p: string) => {
    try { const r = await loc.read(p); if (p === o.path) opened = true; return r; }
    catch (e) { if (alive && p === o.path && !opened && isLarge(e)) { large = true; tooLargeOver(box, loc, o.path, (e as Error).message); } throw e; }
  };
  const smaller = async () => {
    try { await readOf(o.path); } catch { return; }
    if (!alive || !large) return;
    large = false;
    tooLargeOver(box, loc, o.path, null);
    frame.contentWindow?.location.reload();
  };
  const ops: Record<string, (d: any) => Promise<unknown>> = {
    hello: async () => ({ path: o.path, address: o.address, place: loc.id, label: loc.label, acts: [] }),
    read: async (d) => {
      if (!inside(d.path)) throw new Error("not in this document's folder");
      try { const r = await readOf(d.path); return { bytes: r.bytes, etag: r.sha256 }; } catch (e) { if (missing(e) || !(await entryAt(d.path))) return null; throw e; }
    },
    stat: async (d) => {
      if (!inside(d.path)) return null;
      const e = await entryAt(d.path);
      if (!e) return null;
      if (e.kind === "folder") return { kind: "dir" };
      // (its version as the place's etag: the sha a write is based on, so a change there is a conflict, never written over)
      const r = await readOf(d.path);
      return { etag: r.sha256, size: r.bytes.length, kind: "file" };
    },
    write: async (d) => {
      if (!beside(d.path) || !(d.bytes instanceof Uint8Array)) throw new Error("not beside this document");
      if (!loc.writable()) throw new Error(`${loc.label} is read only here`);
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
    },
    list: async (d) => { if (!inside(d.path) && d.path !== folder) return []; return (await loc.list(d.path)).map((e) => ({ name: e.path.slice(e.path.lastIndexOf("/") + 1), kind: e.kind === "folder" ? "dir" : "file", size: e.size })); },
    act: async (d) => { if (d.what === "copy") copyAddress(o.address); return true; },
  };
  const onMessage = (e: MessageEvent) => {
    const d = e.data;
    if (!alive || e.source !== frame.contentWindow || e.origin !== location.origin || d?.t !== "place" || d.fid !== fid || !Object.hasOwn(ops, d.op)) return;
    // (the document written: the person edited it)
    if (d.op === "write" && d.path === o.path) o.edited?.();
    const p = ops[d.op](d);
    if (d.op === "write") { const w: Promise<boolean> = p.then((v) => !(v as { conflict?: boolean })?.conflict, () => false).finally(() => writing.delete(w)); writing.add(w); }
    p.then((value) => reply(d.id, { value }), (err) => reply(d.id, { error: String((err as Error)?.message ?? err).slice(0, 300), ...((err as any)?.code ? { code: String((err as any).code) } : {}) }));
  };
  addEventListener("message", onMessage);
  // (the place says something changed, not which file: the document's folder told, so what the page read there is looked
  //  at again)
  const unwatch = loc.onChange(() => { if (alive && large) void smaller(); else if (alive && loc.status() === "online") frame.contentWindow?.postMessage({ t: "place-changed", fid, path: folder }, location.origin); }, o.path);
  // (as a workspace .tex: files.ts mountTexFrame)
  const mayClose = () => askFrame(frame, ".tex-page[data-view] .tex-main");
  const dispose = async () => { alive = false; removeEventListener("message", onMessage); unwatch(); frame.remove(); };
  let releasing: Promise<Released> | null = null;
  return {
    text: () => frame.contentDocument?.querySelector<HTMLTextAreaElement>(".tex-src")?.value ?? "",
    flush: async () => {},
    settle: async () => { if (!(await mayClose())) throw new Error(`${o.path.split("/").pop()}'s last edit isn't written yet`); await Promise.all(writing); },
    // (kept: the editor says so, and what it was still writing through this page is written, not only sent)
    leave: async () => (await mayClose()) && (await Promise.all(writing)).every(Boolean),
    stay: () => frame.contentWindow?.postMessage({ t: "stay" }, location.origin),
    release: () => (releasing ??= mayClose().then(async (ok): Promise<Released> => {
      if (!ok) return { ok: false, why: `${o.address}: the LaTeX editor didn't confirm it could close (its last edit isn't written yet, you chose to stay, or it didn't answer within 30 seconds).` };
      await dispose();
      return { ok: true };
    }).finally(() => (releasing = null))),
    dispose,
    download: () => null,
  };
}

// A board of another place: the board frame (/frame/board/, design/frame.md), its document posted to it, live: each
// version of the file shown as the place has it (the frame starts afresh for each, and says "ready" again). The frame is
// an opaque origin, so a board's code from elsewhere never runs as this site; its edits aren't saved there (said).
export function mountPlaceBoard(box: HTMLElement, o: { loc: FileLocation; path: string; say: (t: string) => void }): FileHost {
  // (`live`: what's shown is the file as the place itself has it, which its saved copy, an older one, never replaces)
  let alive = true, text: string | null = null, version = "", reads = 0, live = false;
  const name = o.path.split("/").pop()!;
  const host = el("div", "board-host");
  const frame = document.createElement("iframe");
  frame.className = "board-frame";
  frame.title = name;
  frame.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fff";
  frame.src = "/frame/board/";
  host.append(frame);
  box.append(host);
  const post = () => { if (alive && text !== null) frame.contentWindow?.postMessage({ sagebrush: "board", version: 1, text, name }, "*"); };
  const onMessage = (e: MessageEvent) => {
    if (!alive || e.source !== frame.contentWindow) return;
    const d = e.data;
    if (d?.sagebrush === "ready") post();
    else if (d?.sagebrush === "error") o.say(`Not shown as a board: ${String(d.message ?? "").slice(0, 200)}`);
  };
  addEventListener("message", onMessage);
  const read = async () => {
    const n = ++reads;
    if (live && o.loc.copied?.()) return o.say(awayWords(o.loc));
    try {
      const r = await o.loc.read(o.path);
      if (!alive || n !== reads) return;
      if (live && r.copied) return o.say(awayWords(o.loc));
      live = !r.copied;
      tooLargeOver(box, o.loc, o.path, null);
      o.say(live ? "Shown live from the file: edits here aren't saved" : readOnlyWords(o.loc, o.path));
      if (r.version === version) return;
      version = r.version;
      text = new TextDecoder().decode(r.bytes);
      post();
    } catch (e) {
      if (!alive || n !== reads) return;
      if (live && o.loc.status() !== "online") return o.say(awayWords(o.loc));
      if (isLarge(e)) { o.say(""); tooLargeOver(box, o.loc, o.path, (e as Error).message); }
      else o.say(`Couldn't read it: ${String((e as Error)?.message ?? e).slice(0, 200)}`);
    }
  };
  o.say("Reading…");
  // (followed first, then read: a change right after the read is told)
  const unwatch = o.loc.onChange(() => void read(), o.path);
  void read();
  const dispose = async () => { alive = false; removeEventListener("message", onMessage); unwatch(); frame.remove(); };
  return { text: () => text ?? "", flush: async () => {}, release: async () => { await dispose(); return { ok: true }; }, dispose, download: () => null };
}

// What isn't text (a picture, a PDF, anything binary), or a file shown to read as it is: read from its place, shown,
// read only, with Download; drawn again when the place says its bytes changed.
export function mountShownFile(box: HTMLElement, o: { loc: FileLocation; path: string; head: ReturnType<typeof placeHead> }): FileHost {
  // (`live`: what's shown is the file as the place itself has it, which its saved copy, an older one, never replaces)
  let alive = true, bytes: Uint8Array | null = null, drawing = 0, live = false;
  const name = o.path.split("/").pop() || o.path;
  const ext = (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? "").toLowerCase();
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
  /** the pictures drawn now, let go */
  const letGo = () => { for (const img of box.querySelectorAll<HTMLImageElement>("img[src^='blob:']")) URL.revokeObjectURL(img.src); };
  const draw = async () => {
    const n = ++drawing;
    const stays = () => o.head.say(awayWords(o.loc));
    if (live && o.loc.copied?.()) return stays();
    let r: { bytes: Uint8Array; copied?: true };
    try { r = await o.loc.read(o.path); } catch (e) { if (alive && n === drawing) { if (live && o.loc.status() !== "online") return stays(); live = false; bytes = null; o.head.say(""); /* (the head's Download has the bytes it had) */ o.head.head.querySelector(".host-dl")?.remove(); if (isLarge(e)) drawTooLarge(box, o.loc, o.path, (e as Error).message); else box.replaceChildren(el("p", "muted place-offline", `Couldn't read it: ${String((e as Error)?.message ?? e).slice(0, 200)}`)); } return; }
    if (!alive || n !== drawing) return;
    if (live && r.copied) return stays();
    live = !r.copied;
    // (also where the bytes are the same: where they're from may not be)
    o.head.say(`${(r.bytes.length / 1024).toFixed(1)} KB · ${readOnlyWords(o.loc, o.path).replace(/^R/, "r")}`);
    if (bytes && same(bytes, r.bytes)) return;
    bytes = r.bytes;
    const f: ShownFile = { path: o.path, name, bytes: r.bytes, mime: MIME[ext] ?? "application/octet-stream", size: r.bytes.length, mtime: 0 };
    const view = el("div", "place-view host-file");
    renderShownFile(view, f, md);
    letGo();
    box.replaceChildren(view);
    o.head.head.querySelector(".host-dl")?.remove();
    o.head.head.append(" ", downloadButton(f));
  };
  o.head.say("Reading…");
  const unwatch = o.loc.onChange(() => void draw(), o.path);
  void draw();
  const dispose = async () => { alive = false; unwatch(); letGo(); };
  return { text: () => "", flush: async () => {}, release: async () => { await dispose(); return { ok: true }; }, dispose, download: () => null };
}
