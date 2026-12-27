// A board of a place (a host's .board.json), edited in the board's own frame and saved to its file.  The frame
// (/frame/board/, an origin of its own: a board's code is the file's, never this page's) shows it and sends what the
// person does as edits; this side holds the board, applies them, and has its text for the file
// (web/board-host-protocol.md, "Editing: a host that saves the board").  Saving, conflicts and what's kept while the
// place is away are the file view's, as for any text (location-file.ts, with boardMerge as its merge).
//
// The board is kept twice: as the frame has it (edit-state.ts), and as the file does (lossless.ts), so nothing the
// frame doesn't know of is lost from the file.  Pictures go to the frame apart from the board, and are in the file.

import { editState, type Change, type EditState } from "../../board/edit-state";
import { bytesAre, editRecords, fromEditRecords, roundTrips, serialize } from "../../board/lossless";
import { boardMerge3, canon, keyOf, TEXT_FIELDS, type Rec } from "../../board/merge";
import { FORMAT, VERSION, formatError, isBoard } from "../../board/doc";
import { imageSizeOf, MAX_PIXELS, MAX_SIDE } from "../../image-size";

const uuid = () => crypto.randomUUID();
/** A picture the frame has apart from the board: named by its bytes, of a type and size the frame takes. */
const PICTURE = /^i[0-9a-f]{32}$/, SOURCE = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
/** One picture, all of a board's (as they are kept: base64), and how many may be on their way in at once. */
export const PICTURE_MAX = 2_000_000, PICTURES_MAX = Math.ceil((32 * 2 ** 20 * 4) / 3), PICTURES_AT_ONCE = 4;
const MESSAGE_MAX = 1000 * 1024, CHANGES_MAX = 900;
type Pictures = { [name: string]: { w: number; h: number; src?: string } };
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

interface Read { doc: any; end: string }
/** A file's text as a board that can be edited without losing anything, or why not.  An empty file is an empty board. */
export function readBoard(text: string): Read {
  if (!text.trim()) return { doc: { format: FORMAT, version: VERSION, title: "Untitled", nodes: [], edges: [] }, end: "\n" };
  let doc: any;
  try { doc = JSON.parse(text); } catch { throw new Error("The file isn't a whiteboard as it is now."); }
  const bad = formatError(doc);
  if (bad) throw new Error(bad);
  if (!isBoard(doc)) throw new Error("The file isn't a whiteboard as it is now.");
  // (a page without an id: one by its place, the same each time the same file is read)
  if (Array.isArray(doc.pages) && doc.pages.some((p: any) => p.id == null)) {
    const taken = new Set<string>(JSON.stringify(doc).match(/"p-\d+"/g) ?? []);
    doc = { ...doc, pages: doc.pages.map((p: any, i: number) => { if (p.id != null) return p; let id = `p-${i + 1}`; for (let k = 1; taken.has(`"${id}"`); k++) id = `p-${i + 1}${"0".repeat(k)}`; taken.add(`"${id}"`); return { id, ...p }; }) };
  }
  const same = roundTrips(doc);
  if (same.ok === false) throw new Error(same.at === "format" ? "The file doesn't say it's a Sagebrush whiteboard." : `Part of this whiteboard (${same.at}) can't be edited here.`);
  return { doc, end: /\n$/.test(text) ? "\n" : "" };
}
const write = (r: Read) => serialize(r.doc) + (r.end && !serialize(r.doc).endsWith("\n") ? r.end : "");

/** The two sides' boards joined, item by item and field by field; null where both changed the same words (the person is
 *  asked), or it can't be told.  Where both changed another field of one item, `mine` holds. */
