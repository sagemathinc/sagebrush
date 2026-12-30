// Share… of a notebook on the Agents page: its link, published and published again (publish.ts), in the
// dialog of dialog.ts. In a chunk of its own (/sagebrush-share-notebook.js),
// loaded when it's chosen; there while it's open, one at a time. Nothing leaves this browser before Publish is pressed.
import type { Workspace } from "../workspace/api";
import { createShareDialog, KIND_SAYS, KINDS } from "./dialog";
import { linkKeys } from "./link-keys";
import { withKey } from "./link-key";
import { kindOf, publish } from "./publish";
import { ShareSent } from "./sent";
import { shareStatus, signInUrl, type LinkKind, type Me } from "./upload";
import { fileOf, type Opened } from "./versions";

export interface ShareNotebookHost {
  ws: Workspace;
  /** the notebook: its record in the workspace, and its file's name, without .ipynb */
  ref: string;
  name: string;
  /** whether it's still open here, and saved from here */
  here: () => boolean;
  /** as it's shown; whole, with its pictures in it (`but`: what couldn't be, "" when all is); as a file's text */
  shown: () => any;
  whole: () => Promise<{ doc: any; but: string }>;
  toIpynb: (doc: any) => string;
  stored: () => Promise<any>;
  setMeta: (m: object) => void;
  saved: () => Promise<unknown>;
  /** its earlier versions as a file to publish with it (null: there are none) */
  history: () => Promise<{ json: string; versions: number } | null>;
  /** what each cell's last run read, by its id; where its interpreter finds what it imports (null: none is running) */
  fileReads: () => Map<string, string[]>;
  importInfo: () => Promise<any>;
  /** the records of first uploads (stores.js openShareSentDb) */
  sentDb: () => Promise<IDBDatabase | null>;
  /** Share chosen again after a sign-in: where that comes back to */
  back: string;
}

