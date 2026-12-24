// The LaTeX editor's entry from the notebook page (index.html), in a build with it (__SB_LATEX__, on by default:
// web/build.ts). Kept small: it is in the page's own script. On on the hosts that serve the editor's files (the build's
// list: sagebrush.space and dev.sagebrush.space; the loopback hosts too in a "test" build), for everyone: no flag (William,
// Nov 2: on by default), and in the desktop app, which ships them (app/build-frontend.mjs). On, it installs the hooks the
// file browser and the preview call (__sbTex, __sbTexP) and, for /?tex=<fid>, fetches the page (dist/sagebrush-latex.js)
// and mounts it. Elsewhere (the CLI's page, the phone apps), with ?tex=: a one-line note offering the file's preview.
import type { Workspace, Entry } from "../workspace/api";
import { renderFileMenu, fileMenuKey } from "../workspace/filemenu";
import { openFilesDialog, recentLabel, recentOpened } from "../workspace/fileopen";
import { freePath, safeName } from "../workspace/paths";
import { openGallery } from "../examples/open";
import { render as markdown } from "../markdown";
import { loadRemotePicture } from "../safe-html";
import { siteHref } from "../docs-link";
import { desktopApp } from "../desktop-app";
import { frameBridge, placeWorkspace, type PlaceBridge, type PlaceInfo } from "./place-ws";

declare const __SB_LATEX_TEST__: boolean | undefined;

// (whether this page is the desktop app's: its own module, ../desktop-app.ts, which every build has)
export { desktopApp };
/** Why Run doesn't run in the desktop app, where the page gives it no interpreter (the app's engine is its interpreter
 * since #1540: index.html texSandbox; this is said only if that is missing). */
export const APP_NO_RUN = "Run isn't available in the desktop app: to run this document's code, upload it, and the files it uses, to sagebrush.space and run it there in Chrome or Edge";
/** The editor's Run sandbox on this page (index.html texSandbox): the runner's worker where the page has the runner
 * (`runner`, RUNNER); else, in the desktop app (`desktop`), the app's engine (`AppTexWorker`, #1540), never the
 * browser runner's worker; else none (null: Run says why, APP_NO_RUN in the app). A function of its own so the choice is
 * tested (test-latex-units.mjs, #4317). */
export function texSandboxFor<K, W, A>(o: { runner: boolean; desktop: boolean }, w: { WorkerKernel: K; RunnerWorker: W; AppTexWorker: A }) {
  return o.runner ? { WorkerKernel: w.WorkerKernel, RunnerWorker: w.RunnerWorker } : o.desktop ? { WorkerKernel: w.WorkerKernel, RunnerWorker: w.AppTexWorker } : null;
}

// (the page module, from the site's root, where this page is: a variable, so the bundler leaves it to the browser)
const PAGE = "/sagebrush-latex.js";
const g: any = globalThis;
const isTex = (e: Entry) => /\.tex$/i.test(e.path);
// (the editor's address for a .tex: the notebook page's /?tex=<fid>; on the CLI's page (sagebrush notebook,
//  window.__SAGEBRUSH_LOCAL__), whose server serves the notebook page at /nb/<file>/ and a listing at /, this page's own
//  path, #18145)
const pageAt = () => (g.__SAGEBRUSH_LOCAL__ ? location.pathname : "/");
const texUrl = (fid: string) => pageAt() + "?tex=" + fid;
// (to another page once the editor's edit is written: page.ts's leaveThen, once the editor is up)
const leave = (url: string) => (g.__sbLeaveTo ? void g.__sbLeaveTo(url) : (g.__sbTexLeave ?? ((go: () => void) => go()))(() => location.assign(url)));
/** New ▸ LaTeX document in `folder`: "Untitled.tex" (or "Untitled (2).tex", ...) there, opened in the editor. */
export const texNew = (ws: Workspace, folder = "/") => import(PAGE).then((x) => x.newTex(ws, g.__sbTex, folder), (r) => alert(r));
/** The editor's File menu, drawn by the one File menu (filemenu.ts, as on the notebook and board pages: the same items
 * in the same order, U0) from this page's script, so the editor's chunk carries no copy of it: handed to the editor
 * at mount (its host's `fileMenu`). `print`: the editor's own Print or save as PDF; `close`: the menu closed. */
