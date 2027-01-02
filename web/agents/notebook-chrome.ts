// A notebook's chrome beside the chat, as the Agents prototype's notebook of a place has it (its notebook on a host): the
// notebook page's toolbar (web/notebook-bar.ts: Run all / Stop, Run stale and Auto (reactive), the function search, the
// language, File and ⋯), under it a line saying where it runs, the kernel's state (its details open from it) and whether
// it's saved, then a bar for a warning. Every notebook the Agents page shows beside a chat has it in the next UI: this
// browser's own (notebook-artifact.ts) and another place's (place-notebook.ts), each running in this browser.
// What each item does is the notebook page's, as far as it means something here: File has the downloads, Copy address
// and a copy beside it; ⋯ has the search, a text cell, Restart, Figures, the Console, the Terminal on this browser's
// files, TimeTravel (where this page keeps one), Python's files (where the kernel is this chrome's), the kernel's
// details and Help.
import { renderFileMenu, menuGroup } from "../workspace/filemenu";
import { BAR_TEXT, LANG_NAME, MODES, MODE_TITLE, fitBar, labelAuto, mayChangeLanguage, menuOf, notebookBar, reactiveAbout, reactiveControls, runOrStop } from "../notebook-bar";
import { makeDocDialog, mountDocSearch } from "../docsearch-ui";
import { consolePanel, consolePanelMarkup } from "../notebook-console";
import { shellTerminal } from "../shell/open-shell";
import { TAB } from "../shell/presence";
import type { Past } from "./notebook-past";
import type { pastPanel } from "./past-panel";
import type { Whole } from "./notebook-whole";
import { historyOfAccount, openBoardHistoryDb, openHistoryDb, renameHistories, setAside } from "../notebook/stores.js";
import { hashOf, settled } from "../workspace/tt-whose";
import { ownerNow, tabOwner } from "../workspace/hostlink/sign-out";
import { turnsSince } from "../workspace/signed-in";
import { type At, finish, others } from "./moves";

const SITE = new URL("../", import.meta.url);

/** The kernel's state, as its toolbar says it: not started (until the first Run), starting, idle, busy, or error. */
export type KernelState = "off" | "starting" | "idle" | "busy" | "error";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const btn = (label: string, title = "") => Object.assign(el("button", "hnb-b", label), { type: "button", title });
const item = (label: string, title = "", key = "") => {
  const b = Object.assign(el("button", "", label), { type: "button", title });
  b.setAttribute("role", "menuitem");
  if (key) b.append(el("kbd", "", key));
  return b;
};
const link = (label: string, href: string, title: string) => {
  const a = Object.assign(el("a", "", label), { href, title, target: "_blank", rel: "noopener" });
  a.setAttribute("role", "menuitem");
  a.append(Object.assign(el("span", "", " ↗"), { ariaHidden: "true" }));
  return a;
};

/** The notebook component's module, loaded once (and early: a new notebook then shows its cell at once). */
let nbModule: Promise<any> | null = null;
export function notebookModule(): Promise<any> {
  nbModule ??= import(/* @vite-ignore */ new URL("sagebrush-notebook.js", SITE).href).catch((e) => { nbModule = null; throw e; });
  return nbModule;
}

/** A place's file or folder has another name now: the TimeTravel histories kept under the old one go on under the new.
 *  Those of notebooks that go on as they are are taken along by them (renamed), before this. */
export function movedHistories(from: At, to: At): Promise<unknown> {
  const at = Date.now(), who = tabOwner(), theirs = taking.splice(0);
  histories = before(true).then(async () => renamedIn(from, to, at, who, new Set((await Promise.all(theirs.map((t) => t.taken))).flatMap((n) => n ?? [])), true)).catch((e) => console.warn("history:", e));
  return histories;
}
/** Once all that was asked for before now is done, in this tab and the others: the histories that move, one move after the other
 *  (a file may be renamed again, or another get its name, before the first is done); `also`: and those that open or close here,
 *  with what they write. */
function before(also = false): Promise<unknown> {
  const noted = others("histories"), here = [histories, ...(also ? writing : [])];
  return Promise.all(here).then(() => finish("histories", leftOver, noted));
}
async function renamedIn(from: At, to: At, at: number, who: string | null | undefined, open: Set<string>, first = false) {
  // (a whiteboard's are in a database of their own)
  for (const its of [openHistoryDb, openBoardHistoryDb]) {
    const db = await its();
    if (db) try { await renameHistories(db, historyOf(from.place, from.path), historyOf(to.place, to.path), at, who === undefined ? undefined : await hashOf(who), open, (id) => settled(db, id, who ?? null), first); } finally { db.close(); }
  }
}
/** Where a place's notebook has its history in this browser: each account its own (stores.js). */
export const historyOf = (place: string, path: string) => `place:${place}:${path}`;
/** the page is being left: a save that waits for its entry in TimeTravel's list goes out now, or never */
let left: Promise<unknown>;
const staying = () => { left = new Promise((ok) => addEventListener("pagehide", ok, { once: true })); };
staying();
addEventListener("pageshow", (e) => { if (e.persisted) staying(); });
const historyModule = () => import(/* @vite-ignore */ new URL("sagebrush-history.js", SITE).href);
const leftOver = (from: At, to: At, at: number, who?: string | null) => renamedIn(from, to, at, who, new Set());
/** The moves asked for in this tab, each after the one before. (First, those that a page before didn't get to.) */
let histories: Promise<unknown> = finish("histories", leftOver).catch(() => {});
/** the open notebooks that take theirs along in the move that is being asked for: whose, its name as it was, and that history's
 *  once it has moved (null: it hadn't one open) */
const taking: { who: string | null; was: string; taken: Promise<string | null> }[] = [];
/** those that open, or that were closed (or left open by another account) and still write */
const writing = new Set<Promise<void>>();
/** The name of `who`'s history of the file at `key`, before it's read. */
export async function historyNamed(key: string, who: string | null): Promise<string> {
  for (const its of [openHistoryDb, openBoardHistoryDb]) { const db = await its(); if (db) try { await settled(db, key, who); } finally { db.close(); } }
  return historyOfAccount(await hashOf(who), key);
}
/** The moves known here and in other tabs when a file is opened. */
export const historiesMoved = () => before();
/** A rename waits for the final write of the file that just closed. */
export function historyLeft(written: Promise<unknown>) {
  const p = written.then(() => {}, () => {}).finally(() => writing.delete(p));
  writing.add(p);
}
/** Once no history opens here, or moves, or is still to be written by a notebook that was closed. (For tests.) */
export async function historiesQuiet() { for (let l: unknown = null; l !== histories || writing.size; ) { l = histories; await Promise.all([l, ...writing]); } }
/** What TimeTravel says on a page left open from before. */
const OTHER_NOW = "The account signed in here has changed since this page was opened: reload it to use TimeTravel.";
/** …and of versions from before it was noted who was signed in as each was made. */
const SET_ASIDE = "Versions from before this update are kept, but not shown: there's no note of whose they are.";