const HTML = `<form method="dialog" class="sharetop"><b id="sharetitle">Share</b><button aria-label="Close">✕</button></form>
<div id="shareup">
<p class="note" id="shareelsewhere" hidden>This site can't publish. Open the notebook on <a class="learn" href="https://sagebrush.space/" target="_blank" rel="noopener">sagebrush.space</a> and sign in to publish it there.</p>
<div id="sharesignin" hidden><p class="note">Sharing publishes a copy, with a link anyone can open. The notebook itself stays here.</p><a class="btn" id="signin" href="#">Sign in</a></div>
<p class="note" id="shareunreachable" hidden>Sagebrush couldn't reach its server to check your sign-in. Open Share again in a moment.</p>
<div id="shareform" hidden>
<div class="sharecard" id="sharecard" hidden>
<div class="sharecardrow">
<a id="sharecardlink" target="_blank" rel="noopener" hidden></a><span id="sharecardnone" class="note">No link yet</span>
<button type="button" id="sharecardcopy" hidden>Copy</button>
<button type="button" id="sharecardmore" aria-label="More" aria-haspopup="menu" aria-expanded="false" hidden>⋯</button>
</div>
<div id="sharecardmenu" class="sharemenu" role="menu" hidden><button type="button" role="menuitem" id="shareversionlink">Copy a link to this version only</button><button type="button" role="menuitem" id="sharekindother" hidden></button></div>
<p class="note" id="sharewho">Anyone with the link can view, run and copy it, and Sagebrush can read it. <a class="learn" id="sharelearn" href="/docs/sharing" target="_blank" rel="noopener">Learn more</a></p>
<p class="note" id="sharekeep" hidden></p>
</div>
<div id="sharebefore" aria-live="polite"></div>
<fieldset id="sharekind" hidden><legend class="sharesr">Who can read it</legend>
<label><input type="radio" name="sharekind" value="private"><span><b>Private link</b><span class="note">${KIND_SAYS.private}<span id="sharekindplan" hidden> ${KINDS.plan}</span></span></span></label>
<label><input type="radio" name="sharekind" value="public"><span><b>Public link</b><span class="note">${KIND_SAYS.public}</span></span></label>
</fieldset>
<p class="note" id="sharekindnote" hidden> <button type="button" id="sharekindback">Cancel</button></p>
<div class="sharestaterow"><p class="sharestate" id="sharestate" aria-live="polite"></p><div class="shareaction"><button class="primary" id="shareupload">Publish link</button> <span id="shareprogress" class="note"></span></div></div>
<div class="result" id="shareresult" aria-live="polite"></div>
<p class="note" id="sharestatus" aria-live="polite"></p>
<details id="shareopts">
<summary>Options <span class="note" id="shareoptsum"></span></summary>
<div class="shareoptsbody">
<label>Title <input type="text" id="sharetitlein" maxlength="200"></label>
<label>Author(s) <input type="text" id="shareauthor" maxlength="200"></label>
<div class="sharelic"><label for="sharelicense">License</label><span class="sharelicctl"><select id="sharelicense"><option value="">None given</option><option value="CC-BY-4.0">CC BY 4.0</option><option value="CC0-1.0">CC0 (public domain)</option><option value="MIT">MIT</option><option value="Apache-2.0">Apache 2.0</option></select> <button type="button" class="shareinfo" id="sharelicinfo" aria-label="What the license means" aria-expanded="false" aria-controls="sharelicpop">ⓘ</button></span></div>
<div class="sharepop" id="sharelicpop" role="note" hidden><span id="sharelictext">With None given, what you share is governed by <a class="learn" id="sharelicensewhat" href="https://cocalc.ai/policies" target="_blank" rel="noopener">CoCalc's policies</a>. Choose a license if you want one to apply.</span></div>
<label class="sharehist"><input type="checkbox" id="sharehist"> Include edit history (TimeTravel)</label>
<p class="note" id="sharehistnote" hidden></p>
<div class="sharefiles"><span class="sharelabel">Files</span><span><span id="sharefilesum">This notebook</span> <button type="button" id="shareaddfiles" aria-expanded="false">Add files…</button></span></div>
<div id="sharepicker" hidden>
<div class="sharepickbox">
<input type="search" id="sharesearch" placeholder="Search all files…" aria-label="Search all files">
<div id="sharelist" class="plist" role="group" aria-label="Files to include"><div id="sharelistinner"></div></div>
</div>
<div class="sharebar" hidden><button type="button" id="shareall">Select all</button> <button type="button" id="sharenone">Select none</button></div>
<p class="note" id="sharesummary" hidden></p>
<p class="note" id="sharecount"></p>
</div>
</div>
</details>
</div>
</div>
<p class="note" id="sharebut" hidden></p>
<p class="note" id="sharechecking" aria-live="polite"></p>
<p class="sharefoot" id="sharemineat"><a class="learn" id="sharemine" href="#">Your shares</a></p>`;
// (the notebook page's rules for it, all under the dialog; the names of its colors, from the Agents page's)
const CSS = `#sharedlg { --cell: var(--card, #fff); --fg: var(--ink, #24231f); border: 1px solid var(--line); border-radius: 10px; background: var(--cell); color: var(--fg); padding: 14px 16px; width: min(560px, 92vw); box-sizing: border-box; font-size: 14px;
  &::backdrop { background: rgba(0,0,0,.35); }
  .sharetop { display: flex; justify-content: space-between; align-items: center; margin: 0; }
  button, .btn { font: inherit; font-size: 13.5px; padding: 5px 12px; border: 1px solid var(--line); border-radius: 7px; background: var(--cell); color: inherit; cursor: pointer; text-decoration: none; }
  button:disabled { opacity: .5; cursor: default; }
  .primary { background: var(--accent2, #4a6b49); border-color: var(--accent2, #4a6b49); color: #fff; }
  [hidden] { display: none !important; }
  a { color: var(--accent2, #4a6b49); }
  .note { color: var(--muted); font-size: 13px; margin: 2px 0 8px; }
  label { display: flex; gap: 8px; align-items: center; margin: 6px 0; font-size: 13px; }
  .plist { position: relative; height: 30vh; min-height: 160px; overflow: auto; border: 1px solid var(--line); border-radius: 6px; margin: 6px 0; }
  .plist > div { position: relative; }
  .sharerow { position: absolute; left: 0; right: 0; height: 40px; padding: 2px 8px; box-sizing: border-box; font-size: 13px; }
  .sharerow label { margin: 0; white-space: nowrap; }
  .sharerow .name { overflow: hidden; }
  .sharerow .size { color: var(--muted); margin-left: auto; padding-left: 8px; }
  .sharerow .why { color: var(--muted); font-size: 12px; padding-left: 24px; height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sharebar button { font-size: 12px; }
  #shareupload.busy::before { content: ""; display: inline-block; width: 10px; height: 10px; margin-right: 6px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: sbspin .8s linear infinite; vertical-align: -1px; }
  #sharechecking:empty { margin: 0; }
  #sharechecking[data-state="done"] { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  @media (prefers-reduced-motion: reduce) { #shareupload.busy::before { animation: none; border: 0; border-radius: 0; width: auto; height: auto; content: "…"; } }
  .result { overflow-wrap: anywhere; font-size: 13px; }
  .sharehist { display: block; margin: 10px 0 0; font-size: 13.5px; } #sharehistnote { margin: 2px 0 10px 22px; }
  .sharecard { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; position: relative; margin-bottom: 10px; }
  .sharecardrow { display: flex; gap: 8px; align-items: center; min-height: 30px; }
  #sharecardlink { flex: 1; min-width: 0; font-size: 15.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #sharecardnone { display: none; }
  .sharecard .note { margin: 6px 0 0; }
  .sharemenu { position: absolute; right: 10px; top: 42px; background: var(--cell); border: 1px solid var(--line); border-radius: 6px; padding: 4px; z-index: 5; box-shadow: 0 4px 14px rgba(0,0,0,.15); }
  .sharemenu button { border: 0; background: none; padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; text-align: left; }
  .sharestaterow { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; margin: 4px 0 10px; }
  .sharestate { margin: 0; font-size: 13.5px; flex: 1 1 14em; }
  .shareaction { margin: 0; }
  .shareaction:has(#shareupload[hidden]):not(:has(#shareprogress:not(:empty))) { display: none; }
  #sharekind { border: 0; padding: 0; margin: 0 0 8px; min-width: 0; }
  #sharekind label { align-items: flex-start; gap: 9px; margin: 0; padding: 6px 0; font-size: 13.5px; cursor: pointer; }
  #sharekind label:has(input:disabled) { cursor: default; } #sharekind label:has(input:disabled) b { opacity: .55; }
  #sharekind input { margin: 3px 0 0; } #sharekind b { font-weight: 600; } #sharekind .note { display: block; margin: 1px 0 0; } #sharekind .note span { display: inline; }
  #sharecard { margin-top: 10px; }
  #sharekindback { padding: 2px 9px; font-size: 12.5px; }
  #sharebefore > div { font-size: 13px; margin: 0 0 10px; } #sharebefore button { padding: 2px 9px; font-size: 12.5px; }
  #sharecardmenu button { display: block; width: 100%; white-space: nowrap; }
  #sharewho.under { margin: -4px 0 10px; }
  /* (which files it uses, as found: said when its code wasn't looked through, else with Options) */
  &:not([data-files="not-analyzed"]):not(:has(#shareopts[open])) #sharestatus { display: none; }
  #shareopts { margin-top: 6px; border-top: 1px solid var(--line); padding-top: 8px; }
  #shareopts summary { cursor: pointer; font-size: 13.5px; }
  #shareopts summary .note { margin-left: 6px; }
  .shareoptsbody { padding: 8px 0 2px; }
  .shareoptsbody > label:not(.sharehist), .sharelic, .sharefiles { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 10px; align-items: center; margin: 8px 0; font-size: 13.5px; }
  .shareoptsbody input[type=text], .shareoptsbody select { box-sizing: border-box; height: 32px; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--cell); color: var(--fg); font: inherit; font-size: 13.5px; }
  .shareoptsbody input[type=text] { width: 100%; }
  .sharelic > label { margin: 0; font-size: inherit; }
  .sharelicctl { display: flex; align-items: center; gap: 6px; }
  .shareinfo { border: 0; background: none; padding: 2px 4px; font-size: 15px; color: var(--muted); cursor: pointer; }
  .sharepop { margin: -2px 0 8px 86px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--cell); font-size: 12.5px; }
  .shareoptsbody > .sharehist { display: block; margin: 10px 0 0 86px; font-size: 13.5px; }
  .shareoptsbody > .sharehist input { margin: 0 6px 0 0; }
  .shareoptsbody > #sharehistnote { margin: 2px 0 8px 105px; }
  .sharefiles > span:last-child { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
  .sharepickbox { border: 1px solid var(--line); border-radius: 6px; overflow: hidden; margin: 4px 0; }
  #sharesearch { display: block; width: 100%; box-sizing: border-box; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; padding: 7px 10px; font: inherit; font-size: 13.5px; background: transparent; color: var(--fg); }
  #sharesearch:focus { outline: none; background: color-mix(in srgb, var(--accent) 6%, transparent); }
  #sharepicker .sharerow { display: flex; flex-direction: column; justify-content: center; }
  #sharepicker .sharerow .why:empty { display: none; }
  #sharepicker .plist { height: auto; min-height: 0; max-height: 240px; border: 0; border-radius: 0; margin: 0; }
  .sharerow .lock { display: inline-flex; width: 13px; justify-content: center; margin: 0 3px; color: var(--muted); }
  .sharerow .lock[hidden] { display: none; }
  .sharesr { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .sharefoot { margin: 12px 0 0; padding-top: 8px; border-top: 1px solid var(--line); font-size: 13px; }
}
@keyframes sbspin { to { transform: rotate(360deg); } }`;