export function mergeBoards(base: string, mine: string, theirs: string): string | null {
  try {
    const [b, m, t] = [readBoard(base), readBoard(mine), readBoard(theirs)];
    // (the pictures by name, both sides' kept: one field of the board's record, whole, would be one side's)
    const pics = { ...(b.doc.images ?? {}), ...(t.doc.images ?? {}), ...(m.doc.images ?? {}) };
    if (Object.keys(pics).length) for (const x of [m, t]) x.doc.images = pics;
    const A = editRecords(m.doc), r = boardMerge3(editRecords(b.doc), A, editRecords(t.doc), { work: 2_000_000 });
    if ("refused" in r) return null;
    const at = new Map(r.records.map((x) => [keyOf(x), x])), ours = new Map(A.map((x) => [keyOf(x), x]));
    for (const p of r.reports) {
      if (p.kind === "text-overlap") return null;
      if (p.kind !== "conflict") continue;
      if (TEXT_FIELDS.includes(p.field)) return null;
      const x = at.get(p.key), o = ours.get(p.key);
      if (!x || !o) continue;
      if (Object.hasOwn(o, p.field)) x[p.field] = o[p.field]; else delete x[p.field];
    }
    const doc = fromEditRecords([...at.values()]);
    const out = write({ doc, end: t.end });
    return bytesAre(out, doc).ok && roundTrips(doc).ok ? out : null;
  } catch { return null; }
}

/** The board's two forms, and the edits between them: no page here. */
export class BoardFile {
  readonly pictures = new Map<string, string>(); // (a picture's name -> its data: URL)
  private file: Map<string, Rec>;
  private end: string;
  private state: EditState;
  /** the file's text as it is now */
  text: string;