function texFileMenu(ws: Workspace, menu: HTMLElement, o: { print(): void; close(): void; fid: string; text?(): string | null; save?(): Promise<void>; share?: TexShare | null }) {
  const go = (e: Entry, how: "here" | "tab" = "here") => {
    const url = e.kind === "board" ? "/board/?doc=local:" + e.ref : e.kind === "notebook" ? pageAt() + "?nb=" + encodeURIComponent(e.ref!) : isTex(e) && e.fid ? texUrl(e.fid) : null;
    if (url) how === "tab" ? open(url, "_blank", "noopener") : leave(url);
  };
  const top = async (base: string, ext: string) => { const at = new Set((await ws.list("/")).map((e) => e.path)); const p = freePath("/", base, ext, (x) => at.has(x)); if (!p) throw new Error("no free name"); return p; };
  const act: Record<string, () => unknown> = {
    texnb: async () => go(await ws.createByPerson(await top("Untitled", ".ipynb"), { mode: "python" })),
    texboard: () => leave("/board/?new=python"),
    texnew: () => texNew(ws),
    texfolder: async () => { const n = prompt("A new folder, at the top of your files: its name", "New folder"); if (n?.trim()) await ws.mkdir("/" + safeName(n.trim())); },
    // (the examples gallery, LaTeX first, as the notebook and board pages have it (web/examples/open.ts), the only list
    // of examples; where this page can't reach it, said)
    texexamples: async () => { if (!(await openGallery(ws, go, "latex"))) alert("The examples aren't available here."); },
    texopen: () => openFilesDialog(ws, go),
    texprint: () => o.print(),
    // (Share…: the page's Share dialog for this .tex (latexBoot's `share`), its path as it is now; the dialog saves it
    //  before it reads the saved file (save: rejects unless the editor's text is written), and checks that against its
    //  text then (data). Nothing before the editor has the document's text)
    texshare: async () => {
      if (!o.share || !o.save || o.text?.() == null) return;
      const at = await ws.pathOfFile(o.fid);
      if (!at.ok) throw new Error("This file isn't here any more.");
      const share = o.share, text = o.text;
      share({ fid: o.fid, path: at.path, data: () => new TextEncoder().encode(text() ?? ""), save: o.save });
    },
  };
  renderFileMenu(menu, {
    attr: "data-f", latex: true, downloads: [], chosen: o.close,
    keys: { newNotebook: "texnb", newBoard: "texboard", newLatex: "texnew", newFolder: "texfolder", fromExample: "texexamples", open: "texopen", print: "texprint", ...(o.share ? { share: "texshare" } : {}) },
    // (no sharing on this page at all (index.html's LOCAL: the CLI's page, where a build turns the editor on there): why,
    //  as board wrote it; a page that hasn't said (share undefined) shows it disabled with no title, as before)
    ...(o.share === null ? { why: { share: TEX_SHARE_WHY } } : {}),
    recent: async () => (await recentOpened(ws)).filter((e) => e.fid !== o.fid).map((e) => ({ label: recentLabel(e), title: e.path, open: () => go(e) })),
  });
  menu.addEventListener("click", (ev) => {
    const k = (ev.target as HTMLElement).closest("[data-f]")?.getAttribute("data-f");
    if (k && act[k]) Promise.resolve().then(act[k]).catch((err) => alert(String((err as Error)?.message ?? err)));
  });
  return (e: KeyboardEvent) => { const it = fileMenuKey(e); if (it) { e.preventDefault(); menu.querySelector<HTMLElement>(`[data-item="${it}"]:not([disabled])`)?.click(); } };
}