const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

let showing: { d: HTMLDialogElement; open: () => void } | null = null;
/** Opens the dialog; resolves once it's closed. Chosen again while it's there, that one is shown. */
export async function openShareNotebook(h: ShareNotebookHost): Promise<void> {
  if (showing) return showing.open();
  if (!document.getElementById("sbsharestyle")) document.head.append(Object.assign(document.createElement("style"), { id: "sbsharestyle", textContent: CSS }));
  const d = document.createElement("dialog");
  d.id = "sharedlg";
  d.setAttribute("aria-labelledby", "sharetitle");
  d.innerHTML = HTML;
  document.body.append(d);
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => d.querySelector("#" + id) as T;
  // (tried: a first upload of it may have been published already; its files may be the site's, so only the site can say
  //  whether they fit)
  let tried = false, me: Me | null = null, bytes = new Uint8Array(), db: Promise<IDBDatabase | null> | null = null;
  const file = h.name.replace(/[\\/:*?"<>|]+/g, "_") || "notebook";
  const { ws } = h;
  const readFile = async (f: { path: string; fid?: string }) => {
    const shown = f.path.replace(/^\/+/, ""), e = await ws.stat(f.path).catch(() => null);
    if (!e || e.kind !== "file" || (f.fid && e.fid !== f.fid)) throw new Error(`${shown} changed; check the list and upload again`);
    const b = await ws.contents(e);
    if (!(b instanceof Uint8Array)) throw new Error(`${shown} can't be read`);
    return b;
  };
  // (what is published is the notebook as it is then, its pictures in it; what couldn't be put in is said)
  const prepare = async () => {
    const { doc, but } = await h.whole();
    bytes = new TextEncoder().encode(h.toIpynb({ ...doc, name: h.name }));
    $("sharebut").hidden = !but;
    $("sharebut").textContent = but ? `Not all of this notebook can be published${but}.` : "";
  };
  const sent = new ShareSent(() => (db ??= h.sentDb().catch(() => null)), () => ws.main ?? null);
  // (the links whose keys this browser has, whole: nobody else can say them)
  const whole = new Map<string, string>(), opened = new Map<string, Promise<Opened>>();
  const plain = (id: string) => new URL("/s/" + id, location.href).href;
  // (what says that this notebook's link is private: what is kept with it, or its key here)
  const isPrivate = () => { const d = h.shown(); return kindOf(d) === "private" || (!!d.share_id && whole.has(d.share_id)); };
  const mayHaveKeys = () => { const d = h.shown(); return !!(me?.private_link || d.share_id || d.share_attempt); };
  const readKeys = async () => { if (me && mayHaveKeys()) for (const r of await linkKeys.all(me.account_id).catch(() => [])) if (r.id) whole.set(r.id, withKey(plain(r.id), r.key)); };
  // (this account's own links as the site lists them, and whether others can open each; null: it couldn't be asked)
  let own: Map<string, boolean | null> | null = null;
  const readOwn = async () => {
    if (!me || !(h.shown().share_id || kinds.before().length)) return;
    const v = await fetch("/api/share/mine", { credentials: "same-origin", signal: AbortSignal.timeout(10_000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    own = Array.isArray(v?.collections) ? new Map(v.collections.map((c: any) => [c?.id, typeof c?.opens === "boolean" ? c.opens : null])) : null;
  };
  const site = (name: string) => import(new URL(name, import.meta.url).href);
  const privately = (): Promise<typeof import("./private-publish")> => site("sagebrush-share-private-publish.js").catch(() => { throw Object.assign(new Error("What makes a private link couldn't be loaded, so nothing was published. Check your connection and try again."), { plain: true }); });
  let triedKind: LinkKind = "public";
  const kinds = {
    may: () => me?.private_link ?? "no",
    ends: () => me?.private_links_end ?? null,
    opens: (id: string = h.shown().share_id) => (!own ? null : own.has(id) ? own.get(id)! : "theirs" as const),
    kind: (): LinkKind => (isPrivate() ? "private" : "public"),
    isPrivate: () => { if (h.here()) h.setMeta({ share_kind: "private" }); },
    keyless: () => isPrivate() && !whole.has(h.shown().share_id),
    tried: () => triedKind,
    open: async (c: any): Promise<Opened> => {
      const url = whole.get(c.id), key = url?.split("#k=")[1];
      if (!key) return null;
      const at = `${c.id}@${c.version}`;
      // (what couldn't be read is asked for again the next time)
      if (!opened.has(at)) opened.set(at, (async () => { const m: typeof import("./private") = await site("sagebrush-share-private.js"), o = await m.openPrivate(key, c.manifest.files, (f) => fileOf(c, f.sha256!)); return typeof o === "string" ? null : o; })().catch(() => { opened.delete(at); return null; }));
      return opened.get(at)!;
    },
    before: () => { const b = h.shown().share_before; return Array.isArray(b) ? b.filter((x: any) => typeof x?.id === "string" && x.id !== h.shown().share_id).map((x: any) => ({ id: x.id as string, kind: (x.kind === "private" ? "private" : "public") as LinkKind })) : []; },
    end: async (id: string) => {
      const is = await (await privately()).endLink(id);
      // (only what the server confirms: a link it doesn't find stays asked about, and its key stays)
      if (is !== "ended") return is;
      kinds.leave(id);
      const row = me && (await linkKeys.byId(me.account_id, id).catch(() => undefined));
      if (row) await linkKeys.drop(row.account, row.attempt).catch(() => {});
      return is;
    },
    leave: (id: string) => { if (!h.here()) return; const rest = kinds.before().filter((x) => x.id !== id); h.setMeta({ share_before: rest.length ? rest : null }); },
  };
  const dialog = createShareDialog({
    // (a site that says nothing of them has none; but a link that is private here is called that, whatever the site leaves out)
    kinds: () => (me?.private_link || isPrivate() || h.shown().share_attempt_kind === "private" || kinds.before().length ? kinds : null),
    dlg: d,
    notebookId: () => (h.here() ? h.ref : null),
    listFiles: async () => (await ws.list("/", { recursive: true })).filter((e) => e.kind === "file").map((e) => ({ path: e.path, size: e.size, fid: e.fid, rev: e.rev })),
    readFile,
    readBytes: (path) => readFile({ path }),
    cells: () => { const { mode, cells } = h.shown(); return cells.map((c: any, index: number) => ({ index, kind: c.type === "markdown" ? "markdown" : ["sage", "magma", "matlab"].includes(mode) ? mode : "python", source: String(c.code ?? "") })); },
    fileReads: () => { const at = new Map<string, number>(h.shown().cells.map((c: any, i: number) => [c.id, i])); return new Map([...h.fileReads()].filter(([id]) => at.has(id)).map(([id, reads]) => [at.get(id)!, reads])); },
    importInfo: async () => {
      const m = await Promise.race([h.importInfo(), new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
      if (!m || !Array.isArray(m.path) || typeof m.cwd !== "string") return null;
      return { cwd: m.cwd, importPath: m.path.map((dir: unknown) => ({ dir: String(dir), workspace: !String(dir).startsWith("/$pyjs") })), builtinModules: m.builtins ?? [], externalModules: m.lib ?? [], packageModules: m.packages ?? [] };
    },
    createWorker: () => new Worker(new URL("sagebrush-share-deps.js", import.meta.url)),
    fmtSize,
    bounds: () => ({ maxFiles: 10000, maxFileBytes: me?.limits?.max_file_bytes, bytesLeft: me?.limits && !tried ? me.limits.storage_bytes - me.usage : undefined }),
    published: () => { const id = h.shown().share_id; return id ? whole.get(id) ?? plain(id) : null; },
    unsure: async () => {
      const g = me ? await sent.get(me.account_id, h.ref) : null;
      if (g?.tag === "unreadable") throw new Error("its record can't be read");
      // (of a notebook that has a link: only the try that is still its own, not one whose record is late to go)
      tried = g?.tag === "attempt" && g.asked && (!h.shown().share_id || h.shown().share_attempt === g.attempt);
      if (tried && g?.tag === "attempt") triedKind = g.kind;
      return tried;
    },
    notebook: () => ({ path: file + ".ipynb", data: bytes }),
    prepareNotebook: prepare,
    history: async () => {
      const a = await h.history();
      if (!a) return null;
      return { path: file + ".sbreplay", data: new Uint8Array(await new Response(new Blob([a.json]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()), versions: a.versions };
    },
    upload: (o, progress) => publish({ ref: h.ref, account: () => me?.account_id ?? null, sent, here: h.here, shown: h.shown, stored: h.stored, setMeta: h.setMeta, saved: h.saved, privately, keyHere: (id) => whole.has(id) }, { ...o, title: o.title.trim() || h.name }, progress)
      .then((r) => { tried = false; const id = h.shown().share_id; if (r.kind === "private" && id && r.url.includes(id)) { whole.set(id, r.url); (own ??= new Map()).set(id, true); } return r; },
        async (e) => { if (e?.unsure) { tried = !h.shown().share_id || !!o.anew; triedKind = o.kind ?? "public"; } else if (e?.settled || e?.code === "plan" || e?.code === "unknown") tried = false; await Promise.all([readKeys(), readOwn()]); throw e; }),
  });
  const over = new Promise<void>((r) => d.addEventListener("close", () => setTimeout(() => {
    // (an upload under way shows it again: dialog.ts)
    if (d.open || dialog.busy) return;
    showing = null;
    d.remove();
    void db?.then((x) => x?.close());
    r();
  })));
  const list = () => void dialog.open().catch(() => { $("shareresult").textContent = "This browser's files couldn't be listed, so it can't be published now. Close this and open Share again."; });
  // (closed and opened again before the close was heard of: an opening of its own, its files listed and chosen anew)
  showing = { d, open: () => { if (d.open) return; d.showModal(); if (me) list(); } };
  $("sharemine").onclick = async (e) => {
    e.preventDefault();
    if (dialog.busy) return;
    try {
      const m = await import(new URL("sagebrush-share-mine.js", import.meta.url).href);
      d.close();
      await m.openYourShares();
    } catch { $("sharechecking").dataset.state = ""; $("sharechecking").textContent = "Your shares couldn't be loaded; check your connection and try again."; }
  };
  const checking = $("sharechecking");
  checking.dataset.state = "checking";
  $("sharesignin").hidden = $("shareunreachable").hidden = $("shareform").hidden = true;
  d.showModal();
  // (once it's shown, so it is announced)
  setTimeout(() => { if (checking.dataset.state === "checking") checking.textContent = "Checking your sign-in…"; }, 50);
  const [s] = await Promise.all([shareStatus(), prepare().catch(() => {})]);
  if (!d.open) return over;
  me = s.enabled ? s.me : null;
  // (before the form is shown: what it says of the notebook's link depends on them)
  await Promise.all([readKeys(), readOwn()]);
  if (!d.open) return over;
  const none = !s.enabled && !("error" in s);
  checking.dataset.state = "done";
  checking.textContent = me ? "Signed in: choose what to publish." : s.enabled ? "Sign in to publish." : none ? "Publishing isn't available on this site." : "Couldn't reach the server to check your sign-in.";
  $("shareelsewhere").hidden = !none;
  $("sharemineat").hidden = none;
  $("shareunreachable").hidden = s.enabled || none;
  $("sharesignin").hidden = !!me || !s.enabled;
  $("shareform").hidden = !me;
  $<HTMLAnchorElement>("signin").href = signInUrl(h.back);
  if (me) {
    const title = $<HTMLInputElement>("sharetitlein");
    title.value = title.dataset.nameDefault = h.name;
    if (me.private_link) $<HTMLAnchorElement>("sharelearn").href = "/docs/sharing#kinds";
    list();
  }
  return over;
}