  constructor(text: string) {
    const r = readBoard(text);
    this.end = r.end;
    this.file = this.apart(r.doc);
    this.state = this.open();
    this.text = text;
  }
  private open() { return editState(this.shown(), { pictures: "by-reference", pictureAllowed: (n) => this.pictures.has(n) }); }
  /** The board's records, with the pictures the frame has apart taken out of them. */
  private apart(doc: any): Map<string, Rec> {
    const im = doc.images as Pictures | undefined;
    if (im && typeof im === "object") {
      const left: Pictures = {};
      for (const [name, p] of Object.entries(im)) {
        const src = PICTURE.test(name) && typeof p?.src === "string" && p.src.length < PICTURE_MAX * 1.34 && SOURCE.test(p.src) ? p.src : null;
        if (src) { this.pictures.set(name, src); const { src: _, ...rest } = p; left[name] = rest; } else left[name] = p;
      }
      doc = { ...doc, images: left };
    }
    return new Map(editRecords(doc).map((r) => [keyOf(r), r]));
  }
  private coming = 0;
  /** A picture from the frame, checked and had from here on; or why it isn't. */
  async take(m: { name?: unknown; type?: unknown; bytes?: unknown }): Promise<{ name: string } | { reason: string; message: string; what?: string; limit?: number; size?: number; retryAfter?: number }> {
    const { name, type, bytes } = m, invalid = (message: string) => ({ reason: "invalid", message });
    if (typeof name !== "string" || !PICTURE.test(name) || !(bytes instanceof ArrayBuffer) || typeof type !== "string" || !/^image\/(png|jpeg|gif|webp)$/.test(type)) return invalid("Not a picture a whiteboard takes.");
    if (bytes.byteLength > PICTURE_MAX) return { reason: "too-large", message: "The picture is too large.", what: "image", limit: PICTURE_MAX, size: bytes.byteLength };
    if (this.pictures.has(name)) return { name };
    if (this.coming >= PICTURES_AT_ONCE) return { reason: "busy", message: "Too many pictures at once.", retryAfter: 1000 };
    const b = new Uint8Array(bytes), size = imageSizeOf(type, b);
    if (!size || !(size.w > 0 && size.h > 0)) return invalid("Not a picture a whiteboard takes.");
    if (size.w > MAX_SIDE || size.h > MAX_SIDE || size.w * size.h > MAX_PIXELS) return invalid("The picture has too many pixels.");
    this.coming++;
    try {
      const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b));
      if (`i${[...d.slice(0, 16)].map((x) => x.toString(16).padStart(2, "0")).join("")}` !== name) return invalid("Not that picture.");
    } finally { this.coming--; }
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    const src = `data:${type};base64,${btoa(s)}`, held = this.room(src.length);
    if (held + src.length > PICTURES_MAX) return { reason: "too-large", message: "This whiteboard has as many pictures as it can hold.", what: "images", limit: 32 * 2 ** 20, size: Math.floor((held + src.length) * 0.75) };
    this.pictures.set(name, src);
    return { name };
  }
  /** Room made for `more`: those not on the board now (taken off it, or never put on it), the oldest first. How much is held then. */
  private room(more: number): number {
    let held = 0;
    for (const p of this.pictures.values()) held += p.length;
    if (held + more <= PICTURES_MAX) return held;
    const on = new Set<string>();
    for (const r of this.file.values()) if (r.type === "doc") for (const n of Object.keys((r.images as Pictures | undefined) ?? {})) on.add(n);
    for (const [n, p] of this.pictures) { if (held + more <= PICTURES_MAX) break; if (!on.has(n)) { this.pictures.delete(n); held -= p.length; } }
    return held;
  }
  hasCode(): boolean { for (const r of this.file.values()) if (typeof r.code === "string" && r.code.trim()) return true; return false; }
  /** The board as the frame is given it. */
  shown(): string { return serialize(fromEditRecords([...this.file.values()])); }
  private whole(): string {
    const doc = fromEditRecords([...this.file.values()].map((r) => ({ ...r })));
    if (doc.images) {
      const im: Pictures = {};
      for (const [name, p] of Object.entries(doc.images as Pictures)) { const src = p.src ?? this.pictures.get(name); im[name] = { ...p, ...(src ? { src } : {}) }; }
      doc.images = im;
    }
    return write({ doc, end: this.end });
  }

  /** The person's edit, from the frame: merged into both, and the file's text with it; or why not. */
  edit(m: unknown) {
    const a = this.state.apply(m, Date.now());
    if (a.ok === false) return a;
    for (const c of a.changes) this.put(c);
    this.text = this.whole();
    return a;
  }
  private put(c: Change) {
    const k = keyOf(c.key as unknown as Rec);
    if (c.op === "delete") { this.file.delete(k); return; }
    const r: Rec = { ...(this.file.get(k) ?? { ...c.key }) };
    for (const [f, v] of Object.entries(c.fields)) if (v === null || v === undefined) delete r[f]; else Object.defineProperty(r, f, { value: clone(v), enumerable: true, writable: true, configurable: true });
    this.file.set(k, r);
  }

  /** The file's text as it is now, changed elsewhere: the changes for the frame, or null (too many: the whole board). */
  now(text: string): Change[] | null {
    const r = readBoard(text), before = new Map(this.state.records().map((x) => [keyOf(x), x as Rec])), was = this.file;
    this.file = this.apart(r.doc);
    let next: EditState;
    try { next = this.open(); } catch (e) { this.file = was; throw e; }
    this.end = r.end;
    this.text = text;
    this.room(0);
    const changes: Change[] = [], after = new Map(next.records().map((x) => [keyOf(x), x as Rec]));
    for (const [k, x] of after) {
      const o = before.get(k), key = { type: x.type, page: x.page, id: x.id } as Change["key"], fields: Record<string, unknown> = {};
      for (const f of new Set([...Object.keys(o ?? {}), ...Object.keys(x)])) {
        if (f === "type" || f === "page" || f === "id" || (o && Object.hasOwn(o, f) && Object.hasOwn(x, f) && canon(o[f]) === canon(x[f]))) continue;
        fields[f] = Object.hasOwn(x, f) ? x[f] : null;
      }
      if (!o || Object.keys(fields).length) changes.push({ op: "set", key, fields, ...(o ? {} : { create: true }) });
    }
    for (const [k, o] of before) if (!after.has(k)) changes.push({ op: "delete", key: { type: o.type, page: o.page, id: o.id } as Change["key"] });
    // (applied to the state the frame's edits are answered from; past its bounds, begun again)
    if (changes.length <= CHANGES_MAX && JSON.stringify(changes).length < MESSAGE_MAX && this.state.remote(changes).ok) return changes;
    this.state = next;
    return null;
  }
}

