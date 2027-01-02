// An image pasted or dropped into the agents page's composer (#1791 step 2): saved in this browser's workspace, in its
// chat's own folder, /Attachments/<chat>/, under a random name of its own; the message gets its path, and an agent that
// takes images (workspace.image) reads it as one (agent-pair.ts's imageOut). Only PNG, JPEG, GIF and WebP, judged by
// their bytes, and at most IMAGE_BYTES_MAX, the most an agent may see; never written over another file (create, which
// refuses a taken path), and counted in the workspace's own limits like any file made there. A chat answered by an open
// model in the next UI takes any file too (its file tools read it by address): kept under its own name, "name (2)"
// when that's taken, at most FILE_BYTES_MAX, its line its address (browser:/Attachments/<chat>/name). A notebook
// (.ipynb) or board (.board.json) is a document in this browser's workspace, as the Files section's upload makes it: read
// as one first (one that isn't is refused, never saved as something else); a .sbreplay isn't attached (upload it in
// Files).
import { IMAGE_BYTES_MAX, IMAGE_NAME, isRaster } from "../workspace/image-store";
import { uploadAs } from "../workspace/paths";
import { boardJson } from "../workspace/upload";
import { fromFile } from "../notebook/ipynb.js";

export const ATTACH_ROOT = "/Attachments";
/** A pasted text of more characters or lines than these is saved as a file and attached: neither the page nor the person
 *  has it all in the box. Up to PASTE_TEXT_MOST characters (the most a message may have), Ctrl+Shift+V pastes it as text. */
export const PASTE_MOST = 20_000, PASTE_LINES = 1_000, PASTE_TEXT_MOST = 64_000;
/** At most this many images from one paste or drop. */
export const ATTACH_MAX = 8;