// (a comment's text as Markdown with math, as the notebook's text cells draw it (markdown.ts, already in this page's
//  script); KaTeX, the site's sagebrush-math.js, fetched the first time a comment has math. Another site's picture
//  only on a click: a comment may come from an agent. That click is taken here, in the capture phase, so it loads the
//  picture and goes no further: not to the comment's list item or bubble, which would open the thread instead)
const MATH = "/sagebrush-math.js";
let mathModule: Promise<{ typeset(el: Element): void }> | null = null;
const commentMarkdown = (box: HTMLElement, text: string) => {
  box.innerHTML = markdown(text, { texParens: true, remote: "click" });
  box.addEventListener("click", loadRemotePicture, true);
  if (box.querySelector(".math")) (mathModule ??= import(MATH)).then((m) => m.typeset(box)).catch(() => {});
};

/** The page's Share dialog for a .tex (the share client's: the .tex in a notebook's place, its results file beside it):
 * its id, its workspace path now, its text when the dialog publishes, and a save of it now (rejects unless written). */
export type TexShare = (doc: { fid: string; path: string; data: () => Uint8Array; save: () => Promise<void> }) => void;
/** Why the editor's Share… is disabled on a page without sharing (board's words). */
export const TEX_SHARE_WHY = "Sharing isn't available here: upload this file, and the files it uses, to sagebrush.space and share it there";
/** Called once by the notebook page; true if the LaTeX page took the page over. `sandbox`: the page's own runner
 * and kernel classes where it runs code in the runner (index.html's RUNNER), for the editor's Run; null elsewhere.
 * `opts.share`: the page's Share dialog for a .tex (File ▸ Share…); null where the page has no sharing at all; left
 * out, the item is disabled, as before. */
// (opts.agent false: no Agent button or pairing, as the hosting notebook page has none: a phone app's, whose origin the
//  pairing doesn't accept, or the CLI's page; index.html's agentHere)
export async function latexBoot(ws: Workspace | null, sandbox: { WorkerKernel: unknown; RunnerWorker: unknown } | null = null, opts: { share?: TexShare | null; agent?: boolean } = {}) {
  const p = new URLSearchParams(location.search), tex = p.get("tex");
  const el = (t: string, s = "") => { const e = document.createElement(t); e.textContent = s; return e; };
  // the file browser: a .tex row with a fid opens the editor; without one, its preview (which says why)
  g.__sbTex = (e: Entry, tab?: boolean) => {
    // (a fid is hex: nothing to encode)
    if (!isTex(e) || !e.fid) return false;
    const url = texUrl(e.fid);
    // (in this tab by the page's way out: the notebook's save, the disk in the app, index.html leaveTo)
    if (tab) open(url, "_blank", "noopener");
    else if (g.__sbLeaveTo) void g.__sbLeaveTo(url);
    else location.assign(url);
    return true;
  };
  // a .tex file's preview: the editor's button; disabled, saying why, for a file without a stable id
  g.__sbTexP = (e: Entry, box: HTMLElement) => {
    if (!isTex(e)) return;
    const b = el("button", "Open in LaTeX editor") as HTMLButtonElement;
    if (e.fid) b.onclick = () => g.__sbTex(e);
    else { b.disabled = true; box.append(el("div", "This file can't open in the LaTeX editor yet: it hasn't been given a stable id.")); }
    box.append(b);
  };
  // (a new LaTeX document: texNew above, which the page's File ▸ New, file
  // panel and folder menus call (filemenu.ts NEW_ITEMS, browser.ts: U0); never a URL that makes a file)
  // a published document, read only (?tex-doc=/articles/<series>/<name>.tex; the page module's openDoc checks the path)
  const doc = p.get("tex-doc");
  if (doc !== null) { const root = el("div"); document.body.append(root); await (await import(PAGE)).openDoc(root, doc, ws, g.__sbTex); return true; }
  // (a file of another place (a Cloud volume, a machine) in the Agents page's pane: ?place=1&embed=1, in a frame of this
  //  site's own; the document read and written by that page, over its connection to the place: place-ws.ts)
  if (tex !== null && p.get("place") === "1" && p.get("embed") === "1" && parent !== window) {
    const root = el("div");
    document.body.append(root);
    await mountPlaceTex(root, tex, sandbox);
    return true;
  }
  if (tex === null || !ws) return false;
  const root = el("div");
  document.body.append(root);
  // (the test build only: the page test gives its own Share (a spy, or null), set before this page's script runs; it
  //  wins over the page's, so the editor's own test stays the editor's)
  const share = typeof __SB_LATEX_TEST__ !== "undefined" && __SB_LATEX_TEST__ && "__sbTexShare" in g ? g.__sbTexShare : opts.share;
  // (?embed=1: the Agents page's pane, a frame of this site's own (the page's frame-ancestors 'self'): web/latex/page.ts's embed)
  await mountTex(root, ws, tex, sandbox, share, p.get("embed") === "1" && parent !== window, opts.agent === false);
  return true;
}