export interface BoardFrame {
  el: HTMLElement;
  /** the file's text, as it is now: whether the board shows it (else it isn't a whiteboard as it is, and the one before stays) */
  show(text: string): boolean;
  /** whether it can be edited now, and if not, why */
  allow(on: boolean, why: string): void;
  /** what's being written there kept, and every edit of it here: whether that's so */
  settle(): Promise<boolean>;
  /** whether it has code, which runs in this browser wherever the file is */
  hasCode(): boolean;
  /** whether something is being written there that isn't an edit yet */
  writing(): boolean;
  /** what a page gone before had typed in an open note of it, put back there */
  typed(text: string): void;
  dispose(): void;
}

const ENGINE_AT_ONCE = 16, ENGINE_WAITING = 400;
/** A part of Sagebrush's engine for a whiteboard's code, from this site's public files and through this page's cache: the
 *  frame's own origin has none, and would download 12 MB and more at each opening. The library's parts are the notebook's
 *  own files (named by their hash). Null: it isn't there, and the frame asks the site itself. A few are had at once, the
 *  others wait their turn, more than an engine has are given none; and none once it isn't `wanted` (the frame is gone). */
export function engineParts(): (engine: unknown, name: unknown, wanted: () => boolean) => Promise<ArrayBuffer | null> {
  let going = 0;
  const waiting: (() => void)[] = [];
  return async (engine, name, wanted) => {
    if (typeof engine !== "string" || !/^[0-9a-f]{20}$/.test(engine) || typeof name !== "string" || !/^(sagebrush-[a-z0-9-]+\.(js|wasm)|lib\/[\w.-]{1,120}\.[0-9a-f]{16}\.json)$/.test(name)) return null;
    if (going < ENGINE_AT_ONCE) going++;
    else if (waiting.length >= ENGINE_WAITING) return null;
    else await new Promise<void>((r) => waiting.push(r));
    try {
      for (const at of [...(name.startsWith("lib/") ? [`/${name}`] : []), `/engine/${engine}/${name}`]) {
        if (!wanted()) return null;
        try { const r = await fetch(at, { credentials: "omit", signal: AbortSignal.timeout(60_000) }); if (r.ok && !/^text\/html/.test(r.headers.get("content-type") ?? "")) return await r.arrayBuffer(); } catch { /* (the next, or the frame's own way) */ }
      }
      return null;
    } finally { const next = waiting.shift(); if (next) next(); else going--; }
  };
}

/** "Opening…" over a whiteboard's frame until its page says the board is drawn; seen only when that takes a moment. Drawn by
 *  the browser's compositor (index.html .frame-opening), so it turns also while this page itself is busy. Gives what takes
 *  it away. */
export function openingOver(frame: HTMLIFrameElement): { el: HTMLElement; done: () => void } {
  const el = Object.assign(document.createElement("div"), { className: "frame-opening", textContent: "Opening…" });
  el.setAttribute("role", "status");
  const done = () => { removeEventListener("message", heard); clearTimeout(late); el.remove(); };
  const heard = (e: MessageEvent) => { if (e.source === frame.contentWindow && e.source && (e.data?.sagebrush === "shown" || e.data?.sagebrush === "error")) done(); };
  addEventListener("message", heard);
  // (a page that never says so: what it shows is seen in any case)
  const late = setTimeout(done, 60_000);
  return { el, done };
}

/** The same over a LaTeX editor's frame, until its page says the document is there. Where that page can't be had (no network),
 *  it's said there, tried again once there's a network, and by the button. */
export function texOpeningOver(frame: HTMLIFrameElement): { el: HTMLElement; done: () => void } {
  const el = document.createElement("div");
  let over: ReturnType<typeof openingOver> | null = null, no = false;
  const again = () => { if (!no) return; no = false; open(); const at = frame.src; frame.src = at; };
  const open = () => { over?.done(); over = openingOver(frame); el.replaceChildren(over.el); };
  // (its script sets this first of all, before the frame counts as loaded)
  const loaded = () => {
    let there = false;
    try { there = !!(frame.contentWindow as { __sbTexSplit?: unknown } | null)?.__sbTexSplit; } catch { /* (the browser's own page) */ }
    if (there || !frame.isConnected) return;
    over?.done(); no = true;
    const said = Object.assign(document.createElement("div"), { className: "frame-no" }), b = Object.assign(document.createElement("button"), { type: "button", textContent: "Try again", onclick: again });
    said.setAttribute("role", "status");
    said.append(Object.assign(document.createElement("p"), { textContent: navigator.onLine ? "Couldn't load the LaTeX editor." : "No network: the LaTeX editor can't be loaded. It opens once you're online." }), b);
    el.replaceChildren(said);
  };
  frame.addEventListener("load", loaded);
  addEventListener("online", again);
  open();
  return { el, done: () => { over?.done(); frame.removeEventListener("load", loaded); removeEventListener("online", again); el.remove(); } };
}

