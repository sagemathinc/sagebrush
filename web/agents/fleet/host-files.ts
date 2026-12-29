// A host's files on the hosts page (Dec 12 GPU path, piece 9): browse the host's home and edit a .py (or another text
// file) there, over the host's `files` stream (the page's openHostFiles, in the workspace's channel module; the verbs are sagebrush-agent
// lib/fleet/host/files-provider.mjs's). A REMOTE view only (ruling Dec 2): nothing here is kept in this browser.
// - The stream comes from the page (getFiles: it builds the host's channel), opened at the first call and again after
//   one that ended (closed, or the host answering wrongly); this module never names the channel's code (test-fleet-core
//   N-3), only the HostFiles shape below.
// - Folders: workspace.list, page by page (LIST_MAX entries at most); dot-names hidden unless "Show hidden" is on.
// - A text file (EDIT_EXTS) opens in an editor: a textarea over the code page's highlighting (web/code/tokens.ts, drawn as
//   text only: no file's bytes reach innerHTML). A file over one request's bound (READ_MAX, WRITE_MAX) is read in ranges
//   and saved as a staged write, as the provider defines them, so its size limits only by the host's own: the stage
//   bound it advertises (HostFiles.limits; the provider's default until it does), and HOST_FILES.editMax, what a
//   textarea here holds. Over that, or not UTF-8 text, it opens read-only with a note.
// - Save (the button, or Ctrl/Cmd-S) writes only over the revision the text was read or last saved as (workspace.write's
//   base): a change made on the host meanwhile is never written over. A conflict shows a bar: Reload (the host's),
//   Overwrite (mine, over the revision just seen) or Save mine as a copy (a new name, never over a file).
// - A host's error message is shown as text, by its code; never as HTML.
/** One host `files` stream, as the channel module's openHostFiles gives it (its shape, restated). */
export interface HostFiles {
  call(verb: string, params: Record<string, unknown>): Promise<unknown>;
  close(): void;
  /** The host's file limits, as its channel advertises them (bytes); absent ones are the provider's defaults. */
  limits?: Readonly<{ readMax?: number; writeMax?: number; stageMax?: number }>;
}
import { tokensOf, drawTokens } from "../../code/tokens";
import { langOf, type Lang } from "../../code/langs";

/** The provider's defaults (files-provider.mjs READ_MAX, WRITE_MAX: one request; STAGE_MAX: one staged write), what a
 * host that advertises none has; and this page's own: entries listed, live highlighting, and the largest file the
 * editor opens (a textarea's practical size). */