// (in the Agents page's pane, a frame as wide as the pane: the source and the preview side by side, with the edge between
//  them, down to 520 px, as the embeddable editor has them (component.ts), rather than one at a time below 700 px as on
//  a phone; its home link and the notebook page's Terminal button never shown there)
const EMBEDDED_CSS = `
.tex-page.tex-embedded .tex-home { display: none !important; }
.tex-place .sb-termbtn { display: none !important; }
@media (min-width: 521px) and (max-width: 700px) {
  .tex-page.tex-embedded .tex-view [data-view="both"] { display: inline-block; }
  .tex-page.tex-embedded[data-view="both"] .tex-main > .tex-left { display: block !important; flex: 1 1 50% !important; }
  .tex-page.tex-embedded[data-view="both"] .tex-main > .tex-right { display: block !important; flex: 1 1 0 !important; }
  .tex-page.tex-embedded[data-view="both"] .tex-main.sb-split > .tex-left { flex: 0 0 var(--tex-split, 50%) !important; }
  .tex-page.tex-embedded[data-view="both"] .tex-main > .sb-edge { display: block !important; }
}
`;
/** The Agents page's side of an embedded document (page.ts Host.pane): its layout, the view the address asks for (at full
 *  width, Home's, &view=both: both, as on its own page), and the pane's messages, only from the frame's own parent, of this
 *  very origin. It asks before it closes, {t: "may-close", id}, and the page's leave guard answers, its edit written or the
 *  person asked, {t: "may-close", id, ok}; {t: "stay"}: it stays after all (its file wasn't renamed), written in again. */
function inPane(leave?: string) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: EMBEDDED_CSS }));
  const view = new URLSearchParams(location.search).get("view");
  return {
    ...(view === "both" || view === "source" ? { view } : {}), ...(leave ? { leave } : {}),
    listen(leaveOk: () => Promise<boolean | null>, stay: () => void, on: AddEventListenerOptions) {
      addEventListener("message", (e: MessageEvent) => {
        if (e.source !== parent || e.origin !== location.origin) return;
        if (e.data?.t === "stay") return stay();
        if (e.data?.t !== "may-close") return;
        const id = String(e.data.id ?? "").slice(0, 64);
        void leaveOk().then((ok) => parent.postMessage({ t: "may-close", id, ok }, location.origin));
      }, on);
    },
  };
}

/** The editor for file `fid` mounted in `root`, as /?tex=<fid> has it (latexBoot); the app's self-test mounts it the same
 * way (web/notebook/selftest-latex.js). In the desktop app (`desktop`): no Agent, as on its notebook page; Run runs in
 * the app's engine (`sandbox`, index.html texSandbox), and only without one says why it doesn't (`app`). */