/** A board's file as it was, `was`, for the board as it is, `now`: with the pictures `now` still has, where the version only
 *  names them (one made on the board's own page), and `now`'s toolbar, which is a setting. */
export function asWas(was: string, now: string): string {
  try {
    const d = JSON.parse(was), r = readBoard(now), pics = (r.doc.images ?? {}) as Pictures;
    for (const [n, p] of Object.entries((d.images ?? {}) as Pictures)) if (!p.src && Object.hasOwn(pics, n) && pics[n].src) p.src = pics[n].src;
    if (r.doc.tools === undefined) delete d.tools; else d.tools = r.doc.tools;
    return write({ doc: d, end: r.end });
  } catch { return was; }
}
/** A board only looked at, in the same frame from one to the next: its code isn't run, and nothing can be changed on it. */
export function boardLook(name: string): { el: HTMLElement; show(text: string): void; end(): void } {
  const el = Object.assign(document.createElement("div"), { className: "board-host" }), f = document.createElement("iframe");
  let text: string | null = null, ready = false;
  f.className = "board-frame";
  f.title = `${name}, as it was`;
  f.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fafaf7";
  f.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads");
  f.src = "/frame/board/?pane=1&look=1";
  const post = () => { if (ready && text !== null) f.contentWindow?.postMessage({ sagebrush: "board", version: 1, text, name }, "*"); };
  const heard = (e: MessageEvent) => { if (e.source === f.contentWindow && e.source && e.data?.version === 1 && e.data.sagebrush === "ready") { ready = true; post(); } };
  addEventListener("message", heard);
  const cover = openingOver(f);
  el.append(f, cover.el);
  return { el, show(t) { text = t; post(); }, end() { removeEventListener("message", heard); cover.done(); el.remove(); } };
}