export type NotebookChrome = {
  /** the toolbar, the line, the kernel's details and the panels: put above the notebook */
  top: HTMLElement;
  /** File's Share…, for a button elsewhere */
  share(): void;
  /** the line's "Saved" / "Saving…" / "Not saved" */
  saved(text: string): void;
  /** the warning: put below the notebook, and it stays on the pane's lower edge, so no cell moves as it comes or goes */
  warning: HTMLElement;
  /** a warning, with its buttons; unwarn hides it */
  warn(text: string, actions?: { label: string; run: () => void }[]): void;
  unwarn(): void;
  /** the language chooser says the notebook's language now (one changed from elsewhere) */
  mode(): void;
  /** the connection's word beside where it runs ("" for none) */
  status(text: string): void;
  /** it runs in another place now: said, and its kernel not started */
  moved(): void;
  /** the kernel's own status ("loading…", "ready …", "error: …"), as WorkerKernel says it */
  kernelStatus(text: string): void;
  /** once the notebook is attached: the toolbar wired to it */
  wire(): void;
  /** the file has another name now (`history`: the key its TimeTravel is kept under then) */
  renamed(path: string, address: string | null, history: string | null): void;
  /** TimeTravel: the notebook as it is here now: a version, if something was typed (`shown`: the file's, just put in it); */
  record(doc: unknown, shown?: unknown): void;
  /** …the file taken in place of what was typed here; */
  recordTaken(doc: unknown): void;
  /** …what a LocationDoc reads and writes of its file (DocEvents; `doc()`: the notebook a text is, null: it isn't one); */
  reading(since: string | null, current: () => Promise<string | null>): (doc: () => unknown, text: string, version: string) => void;
  writing(doc: unknown, text: string, on: string): Promise<(version: string | null) => void>;
  /** …and the history opened (after wire); `typed`: with text put back from before, which the file may not have */
  startHistory(typed?: boolean): void;
  /** Python's files: a message of the kernel's (true when it was one) and the files given to a new interpreter */
  pyFileMessage(m: any): boolean;
  pyFilesNow(): [string, Uint8Array][];
  dispose(): void;
};

/**
 * The chrome of a notebook mounted in `art` (whose component's root is `nbRoot`): its toolbar wired to `comp()`, a
 * kernel `kernel()` of this browser's (WorkerKernel: started on the first Run), `mod()` the component's module.
 * `where`: the line's words for where it runs; `whereTitle`, more of it; `runsIn`: that place's name ("this browser"). Each
 * may change (a notebook moved to another interpreter): moved() then says them again. `other`: the other place it can run,
 * offered in ⋯. `name` and `path`: the file's. File's items
 * that need its place: `address` (Copy address), `saveCopy` (Save a copy…, beside it). `history`: a TimeTravel kept
 * in this browser under that key (null: none here), or `past`: the notebook's own, of a file of this browser's (`images`: what shows its pasted pictures). `share`: File's Share… `pyFiles`: Python's files (the kernel is the caller's own, given
 * them at each start: pyFilesNow, pyFileMessage).
 */
