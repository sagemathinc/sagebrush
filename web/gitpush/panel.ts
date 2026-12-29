// "Push project to GitHub" (Stage A MVP r1 §1, DEV only): the lazy chunk sagebrush-gitpush-panel.js, opened from the
// Storage panel when this browser has the flag (localStorage "sagebrush.gitpush" = the push proxy's address).
//   The folder's current files are read here (only read: nothing in the workspace is written), projected by
//   rules.ts (notebooks without outputs; .sagebrush and git-unsafe names never; data files over 50 MB listed), and
//   handed to the git worker (git-worker.ts), which holds the token, commits and pushes to sagebrush/<name>.
import type { Entry, Workspace } from "../workspace/api";
import { downloadName } from "../workspace/download-name";
import type { BoardDoc } from "../board/doc";
import { Images } from "../board/images";
import { boardPictureFiles } from "../workspace/board-pictures";
import { boardFileText, notebookFileText } from "../workspace/file-bytes";
import { embedAttachments, imageFolder } from "../workspace/image-store";
import { AUTO_MS, GIT_BRANCH, MAX_FILE, branchFor, excluded, parseRepo, signature, stripOutputs } from "./rules";
import { uploadFiles } from "../workspace/upload";
import { freePath, join, safeName } from "../workspace/paths";

export type GitpushHost = {
  say(m: string): void;
  fail(e: unknown): void;
  /** the git worker's address (sagebrush-gitpush-worker.js, beside this chunk) */
  workerUrl: string;
  /** the push proxy's address (the flag's value) */
  proxy: string;
  /** this tab's open documents saved, before their files are read */
  saveOpen?: () => Promise<void>;
  trash: string;
  isMissing(err: unknown): boolean;
};
export type Skip = { path: string; why: string };