export async function mountTex(root: HTMLElement, ws: Workspace, fid: string, sandbox: { WorkerKernel: unknown; RunnerWorker: unknown } | null, share: TexShare | null | undefined, embed = false, noAgent = false) {
  await (await import(PAGE)).mount(root, { ws, fid, back: () => leave(pageAt()), sandbox, site: siteHref(""), ...(desktopApp() ? { desktop: true, ...(sandbox ? {} : { app: APP_NO_RUN }) } : {}), ...(embed ? { embed: true, pane: inPane() } : {}), ...(noAgent ? { noAgent: true } : {}), fileMenu: (menu: HTMLElement, o: { print(): void; close(): void; text(): string | null; save(): Promise<void> }) => texFileMenu(ws, menu, { ...o, fid, share }), markdown: commentMarkdown });
}

/** A file of another place in the editor, its workspace the page around this frame's (place-ws.ts): the same page as
 * /?tex=, embedded, with its File menu (Print or save as PDF, the .tex downloaded, its address, and the place's own). */
export async function mountPlaceTex(root: HTMLElement, fid: string, sandbox: { WorkerKernel: unknown; RunnerWorker: unknown } | { load(): Promise<unknown> } | null) {
  const bridge = frameBridge(parent, fid);
  // (the editor fetched while the page around says which file)
  const page = import(PAGE);
  page.catch(() => {});
  let info: PlaceInfo;
  try { info = await bridge.hello(); } catch (e) { root.textContent = "This file can't be opened here: " + String((e as Error)?.message ?? e); return; }
  const ws = placeWorkspace(bridge, fid, info);
  // (its File menu has the place's own actions; the notebook page's Terminal, on this browser's files, not here)
  root.classList.add("tex-place");
  await (await page).mount(root, { ws, fid, back: () => {}, sandbox, site: siteHref(""), embed: true, embedMenu: true, pane: inPane("Your last changes aren't saved in the file. Leave it anyway? They will be lost."), noAgent: true, markdown: commentMarkdown,
    fileMenu: (menu: HTMLElement, o: { print(): void; close(): void; text(): string | null }) => placeFileMenu(menu, o, bridge, info) });
}
/** The File menu of a place's .tex: the one File menu (filemenu.ts), with what applies to a file there. */
function placeFileMenu(menu: HTMLElement, o: { print(): void; close(): void; text(): string | null }, bridge: PlaceBridge, info: PlaceInfo) {
  renderFileMenu(menu, {
    attr: "data-f", latex: true, hideDisabled: true, chosen: o.close,
    keys: { print: "texprint" },
    downloads: [{ key: "texsrc", label: ".tex", title: "The document's source, as it is now" }],
    extra: [
      { after: "print", key: "copyaddr", label: "Copy address", title: info.address },
      ...info.acts.map((a) => ({ after: "print" as const, key: "act:" + a.key, label: a.label, title: a.title })),
    ],
  });
  // (what doesn't apply isn't there at all: its items, an empty group and its box, a rule left over)
  for (const x of menu.querySelectorAll<HTMLElement>("[hidden]:not(.fmgroup)")) if ((x as HTMLButtonElement).disabled || x.tagName === "HR" || x.dataset.group) x.remove();
  for (const g of menu.querySelectorAll<HTMLElement>(".fmgroup")) if (!(g.previousElementSibling as HTMLElement | null)?.dataset.group) g.remove();
  menu.addEventListener("click", (ev) => {
    const k = (ev.target as HTMLElement).closest("[data-f]")?.getAttribute("data-f");
    if (!k) return;
    o.close();
    if (k === "texprint") o.print();
    else if (k === "texsrc") {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([o.text() ?? ""], { type: "text/x-tex;charset=utf-8" })), download: info.path.split("/").pop() || "document.tex" });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } else if (k === "copyaddr") bridge.act("copy");
    else if (k.startsWith("act:")) bridge.act(k.slice(4));
  });
  return (e: KeyboardEvent) => { const it = fileMenuKey(e); if (it === "print") { e.preventDefault(); o.print(); } };
}