export function notebookChrome(o: {
  art: HTMLElement; nbRoot: HTMLElement; path: string; where: () => string; whereTitle?: () => string; runsIn?: () => string; other?: () => { label: string; title: string; run: () => void } | null; savedIn: string;
  comp(): any; mod(): any; kernel(): any; flush(): Promise<void>;
  /** end its kernel, the notebook staying as it is (what Activity's Shut down does) */
  stopKernel(): void;
  /** the notebook as it is when asked, whole (notebook-whole.ts): for a file or a copy of it; refused before it's loaded */
  whole(): Promise<Whole>;
  address?: string | null; saveCopy?: (name: string, bytes: Uint8Array) => Promise<string>;
  history?: string | null; past?: () => Promise<Past>; images?: () => object | null; share?: () => Promise<void>; pyFiles?: boolean; workspace?: () => Promise<unknown>;
  /** File's Permissions…: what of this browser's files its code may read and change */
  permissions?: () => void;
  toast?: (text: string, ms?: number) => void;
}): NotebookChrome {
  const say = o.toast ?? (() => {});
  const ac = new AbortController();
  const top = el("div", "hnb");
  // (the notebook page's toolbar, its languages those this browser runs)
  const T = notebookBar({ modes: MODES });
  const bar = T.bar;
  bar.classList.add("hnb-bar");
  // (there from the start, so the bar stays as it is once the notebook is loaded: only then is it known to be reactive)
  T.autorun.hidden = T.runStale.hidden = false;
  T.runStale.disabled = true;
  labelAuto(T.autorun);
  // (under it: where it runs, the kernel's state (its details from it), and saved or not)
  const line = el("div", "hnb-line");
  const where = el("span", "hnb-where"), linkEl = el("span", "hnb-link"), saved = el("span", "hnb-saved", "");
  const runsIn = () => o.runsIn?.() ?? "this browser";
  const kbtn = Object.assign(el("button", "hnb-kstate"), { type: "button" }) as HTMLButtonElement;
  kbtn.setAttribute("aria-haspopup", "dialog");
  kbtn.setAttribute("aria-expanded", "false");
  const kpop = el("div", "hnb-kpop");
  kpop.tabIndex = -1;
  kpop.setAttribute("role", "dialog");
  kpop.setAttribute("aria-label", "The kernel");
  kpop.hidden = true;
  // (the connection's word after the kernel's state, which it doesn't move)
  line.append(where, kbtn, linkEl, saved);
  const warnEl = el("div", "hnb-warn");
  warnEl.hidden = true;
  const docDlg = makeDocDialog();
  top.append(bar, line, kpop);
  // (scrolled: the bar stays, with a shadow on the cells under it, as the notebook page's)
  document.addEventListener("scroll", (e) => { const s = e.target; if (s instanceof HTMLElement && s.contains(bar)) bar.classList.toggle("stuck", s.scrollTop > 0 && bar.getBoundingClientRect().top <= s.getBoundingClientRect().top + 1); }, { capture: true, passive: true, signal: ac.signal });
  // (the menus, fixed, and the dialogs: over whatever holds the notebook (the pane), so in the page itself while it's
  //  shown, never among what the pane holds)
  document.body.append(T.fileMenu, T.moreMenu, docDlg.dlg);
  const folder = o.path.replace(/\/[^/]*$/, "") || "/";
  let kstatus = "", alive = true, running = 0;
  const showWhere = () => { where.title = o.whereTitle?.() ?? ""; where.textContent = o.where(); linkEl.textContent = linkEl.title = kstatus; };
  showWhere();
  // ---- the kernel's state: from the kernel's status (loading…, ready, error: …) and the cells running; an error keeps
  //      its whole text, shown in its details
  let kstate: KernelState = "off", kerror = "", kready = "", kwhen = 0;
  const STATE_WORD: Record<KernelState, string> = { off: "not started", starting: "starting", idle: "idle", busy: "busy", error: "error" };
  const stateTitle = (s: KernelState) => ({
    off: `The kernel starts ${at()} at the first Run`, starting: `Starting the kernel ${at()}`, idle: `The kernel ${at()} is ready`,
    busy: `The kernel ${at()} is running cells`, error: "The kernel failed: its details say why",
  })[s];
  const at = () => (runsIn() === "this browser" ? "in this browser" : `on ${runsIn()}`);
  const showState = () => {
    const s: KernelState = kstate === "idle" && running > 0 ? "busy" : kstate;
    kbtn.dataset.state = s;
    kbtn.textContent = STATE_WORD[s];
    kbtn.title = `${stateTitle(s)} (details)`;
    if (!kpop.hidden) drawPop();
  };
  const setKernel = (s: KernelState, err = "") => { kstate = s; kwhen = Date.now(); if (s === "error") kerror = err; showState(); };
  const kernelStatus = (t: string) => {
    // ("loading…": a new interpreter (the first Run, Restart); "loading numpy…", a library, while it's ready)
    if (t === "loading…") setKernel("starting");
    else if (t === "ended") { kready = ""; setKernel("off"); }
    else if (/^error: /.test(t)) setKernel("error", t.slice(7));
    else if (/^ready/.test(t)) { kready = t; setKernel("idle"); }
  };
  showState();
  function drawPop() {
    const rows: [string, string][] = [[runsIn() === "this browser" ? "Runs in" : "Runs on", runsIn()], ["Notebook", o.path], ["Kernel", kstate === "off" ? "not started: the next run starts it" : STATE_WORD[kbtn.dataset.state as KernelState] ?? kstate]];
    if (kready) rows.push(["Interpreter", kready.replace(/^ready \(?/, "").replace(/\)$/, "")]);
    if (kstatus) rows.push(["Connection", kstatus]);
    if (kwhen) rows.push(["Since", new Date(kwhen).toLocaleTimeString()]);
    const dl = el("dl", "hnb-kinfo");
    for (const [k, v] of rows) dl.append(el("dt", "", k), el("dd", "", v));
    const kids: Node[] = [dl];
    const more = o.whereTitle?.();
    if (more) kids.push(el("p", "muted hnb-knote", more));
    if (kstate === "error" && kerror) {
      kids.push(el("b", "", "Error"));
      kids.push(Object.assign(el("pre", "hnb-kerr", kerror), { tabIndex: 0 }));
    }
    const acts = el("div", "hnb-kacts");
    if (kstate === "error" && kerror) { const c = btn("Copy the error"); c.onclick = () => void navigator.clipboard.writeText(kerror).then(() => say("Copied", 1500), () => say("Couldn't copy")); acts.append(c); }
    const rs = btn(kstate === "off" ? "Start" : "Restart", kstate === "off" ? "Start the kernel now" : "A fresh interpreter (variables are gone)");
    rs.onclick = () => { closePop(); if (kstate === "off") startKernel(); else restartKernel(); };
    // (…and Stop, for one that's there: it stays open and says so)
    const st = kstate !== "off" && o.kernel()?.worker ? btn("Stop", "End the kernel (variables are gone; the next run starts it again)") : null;
    if (st) st.onclick = () => { o.stopKernel(); kpop.querySelector<HTMLElement>(".hnb-kacts button")?.focus(); };
    const cl = btn("✕", "Close the details"); cl.setAttribute("aria-label", "Close the details"); cl.onclick = () => closePop();
    acts.append(rs, ...(st ? [st] : []), cl);
    kids.push(acts);
    // Stop leaves the dialog open. Cell and connection updates can redraw it again after
    // focus has moved to Start. Keep the keyboard here only if it was here before the redraw.
    const focused = kpop.querySelector<HTMLElement>(":focus");
    kpop.replaceChildren(...kids);
    if (focused) {
      const next = focused.matches(".hnb-kerr") ? kpop.querySelector<HTMLElement>(".hnb-kerr")
        : Array.from(acts.querySelectorAll("button")).find((b) => b.textContent === focused.textContent);
      (next ?? rs).focus({ preventScroll: true });
    }
  }
  const closePop = () => { kpop.hidden = true; kbtn.setAttribute("aria-expanded", "false"); };
  const openPop = () => {
    drawPop();
    kpop.hidden = false;
    kbtn.setAttribute("aria-expanded", "true");
    // (⋯ stays in sight even when the kernel's line and these details are above the visible cells)
    kpop.scrollIntoView({ block: "center" });
    // On a narrow screen the toolbar can wrap beyond the pane's scroll padding.
    const pane = kpop.closest<HTMLElement>(".pane-host");
    const covered = bar.getBoundingClientRect().bottom - kpop.getBoundingClientRect().top;
    if (pane && covered > 0) pane.scrollTop -= Math.ceil(covered);
    (kpop.querySelector<HTMLElement>(".hnb-kerr") ?? kpop).focus({ preventScroll: true });
  };
  kbtn.onclick = () => (kpop.hidden ? openPop() : closePop());
  kpop.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePop(); kbtn.focus(); } });
  const watch = new MutationObserver(() => { running = o.nbRoot.querySelectorAll(".cell.running, .cell.queued").length; top.classList.toggle("busy", running > 0); showState(); });
  watch.observe(o.nbRoot, { subtree: true, attributes: true, attributeFilter: ["class"] });
  const endRunStop = runOrStop(o.nbRoot, T.runAll, T.stop);
  const warn = (text: string, actions: { label: string; run: () => void }[] = []) => {
    warnEl.replaceChildren(el("span", "", text), ...actions.map((a) => { const b = btn(a.label); b.onclick = a.run; return b; }));
    warnEl.hidden = false;
  };
  const startKernel = () => { const kernel = o.kernel(); if (kernel && (!kernel.worker || kernel.worker.dead)) { try { kernel.start(); } catch (e) { setKernel("error", String((e as Error)?.message ?? e)); } } };
  const restartKernel = () => { const kernel = o.kernel(); if (kernel?.worker) o.comp()?.restart(); else startKernel(); };

  // ---- the toolbar, wired as the notebook page's (index.html), on this notebook, once it's loaded
  const signal = ac.signal;
  const toggleFile = menuOf(T.fileBtn, T.fileMenu, signal), toggleMore = menuOf(T.moreBtn, T.moreMenu, signal);
  fitBar(bar, T.search, () => false, signal);
  T.runAll.onclick = () => o.comp()?.runAll();
  T.stop.onclick = () => o.comp()?.interrupt();
  T.add.onclick = () => o.comp()?.addCell("", null, true);
  // (the function search: the notebook's language's functions; a result's examples go into a new cell)
  const ds = mountDocSearch({
    input: T.search, list: T.results, dlg: docDlg, mode: () => o.comp()?.mode ?? "python", base: SITE.href, idPrefix: T.results.id + "o", within: () => top.parentElement, signal: ac.signal,
    insert: (code) => { const cell = o.comp()?.addCell(code, null, true); cell?.el?.scrollIntoView({ block: "center" }); },
  });
  // (the language: as the page's, asked first when the notebook has code)
  const showMode = (m: string) => {
    for (const x of [...T.mode.options]) if (x.dataset.old && x.value !== m) x.remove();
    // (a language no notebook can be given any more, such as an old version's: in the list only while it is what's shown)
    if (![...T.mode.options].some((x) => x.value === m)) { const x = new Option(LANG_NAME[m] ?? m, m); x.dataset.old = "1"; T.mode.add(x); }
    T.mode.value = m;
    T.mode.title = MODE_TITLE[m] ?? "";
  };
  /** The menu says the language of what is on the screen: the version TimeTravel shows, else the notebook. */
  const sayMode = () => showMode(top.querySelector<HTMLElement>(".hnb-tt:not([hidden]) .nb-artifact")?.dataset.mode ?? o.comp()?.mode ?? "python");
  T.mode.onchange = () => {
    const comp = o.comp();
    const to = T.mode.value, from = comp?.mode ?? "python";
    if (!comp) return;
    if (to === from || T.mode.selectedOptions[0]?.dataset.old) { sayMode(); return; }
    const hasCode = comp.cells().some((c: any) => c.type === "code" && c.ta.value.trim());
    if (!mayChangeLanguage(from, to, hasCode)) { showMode(from); return; }
    comp.setMode(to);
    showMode(to);
    // (the search's results were the old language's)
    T.search.value = "";
    ds.hide();
  };
  // (File: what applies to a file beside the chat: a copy beside it, downloads, its address; New, Open, Upload, Rename,
  //  Delete are the Files tree's; Print or save as PDF is Ctrl+P's too: notebook/print-alone.ts)
  renderFileMenu(T.fileMenu, {
    attr: "data-f", hideDisabled: true,
    keys: { ...(o.saveCopy ? { saveCopy: "duplicate" } : {}), ...(o.share ? { share: "share" } : {}), print: "print" },
    downloads: [{ key: "ipynb", label: ".ipynb" }, { key: "py", label: ".py" }],
    extra: [
      ...(o.address ? [{ after: "saveCopy" as const, key: "copyaddr", label: "Copy address", title: o.address }] : []),
      ...(o.permissions ? [{ after: "share" as const, key: "permissions", label: "Permissions…", title: "Which of your files this notebook's code may read and change" }] : []),
    ],
    chosen: () => toggleFile(false),
  });
  // (what doesn't apply isn't there at all, not even hidden: its items, an empty group and its box, a rule left over)
  for (const x of T.fileMenu.querySelectorAll("[hidden]:not(.fmgroup)")) if ((x as HTMLButtonElement).disabled || x.tagName === "HR" || (x as HTMLElement).dataset.group) x.remove();
  for (const g of T.fileMenu.querySelectorAll(".fmgroup")) if (!(g.previousElementSibling as HTMLElement | null)?.dataset.group) g.remove();
  T.fileMenu.querySelector('[data-item="saveCopy"]')?.setAttribute("title", `A copy of this notebook beside it in ${o.savedIn}`);
  const fileName = (ext: string) => (o.path.split("/").pop() || "notebook.ipynb").replace(/\.ipynb$/i, "") + ext;
  const download = (name: string, text: string, type: string) => {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  // (its .ipynb, made at the click from the notebook as it is then: closed meanwhile, it's still that)
  const file = async () => { const mod = o.mod(), w = await o.whole(); return { text: mod.toIpynb(w.doc) as string, but: w.but }; };
  const why = (err: unknown) => String((err as Error)?.message ?? err).slice(0, 200);
  /** What is printed now (print-alone.ts), once the notebook is there; null where it isn't shown. */
  let paper: (() => { root: HTMLElement; name: string; line: string } | null) | null = null;
  const share = () => void o.share!().catch((err) => say(`Not shared: ${why(err)}`, 6000));
  T.fileMenu.addEventListener("click", (e) => {
    const k = (e.target as Element).closest("[data-f]")?.getAttribute("data-f");
    if (!k) return;
    toggleFile(false);
    const comp = o.comp(), mod = o.mod();
    // (its pictures first; left for another notebook meanwhile: that one wasn't asked for)
    if (k === "print") return paper ? void Promise.resolve(comp?.imagesReady?.()).catch(() => {}).then(() => alive && paper?.() && window.print()) : say("Not printed: the notebook isn't loaded yet", 5000);
    if (k === "permissions") return o.permissions!();
    if (k === "share") return share();
    if (k === "ipynb") void file().then((f) => { download(fileName(".ipynb"), f.text, "application/x-ipynb+json"); if (f.but) say(`Downloaded${f.but}`, 8000); }).catch((err) => say(`Not downloaded: ${why(err)}`, 5000));
    else if (k === "py" && !(mod && comp?.cells().length)) say("Not downloaded: the notebook isn't loaded", 5000);
    else if (k === "py") download(fileName(".py"), mod.toScript(comp.snapshot()), "text/x-python;charset=utf-8");
    else if (k === "copyaddr" && o.address) void navigator.clipboard.writeText(o.address).then(() => say(`Copied ${o.address}`, 2000), () => say("Couldn't copy"));
    else if (k === "duplicate" && o.saveCopy) {
      void (async () => {
        const made = file();
        made.catch(() => {}); // (said below, once what's typed is saved)
        try { await o.flush(); } catch {}
        const f = await made, at = await o.saveCopy!(fileName(".ipynb"), new TextEncoder().encode(f.text));
        say(`Saved a copy: ${at}${f.but}`, f.but ? 8000 : 3000);
      })().catch((err) => say(`Not copied: ${why(err)}`, 5000));
    }
  });
  // (⋯: the notebook page's items that apply: the search, a text cell, Restart, Figures; its tools; the kernel's
  //  details; Help)
  const M = T.moreMenu;
  const searchItem = item("Search functions", "Search Sagebrush's functions and their documentation");
  searchItem.onclick = () => T.search.focus();
  const addMd = item("+ Text cell", "Add a Markdown (text) cell at the end", "M");
  addMd.dataset.nb = "addtext";
  addMd.onclick = () => o.comp()?.addCell("", null, true, "markdown");
  const restartItem = item("Restart interpreter", "A fresh interpreter; the outputs stay, marked stale");
  restartItem.dataset.nb = "restart";
  restartItem.onclick = () => restartKernel();
  M.append(searchItem, el("hr"), addMd, restartItem);
  // (another place it can run)
  const otherItem = item("");
  otherItem.dataset.nb = "runon";
  otherItem.onclick = () => o.other?.()?.run();
  const showOther = () => { const x = o.other?.() ?? null; otherItem.hidden = !x; if (x) { otherItem.textContent = x.label; otherItem.title = x.title; } };
  if (o.other) M.append(otherItem);
  const figuresGroup = menuGroup(M, "Figures", "figures", () => syncFigures());
  figuresGroup.button.title = "How this notebook's figures are shown, in every language (kept in the notebook), unless its code chooses otherwise";
  const figureItems = ([["auto", "Auto", "An SVG, sharp at any zoom; for a figure whose SVG would be over 1 MiB, a sharp PNG"], ["svg", "SVG", "Always the SVG, however many points a figure has"], ["png", "PNG", "A PNG drawn at twice the size; SVG if PNG can't be drawn"]] as const).map(([f, label, title]) => {
    const b = item(label, title);
    b.setAttribute("role", "menuitemradio");
    b.dataset.figures = f;
    b.onclick = () => { o.comp()?.setFigures(f); syncFigures(); };
    return b;
  });
  figuresGroup.box.append(...figureItems);
  function syncFigures() { const f = o.comp()?.figures?.() ?? "auto"; for (const b of figureItems) b.setAttribute("aria-checked", String(b.dataset.figures === f)); }
  M.append(el("hr"));
  // (the notebook page's section of tools, as far as each means something here: its files (Python's), its Console, its
  //  TimeTravel and its Terminal; not the whiteboard nor Connect an agent (this page's agents are its chats))
  const consoleItem = item("Console", "An interactive prompt: a scratchpad with its own interpreter, apart from the notebook");
  consoleItem.dataset.nb = "console";
  consoleItem.setAttribute("aria-pressed", "false");
  consoleItem.onclick = () => void openConsole();
  const termItem = item("Terminal", "A bash shell on your workspace's files");
  termItem.dataset.nb = "terminal";
  termItem.onclick = () => void shell?.toggle();
  let filesItem: HTMLButtonElement | null = null;
  if (o.pyFiles) {
    filesItem = item("Python's files", "Files in your browser, which Python's open() reads and writes");
    filesItem.dataset.nb = "pyfiles";
    filesItem.setAttribute("aria-pressed", "false");
    filesItem.onclick = () => showPyFiles(pyPanel.hidden === true);
    M.append(filesItem);
  }
  M.append(consoleItem);
  let showReactive: (() => void) | undefined;
  /** An earlier version shows (`on`), in either panel: what acts on the live notebook is off till it's gone. Stop stays, for a
   *  run under way. */
  const pastShown = (on: boolean) => {
    for (const b of [T.runAll, T.add, addMd, T.autorun, T.mode, T.search, searchItem, ...figureItems]) b.disabled = on;
    if (on) ds.hide();
    sayMode();
    showReactive?.();
    M.querySelector('[data-nb="timetravel"]')?.setAttribute("aria-pressed", String(on));
  };
  const tt = o.history ? timeTravel(o.history) : null;
  // (a file's own: its panel comes with sagebrush-history.js, once it's asked for)
  let past: ReturnType<typeof pastPanel> | null = null, pastGone = false;
  if (tt || o.past) {
    const ttItem = item("TimeTravel", tt ? "Every past version of this notebook edited here (kept in this browser): look at one, or go back to it" : "This notebook's earlier versions: look at one, or go back to it");
    ttItem.dataset.nb = "timetravel";
    ttItem.setAttribute("aria-pressed", "false");
    const loadPast = async () => {
      const m = await historyModule();
      if (pastGone || past) return;
      // (that file has one name for ever, and this page may be of before, or after, the site's)
      if (!m.pastPanel) throw new Error("the site was updated since this page was opened: reload it");
      past = m.pastPanel({ art: o.art, assetBase: SITE.href, comp: o.comp, mod: o.mod, flush: o.flush, past: o.past!, say, images: o.images, toggled: pastShown, language: sayMode }) as ReturnType<typeof pastPanel>;
      top.append(past.el);
      past.show(true);
    };
    ttItem.onclick = () => {
      const seen = tt ?? past;
      if (seen) seen.show(!seen.shown);
      else loadPast().catch((e) => { if (!pastGone) say(`TimeTravel couldn't load: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 8000); });
    };
    M.append(ttItem);
  }
  if (o.workspace) M.append(termItem);
  M.append(el("hr"));
  const info = item("Interpreter…", "Where this notebook runs, its kernel's state and interpreter, and an error's whole text");
  info.dataset.nb = "kernel";
  info.onclick = () => openPop();
  M.append(info, el("hr"));
  // ---- Console: the notebook page's (web/notebook-console.ts), its interpreter this browser's
  const cparts = consolePanelMarkup("a fresh, ephemeral session (not the notebook's)");
  const cnote = cparts.note!.textContent ?? "";
  document.body.append(cparts.el);
  let consoleP: ReturnType<typeof consolePanel> | null = null, consolePy: { kernel: any; dispose(): void } | null = null;
  async function openConsole() {
    const m = o.mod() ?? (await notebookModule()), consoleWs = (await o.workspace?.()) ?? null;
    consoleP ??= consolePanel({
      parts: cparts, base: SITE.href,
      // (in the sealed frame as a notebook's; what's typed there is the person's own, so it has this browser's files)
      kernel: () => (consolePy = m.pageKernel({ site: SITE.href, name: "sagebrush-console", files: consoleWs ? { ws: consoleWs, ref: null } : null, title: () => "Console", shown: () => alive, say: (t: string) => say(t, 5000) })).kernel,
      createNotebook: (root, opts) => m.createNotebook(root, { ...opts, assetBase: SITE.href, remotePictures: "click" }),
      mode: () => o.comp()?.mode ?? "python",
      announce: (t) => say(t, 2000),
      status: (t) => { cparts.note!.textContent = `${cnote} · ${t}`; },
      shown: (on) => consoleItem.setAttribute("aria-pressed", String(on)),
    });
    await consoleP.toggle();
  }
  // ---- Terminal: the notebook page's bash shell on this browser's workspace (web/shell/open-shell.ts)
  const shell = o.workspace ? shellTerminal({
    ws: async () => (await o.workspace?.()) ?? null, tab: TAB, base: SITE.href,
    open: async () => { throw new Error("open: not here (the Agents page's Files open what's in your workspace)"); },
    here: async () => [{ tab: TAB, kind: "notebook", name: o.path.split("/").pop() ?? o.path, path: o.path, mode: o.comp()?.mode ?? "python", state: running ? "running" : "idle", since: Math.round(performance.timeOrigin) }],
    place: (root) => document.body.append(root),
    say: (t) => say(t, 5000),
    toggled: (term) => termItem.setAttribute("aria-pressed", String(!!term?.shown)),
    ended: () => termItem.setAttribute("aria-pressed", "false"),
  }) : null;
  // ---- Python's files: the files this notebook's interpreter has, as the notebook page's panel lists them (Upload…,
  //      each one to download or delete); given to each new interpreter, Python's writes kept here while the notebook
  //      is open (they are this browser's, not the file's place's)
  const pyFiles = new Map<string, Uint8Array>();
  const pyPanel = el("section", "hnb-pyfiles");
  pyPanel.setAttribute("aria-label", "Python's files");
  pyPanel.hidden = true;
  const pyList = el("ul", "hnb-pylist");
  const upIn = Object.assign(el("input"), { type: "file", multiple: true, hidden: true }) as HTMLInputElement;
  {
    const head = el("div", "hnb-pyhead");
    const up = btn("Upload…", "Files from this computer, for this notebook's interpreter: open(\"name\") in Python reads them");
    up.onclick = () => upIn.click();
    const close = btn("✕", "Close Python's files");
    close.setAttribute("aria-label", "Close Python's files");
    close.onclick = () => showPyFiles(false);
    head.append(el("b", "", "Python's files"), el("span", "muted", "this notebook's interpreter's, in this browser: open(\"name\") in Python reads them"), el("span", "sp"), up, close);
    pyPanel.append(head, pyList, upIn);
  }
  upIn.onchange = async () => {
    for (const f of [...(upIn.files ?? [])]) {
      const data = new Uint8Array(await f.arrayBuffer()), path = "/" + f.name;
      pyFiles.set(path, data);
      try { o.kernel()?.worker?.postMessage?.({ fsPut: path, data }); } catch {}
      o.comp()?.filesChanged?.([path]);
    }
    upIn.value = "";
    drawPyFiles();
  };
  if (o.pyFiles) top.append(pyPanel);
  function pyFileMessage(m: any): boolean {
    if (!m || typeof m.fsChanged !== "string") return false;
    if (m.data) pyFiles.set(m.fsChanged, new Uint8Array(m.data)); else pyFiles.delete(m.fsChanged);
    drawPyFiles();
    return false; // (the kernel's own handling goes on)
  }
  function drawPyFiles() {
    pyList.replaceChildren();
    if (!pyFiles.size) { pyList.append(el("li", "muted", "No files yet: Upload… gives this notebook's interpreter files to read.")); return; }
    for (const [path, data] of [...pyFiles].sort(([a], [b]) => a.localeCompare(b))) {
      const li = el("li", "");
      const dl = btn("Download"), rm = btn("Delete");
      dl.onclick = () => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([data as BlobPart])), download: path.split("/").pop()! }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); };
      rm.onclick = () => { pyFiles.delete(path); try { o.kernel()?.worker?.postMessage?.({ fsPut: path, data: null }); } catch {} o.comp()?.filesChanged?.([path]); drawPyFiles(); };
      li.append(el("span", "hnb-pyname", path.replace(/^\//, "")), el("span", "muted", `${data.length.toLocaleString()} B`), dl, rm);
      pyList.append(li);
    }
  }
  function showPyFiles(on: boolean) {
    pyPanel.hidden = !on;
    M.querySelector('[data-nb="pyfiles"]')?.setAttribute("aria-pressed", String(on));
    if (on) drawPyFiles();
  }
  // ---- TimeTravel: the notebook page's, on this browser's own history of this notebook's edits (the versions edited
  //      here, in this browser)
  function timeTravel(key: string) {
    const sec = el("section", "hnb-tt");
    sec.setAttribute("aria-label", "TimeTravel");
    sec.hidden = true;
    const prev = btn("◀", "Older version"), next = btn("▶", "Newer version"), slider = Object.assign(el("input"), { type: "range", min: "0", max: "0", value: "0", step: "1" }) as HTMLInputElement;
    prev.setAttribute("aria-label", "Older version"); next.setAttribute("aria-label", "Newer version"); slider.setAttribute("aria-label", "Version");
    const info = el("span", "hnb-ttinfo"), revert = btn("Revert to this version", "Make this version the notebook (as a new version: nothing is lost)"), clear = btn("Clear history…", "Forget every past version of this notebook in this browser"), close = btn("✕", "Back to the notebook");
    revert.classList.add("primary"); close.setAttribute("aria-label", "Close TimeTravel");
    info.setAttribute("aria-live", "polite");
    const head = el("div", "hnb-tthead");
    head.append(el("b", "", "TimeTravel"), prev, slider, next, info, el("span", "sp"), revert, clear, close);
    const viewEl = el("div", "nb-artifact"), viewRoot = el("div", "nb-root");
    // (below the version shown, so nothing moves as it comes)
    const asideEl = el("p", "muted hnb-ttnote", SET_ASIDE);
    asideEl.hidden = true;
    viewEl.append(viewRoot);
    sec.append(head, el("p", "muted hnb-ttnote", "The cells as they were, version by version, kept in this browser (outputs are not kept). Reverting adds a new version, so it can be undone here too."), viewEl, asideEl);
    top.append(sec);
    // One connection for this view, including when its history is opened anew.
    let database: Promise<IDBDatabase | null> | undefined;
    function connection(): Promise<IDBDatabase | null> {
      if (database) return database;
      // Clearing site data can close the database without a versionchange.
      // A late event from the old connection must leave its replacement alone.
      const release = () => { if (database === opening) database = undefined; };
      const opening: Promise<IDBDatabase | null> = o.mod().openHistoryDb({ onVersionChange: release }).then((db: IDBDatabase | null) => {
        if (db) db.addEventListener("close", release);
        else release();
        return db;
      });
      database = opening;
      return opening;
    }
    const pending = new Set<Promise<unknown>>();
    async function finishFirst<T>(work: Promise<T>): Promise<T> {
      pending.add(work);
      try { return await work; } finally { pending.delete(work); }
    }
    let h: any = null, view: any = null, why = "", aside = false, store: any = null, begun: Promise<void> | null = null;
    /** whose history it is: the account of the page as it was opened */
    let whose = tabOwner(), elsewhere = false;
    /** which opening of it is the one now */
    let turn = 0;
    // (what isn't kept yet, in order, with the opening it's for and when it was typed or read: that history isn't open, or what
    //  was typed or read before it is being looked for)
    const queue: { f: (h: any) => unknown; typed?: true; n: number; at: number }[] = [], keeping = new Map<any, Promise<void>>();
    /** What waits for the opening `n`, whose history is `hh`, one after the other. */
    function keep(hh: any, n: number): Promise<void> {
      const now = keeping.get(hh);
      if (now) return now;
      let over = false;
      const all = async () => {
        for (let i; (i = queue.findIndex((q) => q.n === n)) >= 0; ) {
          // (while it's read anew, or cleared: once that is done)
          if (hh.clearing) { await hh.clearing.done; continue; }
          if (!hh.session) break;
          const [q] = queue.splice(i, 1);
          try { const p = hh.dating(q.at, () => q.f(hh)); if (p?.then) await p; } catch (e) { console.warn("history:", e); }
        }
        over = true; keeping.delete(hh);
      };
      const p = all();
      // (once it's over there may be none all the same: that is said then)
      if (!over) { keeping.set(hh, p); void p.then(() => { if (h === hh && !sec.hidden && !hh.versions().length) draw(false); }); }
      return p;
    }
    /** `f` in its turn; whether it is to come (another account is in, or there's no history here: it isn't). */
    const later = (f: (h: any) => unknown, typed?: true) => {
      if (why || !mine()) return false;
      queue.push({ f, typed, n: turn, at: Date.now() });
      if (h) void keep(h, turn);
      return true;
    };
    // (what is kept of a notebook, as it is now)
    const bare = (d: any) => d && { mode: d.mode, cells: d.cells.map((c: any) => ({ id: c.id, type: c.type, code: c.code, attachments: c.attachments, ...("numbers" in c && { numbers: c.numbers }), ...(c.metadata?.sagebrush?.numbers && { metadata: { sagebrush: { numbers: c.metadata.sagebrush.numbers } } }) })) };
    /** Whether it's still theirs. (Another account is in, or nobody, and this page hasn't heard it yet: it shows and adds nothing.)
     *  Nobody's goes on as the account's that signs in, in that one's history. */
    const mine = () => {
      const now = ownerNow();
      if (now !== whose && whose !== null) return false;
      // (or its file was renamed while another account was in: the history it has under its new name)
      if (now === whose && !elsewhere) return true;
      whose = now; elsewhere = false;
      if (!begun) return true;
      const at = key, first = before(), old = h, done = old && keep(old, turn).then(() => old.close()), n = ++turn;
      h = null; why = "";
      // (what was typed before that and still waits is written first, as whose it was)
      begun = begun.then(() => done).then(() => old?.settled()).then(() => store?.appending).then(() => me.open(at, now, first, n));
      written();
      return true;
    };
    const written = () => { const p: Promise<void> = Promise.resolve(begun).then(() => store?.appending).catch(() => {}).finally(() => writing.delete(p)); writing.add(p); };
    const versions = () => (mine() && h?.versions()) || [];
    /** The version chosen, by its id, when it was made and what it says; null: the newest, also as newer ones come. */
    let chosen: { time: string; ms: number; key: string | null } | null = null;
    /** What is shown: Revert takes that. */
    let looked: { doc: any; index: number; of: number } | null = null;
    /** Where the version chosen is among `vs` now: others may have been put in before it. If it has gone, one that says the
     *  same (what was typed as the history was cleared is made again), or else the one nearest to it in time. */
    const place = (vs: any[]): number => {
      const c = chosen;
      if (!c) return vs.length - 1;
      const i = vs.findIndex((v) => v.time === c.time);
      if (i >= 0) return i;
      const same = c.key ? vs.filter((v) => h.keyAt(v.time) === c.key) : [];
      return (same.length ? same : vs).reduce((a, v) => (Math.abs(v.ms - c.ms) < Math.abs(a.ms - c.ms) ? v : a)).index;
    };
    const choose = (i: number) => {
      const vs = versions(), v = vs[Math.max(0, Math.min(i, vs.length - 1))];
      if (v) chosen = v.index === vs.length - 1 ? null : { time: v.time, ms: v.ms, key: h.keyAt(v.time) };
      draw();
    };
    function draw(toEnd = false) {
      const vs = versions();
      if (toEnd) chosen = null;
      asideEl.hidden = !aside || !mine();
      slider.max = String(Math.max(0, vs.length - 1));
      if (vs.length) slider.value = String(place(vs));
      const v = vs[+slider.value];
      looked = null;
      revert.disabled = !v || v.index === vs.length - 1;
      prev.disabled = !v || v.index === 0;
      next.disabled = !v || v.index === vs.length - 1;
      if (!v) { info.textContent = !mine() ? OTHER_NOW : why || (h && !h.clearing && !keeping.has(h) ? "No versions yet." : "Loading the history…"); view?.load({ mode: o.comp()?.mode ?? "python", cells: [] }); delete viewEl.dataset.mode; sayMode(); return; }
      info.textContent = `Version ${v.index + 1} of ${vs.length} · ${new Date(v.ms).toLocaleString()}${h.metaOf(v.time)?.elsewhere ? " · changed elsewhere" : ""}`;
      const doc = h.docAt(v.time);
      viewEl.dataset.mode = doc.mode;
      sayMode();
      looked = { doc: structuredClone(doc), index: v.index, of: vs.length };
      view ??= o.mod().createNotebook(viewRoot, { readOnly: true, mode: doc.mode, assetBase: SITE.href, remotePictures: "click" });
      view.load(doc);
    }
    slider.oninput = () => choose(+slider.value);
    prev.onclick = () => choose(+slider.value - 1);
    next.onclick = () => choose(+slider.value + 1);
    revert.onclick = () => {
      const it = looked, comp = o.comp();
      if (!it || !versions().length || !comp) return;
      const old = it.doc;
      // (a cell whose code is unchanged keeps its output, until it is computed again)
      const now = new Map<string, any>(comp.snapshot().cells.map((c: any) => [c.id, c]));
      const cells = old.cells.map((c: any) => { const k = now.get(c.id); return k && c.type !== "markdown" && !k.type && k.code === c.code ? { ...c, outputs: k.outputs, n: k.n } : c; });
      show(false);
      comp.replace({ mode: old.mode, cells });
      sayMode();
      say(`Reverted to version ${it.index + 1} of ${it.of}`, 3000);
    };
    clear.onclick = async () => {
      const comp = o.comp();
      if (!mine() || !h || !comp || !confirm(`Forget every past version of "${o.path.split("/").pop()}" in this browser? The notebook itself stays as it is. Your other browsers keep the versions they have.`)) return;
      await h.clear(comp.snapshot());
      draw(true);
    };
    close.onclick = () => show(false);
    function show(on: boolean) {
      if (on === !sec.hidden) return;
      if (on) o.comp()?.flush?.();
      sec.hidden = !on;
      o.art.hidden = on;
      pastShown(on);
      if (on) draw(true);
      else { view?.destroy?.(); view = null; o.comp()?.resize?.(); }
    }
    const me = {
      get shown() { return !sec.hidden; },
      show,
      /** the history opened (this notebook's, in this browser's history database), from the document as it opened */
      start(typed = false) { begun = me.open(key, whose, before(), turn, typed); written(); },
      async open(at: string, who: string | null, first: Promise<unknown>, n: number, typed = false): Promise<void> {
        const mod = o.mod();
        if (alive) { const doc = bare(o.comp().snapshot()); queue.push({ f: (h) => (typed ? h.typed(doc) : h.opened(doc)), ...(typed && { typed }), n, at: Date.now() }); }
        try {
          const opening = connection();
          const [hmod, opened] = await Promise.all([historyModule(), opening]);
          await first;
          // (closed meanwhile: what was typed in it is kept all the same)
          if (!alive && !queue.some((q) => q.n === n && q.typed)) return;
          let db = opened;
          if (!db) { why = "TimeTravel needs this browser's storage, which is not available here."; return; }
          let name: string;
          try { name = await settled(db, at, who); }
          catch (e) {
            // The first transaction can meet a closing connection before the event arrives.
            if (!(e instanceof DOMException && e.name === "InvalidStateError")) throw e;
            if (database === opening) database = undefined;
            db.close();
            db = await connection();
            if (!db) throw e;
            name = await settled(db, at, who);
          }
          const its = new mod.IdbPatchStore(db, name), hh = new hmod.NotebookHistory(its).keepDated();
          store = its;
          const some = await setAside(db, at, turnsSince()).catch(() => false);
          // (another one of this notebook here may be reading it anew: after that)
          do { await hh.clearing?.done; await hh.init(); } while (hh.clearing);
          if (!alive || n !== turn) { await keep(hh, n); return hh.close(); }
          aside = some;
          h = hh;
          h.on(() => { void keep(hh, n); if (!sec.hidden) draw(false); });
          const kept = keep(hh, n);
          // (its versions can be looked at from here on)
          if (!sec.hidden) draw(false);
          await kept;
          if (h !== hh) return;
          if (!sec.hidden) draw(false);
        } catch (e) { why = `TimeTravel couldn't load: ${String((e as Error)?.message ?? e).slice(0, 200)}`; if (!sec.hidden) draw(true); }
      },
      /** its file has another name now: its history goes on under that */
      renamed(now: string) {
        // (left open from before the account changed: its history isn't this one's to take along. renameHistories sees to it)
        // (nor is it one that has been, and that this notebook hasn't opened since)
        if (elsewhere || whose !== tabOwner()) { key = now; elsewhere = true; return written(); }
        // (of two of one notebook the second brings only what it adds)
        const at = Date.now(), who = whose, was = key, first = taking.findLast((t) => t.who === who && t.was === was)?.taken;
        key = now;
        const taken = before(true).then(async () => {
          if (!store) return null;
          const w = await hashOf(who);
          // (what the first brought is there: not given to whom it's of before theirs are there too, renameHistories)
          if (await first) await store.renameTo(historyOfAccount(w, now), "beside", at); else await store.renameTo(await settled(store.db, now, who), "over", at);
          return historyOfAccount(w, was);
        }).catch((e: unknown) => { console.warn("history:", e); return null; });
        taking.push({ who, was, taken });
        histories = taken;
        // (what is set aside under that name, once all of the move is done)
        void finishFirst(taken.then(() => histories).then(async () => {
          const some = store ? await setAside(store.db, key, turnsSince()) : aside;
          if (!alive || some === aside) return;
          aside = some;
          if (!sec.hidden) draw(false);
        }).catch(() => {}));
      },
      record(doc: any, shown?: any) { const now = bare(doc), was = bare(shown); later((h) => h.typed(now, was), true); },
      taken(doc: any) { const now = bare(doc); later((h) => h.chosen(now)); },
      reading(since: string | null, current: () => Promise<string | null>) {
        const known = h?.editTimes() ?? [];
        return (doc: () => unknown, text: string, version: string) => later((h) => { const d = bare(doc()); return d && h.read(d, text, version, since, known, current); });
      },
      /** (waited for a second at most, and only while the page is there: a save doesn't hang on TimeTravel) */
      async writing(it: any, text: string, on: string): Promise<(v: string | null) => unknown> {
        const doc = bare(it);
        let told: ((v: string | null) => unknown) | null = null;
        const noted = new Promise<void>((ok) => { if (!later(async (h) => { try { told = doc && (await h.saving(doc, text, on)); } finally { ok(); } })) ok(); });
        if (begun) await Promise.race([noted, left, new Promise((ok) => setTimeout(ok, 1000))]);
        return (v: string | null) => later(() => told?.(v));
      },
      close() {
        // (what was typed and still waits is a version at once; or once the history is open: open())
        for (const q of h ? queue.splice(0, queue.length, ...queue.filter((q) => q.n !== turn)) : []) if (q.n === turn && q.typed) try { h.dating(q.at, () => q.f(h)); } catch (e) { console.warn("history:", e); }
        written();
        // A rename may itself wait for writing. Only the connection waits for the rename.
        void Promise.allSettled([begun, ...keeping.values(), ...pending, h?.clearing?.done])
          .then(() => store?.appending).then(() => database).then((db) => db?.close());
        try { h?.close(); } catch {}
        h = null;
        try { view?.destroy?.(); } catch {}
      },
    };
    return me;
  }
  const keys = item("Keyboard shortcuts", "Keyboard shortcuts (H in command mode)", "H");
  keys.dataset.nb = "keys";
  keys.onclick = () => o.comp()?.showKeys();
  const howRuns = link("How cells run", "/articles/notebook/01-how-cells-run", "How the notebook runs cells: what reruns when, and why");
  // (a mail to the help address, the address itself in the row, for who has no mail program: no new tab)
  const support = Object.assign(el("a"), { href: "mailto:help@sagemath.com", title: "Write to help@sagemath.com" });
  support.setAttribute("role", "menuitem");
  const words = el("span", "", "Support: help@sagemath.com");
  words.append(el("br"), el("small", "", "Never send your recovery code."));
  support.append(words);
  const helpItems: HTMLElement[] = [keys, howRuns, link("llms.txt (for agents)", "/llms.txt", "For agents: what Sagebrush is and how to drive it"), support];
  const helpGroup = menuGroup(M, "Help", "help", () => {});
  helpGroup.button.title = "Keyboard shortcuts, how cells run, and where to get help";
  helpGroup.box.append(...helpItems);
  M.addEventListener("click", (e) => { const t = (e.target as Element).closest("button, a") as HTMLElement | null; if (t && !t.dataset.group) toggleMore(false); });
  const aboutDlg = reactiveAbout();
  return {
    top,
    share,
    warning: warnEl,
    saved: (t) => { saved.textContent = saved.title = t; },
    warn,
    unwarn: () => { warnEl.hidden = true; },
    mode: sayMode,
    status: (t) => { kstatus = t; showWhere(); if (!kpop.hidden) drawPop(); },
    kernelStatus,
    moved() {
      const here = runsIn() === "this browser";
      kready = kerror = "";
      setKernel("off");
      showWhere(); showOther();
      if (filesItem) filesItem.hidden = !here;
      if (!here) showPyFiles(false);
    },
    wire() {
      showOther();
      // (printed: the notebook if it's shown, or the version of it that TimeTravel shows)
      paper = () => {
        const old = top.querySelector<HTMLElement>(".hnb-tt:not([hidden]) .nb-artifact"), root = old ?? o.art, at = old ? ` · ${top.querySelector(".hnb-ttinfo")?.textContent ?? ""}` : "";
        return root.getClientRects().length ? { root, name: fileName(""), line: `${LANG_NAME[old?.dataset.mode ?? o.comp()?.mode ?? "python"] ?? "Python"} notebook · Sagebrush (sagebrush.space) · ${new Date().toLocaleString()}${at}` } : null;
      };
      o.mod().printAlone?.(paper, signal);
      if (filesItem) filesItem.hidden = runsIn() !== "this browser";
      const comp = o.comp();
      sayMode();
      comp.on("mode", sayMode);
      // (changed elsewhere, in another tab say: its language may be another too)
      comp.on("remote", sayMode);
      // (or first heard of as this tab takes the notebook over)
      comp.on("attached", sayMode);
      showReactive = reactiveControls({ nb: comp, readOnly: () => !!o.art.hidden, autorun: T.autorun, runStale: T.runStale, about: () => { aboutDlg.isConnected || document.body.append(aboutDlg); aboutDlg.showModal(); }, shown: (on) => { howRuns.hidden = !on; } });
      showReactive();
      syncFigures();
    },
    renamed(path, address, history) {
      o.path = path; o.address = address;
      const copy = T.fileMenu.querySelector<HTMLElement>('[data-f="copyaddr"]');
      if (copy) copy.title = address ?? "";
      if (!kpop.hidden) drawPop();
      if (history) tt?.renamed(history);
    },
    record: (doc, shown) => tt?.record(doc, shown),
    recordTaken: (doc) => tt?.taken(doc),
    reading: (since, current) => tt?.reading(since, current) ?? (() => {}),
    writing: async (doc, text, on) => (await tt?.writing(doc, text, on)) ?? (() => {}),
    startHistory: (typed) => void tt?.start(typed),
    pyFileMessage,
    pyFilesNow: () => [...pyFiles],
    dispose() {
      if (!alive) return;
      alive = false;
      watch.disconnect();
      endRunStop();
      ac.abort();
      T.fileMenu.remove(); T.moreMenu.remove();
      try { docDlg.dlg.close(); } catch {}
      docDlg.dlg.remove(); aboutDlg.remove();
      // (its console's interpreter ended, its Terminal left as the page's (it is the workspace's, not this notebook's))
      consoleP?.close(); consolePy?.dispose(); cparts.el.remove();
      tt?.close(); pastGone = true; past?.close();
    },
  };
}