const enc = new TextEncoder();
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const ago = (at: number) => { const m = Math.floor((Date.now() - at) / 60_000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} days ago`; };

/** The git worker, one per page, answering requests by id. */
let worker: Worker | undefined;
let seq = 0;
const waiting = new Map<number, [(v: any) => void, (e: Error) => void]>();
export function call(url: string, op: string, args: unknown, transfer: Transferable[] = []): Promise<any> {
  if (!worker) {
    worker = new Worker(url, { type: "module", name: "sagebrush-gitpush" });
    worker.onmessage = (ev) => { const { id, ok, value, error } = ev.data; const w = waiting.get(id); if (!w) return; waiting.delete(id); ok ? w[0](value) : w[1](new Error(error)); };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => { waiting.set(id, [resolve, reject]); worker!.postMessage({ id, op, args }, transfer); });
}

/** Every file under `folder` (outside Trash), in path order, page by page. */
async function* filesUnder(w: Workspace, folder: string, trash: string): AsyncGenerator<Entry> {
  const prefix = folder === "/" ? "/" : folder + "/";
  let after: string | null = null;
  for (;;) {
    const rows = await w.entriesPage(after, 100);
    if (!rows.length) return;
    after = rows[rows.length - 1].path;
    for (const e of rows) {
      if (e.kind === "folder" || !e.path.startsWith(prefix) || e.path === trash || e.path.startsWith(trash + "/")) continue;
      yield e;
    }
    if (rows.length < 100) return;
  }
}

/** One push of `folder`, one at a time across this browser's tabs (each tab has its own git worker, on the same local
 * repository): a person's push waits for one under way; the automatic push (`auto`) is skipped instead (busy). */
export async function pushFolder(w: Workspace, host: GitpushHost, o: { repo: string; folder: string; scope: string; auto?: boolean; onProgress?(n: number): void }): Promise<any> {
  const locks = (navigator as any).locks;
  if (!locks) return pushNow(w, host, o);
  return locks.request(`sagebrush-gitpush:${o.scope}`, { ifAvailable: !!o.auto }, (lock: unknown) => (lock ? pushNow(w, host, o) : { busy: true }));
}

/** Its files read and sent in batches, then the worker's commit and push. */
async function pushNow(w: Workspace, host: GitpushHost, o: { repo: string; folder: string; scope: string; auto?: boolean; onProgress?(n: number): void }) {
  const branch = branchFor(o.folder);
  // (a person's push saves the open documents first; the automatic one pushes what is saved)
  if (!o.auto) await host.saveOpen?.();
  const { sigs, run } = await call(host.workerUrl, "begin", { scope: o.scope, repo: o.repo, folder: o.folder, branch, proxy: host.proxy, author: { name: "Sagebrush", email: "noreply@sagebrush.space" } });
  const skipped: Skip[] = [];
  const prefix = o.folder === "/" ? "/" : o.folder + "/";
  let batch: { path: string; bytes: Uint8Array; sig?: string }[] = [], bytes = 0, keep: string[] = [], n = 0;
  const flush = async () => {
    if (keep.length) { await call(host.workerUrl, "keep", { run, paths: keep }); keep = []; }
    if (batch.length) { const b = batch; batch = []; bytes = 0; await call(host.workerUrl, "put", { run, files: b }, b.map((f) => f.bytes.buffer as ArrayBuffer)); }
  };
  // (the run let go if anything here fails: the worker refuses every other push until it ends or is let go)
  try {
    for await (const e of filesUnder(w, o.folder, host.trash)) {
      const rel = e.path.slice(prefix.length);
      const why = excluded(rel);
      if (why) { skipped.push({ path: e.path, why }); continue; }
      // (not here now, or too large now: what was pushed before stays)
      if (e.remote || e.missing) { skipped.push({ path: e.path, why: "not on this device yet" }); keep.push(rel); continue; }
      if (e.kind === "file" && (e.size ?? 0) > MAX_FILE) { skipped.push({ path: e.path, why: "larger than 50 MB" }); keep.push(rel); continue; }
      const sig = signature(e);
      if (sig && sigs[rel] === sig) { keep.push(rel); continue; }
      let content: any, readRef: unknown;
      try { const r = await w.read(e.path); content = r.content; readRef = r.entry?.ref; } catch (err) {
        if (!host.isMissing(err)) throw err;
        skipped.push({ path: e.path, why: "not on this device yet" }); keep.push(rel); continue;
      }
      let b: Uint8Array;
      // (a notebook's Markdown images kept as files (#1872): embedded, as Download's are, so the pushed .ipynb shows them)
      // (only this notebook's own folder, by the ref of the entry just read, and only if it is still the one listed)
      if (e.kind === "notebook") b = enc.encode(notebookFileText(stripOutputs((await embedAttachments(content, typeof readRef === "string" && readRef === e.ref ? imageFolder("nb", readRef) : null, async (p) => {
        const f = await w.read(p).catch(() => null);
        return f?.content instanceof Uint8Array ? f.content : null;
      })).doc)));
      else if (e.kind === "board") { const images = new Images(boardPictureFiles(w, e.ref)); try { b = enc.encode(await boardFileText(content as BoardDoc, images)); } finally { images.dispose(); } }
      else if (content instanceof Uint8Array) b = content.slice();
      else if (content instanceof ArrayBuffer) b = new Uint8Array(content.slice(0));
      else if (ArrayBuffer.isView(content)) b = new Uint8Array(content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength));
      else { skipped.push({ path: e.path, why: "its bytes are in a form this can't push" }); keep.push(rel); continue; }
      if (b.length > MAX_FILE) { skipped.push({ path: e.path, why: "larger than 50 MB" }); keep.push(rel); continue; }
      batch.push({ path: rel, bytes: b, ...(sig ? { sig } : {}) });
      bytes += b.length;
      o.onProgress?.(++n);
      if (bytes >= 8 * 2 ** 20 || batch.length >= 200) await flush();
    }
    await flush();
  } catch (err) {
    await call(host.workerUrl, "abort", { run }).catch(() => {});
    throw err;
  }
  const done = await call(host.workerUrl, "end", { run });
  return { ...done, branch, skipped };
}

/** The automatic push (M3): this page's, at most one. `dirty` is set by every change the workspace tells this tab
 * (its own, other tabs', agents', and other devices' through sync); a push starts only when the folder was pushed by
 * hand once (its repository and folder are known) and the token is saved. A failure is kept, shown in the panel,
 * and tried again at the next turn. */
type Auto = { dirty: boolean; running: boolean; error?: string; at?: number };
let auto: Auto | undefined;
/** The open sections' redraws, told after each automatic push (a section may open before the automatic push starts). */
const autoListeners = new Set<() => void>();
const T = (): { autoMs?: number } => (globalThis as any).__SB_GITPUSH_TEST__ ?? {};

export function startAuto(w: Workspace, host: GitpushHost): void {
  if (auto) return;
  const a: Auto = (auto = { dirty: true, running: false });
  w.watch(() => { a.dirty = true; });
  const turn = async () => {
    try {
      if (!a.dirty || a.running) return;
      const scope = w.ws.name;
      const st = await call(host.workerUrl, "status", { scope });
      if (!st.repo || !st.folder || !st.hasToken) return;
      a.running = true;
      a.dirty = false;
      try {
        const r = await pushFolder(w, host, { repo: st.repo, folder: st.folder, scope, auto: true });
        if (r?.busy) a.dirty = true;
        else { a.error = undefined; a.at = Date.now(); }
      } catch (e: any) {
        a.dirty = true;
        a.error = e?.message ?? "The push failed.";
      } finally {
        a.running = false;
        for (const f of autoListeners) try { f(); } catch {}
      }
    } finally { setTimeout(turn, T().autoMs ?? AUTO_MS); }
  };
  void turn();
}

/** (M4a) The History list: the branch's commits in this browser, newest first; a commit's files; a file as that commit
 * holds it, shown as text (never as HTML) or offered as a download. Only reads: nothing in the workspace changes. */
export async function showHistory(host: GitpushHost, o: { scope: string; repo: string; branch: string }, into: HTMLElement): Promise<void> {
  const commits: { oid: string; message: string; at: number }[] = await call(host.workerUrl, "log", { ...o, depth: 100 });
  const list = el("ol", { className: "gphist" });
  if (!commits.length) { into.replaceChildren(el("p", { className: "note", textContent: "No versions in this browser yet: push once first." })); return; }
  for (const c of commits) {
    const open = el("button", { textContent: `${c.message.split("\n")[0]} · ${ago(c.at)} · ${c.oid.slice(0, 7)}` });
    const files = el("div");
    open.onclick = async () => {
      if (files.childNodes.length) { files.replaceChildren(); return; }
      const r = await call(host.workerUrl, "files", { ...o, oid: c.oid });
      const ul = el("ul");
      for (const path of r.files as string[]) {
        const view = el("div");
        const b = el("button", { textContent: path, className: "gpfile" });
        b.onclick = async () => {
          if (view.childNodes.length) { view.replaceChildren(); return; }
          const f = await call(host.workerUrl, "read", { ...o, oid: c.oid, path });
          const bytes = f.bytes as Uint8Array;
          let text: string | null = null;
          if (!bytes.includes(0)) try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, 2 ** 20)); } catch {}
          const save = el("button", { textContent: "Download", onclick: () => {
            const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }));
            const a = el("a", { href: url, download: downloadName(path.split("/").pop() || "file") });
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
          } });
          view.replaceChildren(
            text !== null ? el("pre", { className: "gptext", textContent: text + (bytes.length > 2 ** 20 ? "\n…" : "") }) : el("p", { className: "note", textContent: `Not text: ${f.size} bytes.` }),
            save, f.truncated ? el("span", { className: "note", textContent: " (only its first 50 MB)" }) : "",
          );
        };
        ul.append(el("li", {}, b, view));
      }
      if (r.more) ul.append(el("li", { textContent: `and ${r.more} more files` }));
      files.replaceChildren(ul);
    };
    list.append(el("li", {}, open, files));
  }
  into.replaceChildren(el("p", { className: "note", textContent: `Versions of ${o.branch} in this browser, newest first (the same commits as on GitHub once pushed):` }), list);
}

/** (M4b) "Copy from GitHub branch": the branch's files, as its newest commit holds them, into a NEW folder at the top
 * ("<repo> (<branch>)", a free name), each by Upload's own rule (uploadFiles: notebooks and boards made from their
 * files, data files kept), one at a time. Nothing already in the workspace is written: the folder is new, and every
 * data file is made with create(), which refuses a path that is there (never putFile, which writes over). */
export async function copyBranch(w: Workspace, host: GitpushHost, o: { scope: string; repo: string; branch: string; onProgress?(k: number, n: number): void }) {
  if (!GIT_BRANCH.test(o.branch)) throw new Error("That isn't a branch name git takes.");
  const p = parseRepo(o.repo);
  if (!p) throw new Error("That isn't a GitHub repository address (https://github.com/owner/repo).");
  const got = await call(host.workerUrl, "fetchBranch", { scope: o.scope, repo: p.url, branch: o.branch, proxy: host.proxy });
  const skipped: Skip[] = [], refused: string[] = [];
  let made = 0;
  try {
    const top = new Set((await w.list("/")).map((e) => e.path));
    const folder = freePath("/", safeName(`${p.repo} (${o.branch.replace(/\//g, "-")})`), "", (x) => top.has(x));
    if (!folder) throw new Error("No free name at the top of the workspace for the copy.");
    await w.mkdir(folder);
    const keepFile = async (path: string, bytes: Uint8Array) => { await w.create(path, { content: bytes }); };
    const files: string[] = got.files;
    let k = 0;
    for (const rel of files) {
      o.onProgress?.(++k, files.length);
      const why = excluded(rel);
      if (why) { skipped.push({ path: rel, why }); continue; }
      const segs = rel.split("/"), name = segs.pop()!;
      // (a name the workspace would change can't be copied as it is: listed, never renamed)
      if (segs.some((s) => safeName(s) !== s) || safeName(name) !== name) { skipped.push({ path: rel, why: "a name this workspace doesn't take" }); continue; }
      const dir = segs.length ? join(folder, segs.join("/")) : folder;
      if (segs.length && !(await w.stat(dir))) await w.mkdir(dir);
      const { bytes } = await call(host.workerUrl, "fetchRead", { id: got.id, path: rel });
      if ((bytes as Uint8Array).length > MAX_FILE) { skipped.push({ path: rel, why: "larger than 50 MB" }); continue; }
      const r = await uploadFiles(w, [new File([bytes as BlobPart], name)], dir, { maxBytes: MAX_FILE, docMaxBytes: w.limits.maxBoardBytes, mode: "python", keepFile });
      made += r.made.length + r.kept.length;
      for (const x of r.refused) refused.push(`${segs.length ? segs.join("/") + "/" : ""}${x}`);
    }
    return { folder, made, skipped, refused, oid: got.oid as string };
  } finally {
    await call(host.workerUrl, "fetchDone", { id: got.id }).catch(() => {});
  }
}

/** The section in the Storage panel. */
export async function openGitpush(w: Workspace, host: GitpushHost, box: HTMLElement): Promise<void> {
  const scope = w.ws.name;
  const st = await call(host.workerUrl, "status", { scope });
  const repo = el("input", { type: "url", placeholder: "https://github.com/you/repo", value: st.repo ?? "", size: 40 });
  const folder = el("input", { type: "text", value: st.folder ?? "/", size: 24 });
  const token = el("input", { type: "password", placeholder: "github_pat_…", autocomplete: "off", size: 30 });
  token.setAttribute("autocomplete", "off");
  token.spellcheck = false;
  const tokenLine = el("div");
  const status = el("p", { className: "note" });
  const skips = el("div");
  const go = el("button", { textContent: "Push now" });
  // (a push under way keeps Push now off, whatever the token line redraws meanwhile: M2-SEC-1)
  let pushing = false;
  const drawToken = async () => {
    const r = parseRepo(repo.value);
    const has = r ? (await call(host.workerUrl, "status", { scope, repo: r.url })).hasToken : false;
    tokenLine.replaceChildren();
    if (has) tokenLine.append("Token saved in this browser · ", el("button", { textContent: "Forget token", onclick: async () => { await call(host.workerUrl, "forgetToken", { scope, repo: r!.url }); host.say("Token forgotten"); void drawToken(); } }));
    else tokenLine.append(token, " ", el("button", { textContent: "Save token", onclick: async () => {
      const rr = parseRepo(repo.value);
      if (!rr) return host.say("Enter the repository's address first (https://github.com/owner/repo)");
      try { await call(host.workerUrl, "setToken", { scope, repo: rr.url, token: token.value.trim() }); token.value = ""; host.say("Token saved in this browser"); } catch (e: any) { host.say(e.message); }
      void drawToken();
    } }));
    go.disabled = !has || pushing;
  };
  repo.onchange = () => void drawToken();
  const autoLine = el("p", { className: "note" });
  const showLast = (last?: { at: number; commit: string; branch: string }) => {
    status.textContent = last ? `Pushed ${ago(last.at)} to ${last.branch} (${last.commit.slice(0, 7)})` : "Not pushed yet";
    autoLine.textContent = !last ? "After the first push, it pushes again by itself every 10 minutes when something changed, while Sagebrush is open in this browser."
      : auto?.error ? `The automatic push failed: ${auto.error} It tries again in 10 minutes.`
      : "Pushes by itself every 10 minutes when something changed, while Sagebrush is open in this browser.";
  };
  showLast(st.last);
  // (an automatic push meanwhile: the line redrawn while the section is shown)
  const redraw = async () => { if (!box.isConnected) { autoListeners.delete(redraw); return; } showLast((await call(host.workerUrl, "status", { scope })).last); };
  autoListeners.add(redraw);
  go.onclick = async () => {
    const r = parseRepo(repo.value);
    if (!r) return host.say("Enter the repository's address (https://github.com/owner/repo)");
    const f = folder.value.trim().replace(/\/+$/, "") || "/";
    if (pushing) return;
    pushing = true;
    go.disabled = true;
    status.textContent = "Pushing…";
    try {
      const res = await pushFolder(w, host, { repo: r.url, folder: f, scope, onProgress: (n) => { status.textContent = `Pushing… ${n} file${n === 1 ? "" : "s"} read`; } });
      if (res.nothing) status.textContent = "Nothing to push: the folder has no files";
      else showLast(res);
      skips.replaceChildren();
      if (res.skipped.length) {
        const d = el("details", {}, el("summary", { textContent: `Not pushed: ${res.skipped.length} file${res.skipped.length === 1 ? "" : "s"}` }));
        const ul = el("ul");
        for (const s of res.skipped.slice(0, 200)) ul.append(el("li", { textContent: `${s.path}: ${s.why}` }));
        if (res.skipped.length > 200) ul.append(el("li", { textContent: `and ${res.skipped.length - 200} more` }));
        d.append(ul);
        skips.append(d);
      }
    } catch (e: any) {
      status.textContent = e?.message ?? "The push failed.";
    } finally { pushing = false; void drawToken(); }
  };
  // (M4b: Copy from GitHub branch, into a new folder; the branch's name typed, its repository the field's)
  const copyBranchName = el("input", { type: "text", placeholder: "agent/x", size: 24 });
  copyBranchName.spellcheck = false;
  const copyStatus = el("div");
  let copying = false;
  const copyBtn = el("button", { textContent: "Copy into a new folder", onclick: async () => {
    if (copying) return;
    const r = parseRepo(repo.value), b = copyBranchName.value.trim();
    if (!r) return host.say("Enter the repository's address first (https://github.com/owner/repo)");
    if (!GIT_BRANCH.test(b)) return host.say("Enter the name of a branch on GitHub (for example agent/x)");
    copying = true;
    copyBtn.disabled = true;
    copyStatus.replaceChildren(el("p", { className: "note", textContent: `Fetching ${b}…` }));
    try {
      const res = await copyBranch(w, host, { scope, repo: r.url, branch: b, onProgress: (k, n) => { copyStatus.firstElementChild!.textContent = `Copying ${b}: ${k} of ${n} files`; } });
      const lines = [...res.skipped.map((x) => `${x.path}: ${x.why}`), ...res.refused];
      copyStatus.replaceChildren(el("p", { className: "note", textContent: `Copied ${res.made} file${res.made === 1 ? "" : "s"} of ${b} (${res.oid.slice(0, 7)}) into ${res.folder}` }));
      if (lines.length) {
        const ul = el("ul");
        for (const l of lines.slice(0, 200)) ul.append(el("li", { textContent: l }));
        copyStatus.append(el("details", {}, el("summary", { textContent: `Not copied: ${lines.length}` }), ul));
      }
    } catch (e: any) {
      copyStatus.replaceChildren(el("p", { className: "note", textContent: e?.message ?? "The copy failed." }));
    } finally { copying = false; copyBtn.disabled = false; }
  } });
  // (M4a: the History list, of the repository and folder last pushed here)
  const hist = el("div");
  const histBtn = el("button", { textContent: "History", onclick: async () => {
    if (hist.childNodes.length) { hist.replaceChildren(); return; }
    const s2 = await call(host.workerUrl, "status", { scope });
    if (!s2.repo || !s2.folder) { hist.replaceChildren(el("p", { className: "note", textContent: "No versions in this browser yet: push once first." })); return; }
    try { await showHistory(host, { scope, repo: s2.repo, branch: branchFor(s2.folder) }, hist); } catch (e: any) { hist.replaceChildren(el("p", { className: "note", textContent: e?.message ?? "The history couldn't be read." })); }
  } });
  box.replaceChildren(
    el("p", {}, el("b", { textContent: "Push to GitHub" }), " (preview)"),
    el("div", {}, "Repository ", repo),
    el("div", {}, "Folder ", folder, el("span", { className: "note", textContent: " pushes to the branch sagebrush/<its name>; never main" })),
    tokenLine,
    el("p", { className: "note", textContent: "Use a fine-grained token for this one repository, with Contents: Read and write, expiring in 30 days or less. It stays in this browser: Sagebrush's servers never store it. Notebooks are pushed without their outputs." }),
    go, status, autoLine, skips, histBtn, hist,
    el("p", {}, el("b", { textContent: "Copy from GitHub branch" })),
    el("div", {}, "Branch ", copyBranchName, " ", copyBtn, el("span", { className: "note", textContent: " into a new folder; nothing already here is changed" })),
    copyStatus,
  );
  await drawToken();
}