export const HOST_FILES = { readMax: 512 * 1024, writeMax: 512 * 1024, stageMax: 64 * 2 ** 20, listMax: 5000, liveBytes: 256 * 1024, editMax: 8 * 2 ** 20 };
const b64 = { enc: (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }, dec: (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0)) };
const stageId = () => { const u = crypto.getRandomValues(new Uint8Array(16)); return b64.enc(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
/** Text files the editor opens besides the code page's languages (langOf). */
const TEXT_EXTS = [".sh", ".md", ".yaml", ".yml", ".toml", ".cfg", ".ini", ".csv", ".tsv", ".env", ".r", ".jl"];
export const editableName = (name: string) => !!langOf(name) || TEXT_EXTS.some((x) => name.toLowerCase().endsWith(x));

export type HostEntry = { path: string; kind: "file" | "folder"; size: number; mtime_ms: number; revision: string };

const T = {
  title: "Files on this host",
  up: "↑ Up",
  hidden: "Show hidden",
  newFile: "New file…",
  newName: "Name of the new file",
  empty: "This folder is empty.",
  more: (n: number, atLeast: boolean) => `${atLeast ? "At least " : ""}${n} more not shown`,
  back: "← Files",
  save: "Save",
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Not saved",
  leave: "Leave without saving your changes?",
  readOnly: (why: string) => `Read-only here: ${why}`,
  big: (max: number) => `larger than ${max >= 2 ** 20 ? `${Math.round(max / 2 ** 20)} MiB` : `${Math.round(max / 1024)} KiB`}`,
  binary: "not UTF-8 text",
  mixedEol: "mixed line endings (CRLF and LF), which this editor would change",
  loading: "Reading…",
  conflict: "This file changed on the host since you opened it.",
  reload: "Reload (discard mine)",
  overwrite: "Overwrite with mine",
  recreate: "Save mine (it was deleted on the host)",
  copy: "Save mine as a copy",
  copied: (p: string) => `Saved as ${p}`,
  failed: (code: string) => `Couldn't do that on the host (${code}).`,
  exists: "A file with that name is already there.",
};

const ERR: Record<string, string> = {
  not_found: "it isn't there any more", exists: "that name is taken", conflict: "it changed on the host", not_folder: "not a folder",
  is_folder: "it's a folder", symlink: "a symbolic link (not followed)", too_large: "too large", bad_form: "not a valid name", io: "the host couldn't read or write it",
  not_a_file: "not a regular file", closed: "the connection to the host ended", protocol: "the host answered wrongly",
};
const why = (e: unknown) => { const c = String((e as any)?.code ?? "error"); return ERR[c] ? `${ERR[c]} (${c})` : c; };

const CSS = `
.hfiles { display: flex; flex-direction: column; min-height: 320px; border: 1px solid light-dark(#d4d4cb, #424542); border-radius: 8px; background: light-dark(#fff, #1e211f); color: light-dark(#1f2421, #d7dcd9); font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
.hfiles .hf-head { display: flex; gap: 8px; align-items: center; padding: 8px 10px; border-bottom: 1px solid light-dark(#e6e5de, #373a37); flex-wrap: wrap; }
.hfiles .hf-head b { margin-right: auto; }
.hfiles .hf-path { font: 12.5px ui-monospace, monospace; color: light-dark(#5d645f, #a5aca7); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 50%; }
.hfiles button { font: inherit; font-size: 13px; padding: 3px 9px; border: 1px solid light-dark(#c9c9bf, #4b4f4c); border-radius: 6px; background: light-dark(#fff, #1e211f); cursor: pointer; }
.hfiles button:hover { background: light-dark(#f1f0ea, #262a27); }
.hfiles .hf-list { overflow: auto; max-height: 60vh; }
.hfiles .hf-row { display: flex; gap: 8px; padding: 4px 10px; cursor: pointer; align-items: center; }
.hfiles .hf-row:hover, .hfiles .hf-row:focus-visible { background: light-dark(#eef2ea, #262a23); outline: none; }
.hfiles .hf-row .n { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hfiles .hf-row.dim .n { color: #8a8f8b; }
.hfiles .hf-row .s { color: light-dark(#5d645f, #a5aca7); font-size: 12px; }
.hfiles .hf-note { padding: 12px; color: light-dark(#5d645f, #a5aca7); }
.hfiles .hf-err { padding: 8px 10px; background: light-dark(#fdecea, #332423); color: light-dark(#7a2418, #faa596); border-bottom: 1px solid light-dark(#e0897c, #9a5950); }
.hfiles .hf-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 6px 10px; background: light-dark(#fff4d6, #2c2614); border-bottom: 1px solid light-dark(#e3c96b, #5d4a00); }
.hfiles .hf-bar[hidden], .hfiles .hf-err[hidden] { display: none; }
.hfiles .hf-status { font-size: 12px; color: light-dark(#5d645f, #a5aca7); }
.hfiles .hf-edit { position: relative; flex: 1; min-height: 50vh; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; tab-size: 4; overflow: hidden; }
.hfiles .hf-edit pre, .hfiles .hf-edit textarea { margin: 0; padding: 10px 12px; font: inherit; white-space: pre; border: 0; box-sizing: border-box; width: 100%; height: 100%; tab-size: 4; }
.hfiles .hf-edit pre { position: absolute; top: 0; left: 0; min-width: 100%; min-height: 100%; height: auto; width: auto; pointer-events: none; overflow: visible; will-change: transform; }
.hfiles .hf-edit textarea { position: absolute; inset: 0; resize: none; outline: none; background: transparent; color: transparent; caret-color: light-dark(#222, #d8dcd9); overflow: auto; }
.hfiles .hf-edit textarea.plain { color: light-dark(#222, #d8dcd9); }
.hfiles .hf-edit textarea[readonly] { color: light-dark(#222, #d8dcd9); background: light-dark(#fafafa, #212421); }
.hfiles .hc { color: light-dark(#6a737d, #98a0a9); font-style: italic; } .hfiles .hs { color: light-dark(#22863a, #68b573); } .hfiles .hn { color: light-dark(#005cc5, #75acfb); }
.hfiles .hk { color: light-dark(#d73a49, #dd7576); font-weight: 600; } .hfiles .hb { color: light-dark(#6f42c1, #af97f2); } .hfiles .hf { color: light-dark(#6f42c1, #af97f2); font-weight: 600; } .hfiles .hd { color: light-dark(#e36209, #cc7143); }
`;
let styled = false;
const style = () => { if (styled) return; styled = true; document.head.append(Object.assign(document.createElement("style"), { textContent: CSS })); };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const parentOf = (p: string) => p.slice(0, Math.max(1, p.lastIndexOf("/")));
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const join = (dir: string, name: string) => (dir === "/" ? "/" + name : dir + "/" + name);
const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 2 ** 20 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 2 ** 20).toFixed(1)} MB`);
const validName = (n: string) => !!n && n !== "." && n !== ".." && !n.includes("/") && !n.includes("\0") && n.length <= 255;

export type HostFilesView = { el: HTMLElement; destroy(): void; /** Unsaved edits open: the page asks before leaving. */ dirty(): boolean; /** The machine's name changed (verified after the pane opened): the heading redrawn. */ retitle(): void };

/** The host's files in `root` (its children replaced). getFiles opens the host's `files` stream (the page's: it builds
 * the channel); it is called at the first verb and again after a stream ended, and destroy closes the one open. */
/** `machine`: the machine's name, read each time the heading is drawn ("Files on <name>"), so the pane says whose files
 * it shows (William Dec 9); none, "this host". */
export function mountHostFiles(root: HTMLElement, getFiles: () => Promise<HostFiles>, machine?: () => string): HostFilesView {
  style();
  const title = () => (machine?.() ? `Files on ${machine()}` : T.title);
  let stream: Promise<HostFiles> | null = null, lim: HostFiles["limits"] = undefined;
  // (the bounds in force: the host's advertised ones, each only if a positive whole number, else the defaults)
  const bound = (k: "readMax" | "writeMax" | "stageMax") => { const v = lim?.[k]; return typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : HOST_FILES[k]; };
  const files = {
    async call(verb: string, params: Record<string, unknown>): Promise<unknown> {
      const s = (stream ??= getFiles());
      let f: HostFiles;
      try { f = await s; } catch (e) { if (stream === s) stream = null; throw Object.assign(e instanceof Error ? e : new Error(String(e)), { code: (e as any)?.code ?? "closed" }); }
      lim = f.limits;
      try { return await f.call(verb, params); } catch (e) {
        // (the stream ended: the next verb opens a new one)
        if (((e as any)?.code === "closed" || (e as any)?.code === "protocol") && stream === s) { stream = null; try { f.close(); } catch { /* (ended) */ } }
        throw e;
      }
    },
  };
  const box = el("div", "hfiles");
  root.replaceChildren(box);
  let cwd = "/", showHidden = false, gen = 0, dirtyNow = false;
  const onLeave = (ev: BeforeUnloadEvent) => { if (dirtyNow) { ev.preventDefault(); ev.returnValue = ""; } };
  addEventListener("beforeunload", onLeave);

  // ---- a folder
  // (the entries shown (dot-names left out unless asked, before the cap), at most listMax; `more`: those shown-worthy
  //  ones read past the cap, counted exactly; `atLeast`: pages were left unread, so there may be more than that)
  async function listAll(folder: string): Promise<{ entries: HostEntry[]; more: number; atLeast: boolean }> {
    const out: HostEntry[] = [];
    let cursor: string | null = null, more = 0;
    do {
      const r = (await files.call("workspace.list", cursor ? { folder, cursor } : { folder })) as { entries: HostEntry[]; cursor: string | null };
      for (const e of r.entries) {
        if (!showHidden && nameOf(e.path).startsWith(".")) continue;
        if (out.length < HOST_FILES.listMax) out.push(e); else more++;
      }
      cursor = r.cursor;
    } while (cursor && out.length < HOST_FILES.listMax);
    return { entries: out, more, atLeast: !!cursor };
  }

  async function showFolder(folder: string) {
    const g = ++gen;
    cwd = folder;
    const head = el("div", "hf-head");
    const up = el("button", "", T.up);
    up.disabled = folder === "/";
    up.onclick = () => void showFolder(parentOf(folder));
    const hid = el("button", "", (showHidden ? "✓ " : "") + T.hidden);
    hid.onclick = () => { showHidden = !showHidden; void showFolder(folder); };
    const nf = el("button", "", T.newFile);
    nf.onclick = () => void newFile();
    head.append(el("b", "hf-title", title()), el("span", "hf-path", folder), up, hid, nf);
    const err = el("div", "hf-err"); err.hidden = true; err.setAttribute("role", "alert");
    const list = el("div", "hf-list");
    list.setAttribute("role", "list");
    list.append(el("div", "hf-note", "…"));
    box.replaceChildren(head, err, list);
    let got: { entries: HostEntry[]; more: number; atLeast: boolean };
    try { got = await listAll(folder); } catch (e) {
      if (g !== gen) return;
      list.replaceChildren();
      err.textContent = T.failed(why(e)); err.hidden = false;
      return;
    }
    if (g !== gen) return;
    const shown = got.entries;
    shown.sort((a, b) => (a.kind === b.kind ? (nameOf(a.path) < nameOf(b.path) ? -1 : 1) : a.kind === "folder" ? -1 : 1));
    list.replaceChildren();
    if (!shown.length && !got.more && !got.atLeast) list.append(el("div", "hf-note", T.empty));
    for (const e of shown) {
      const name = nameOf(e.path), folderRow = e.kind === "folder", can = folderRow || editableName(name);
      const r = el("div", "hf-row" + (can ? "" : " dim"));
      r.tabIndex = 0;
      r.setAttribute("role", "listitem");
      r.dataset.path = e.path;
      r.append(el("span", "", folderRow ? "📁" : "📄"), el("span", "n", name + (folderRow ? "/" : "")), el("span", "s", folderRow ? "" : fmtSize(e.size)));
      const go = () => { if (folderRow) void showFolder(e.path); else if (can) void openFile(e.path); };
      r.onclick = go;
      r.onkeydown = (ev) => { if (ev.key === "Enter") go(); };
      list.append(r);
    }
    if (got.more || got.atLeast) list.append(el("div", "hf-note", T.more(got.more, got.atLeast)));
  }

  async function newFile() {
    const name = (prompt(T.newName, "untitled.py") ?? "").trim();
    if (!name) return;
    if (!validName(name)) return void alert(T.failed("bad_form"));
    const p = join(cwd, name), g = gen;
    try { await files.call("workspace.write", { path: p, content: { base64: "" } }); } catch (e) {
      if (g !== gen) return;
      return void alert((e as any)?.code === "conflict" || (e as any)?.code === "exists" ? T.exists : T.failed(why(e)));
    }
    // (the person went elsewhere meanwhile: made, not opened over where they went)
    if (g !== gen) return;
    await openFile(p);
  }

  // ---- a file
  // (the largest file the editor opens: its own bound, and the host's stage bound, the most one save can write)
  const editMax = () => Math.min(HOST_FILES.editMax, bound("stageMax"));
  // (a whole file, always in ranges (offset/length: the provider answers a range in base64, whose size is bounded,
  //  never a text envelope that JSON escaping can grow past the message cap), each at most the read bound, all of one
  //  revision (a change between ranges reads it again, at most twice more); text if it is UTF-8, else null; big, unread
  //  past its first range, over editMax)
  async function readWhole(path: string, tries = 3): Promise<{ entry: HostEntry; text: string | null; big: boolean }> {
    type Read = { entry: HostEntry; content: { text?: string; base64?: string }; offset: number; eof: boolean };
    const chunks: Uint8Array[] = [], rmax = bound("readMax");
    let offset = 0, first: Read | null = null;
    for (;;) {
      const r = (await files.call("workspace.read", { path, offset, length: rmax })) as Read;
      if (!first) { first = r; if (r.entry.size > editMax()) return { entry: r.entry, text: null, big: true }; }
      else if (r.entry.revision !== first.entry.revision) { if (tries > 1) return readWhole(path, tries - 1); throw Object.assign(new Error("conflict"), { code: "conflict" }); }
      const u = typeof r.content.base64 === "string" ? b64.dec(r.content.base64) : new TextEncoder().encode(r.content.text ?? "");
      chunks.push(u);
      offset += u.length;
      if (offset > editMax()) return { entry: first.entry, text: null, big: true };
      if (r.eof || !u.length) break;
    }
    const all = new Uint8Array(offset);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.length; }
    let text: string | null;
    // (a BOM kept as text, so a save writes it back)
    try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(all); } catch { text = null; }
    return { entry: first.entry, text, big: false };
  }

  async function openFile(path: string) {
    const g = ++gen;
    const head = el("div", "hf-head");
    const back = el("button", "", T.back);
    const save = el("button", "", T.save);
    const status = el("span", "hf-status");
    status.setAttribute("role", "status");
    head.append(back, el("b", "", nameOf(path)), el("span", "hf-path", parentOf(path)), status, save);
    const err = el("div", "hf-err"); err.hidden = true; err.setAttribute("role", "alert");
    const bar = el("div", "hf-bar"); bar.hidden = true;
    const edit = el("div", "hf-edit");
    const pre = el("pre"), ta = el("textarea");
    ta.spellcheck = false;
    ta.setAttribute("aria-label", nameOf(path));
    edit.append(pre, ta);
    // (nothing typed before the file is read: the editor is read-only, and says so, until it is)
    ta.readOnly = true;
    ta.placeholder = T.loading;
    save.disabled = true;
    box.replaceChildren(head, err, bar, edit);
    back.onclick = () => { if (dirtyNow && !confirm(T.leave)) return; dirtyNow = false; void showFolder(parentOf(path)); };

    let r: { entry: HostEntry; text: string | null; big: boolean };
    try { r = await readWhole(path); } catch (e) {
      if (g !== gen) return;
      err.textContent = T.failed(why(e)); err.hidden = false; save.hidden = true; edit.hidden = true;
      return;
    }
    if (g !== gen) return;
    const lang: Lang = langOf(nameOf(path)) ?? "text";
    // (what can be edited: the whole file, as UTF-8 text, within the bounds in force)
    // (line endings: the textarea keeps only LF, so a CRLF file is shown as LF and written back as CRLF; a file mixing
    //  the two, or with a lone CR, can't be written back as it was, and opens read-only)
    // (a BOM kept apart, at byte zero: never shown, so a line typed before the first can't push it into the text)
    const bom = (r.text ?? "").startsWith("\ufeff"), raw = bom ? r.text!.slice(1) : r.text ?? "", crlf = raw.includes("\r\n"), mixed = raw.replace(/\r\n/g, "").includes("\r") || (crlf && /(^|[^\r])\n/.test(raw));
    const roWhy = r.big ? T.big(editMax()) : r.text === null ? T.binary : mixed ? T.mixedEol : "";
    const toDisk = (t: string) => (bom ? "\ufeff" : "") + (crlf ? t.replace(/\n/g, "\r\n") : t);
    let revision = r.entry.revision, savedText = crlf ? raw.replace(/\r\n/g, "\n") : raw, saving = false;
    const paint = () => {
      const t = ta.value;
      if (t.length <= HOST_FILES.liveBytes) { ta.classList.remove("plain"); drawTokens(pre, tokensOf(t + "\n", lang)); }
      else { ta.classList.add("plain"); pre.replaceChildren(); }
    };
    const setDirty = (d: boolean) => { dirtyNow = d; status.textContent = saving ? T.saving : d ? T.unsaved : T.saved; save.disabled = !d || saving || !!roWhy; };
    if (roWhy) {
      ta.readOnly = true;
      ta.value = "";
      save.hidden = true;
      err.textContent = T.readOnly(roWhy); err.hidden = false;
      edit.hidden = true;
      return;
    }
    ta.value = savedText;
    ta.readOnly = false;
    ta.placeholder = "";
    paint();
    setDirty(false);
    ta.addEventListener("input", () => { paint(); setDirty(ta.value !== savedText); });
    // (the highlighting moved with the textarea's scroll by a transform: it has no scroll range of its own to clamp)
    const follow = () => { pre.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`; };
    ta.addEventListener("scroll", follow);
    ta.addEventListener("keydown", (ev) => {
      // (read-only, a write out: the keys change nothing here, as a read-only textarea's own don't)
      if (ta.readOnly) { if (ev.key === "Tab" || ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s")) ev.preventDefault(); return; }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); if (ta.value !== savedText) void doSave(); }
      else if (ev.key === "Tab" && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        const s = ta.selectionStart, e = ta.selectionEnd;
        ta.setRangeText("    ", s, e, "end");
        paint(); setDirty(ta.value !== savedText);
      }
    });
    save.onclick = () => { if (ta.value !== savedText) void doSave(); };

    const tooBig = (t: string) => new TextEncoder().encode(toDisk(t)).length > editMax();
    async function write(target: string, text: string, base: string | null): Promise<HostEntry> {
      const bytes = new TextEncoder().encode(text), wmax = bound("writeMax");
      const terms = (content: unknown, extra: Record<string, unknown> = {}) => ({ path: target, content, ...(base === null ? {} : { base }), ...extra });
      // (always base64: its size is bounded, where a text envelope's JSON escaping can grow past the message cap)
      if (bytes.length <= wmax) return (await files.call("workspace.write", terms({ base64: b64.enc(bytes) }))) as HostEntry;
      // (a staged write: parts in order, base on part 0's terms only, the last committing it as a whole write does)
      const id = stageId(), parts = Math.ceil(bytes.length / wmax);
      let out: unknown;
      for (let i = 0; i < parts; i++) {
        const content = { base64: b64.enc(bytes.subarray(i * wmax, (i + 1) * wmax)) }, last = i === parts - 1;
        const stage = last ? { id, part: i, last: true } : { id, part: i };
        out = await files.call("workspace.write", i === 0 ? terms(content, { stage }) : { path: target, content, stage });
      }
      return out as HostEntry;
    }
    async function doSave(base: string | null = revision) {
      if (saving || g !== gen) return;
      const text = ta.value;
      if (tooBig(text)) { err.textContent = T.failed(why({ code: "too_large" })); err.hidden = false; return; }
      // (the editor read-only while the write is out: what's written is what's shown, nothing typed meanwhile is lost)
      saving = true; setDirty(true); ta.readOnly = true;
      try {
        const e = await write(path, toDisk(text), base);
        if (g !== gen) return;
        revision = e.revision; savedText = text; err.hidden = true; bar.hidden = true;
      } catch (e) {
        if (g !== gen) return;
        if ((e as any)?.code === "conflict") showConflict((e as any)?.detail as HostEntry | undefined);
        else { err.textContent = T.failed(why(e)); err.hidden = false; }
      } finally {
        saving = false;
        if (g === gen) { ta.readOnly = false; setDirty(ta.value !== savedText); }
      }
    }
    function showConflict(current: HostEntry | undefined) {
      bar.replaceChildren(el("span", "", T.conflict));
      const reload = el("button", "", T.reload), over = el("button", "", T.overwrite), copy = el("button", "", T.copy);
      reload.onclick = () => { dirtyNow = false; void openFile(path); };
      // (over the revision the host just reported: a third change meanwhile is caught again. Deleted on the host
      //  meanwhile (no current entry): written as a new file (no base), so a file made there since is never replaced;
      //  mine is never dropped)
      if (!current) over.textContent = T.recreate;
      over.onclick = () => void doSave(current?.revision ?? null);
      copy.onclick = () => void saveCopy();
      bar.append(reload, over, copy);
      bar.hidden = false;
    }
    async function saveCopy() {
      if (saving) return;
      const [stem0, ext] = ((n) => { const i = n.lastIndexOf("."); return i > 0 ? [n.slice(0, i), n.slice(i)] : [n, ""]; })(nameOf(path));
      const text = ta.value, enc = new TextEncoder();
      // (a name within the host's 255 bytes: the stem cut, at a whole character, to leave room for the suffix)
      const named = (suffix: string) => {
        let stem = stem0;
        while (stem && enc.encode(stem + suffix + ext).length > 255) stem = [...stem].slice(0, -1).join("");
        return stem + suffix + ext;
      };
      // (the same bound as Save's: refused here, nothing sent)
      if (tooBig(text)) { err.textContent = T.failed(why({ code: "too_large" })); err.hidden = false; return; }
      saving = true; ta.readOnly = true;
      try { for (let i = 1; i <= 20; i++) {
        const p = join(parentOf(path), named(` (my copy${i > 1 ? " " + i : ""})`));
        try {
          await write(p, toDisk(text), null);
          // (the person went elsewhere meanwhile: the copy is made, and nothing they have open now is replaced)
          if (g !== gen) return;
          dirtyNow = false;
          await openFile(p);
          const s = box.querySelector(".hf-status");
          if (s) s.textContent = T.copied(p);
          return;
        } catch (e) {
          const c = (e as any)?.code;
          // (the name taken, by a file or a folder: the next)
          if (c === "conflict" || c === "exists" || c === "is_folder") continue;
          err.textContent = T.failed(why(e)); err.hidden = false;
          return;
        }
      }
      err.textContent = T.failed("exists"); err.hidden = false;
      } finally { saving = false; if (box.contains(ta)) ta.readOnly = false; }
    }
  }

  void showFolder("/");
  return {
    el: box,
    dirty: () => dirtyNow,
    retitle() { const t = box.querySelector(".hf-title"); if (t) t.textContent = title(); },
    destroy() {
      gen++; removeEventListener("beforeunload", onLeave); box.remove();
      const s = stream; stream = null;
      s?.then((f) => f.close(), () => {});
    },
  };
}