export const ATTACH_COPY = {
  help: "Paste or drop an image to attach it.",
  sees: (agent: string) => `${agent} can see images.`,
  notImage: "Only PNG, JPEG, GIF and WebP images can be attached.",
  tooBig: (n: number) => `That image is ${(n / 1e6).toFixed(1)} MB: images can be at most ${IMAGE_BYTES_MAX / 1e6} MB.`,
  tooMany: `At most ${ATTACH_MAX} images at once.`,
  noWorkspace: "This browser's workspace isn't open, so the image can't be saved.",
  failed: (why: string) => `The image wasn't saved: ${why}`,
  /** a refused save's reason, by the workspace's own error code; never its message */
  why: { exists: "a file with its name is already there.", limit: "the workspace is at one of its limits.", storage: "this browser's storage refused it.", read: "it couldn't be read.", other: "something went wrong." } as Record<string, string>,
  outside: (agent: string) => `Saved, but ${agent} can't read ${ATTACH_ROOT}: its access doesn't include that folder.`,
  line: (path: string) => `Image: \`${path}\``,
  fileTooBig: (n: number) => `That file is ${(n / 1e6).toFixed(1)} MB: files can be at most ${FILE_BYTES_MAX / 1e6} MB.`,
  fileFailed: (why: string) => `The file wasn't saved: ${why}`,
  docTooBig: (name: string, n: number) => `${name} wasn't attached: kept in this browser it would be ${(n / 1e6).toFixed(1)} MB, and files can be at most ${FILE_BYTES_MAX / 1e6} MB.`,
  notDoc: (name: string, what: string) => `${name} wasn't attached: it isn't a ${what} this page can read.`,
  pasted: (n: number, text: boolean) => `Attached as a file: ${n > 1 ? `${n.toLocaleString("en")} lines` : "a long line"}.${text && !matchMedia("(pointer: coarse) and (hover: none)").matches ? ` ${/Mac|iPhone|iPad/.test(navigator.platform) ? "Cmd" : "Ctrl"}+Shift+V pastes it as text.` : ""}`,
  asText: "It's in the box as text.",
  onClipboard: "It's still on your clipboard.",
  tooLong: (n: number) => `That's ${n.toLocaleString("en")} characters: too long for a message, and this chat takes no files.`,
  replay: (name: string) => `${name} wasn't attached: a notebook with its history is opened from Files (Upload), not attached.`,
  /** the same as a picture in the text, for a box that shows it: `width` in the page's pixels, if one is known */
  picture: (name: string, path: string, width?: number) => {
    const alt = name.replace(/[\[\]\\<>&"`$*_|~]/g, " ").replace(/\s+/g, " ").trim() || "image", q = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    return width ? `<img src="${q(path)}" alt="${alt}" width="${width}">` : `![${alt}](${/[\s()<>\\&]/.test(path) ? `<${path.replace(/[<>\\&]/g, "\\$&")}>` : path})`;
  },
  /** an attached file's line: its address, which the agent's file tools read */
  fileLine: (path: string) => `File: \`browser:${path}\``,
} as const;
/** The most a file attached to an open model's chat may be (as host chats). */
export const FILE_BYTES_MAX = 8_000_000;
/** Room left under FILE_BYTES_MAX for what this browser's workspace adds to a notebook's or board's document it keeps. */
const DOC_ROOM = 64 << 10;

export interface AttachHost {
  /** where the composer is (its paste and drop are taken before the editor's own) */
  composer: HTMLElement;
  /** the chat the composer is for, as the paste or drop happens */
  conversation(): string;
  /** create a file only if its path is free (Workspace.create), or null with no workspace: a data file's bytes,
   *  or a notebook's or board's document (as the Files section's upload gives the workspace) */
  create: ((path: string, content: Uint8Array | object) => Promise<unknown>) | null;
  /** add a line to that chat's draft (the composer's, if it still shows that chat) */
  append(conversation: string, line: string): void;
  /** the paired agent's name, and whether it reads a path (its grant's folders), if one is granted */
  agent(): { name: string; reads: (path: string) => boolean } | null;
  toast(text: string): void;
  /** Whether the box shows a picture in its text (the new Markdown editor): then an image's line is ATTACH_COPY.picture's. */
  pictures?(): boolean;
  /** An image saved for that chat, its line's path, and its bytes: at hand to be shown. */
  saved?(conversation: string, path: string, bytes: Uint8Array): void;
  /** what takes files itself, where they are put in its text (a selector): fileLine, for each */
  inText?: string;
  /** Whether any file (not only an image) may be attached to this chat: an open model's chat in the next UI, whose
   *  file tools read it by its address. Such a file keeps its own name, in the chat's folder. */
  anyFile?(conversation: string): boolean;
  /** Around the composer: a file dropped anywhere on it is attached too. */
  area?: HTMLElement;
  /** A chat whose agent is on one of the person's hosts: any file, saved there, under its own name; resolves to its
   *  path as that agent reads it. Null for this browser's own chats. */
  elsewhere?(conversation: string): ((name: string, bytes: Uint8Array) => Promise<string>) | null;
  /** the box that shows pictures, if it's to be this one, is there: waited for before a file's line is written */
  ready?(): Promise<void>;
  /** files (their names) are on their way into that chat's text: a message there waits for them; called back with a
   *  file's place in `names` when it has come, or was refused, and with none when that's all */
  onWay?(conversation: string, names: string[]): (file?: number) => void;
  /** Files are being attached to that chat, from now until this is called with false. */
  attaching?(conversation: string, on: boolean): void;
}

const EXT = (u: Uint8Array) => (u[0] === 0x89 ? "png" : u[0] === 0xff ? "jpg" : u[0] === 0x47 ? "gif" : "webp");
const randomName = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
/** A chat's folder, if its id can be a folder's name as it is (else null: nothing is saved). */
export const attachFolder = (conversation: string) => (/^[A-Za-z0-9_-]{1,64}$/.test(conversation) ? `${ATTACH_ROOT}/${conversation}` : null);

/** The image files of a paste or drop (any file: the bytes decide, below). */
function filesOf(dt: DataTransfer | null): File[] {
  return dt ? [...dt.files] : [];
}

/** Each of them; `done` once it's dealt with, saved or refused. */
function* each(files: File[], done?: (file: number) => void) { for (const [i, f] of files.entries()) { yield f; done?.(i); } }
/** Save `files` for `conversation`, in order; each saved image's line added to its draft. */
export async function attach(h: AttachHost, conversation: string, files: File[], width?: number, done?: (file: number) => void) {
  // (an image's line, as the box takes it; `plain`: the line for a box that shows none)
  const named = (f: File, u: Uint8Array) => {
    if (!h.pictures?.() || !isRaster(u)) return safeName(f.name);
    // (a picture's path is read from its Markdown: nothing in it to escape, and an ending that says what it is)
    const n = safeName(f.name).replace(/[&<>"\\]/g, "_");
    return IMAGE_NAME.test(n) ? n : `${n.slice(0, 115)}.${EXT(u)}`;
  };
  const line = (f: File, path: string, u: Uint8Array, plain: string) => {
    if (!isRaster(u)) return plain;
    h.saved?.(conversation, path, u);
    return h.pictures?.() ? ATTACH_COPY.picture(f.name, path, width) : plain;
  };
  if (files.length > ATTACH_MAX) return h.toast(ATTACH_COPY.tooMany);
  const there = h.elsewhere?.(conversation);
  if (there) {
    h.attaching?.(conversation, true);
    for (const f of each(files, done)) {
      if (f.size > FILE_BYTES_MAX) { h.toast(ATTACH_COPY.fileTooBig(f.size)); continue; }
      try {
        const u = new Uint8Array(await f.arrayBuffer()), path = await there(named(f, u), u);
        h.append(conversation, line(f, path, u, `File: \`${path}\``));
      }
      catch (e) { h.toast(ATTACH_COPY.fileFailed(String((e as Error)?.message ?? e).slice(0, 200))); }
    }
    h.attaching?.(conversation, false);
    return;
  }
  const folder = attachFolder(conversation);
  if (!h.create || !folder) return h.toast(ATTACH_COPY.noWorkspace);
  for (const f of each(files, done)) {
    // (the size first, from the file itself: nothing over the cap is read)
    const any = !!h.anyFile?.(conversation), cap = any ? Math.max(IMAGE_BYTES_MAX, FILE_BYTES_MAX) : IMAGE_BYTES_MAX;
    if (f.size > cap) { h.toast(any ? ATTACH_COPY.fileTooBig(f.size) : ATTACH_COPY.tooBig(f.size)); continue; }
    let u: Uint8Array;
    try { u = new Uint8Array(await f.arrayBuffer()); } catch { h.toast(ATTACH_COPY.failed(ATTACH_COPY.why.read)); continue; }
    if (u.length > cap || (isRaster(u) && !any && u.length > IMAGE_BYTES_MAX)) { h.toast(isRaster(u) && !any ? ATTACH_COPY.tooBig(u.length) : ATTACH_COPY.fileTooBig(u.length)); continue; }
    // (an open model's chat: an image is a file like any other there, under its own name, its line its address (the
    //  file tools read it by that), up to FILE_BYTES_MAX)
    if (!isRaster(u) || any) {
      if (!any) { h.toast(ATTACH_COPY.notImage); continue; }
      await attachFile(h, conversation, folder, f, u, named(f, u), line);
      continue;
    }
    const path = `${folder}/${randomName()}.${EXT(u)}`;
    try { await h.create(path, u); }
    // (said by its code only: an error's own text could carry anything)
    catch (e: any) { const c = typeof e?.code === "string" && e.code !== "read" && e.code !== "other" && Object.hasOwn(ATTACH_COPY.why, e.code) ? e.code : "other"; h.toast(ATTACH_COPY.failed(ATTACH_COPY.why[c])); continue; }
    h.append(conversation, line(f, path, u, ATTACH_COPY.line(path)));
    const a = h.agent();
    if (a && !a.reads(path)) h.toast(ATTACH_COPY.outside(a.name));
  }
}

/** A file's name as it can be saved: no path, no control characters, at most 120 characters (its extension kept), and
 *  never ending ":N" or ":N-M" (its address would read that as a line range: "data:10" is kept as "data_10"). */
export function safeName(name: string): string {
  const lineEnd = (s: string) => s.replace(/:(\d+(?:-\d+)?)$/, "_$1");
  const base = lineEnd(String(name).split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").trim().replace(/^\.+/, ""));
  if (!base) return "file";
  if (base.length <= 120) return base;
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 && base.length - dot <= 12 ? base.slice(dot) : "";
  // (cut, then checked again: a cut can end the name at ":10" too)
  return lineEnd(base.slice(0, 120 - ext.length) + ext);
}
/** A non-image file in the chat's folder, under its own name: "name (2).ext" when the name is taken (create refuses a
 *  taken path, so nothing is ever written over); its address added to the draft. */
async function attachFile(h: AttachHost, conversation: string, folder: string, f: File, u: Uint8Array, name: string, line: (f: File, path: string, u: Uint8Array, plain: string) => string) {
  if (u.length > FILE_BYTES_MAX) return h.toast(ATTACH_COPY.fileTooBig(u.length));
  // (a notebook or board: its document, read as the Files section's upload reads one; never its bytes as a document)
  const as = uploadAs(name);
  if (as === "replay") return h.toast(ATTACH_COPY.replay(name));
  let content: Uint8Array | object = u;
  if (as === "notebook" || as === "board") {
    try {
      const t = new TextDecoder("utf-8", { fatal: true }).decode(u);
      content = (as === "notebook" ? fromFile(name, t) : boardJson(t)) as object;
    } catch { return h.toast(ATTACH_COPY.notDoc(name, as)); }
    // (its document as this browser keeps it can be larger than the file (and the workspace adds its own fields: DOC_ROOM
    //  left for them): held to the same most, so what's attached can always be read)
    const n = new TextEncoder().encode(JSON.stringify(content)).length;
    if (n > FILE_BYTES_MAX - DOC_ROOM) return h.toast(ATTACH_COPY.docTooBig(name, n));
  }
  // (the stem and extension: a board's two-part extension whole, so its copy is "x (2).board.json")
  const ext = as === "board" ? name.slice(-".board.json".length) : name.lastIndexOf(".") > 0 ? name.slice(name.lastIndexOf(".")) : "";
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 1; n <= 50; n++) {
    const path = `${folder}/${n === 1 ? name : `${stem} (${n})${ext}`}`;
    try { await h.create!(path, content); }
    catch (e: any) {
      if (e?.code === "exists") continue;
      const c = typeof e?.code === "string" && e.code !== "read" && e.code !== "other" && Object.hasOwn(ATTACH_COPY.why, e.code) ? e.code : "other";
      return h.toast(ATTACH_COPY.fileFailed(ATTACH_COPY.why[c]));
    }
    return h.append(conversation, line(f, `browser:${path}`, u, ATTACH_COPY.fileLine(path)));
  }
  h.toast(ATTACH_COPY.fileFailed(ATTACH_COPY.why.exists));
}

/** The lines of a text, counted without a copy of it. */
const linesOf = (t: string, most = Infinity) => { let n = 1; for (let i = t.indexOf("\n"); i >= 0 && n <= most; i = t.indexOf("\n", i + 1)) n++; return n; };

/** Take the composer's pastes and drops of files: before the editor's own paste (text only), in the capture phase. A
 * paste that also has text (a document's selection) keeps its text: the editor pastes it, as before. */
export function mountAttach(h: AttachHost) {
  const put = async (files: File[]) => {
    const chat = h.conversation();
    const come = h.onWay?.(chat, files.map((f) => safeName(f.name)));
    try { await h.ready?.(); await attach(h, chat, files, undefined, come); } finally { come?.(); }
  };
  // (a long text: a file, before the editor lays out, colours or guesses about all of it, which can stop the page)
  const putText = async (chat: string, text: string) => {
    const f = new File([text], "pasted.txt", { type: "text/plain" }), come = h.onWay?.(chat, [f.name]), short = text.length <= PASTE_TEXT_MOST;
    let ok = false, why = "";
    try { await h.ready?.(); await attach({ ...h, append: (c, line) => { ok = true; h.append(c, line); }, toast: (t) => { why = t; } }, chat, [f], undefined, come); }
    finally { come?.(); }
    if (!ok && short) h.append(chat, text);
    h.toast(ok ? ATTACH_COPY.pasted(linesOf(text), short) : `${why} ${short ? ATTACH_COPY.asText : ATTACH_COPY.onClipboard}`);
  };
  let plain = 0; // (Ctrl+Shift+V pressed: the paste it makes, until then, is text)
  h.composer.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "KeyV") plain = Date.now() + 1000; }, true);
  h.composer.addEventListener("paste", (e) => {
    const text = (e as ClipboardEvent).clipboardData?.getData("text/plain") ?? "", asText = Date.now() < plain && text.length <= PASTE_TEXT_MOST;
    plain = 0;
    if (asText || (e.target as Element | null)?.closest?.("input") || (text.length <= PASTE_MOST && linesOf(text, PASTE_LINES) <= PASTE_LINES)) return;
    const chat = h.conversation(), takes = h.elsewhere?.(chat) || (h.create && attachFolder(chat) && h.anyFile?.(chat));
    if (!takes && text.length <= PASTE_TEXT_MOST) return;
    e.preventDefault(); e.stopPropagation();
    if (takes) void putText(chat, text); else h.toast(ATTACH_COPY.tooLong(text.length));
  }, true);
  const take = (e: Event, dt: DataTransfer | null) => {
    const files = filesOf(dt), text = !!dt?.getData("text/plain");
    if (!files.length || (!text && h.inText && (e.target as Element | null)?.closest?.(h.inText))) return;
    if (!(e.type === "paste" && text)) { e.preventDefault(); e.stopPropagation(); }
    void put(files);
  };
  h.composer.addEventListener("paste", (e) => take(e, (e as ClipboardEvent).clipboardData), true);
  h.composer.addEventListener("dragover", (e) => { if ((e as DragEvent).dataTransfer?.types.includes("Files")) e.preventDefault(); }, true);
  h.composer.addEventListener("drop", (e) => take(e, (e as DragEvent).dataTransfer), true);
  // (dropped on a part of the editor that takes none: it goes with the message, and never opens in the page's place)
  h.composer.addEventListener("drop", (e) => {
    const files = filesOf((e as DragEvent).dataTransfer);
    if (e.defaultPrevented || !files.length) return;
    e.preventDefault();
    void put(files);
  });
  // (a drop beside it, anywhere on the chat, is one on the composer; what a box of its own there takes never gets here)
  const area = h.area;
  if (area) {
    let over = 0;
    const lit = (on: boolean) => { clearTimeout(over); area.classList.toggle("drop-files", on); };
    const mine = (e: DragEvent) => (!e.defaultPrevented || h.composer.contains(e.target as Node)) && !!e.dataTransfer?.types.includes("Files") && h.composer.getClientRects().length > 0;
    area.addEventListener("dragover", (e) => {
      if (!mine(e)) return;
      e.preventDefault(); lit(true);
      // (dragover comes again and again while the file is over the chat: none for a moment, and it has left)
      over = window.setTimeout(() => lit(false), 400);
    });
    area.addEventListener("drop", (e) => { lit(false); if (mine(e)) take(e, e.dataTransfer); });
  }
  // (the composer's + button: the same as a drop of the files picked)
  return {
    add: put,
    /** Save one for that chat: its line for the text, or null (why was said). */
    async line(chat: string, f: File, width?: number): Promise<string | null> {
      let line: string | null = null;
      await attach({ ...h, append: (_, l) => { line = l; } }, chat, [f], width);
      return line;
    },
  };
}