/** The frame.  `edited`: the file's new text, by the person; `say`: what's wrong with the board as it is, or null. */
export function boardFrame(o: { name: string; edited: (text: string) => void; say: (why: string | null) => void; /** its code is about to run */ runs?: () => void; /** its menu's TimeTravel */ travel?: () => void; /** what is typed in an open note, no edit yet, to be kept; null: it's an edit by now, or nothing */ typing?: (text: string | null) => void }): BoardFrame {
  const el = Object.assign(document.createElement("div"), { className: "board-host" });
  let cover: ReturnType<typeof openingOver> | null = null;
  let frame: HTMLIFrameElement | null = null, nonce = "", port: MessagePort | null = null, board: BoardFile | null = null;
  let text: string | null = null, can = false, why = "", alive = true, writing = false, ran = false, code = false, shownOnly = "";
  let note: string | null = null; // (what is typed in an open note there: a frame begun again gets it back)
  let rev = 0, last = 0, timer = 0, waiting: Change[] | null = []; // (null: the whole board is to be sent)
  const settling = new Map<string, (ok: boolean) => void>(), enginePart = engineParts();
  const post = (m: object, t: Transferable[] = []) => port?.postMessage({ version: 1, ...m }, t);
  const drop = () => {
    clearTimeout(timer); timer = 0;
    port?.close(); port = null; board = null; waiting = []; writing = false;
    for (const f of settling.values()) f(false);
    settling.clear();
  };
  /** The frame afresh: with its channel where the board can be edited, else only shown. */
  const load = () => {
    drop();
    if (!alive || text === null) return;
    shownOnly = "";
    let given = text;
    try { board = new BoardFile(text); given = board.shown(); code = board.hasCode(); o.say(null); }
    catch (e) { shownOnly = (e as Error).message; o.say(shownOnly); }
    if (!can) board = null;
    nonce = uuid();
    const f = document.createElement("iframe"), mine = nonce;
    f.className = "board-frame";
    f.title = o.name;
    f.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fafaf7";
    // (an origin of its own by its page's own headers; and by this, where a server sends none)
    f.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads");
    f.src = `/frame/board/?pane=1#sb-nonce=${mine}`;
    let loads = 0;
    // (another document in it: the channel isn't that one's)
    f.onload = () => { if (++loads > 1 && f === frame && port) load(); };
    frame = f;
    ready = () => {
      if (!board) return f.contentWindow!.postMessage({ sagebrush: "board", version: 1, text: given, name: o.name }, "*");
      const ch = new MessageChannel();
      port = ch.port1;
      port.onmessage = (e) => { if (f === frame) from(e.data); };
      // (as it is by now: what came while the frame was loading is in it)
      waiting = []; last = Date.now();
      f.contentWindow!.postMessage({ sagebrush: "board", version: 1, text: board.shown(), name: o.name, revision: `r${++rev}`, edit: true, pictures: "by-reference", ...(o.travel ? { timetravel: true } : {}), ...(o.typing ? { typing: true } : {}) }, "*", [ch.port2]);
      if (note !== null) post({ sagebrush: "typed", text: note });
    };
    cover?.done(); cover = openingOver(f);
    el.replaceChildren(f, cover.el);
  };
  let ready = () => {};
  const onMessage = (e: MessageEvent) => {
    if (!alive || !frame || e.source !== frame.contentWindow || e.data?.version !== 1) return;
    if (e.data.sagebrush === "ready") { if (board && (port || e.data.nonce !== nonce)) return load(); ready(); }
    else if (e.data.sagebrush === "error") o.say(`Not shown as a whiteboard: ${String(e.data.message ?? "").slice(0, 200)}`);
  };
  addEventListener("message", onMessage);

  /** What changed elsewhere, sent: at most four times a second, the whole board every two. */
  const send = () => {
    timer = 0;
    if (!port || !board) return;
    const base = `r${rev}`;
    if (waiting && !waiting.length) return;
    if (waiting && waiting.length <= CHANGES_MAX && JSON.stringify(waiting).length < MESSAGE_MAX) post({ sagebrush: "remote", base, revision: `r${++rev}`, changes: waiting });
    else post({ sagebrush: "replace", revision: `r${++rev}`, text: board.shown(), answered: [] });
    waiting = []; last = Date.now();
  };
  const later = () => { if (!timer) timer = window.setTimeout(send, Math.max(0, last + (waiting ? 250 : 2000) - Date.now())); };

  async function from(m: any) {
    if (!m || typeof m !== "object" || m.version !== 1) return;
    const id = typeof m.id === "string" ? m.id.slice(0, 100) : "";
    // (also for a board that can't be edited now: its code still runs)
    if (m.sagebrush === "engineGet") {
      if (!ran) { ran = true; o.runs?.(); }
      const to = port, bytes = await enginePart(m.engine, m.name, () => port === to);
      return void (port === to && post({ sagebrush: "enginePart", id, ...(bytes ? { bytes } : {}) }, bytes ? [bytes] : []));
    }
    if (!board) return;
    switch (m.sagebrush) {
      case "edit": {
        // (what changed elsewhere before it, first: its answer follows from that)
        if (timer) { clearTimeout(timer); send(); }
        const a = board.edit(m);
        if (a.ok === false) {
          if (a.ignore) return;
          post({ sagebrush: "refused", id, message: a.message.slice(0, 500), ...(a.reason ? { reason: a.reason } : {}), ...(a.what ? { what: a.what, limit: a.limit, size: a.size } : {}), ...(a.retryAfter ? { retryAfter: a.retryAfter } : {}) });
          if (!a.retryAfter) { waiting = null; later(); }
          return;
        }
        const base = `r${rev}`, revision = `r${++rev}`;
        if (a.changes.length <= CHANGES_MAX && JSON.stringify(a.changes).length < MESSAGE_MAX) post({ sagebrush: "saved", id, base, revision, changes: a.changes, dropped: a.dropped });
        else post({ sagebrush: "replace", revision, text: board.shown(), answered: [{ id, outcome: "saved", dropped: a.dropped }] });
        if (board.text !== text) {
          text = board.text;
          if (shownOnly) o.say((shownOnly = "") || null);
          o.edited(text);
        }
        return;
      }
      // (only as the person clicks: their click in the frame counts here too)
      case "timetravel": if (navigator.userActivation?.isActive !== false) o.travel?.(); return;
      case "resync": waiting = null; later(); return;
      case "writing": writing = m.on === true; return;
      case "typing":
        if (m.text !== null && (typeof m.text !== "string" || m.text.length > 2 ** 20)) return;
        return o.typing?.((note = m.text));
      case "settled": settling.get(id)?.(m.ok === true); settling.delete(id); return;
      case "imageGet": {
        const images: { name: string; type: string; bytes: ArrayBuffer }[] = [], missing: string[] = [], more: string[] = [];
        let size = 0;
        for (const n of Array.isArray(m.names) ? m.names.slice(0, 32) : []) {
          const p = SOURCE.exec(board.pictures.get(n) ?? "");
          if (!p) { missing.push(String(n)); continue; }
          if (size + p[2].length * 0.75 > 7.5 * 2 ** 20) { more.push(n); continue; }
          const bytes = Uint8Array.from(atob(p[2]), (c) => c.charCodeAt(0)).buffer;
          size += bytes.byteLength;
          images.push({ name: n, type: p[1], bytes });
        }
        return post({ sagebrush: "images", id, images, missing, more }, images.map((x) => x.bytes));
      }
      case "imagePut": {
        const r = await board.take(m);
        return post("name" in r ? { sagebrush: "imageSaved", id, name: r.name } : { sagebrush: "refused", id, ...r });
      }
      case "answers": case "decide": return post({ sagebrush: "refused", id, message: "Nobody is waiting for answers to this whiteboard here. They stay on it while it's open." });
    }
  }
  return {
    el,
    writing: () => writing,
    typed(t) { note = t; post({ sagebrush: "typed", text: t }); },
    hasCode: () => board?.hasCode() ?? code,
    show(t) {
      if (t === text) return !shownOnly;
      text = t;
      // (only shown: posted again, as the frame begins again with it)
      if (!frame || !board) { load(); return !shownOnly; }
      let c: Change[] | null;
      // (not a board as it is now, half of what an agent is writing, say: said, and the one before stays with what's being
      //  written there; an edit of it is asked about: location-file.ts)
      try { c = board.now(t); } catch (e) { o.say((shownOnly = (e as Error).message)); return false; }
      if (shownOnly) o.say((shownOnly = "") || null);
      if (!port) return true; // (loading: it's given the board as it is then)
      waiting = c && waiting ? [...waiting, ...c] : null;
      if (!waiting || waiting.length) later();
      return true;
    },
    allow(on, reason) {
      why = reason;
      if (on === can) return;
      can = on;
      if (text === null) return;
      // (allowed again before the board here was let go: it goes on)
      if (on) return void (board || load());
      // (what's being written there is an edit first, kept with the text that isn't saved yet)
      const was = board;
      void this.settle().then(() => {
        if (can || !was || board !== was) return;
        // (what changed elsewhere till now is on it)
        if (timer) { clearTimeout(timer); send(); }
        post({ sagebrush: "editing", allowed: false, message: why || "This whiteboard can't be edited now.", keepUnsaved: true });
        board = null;
      });
    },
    async settle() {
      if (!port || !board) return true;
      const id = uuid();
      return new Promise<boolean>((r) => {
        const t = setTimeout(() => { settling.delete(id); r(false); }, 9000);
        settling.set(id, (ok) => { clearTimeout(t); r(ok); });
        post({ sagebrush: "settle", id });
      });
    },
    dispose() { alive = false; drop(); cover?.done(); removeEventListener("message", onMessage); frame?.remove(); frame = null; },
  };
}
