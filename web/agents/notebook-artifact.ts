// A notebook artifact: a workspace .ipynb file shown and run in the artifact pane with the notebook component
// (/sagebrush-notebook.js, loaded on first use; its kernel worker, /sagebrush-worker.js, only on the first Run).
// The artifacts plan (r2 + r2.1): only the person's Run runs code (the component is created non-reactive, the host
// never calls applyEdits); the store is the notebook page's own IdbStore, bound to the document's ref, so a save
// can never reach another document at the same path; under sync's journal, the page's own journal store, with its
// writer lock: the pane writes while it holds it, else follows the tab that does, as another tab of the page would
// (web/page/handover.ts), and an agent's edit asks for it; remote pictures wait for a click whatever the document says.
import { writerHandover } from "../page/handover";
import { keepCells } from "../page/cells-kept";
import { withCellIds } from "../notebook/nbformat.js";
import { NB_HISTORY_HOOK, type AuthoredHistory, type Workspace } from "../workspace/api";
import { agentWriting, takeMissed } from "../workspace/agent-history";
import type { Author } from "../workspace/author";
import { TRASH } from "../workspace/paths";
import { imageFolder, saveImage } from "../workspace/image-store";
import { canonical, cellForm, preflight, type NotebookEdit } from "../workspace/notebook-edit";
import { ENVELOPE, showsRecord } from "../workspace/notebook-form";
import type { PageKernel } from "../notebook/types";
import type { Kept, PageRun } from "../workspace/run-verbs";
import type { NotebookChrome } from "./notebook-chrome";
import type { CloudPast, Past } from "./notebook-past";
import { type DownloadFile, type Whole, wholeNotebook } from "./notebook-whole";
import { analyzer, reactiveHere } from "./nb-analyzer";
import { docTell } from "../workspace/doc-tell";

// (stores.js's FENCE, the workspace's record in the notebooks store; test-agents-artifacts checks they're equal)
export const FENCE = "__sagebrush-workspace__";
// (the site's root: this page is /agents/agents.js; built as a URL so the bundler leaves the import to the browser)
const SITE = new URL("../", import.meta.url);

export type NotebookUi = {
  /** The pane's saved indicator. */
  saved(text: string): void;
  /** A bar over the notebook (null: none): its text, its kind, and buttons. */
  bar(b: { kind: "conflict" | "refused" | "readonly" | "gone"; text: string; actions?: { label: string; run: () => void }[] } | null): void;
  /** Opens the notebook at `path` (this one, under another name now). */
  open?(path: string): void;
  /** This notebook was found at `to`, not at `from` any more: whether its tab went along (NotebookHost.moved was called). */
  along?(from: string, to: string): boolean;
  /** The paired agent's name, for the written-by label. */
  agentName(): string;
  /** A cell started or stopped running (the tab's running mark). */
  running(on: boolean): void;
  /** Its interpreter started, is ready, or has ended. */
  kernel?(): void;
  /** Why it isn't here, where that is known better than here (null: it isn't). */
  missing?(): string | null;
  /** Said after the notebook closed (its last changes kept as a copy; or, `rescue`, nowhere but in this file, to download). */
  notice(text: string, rescue?: DownloadFile): void;
};

export type NotebookHost = {
  el: HTMLElement;
  /** Settles when the notebook is shown, or its mount stopped (disposed, or refused: said in its bar). */
  ready: Promise<void>;
  /** …and shown: it can have the focus */
  drawn: Promise<void>;
  /** Closed, or being closed: nothing typed in it now would be saved. */
  shut(): boolean;
  /** Saves made and kept (or an error). */
  flush(): Promise<void>;
  /** Once what code run here did to this browser's files is saved (or was refused, and that said). */
  filesSaved?(): Promise<void>;
  /** Whether everything shown is in the store (or was kept as a copy), its pending save made first. The notebook stays
   * as it is either way. */
  leave(): Promise<boolean>;
  /** The same, and not where the store refused the save: whether what's typed here is in its file */
  saved(): Promise<boolean>;
  /** Closing (ART-C2 r3): what was edited is saved (CLOSE_SAVE_MS at most), then nothing more is written from here; if
   * the latest content isn't in the store (not saved, refused, let go), it is kept as a copy first. True: closed;
   * false: neither saved nor kept, so the notebook stays, with its bar saying so (the only copy is never dropped). */
  release(): Promise<{ ok: true } | { ok: false; why: string }>;
  /** Closed: detached, stopped, its kernel ended; nothing it started writes afterwards. What was typed and isn't saved is
   *  saved first, or kept in a copy, or offered as a download, and then it's there too when the notebook is opened again.
   *  `unkept`: without keeping anything, as the person said. */
  dispose(unkept?: boolean): Promise<void>;
  /** After a failed close: the content it kept frozen, as a file to download (.ipynb), or null. */
  download(): DownloadFile | null;
  isRunning(): boolean;
  /** What it runs its cells on now: null, none (not started, or ended). `host`: on one of the person's hosts, by the name
   *  it has, `id`: the kernel's there; else in this browser. */
  kernel(): { running: boolean; host?: string; id?: string } | null;
  /** Its file is about to be renamed or moved: what's typed saved first; one with a kernel then waits till it's told
   *  where it went (moved), or that it didn't (stay). */
  settle(): Promise<void>;
  stay(): void;
  /** …as it's typed in, maybe, and not by the person: it goes on there with a kernel or without, nothing of it closed or
   *  drawn anew (`moved`, or `stay`). */
  along(): void;
  /** …and it was, in another tab: whether it can (then `moved` is next). */
  goesAlong(): boolean;
  /** Whether something typed in it is neither in its file nor in a copy saved from here. */
  unsaved(): boolean;
  /** Whether it stopped saving here: its file moved, went to the Trash or was replaced while it was shown. */
  letGoOf(): boolean;
  /** It's at `path` now: the notebook goes on as it is there, with its kernel; false: it has none, or can't. */
  moved(path: string): boolean;
  /** Its kernel ended, its variables gone; the notebook stays as it is. */
  stopKernel(): void;
  /** An agent's edit by cell (A12 step 1): checked whole against what's shown, then applied, then saved once; or
   * refused with nothing changed.  Resolves once the change is saved (or says why not). */
  /** `hold` (a notebook in /Branches: the branches' rule, chat plan PR 3): asked after every wait, right before the
   * synchronous apply, holding the workspace's lock until it is released after the apply; it rejects to refuse. */
  /** `by`: who the edit is by, as the notebook's TimeTravel says it: the state before it and its result are kept there
   * with it, and the edit is refused, nothing changed, where the first can't be. `late`: the result wasn't kept. */
  edit(e: NotebookEdit, may: () => boolean, hold?: () => Promise<() => void>, by?: Author | null): Promise<EditResult>;
  hidden(on: boolean): void;
  interrupt(): void;
  /** A notebook the agent created, run once by itself (workspace/agent-made.ts), admitted in one turn: its Run all, as
   * the person's Run here, if this pane is bound to `ref` and may run it now (attached, saving here, not closing; under
   * sync's journal, the writer) and `ok` holds for what it shows. True if it ran. */
  runCreated(ref: string, ok: (doc: any) => boolean): boolean;
  /** An agent's run_notebook in this notebook (run-verbs.ts's PageRun, as the notebook page's agentPageRun): its cells
   * run here cell by cell as the person's Run is, their outputs shown and saved with it, while this pane is bound to
   * `ref` and may save it (attached, not closing, the writer under sync's journal). Its inputs wait for the mount;
   * `gone` is called if the pane lets the notebook go (closed, disposed) while the run holds it. */
  pageRun(ref: string, path: string, gone: () => void, may: () => boolean, left?: () => boolean): PageRun;
  /** Whether an agent's run of `ref` could run here now (pageRun's own condition), decided synchronously: null while the
   * notebook is still being mounted (not known yet). */
  canRun(ref: string): boolean | null;
  /** The file actually attached, while it can still be opened by reference. */
  reference(): string | null;
  copyText(): string;
};

type Nb = any; // (the component is plain JS: its API is web/notebook/README.md's)
export type EditResult = { ok: true; inserted: string[]; rev?: number; late?: string } | { ok: false; code: "conflict" | "invalid" | "busy"; why: string; ids?: string[] };

/** The cells the agent wrote, by id: their source when it wrote them (a label shows while a cell still has it and hasn't run). */
export type AgentCells = Map<string, string>;

type Fence = { workspace?: string; generation?: number; phase?: string; quarantined?: boolean } | undefined;

/** The workspace's fence record (the notebook page's storeFor and the stores read the same one). */
export async function fenceOf(db: IDBDatabase): Promise<Fence> {
  return new Promise((resolve) => {
    try {
      const r = db.transaction("notebooks", "readonly").objectStore("notebooks").get(FENCE);
      r.onsuccess = () => resolve(r.result ?? undefined);
      r.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

/** Whether the fence moved since `seen` in a way the stores refuse (stores.js fenceRefusal): for a writer that
 * mounted under "ok", or under sync's "journal", any other phase, or a change of phase. */
export function fenceMoved(f: Fence, seen: Fence): boolean {
  if (!f) return !!seen;
  const phase = f.phase ?? "ok";
  if (f.quarantined || (phase !== "ok" && phase !== "journal") || phase !== (seen?.phase ?? "ok")) return true;
  return !!seen && (f.workspace !== seen.workspace || f.generation !== seen.generation);
}

/** The interpreter, started on the first Run, not before: its worker is made when the component first asks it to
 * execute (the code was taken from the cell at the person's click, before this). Until then nothing else starts it
 * (a completion waits for the first Run). */
function lazyKernel(mod: any, k: any, closing: () => boolean = () => false) {
  const execute = k.execute.bind(k);
  k.execute = (code: string, o: any, sink: any) => {
    // (a notebook closing runs nothing, by whatever path a Run came: ART-C2b r4)
    if (closing()) return sink?.stopped?.("\nNot run: this notebook is closing.\n");
    // (a language this pane's interpreter doesn't run is refused by execute: no worker is started for it)
    if (!k.worker && !mod.WorkerKernel.cantRun(o?.mode)) k.start();
    return execute(code, o, sink);
  };
  return k;
}

/** A host's state while it closes: "open" (nothing stopped), "closing" (every gesture stopped: the content kept is the
 * content shown, ART-C2b), "kept" (a close that couldn't save or keep it: readable, selectable and copyable by hand,
 * nothing that would change or run it, BAC-8). */
export type Guard = "open" | "closing" | "kept";
const MUTATING_INPUT = new Set(["beforeinput", "input", "paste", "drop", "cut", "keypress"]);
const KEPT_KEYS = new Set(["Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);
/** Whether `e` may go on in `state` (a gesture inside a host's content). */
export function gestureAllowed(e: Event, state: Guard): boolean {
  if (state === "open") return true;
  if (state === "closing") return false;
  if (MUTATING_INPUT.has(e.type)) return false;
  if (e.type === "click" || e.type === "dblclick") return !(e.target instanceof Element && e.target.closest("button, select, input, [role=menuitem]"));
  if (e.type === "keydown") {
    // (an allowlist, not a blocklist (ART-r5, the coordinator's ruling): reading and copying keys only; any other key, a
    // shortcut of today's or of a future editor's, is stopped)
    const k = e as KeyboardEvent;
    if (k.key === "Control" || k.key === "Meta" || k.key === "Shift") return true; // (a chord's first key)
    if (k.ctrlKey || k.metaKey) return !k.altKey && (k.key === "c" || k.key === "C" || k.key === "a" || k.key === "A"); // (copy, select all)
    if (k.altKey) return false;
    return KEPT_KEYS.has(k.key); // (Tab, Shift+Tab, Escape; arrows, Home, End, PageUp/Down, with Shift or not)
  }
  return true; // (mousedown and the rest: selecting)
}
/** Gestures inside `root` stopped (capture phase, before the content's own handlers) as `state()` says. */
export function guardGestures(root: HTMLElement, state: () => Guard) {
  for (const type of ["click", "dblclick", "mousedown", "keydown", "keypress", "beforeinput", "input", "paste", "drop", "cut"])
    root.addEventListener(type, (e) => {
      if (gestureAllowed(e, state())) return;
      e.stopImmediatePropagation();
      e.preventDefault();
    }, true);
}

/** How long closing waits for a pending save before it keeps the notebook's content as a copy instead. */
export const CLOSE_SAVE_MS = 3000;
/** How long closing waits for that copy (the workspace busy) before it gives up and keeps the notebook open. */
export const CLOSE_COPY_MS = 5000;
/** How long an agent's edit waits for another tab of this browser to hand the notebook over (sync's journal). */
export const TAKE_MS = 10_000;
/** A read of an agent's run that the pane's letting go cut short. */
const GONE = Symbol("gone");

// What the store keeps beside a notebook's content, for itself (ART-C2a r4: the workspace's own list, ENVELOPE, so a
// field the store adds (sync's journal: the versions a record is) is never taken for an unsaved change): left out when
// "is this what the store has" is asked, and when content is kept as a copy. Everything else is the content: the mode,
// the document's metadata (seed, autorun, ...) and each cell whole (its metadata, attachments, outputs, counts and
// times), compared in the form the notebook keeps it (showsRecord: its key order and a cell's stored form don't matter).
const contentOf = (doc: any) => Object.fromEntries(Object.entries(doc ?? {}).filter(([k]) => !ENVELOPE.includes(k)));

/** What Share… (share-client/notebook-pane.ts) is given of the notebook shown. */
export type NotebookToShare = { ws: Workspace; ref: string; path: string; here: () => boolean; comp: any; mod: any; kernel: () => any; stored: () => Promise<any>; whole: () => Promise<Whole>; past: () => Promise<Past> };
/** What a page adds around the notebook (the next UI, page landing N4): the notebook page's toolbar and its line
 *  (notebook-chrome.ts), above it, wired once it's attached; and a reactive notebook (a Run reruns what depends on it). */
export type NotebookExtras = {
  chrome?: (o: { art: HTMLElement; nbRoot: HTMLElement; notice: string; comp(): any; mod(): any; kernel(): any; stopKernel(): void; whole(): Promise<Whole>; flush(): Promise<void>; past(): Promise<Past>; images(): object | null; share(): Promise<void>; permissions(): void }) => NotebookChrome;
  reactive?: boolean;
  /** the versions My files has of the notebook at `path` (null: it isn't in My files, or that isn't open) */
  cloud?: (path: string) => CloudPast | null;
  /** the page's own button for a cell, at the end of its toolbar (a bookmark) */
  cellButton?: (cell: any) => HTMLElement | null;
};
export const NOTICE = "Runs here when you click Run, in a sealed frame without the network. Its code can read this browser's files, and asks before it changes one; a notebook from elsewhere asks before it reads one too. An agent that may read this folder can read the outputs.";
/**
 * A notebook artifact, mounted into `box`. The handle is returned at once and owns everything the mount makes, so it
 * can be disposed at any point, even while the mount is still reading or loading (ART-C2); `ready` settles when the
 * notebook is shown (or the mount stopped).
 */
export function mountNotebook(ws: Workspace, path: string, box: HTMLElement, ui: NotebookUi, agentCellsOf: Promise<AgentCells | null>, extras: NotebookExtras = {}): NotebookHost {
  const el = document.createElement("div");
  el.className = "nb-artifact";
  box.append(el);
  const notice = document.createElement("div");
  notice.className = "nb-notice";
  notice.textContent = NOTICE;
  const nbRoot = document.createElement("div");
  nbRoot.className = "nb-root";
  // (why a Run here did nothing, in a language this pane's interpreter doesn't run: said once, above the cells and kept in
  // view, never in place of a cell's outputs, nor of the pane's bar, which may hold a choice still to make)
  const refusal = document.createElement("div");
  refusal.className = "nb-refusal";
  refusal.setAttribute("role", "alert");
  refusal.hidden = true;
  el.append(notice, refusal, nbRoot);
  // (the next UI: the toolbar and its line above the notebook, the notice in the line's words and the kernel's details)
  let modRef: any = null;
  // (the next UI, as the prototype's: an edit made in this pane (a person's touch that changed it, or an agent's edit),
  //  not saved yet, is what a close keeps as a copy if it must; a notebook only looked at here, its reactive state
  //  differing from the store's, has nothing of this pane's to keep: copying it made a copy each time the pane let go
  //  of it ("four copies of my empty notebook"))
  const onlyEdits = !!extras.reactive;
  let touched = false, unsaved = false;
  const chrome = extras.chrome?.({ art: el, nbRoot, notice: NOTICE, comp: () => nb, mod: () => modRef, kernel: () => kernel, stopKernel: () => host.stopKernel(), whole: async () => { if (!attached || !nb) throw new Error("the notebook isn't loaded"); return whole(nb.snapshot(), { comp: nb }); }, flush: () => host.flush(), past: () => past(), images: () => (docRef ? { read: pictureBytes, folder: () => imageFolder("nb", docRef!) } : null), share, permissions: () => python?.permissions?.() }) ?? null;
  if (chrome) { box.insertBefore(chrome.top, el); el.after(chrome.warning); notice.remove(); }
  let cantRun: (mode: unknown) => string | null = () => null; // (the interpreter's, once it is loaded)
  /** Its TimeTravel, to look at: under sync's journal the store's own (every save is a version), else opened for it; My files' versions with it. */
  async function past(cloud = extras.cloud?.(path)): Promise<Past> {
    const main = ws.main, may = () => alive && bound && !ws.others;
    if (!attached || !docRef || !main) throw new Error("the notebook isn't loaded yet");
    if (!may()) throw new Error("this notebook isn't saved here now");
    const hist = await import(new URL("sagebrush-history.js", SITE).href);
    return hist.openPast({ ref: docRef, name: path.split("/").pop()!, main, mod: modRef, hist, missed: takeMissed, writing: agentWriting, may, own: jstore?.history, cloud });
  }
  /** Share… (share-client/notebook-pane.ts): of this notebook, as long as it's saved from here. */
  async function share(): Promise<void> {
    const comp = nb, ref = docRef;
    if (!attached || !ref || !comp || !ws.main) throw new Error("the notebook isn't loaded yet");
    const here = () => alive && bound && !frozen && nb === comp && docRef === ref && !ws.others;
    if (!here()) throw new Error("this notebook isn't saved here now");
    if (comp.readOnly) throw new Error("it's open for editing in another tab: share it from there");
    const m = (await import(new URL("sagebrush-share-notebook.js", SITE).href)) as { shareNotebook(o: NotebookToShare): Promise<void> };
    if (!m.shareNotebook) throw new Error("the site was updated since this page was opened: reload it");
    await m.shareNotebook({ ws, ref, path, here, comp, mod: modRef, kernel: () => kernel, stored: () => stored!(), whole: () => whole(comp.snapshot(), { comp }), past: () => past(null) });
  }
  const refuseRun = () => {
    const why = cantRun(nb?.mode) ?? "";
    if (refusal.textContent !== why) refusal.textContent = why;
    refusal.hidden = !why;
    return !!why;
  };

  const opened = Date.now();
  let alive = true; // (false once disposed: every continuation of the mount stops at its next check)
  let closed = () => {};
  const ended = new Promise<void>((r) => { closed = r; });
  let bound = false; // (true while the pane may save this document: set at attach, false at let-go and dispose)
  let attached = false;
  let nb: Nb = null;
  let kernel: any = null, python: PageKernel | null = null; // (python: its files and what it may change, notebook/page-kernel.ts)
  let filesBusy = false, filesSoon = 0, filesShown = () => {}; // (what its code did to this browser's files is still being saved)
  let running = 0;
  let moving = false; // (its file is being renamed or moved, by the person here: not looked at till that's done)
  let along = false; // (…not by the person, who may be typing in it: `NotebookHost.along`)
  let check: () => Promise<void> = async () => {}; // (the path, ref and fence checked again: set once attached)
  // (a copy beside it: its name, and what couldn't be put in it, "" when all is)
  let keepCopy: ((doc: any, signal?: AbortSignal) => Promise<{ name: string; but: string }>) | null = null;
  // (`doc`, this notebook's as it was when asked, with its pictures in it: the one way out of here (notebook-whole.ts))
  const whole = (doc: any, more: { comp?: any; signal?: AbortSignal } = {}) => wholeNotebook({ doc, folder: docRef ? imageFolder("nb", docRef) : null, read: pictureBytes, ...more });
  const pictureBytes = async (p: string) => {
    const r = await ws.read(p).catch(() => null);
    return r?.content instanceof Uint8Array ? r.content : null;
  };
  let releasing: Promise<{ ok: true } | { ok: false; why: string }> | null = null; // (one release at a time)
  let frozen = false; // (closing, or a close that couldn't keep the content: no edit, no Run, ever again here)
  let guard: Guard = "open";
  let kept: any = null; // (the content a failed close kept frozen, for Download a copy)
  let copied: any = null; // (the content last saved as a copy, by Save as a copy…)
  let copying: Promise<void> | null = null; // (that save, while it runs: a close waits for it, and doesn't make a second)
  let toIpynb: ((doc: any) => string) | null = null;
  // (gestures inside the notebook stopped at its root, before any cell's own handler, as the guard says: inert alone
  // doesn't stop a script's click() in every browser)
  guardGestures(nbRoot, () => guard);
  let stored: (() => Promise<any>) | null = null; // (the record the store has now, read beside the page's writes)
  // (under sync's journal: the journal's store, the focus takeover with the page's other tabs, the page's controls for
  // the store, and whether the takeover's reload is under way)
  let typedCells: ReturnType<typeof keepCells> | null = null;
  // (something typed is in no file, and this notebook's is gone: leaving the page asks)
  const leaving = (ev: BeforeUnloadEvent) => { ev.preventDefault(); ev.returnValue = ""; };
  const askLeave = (on: boolean) => (on ? addEventListener : removeEventListener)("beforeunload", leaving as EventListener);
  let jstore: any = null, handover: ReturnType<typeof writerHandover> | null = null, takingOver = false;
  let controlsOf: (st: any) => { readOnly: boolean; bar: string | null } = () => ({ readOnly: false, bar: null });
  let marked: { cells: string; by: { author: Author; step: "after" } } | null = null; // (an agent's edit just made here, till its save)
  let docRef: string | null = null; // (the document this pane is bound to, once attached and editable: an agent's edit must name it)
  // (under sync's journal, this pane still the notebook's writer: the lock held, its load done, no hand-over begun
  // (yieldLock's `yielding`, set as the hand-over starts), not let go, and no takeover's reload under way; without the
  // journal, always. One test for an agent's edit and for an agent's notebook's run by itself)
  const owns = (comp: Nb) => !jstore || (!!jstore.writer && !!jstore.ready && !jstore.yielding && !jstore.released && !takingOver && comp.store === jstore);
  // (observed from the start, so a move, Trash or replacement while the mount reads and loads isn't missed: before
  // attach it is caught by the check after it, ART-C2)
  const unwatch = ws.watch(() => void check());
  // (an agent's runs in this notebook (pageRun), told when the pane lets it go)
  const pageRuns = new Set<() => void>();
  const endRuns = () => { for (const g of [...pageRuns]) g(); pageRuns.clear(); };
  const watchRunning = new MutationObserver(() => {
    const n = nbRoot.querySelectorAll(".cell.running, .cell.queued").length;
    if ((n > 0) !== (running > 0)) ui.running(n > 0);
    running = n;
  });
  watchRunning.observe(nbRoot, { subtree: true, attributes: true, attributeFilter: ["class"] });

  const host: NotebookHost = {
    el,
    ready: Promise.resolve(),
    drawn: Promise.resolve(),
    shut: () => !alive || frozen,
    async flush() {
      if (!nb || !bound || !attached) return;
      nb.flush(); // (its pending save goes out now, the notebook still attached)
      await nb.saved(); // (and is made, or said why not)
    },
    async filesSaved() { await python?.settled(); },
    async saved() { return (await host.leave()) && !(bound && unsaved); },
    async leave() {
      if (releasing) await releasing;
      const comp = nb;
      if (!alive || !comp || !attached || !stored) return true;
      if (bound) {
        comp.flush();
        try { await comp.saved(); } catch { return false; }
        if (bound) return true;
      }
      // (let go: moved, removed or replaced elsewhere, or a close that couldn't keep it: what the store has decides)
      const snap = comp.snapshot(), rec = await stored().catch(() => null);
      return (!!rec && showsRecord(rec, snap)) || (!!copied && showsRecord(copied, snap));
    },
    release() {
      // (one at a time: a Close, a thread switch and a Try again share the one under way)
      releasing ??= doRelease().finally(() => (releasing = null));
      return releasing;
    },
    async dispose(unkept = false) {
      // (whoever lets it go: what was typed and isn't saved is saved first, or kept in a copy and that said, as closing does,
      //  one a close couldn't keep before included. Only the person's own Close without keeping drops it)
      if (!unkept && alive && attached && (releasing || kept || touched || unsaved)) {
        const r = await host.release().catch((e) => ({ ok: false as const, why: (e as Error)?.message ?? String(e) }));
        if (!("why" in r)) return;
        // (made now: its figures are drawn by the notebook that is about to go)
        const file = host.download(), t = file?.text, text = typeof t === "function" ? t() : null;
        await text?.catch(() => {});
        ui.notice(r.why, file && text ? { ...file, text: () => text } : file ?? undefined);
      }
      end(unkept);
    },
    download: () => (kept && toIpynb ? { name: `${path.split("/").pop()!.replace(/\.ipynb$/i, "")} (copy).ipynb`, type: "application/x-ipynb+json", text: async () => { const w = await whole(kept, { comp: nb }); return { text: toIpynb!(w.doc), but: w.but }; } } : null),
    isRunning: () => running > 0,
    kernel: () => (alive && kernel?.worker ? { running: running > 0 } : null),
    async settle() {
      await host.flush().catch(() => {});
      if (host.kernel()) moving = true;
    },
    stay() { moving = along = false; void check(); },
    along() { moving = along = true; },
    unsaved: () => alive && (touched || unsaved),
    goesAlong() { if (!alive || !attached || !bound || frozen) return false; host.along(); return true; },
    letGoOf: () => alive && attached && !bound && !releasing,
    moved(to) {
      if (!moving || !(along || host.kernel()) || !attached || !bound || frozen) { moving = along = false; return false; }
      path = to;
      host.stay();
      return true;
    },
    stopKernel() { if (alive && kernel?.worker) { kernel.close("\nStopped.\n"); kernel.emit("restart"); chrome?.kernelStatus("ended"); ui.kernel?.(); } },
    hidden(on) {
      // A tab owns the whole pane. Only TimeTravel switches between the live editor and a past version inside it.
      box.hidden = on;
      // (the notebook's popups belong to the document body: a hidden notebook's are closed)
      if (on) { python?.hidden(); for (const p of document.querySelectorAll<HTMLElement>(".sbnb-pop:not(dialog)")) p.hidden = true; }
      else nb?.resize();
    },
    interrupt: () => nb?.interrupt(),
    runCreated(ref, ok) {
      const comp = nb;
      if (!alive || !comp || !attached || !bound || frozen || guard !== "open" || docRef !== ref || !owns(comp)) return false;
      if (!ok(comp.snapshot())) return false;
      comp.runAll();
      return true;
    },
    async edit(e, may, hold, by) {
      // (the agent's authority: the same grant, in force, and the turn the edit came from still the chat's running
      // one; checked once, after the last wait and right before the change, so a loss at any wait reaches it; C1)
      const no = { ok: false as const, code: "busy" as const, why: "the grant or the turn changed while this edit waited: nothing changed" };
      await host.ready;
      const comp = nb;
      // (today's guards: only a pane that may save this document takes an edit, never one closing or let go)
      if (!alive || !comp || !attached || !bound || frozen || guard !== "open" || docRef === null || !stored) return { ok: false, code: "busy", why: "this notebook is closing, or isn't saved here now" };
      if (e.ref !== docRef) return { ok: false, code: "conflict", why: "another notebook is at this path now (read it again)" };
      // (under sync's journal, a pane that follows another tab: the edit is a use of the pane, which asks that tab for the
      // writer lock and waits for it, the takeover's reload included; within TAKE_MS, else refused, nothing changed)
      if (jstore && !(await writable())) {
        return { ok: false, code: "busy", why: "another tab of this browser is changing this notebook and didn't hand it over: nothing changed (try again)" };
      }
      const lost = { ok: false as const, code: "busy" as const, why: "another tab of this browser took this notebook over while the edit waited: nothing changed (try again)" };
      const usable = () => alive && nb === comp && attached && bound && !frozen && guard === "open" && docRef === e.ref && owns(comp);
      const closing = () => (jstore && alive && nb === comp && attached && bound && !frozen && guard === "open" && docRef === e.ref && !owns(comp) ? lost : { ok: false as const, code: "busy" as const, why: "this notebook is closing, or isn't saved here now" });
      // (tests: a wait held at `stage`, loopback pages only, test-agents-artifacts-agent.mjs)
      const pause = async (stage: string) => {
        const f = (globalThis as any).__sbTestEditPause;
        if (typeof f === "function" && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) await f(stage);
      };
      // (the store's record, in the notebook's form, equals what is shown: a save the store refused ("not saved: ...")
      // still resolves saved(), so it is checked here, positively; the correctness review's C2)
      // Reactive notebooks display the cell's position in both the prompt and its result. A different count in the
      // file is fine. Compare the actual output and every other field as before.
      const uncounted = (c: any) => {
        const cell = cellForm({ ...c, n: null });
        if (extras.reactive && Array.isArray(cell.outputs)) {
          cell.outputs = cell.outputs.map((o) => o?.output_type === "execute_result" ? { ...o, execution_count: null } : o);
        }
        return cell;
      };
      const keptAsShown = (rec: any) => !!rec && Array.isArray(rec.cells) && canonical(rec.cells.map(uncounted)) === canonical(comp.snapshot().cells.map(uncounted));
      // (1) what the person typed, saved first, and seen to be kept; then the document as stored, the form the agent
      // read it in: each named cell's hash checked against that (three-way: the cells it doesn't name aren't looked at)
      comp.flush();
      try {
        await comp.saved();
      } catch (err) {
        return { ok: false, code: "busy", why: `not applied: this notebook couldn't be saved first (${(err as Error).message})` };
      }
      await pause("saved");
      if (!usable()) return closing();
      const rec0 = await stored().catch(() => null);
      await pause("stored");
      if (!usable()) return closing();
      if (!keptAsShown(rec0)) return { ok: false, code: "busy", why: "not applied: the person's changes here couldn't be saved first (the store refused them); nothing changed" };
      // (the revision this pane's next save is made from: kept for a rollback, so that save still conflicts with another
      // tab's change instead of writing over it; the correctness review's C3)
      const baseRev = rec0.rev;
      const seen = comp.snapshot();
      const read = await ws.read(path).catch(() => null);
      await pause("read");
      if (!usable()) return closing();
      if (!read || (read.entry as any)?.ref !== docRef) return { ok: false, code: "conflict", why: "another notebook is at this path now (read it again)" };
      const checked = preflight(e, (read.content as any)?.cells ?? [], { hashes: true });
      if (!checked.ok) return { ok: false, code: "conflict", why: checked.why, ...(checked.ids ? { ids: checked.ids } : {}) };
      // (the branches' rule, last of the waits: its lock then held through the change below, so no branch moves
      //  between that check and it; released however this ends)
      let release: (() => void) | null = null, inserted: string[] = [], made: any = null;
      // (the record as the page shows it: each cell with its id, so TimeTravel keeps every cell)
      const asShown = (rec: any) => ({ ...rec, cells: withCellIds(docRef!, rec.cells) });
      // (whose change it is, in the notebook's TimeTravel: under sync's journal every save is a version, so the state
      //  before is there already, and this edit's save is marked; else that state is kept now, as before an agent's whole
      //  write (workspace/api.ts authored), and this edit's save queues its version with whose it is.  An edit
      //  that changes nothing keeps nothing: a line's end counts as the notebook has it, \n, but in a raw cell)
      const { set, insert, remove } = checked.edits, was = new Map<string, any>(seen.cells.map((c: any) => [c.id, c]));
      const asKept = (c: any) => ((c.type ?? was.get(c.id)?.type) === "raw" ? c.code : c.code.replace(/\r\n?/g, "\n"));
      if (!insert.length && !remove.length && set.every((c) => (c.code === undefined || asKept(c) === was.get(c.id)?.code) && (c.type === undefined || c.type === (was.get(c.id)?.type ?? "code")))) by = null;
      const kept = { history: null as AuthoredHistory | null, mark: null as { time: string | null } | null };
      if (by) {
        const not = (why: string) => ({ ok: false as const, code: "busy" as const, why: `${why}: nothing changed` });
        if (jstore) {
          if (!(await jstore.recordingHolds(rec0).catch(() => false))) return not("TimeTravel isn't recording this notebook now (paused, or still catching up), so an agent's change to it can't be kept in its history");
        } else {
          const h = ws.main && NB_HISTORY_HOOK.open ? await NB_HISTORY_HOOK.open(docRef!, ws.main).catch(() => null) : null;
          if (!h) return not("TimeTravel isn't available in this page, so an agent's change to this notebook can't be kept in its history");
          kept.history = h;
          // (asked again after that wait, with the branches' rule: an edit that may not be made any more keeps nothing.
          //  Both are asked once more below: one refused as the state before is being kept leaves that version there)
          if (hold) { try { (await hold())(); } catch (err) { h.close(); return { ok: false, code: "invalid", why: String((err as Error)?.message ?? err) }; } }
          await pause("keep");
          if (!usable()) return h.close(), closing();
          if (!may()) return h.close(), no;
          try { await h.keep(asShown(rec0), { author: by, step: "before" }); } catch (err) { h.close(); return not(`TimeTravel couldn't keep the notebook as it is before this change (${String((err as Error)?.message ?? err).slice(0, 300)})`); }
        }
        await pause("kept");
        if (!usable()) return kept.history?.close(), closing();
      }
      try {
      if (hold) {
        try { release = await hold(); } catch (err) { return { ok: false, code: "invalid", why: String((err as Error)?.message ?? err) }; }
        await pause("hold");
        if (!usable()) { release(); return closing(); }
      }
      try {
        // (2) then, in one synchronous stretch (no await): the authority, nothing shown changed since that save,
        // the edit fits what is shown, and the change is made; what the person does can't come between the check and it
        if (!may()) return no;
        // (and, in the same synchronous stretch as the change, this pane still the writer: a hand-over begun or the lock
        // lost since the last wait refuses it here, nothing changed)
        if (!usable()) return closing();
        const before = comp.snapshot();
        if (canonical(before) !== canonical(seen)) return { ok: false, code: "conflict", why: "the notebook changed while this edit was checked (read it again)" };
        const pre = preflight(e, before.cells, { hashes: false });
        if (!pre.ok) return { ok: false, code: "conflict", why: pre.why, ...(pre.ids ? { ids: pre.ids } : {}) };
        try {
          // (the agent's edit is this pane's too: kept as a copy at a close if it isn't saved by then)
          touched = unsaved = true;
          const apply = (globalThis as any).__sbTestApplyEdits && /^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? (globalThis as any).__sbTestApplyEdits : null;
          // (run: false: an edit runs nothing; applyEdits mutates synchronously, its promise settles at once)
          const r = apply ? apply(comp, pre.edits) : comp.applyEdits(pre.edits, { run: false, agent: comp.store?.inputJournal ? ui.agentName() : undefined });
          if (by && jstore) {
            const made = comp.snapshot(), meta = { author: by, step: "after" };
            if (jstore.history?.fitsCommit && !jstore.history.fitsCommit(made, rec0, meta)) throw new Error("this change with its author is too large for TimeTravel to keep and sync as one version");
            kept.mark = jstore.authorNext(made, meta, { soft: true });
          } else if (by) marked = { cells: canonical(comp.snapshot().cells.map(cellForm)), by: { author: by, step: "after" } };
          // (its save asked for at once, in the same synchronous stretch as the change: a hand-over that begins after it
          // waits for this save (its quiesce awaits the notebook's saves), so the change is saved before this pane lets go)
          comp.flush();
          inserted = (await r)?.ids ?? [];
        } catch (err) {
          // (put back as it was, with the revision it was saved at: loaded, which saves nothing, and the next save is made
          // from that revision, so it conflicts with a change made elsewhere meanwhile rather than writing over it)
          comp.load({ ...before, rev: baseRev });
          return { ok: false, code: "invalid", why: `not applied, nothing changed: ${(err as Error).message}` };
        }
        // (an edit that changed nothing (each set to what it was): answered ok, with nothing to save)
        made = comp.snapshot();
        if (canonical(made) === canonical(before)) return { ok: true, inserted };
        // (a code cell whose source the agent changed keeps its old output, marked as from before the change until it is
        // run or edited here: this pane's notebook isn't reactive, so the component marks nothing itself)
        for (const c of pre.edits.set) {
          const cell = c.code !== undefined ? comp.cells().find((x: any) => x.id === c.id) : null;
          if (cell && cell.type === "code" && cell.out?.childNodes.length > 0) markCell(cell, `Changed by ${ui.agentName()}: the output below is from before the change`, "nb-edit-mark");
        }
      } finally {
        // (let go before the save below, which takes the workspace's lock too)
        release?.();
      }
      // (one save for the whole edit, awaited, and seen kept: the edit is answered ok only once the store has it)
      comp.flush();
      try {
        await comp.saved();
      } catch (err) {
        return { ok: false, code: "busy", why: `applied here but not saved: ${(err as Error).message}` };
      }
      const rec1 = await stored().catch(() => null);
      if (!keptAsShown(rec1) || !(rec1.rev > baseRev)) return { ok: false, code: "busy", why: "applied here but not saved: the store refused it" };
      if (!by) return { ok: true, inserted };
      // (its result, taken into TimeTravel now; where that fails it stays queued with the save, whose change it is with
      //  it, and the notebook's next open takes it in)
      let late = "";
      if (kept.mark) late = kept.mark.time ? "" : "its save had no version of its own";
      else if (canonical(rec1.cells.map(cellForm)) !== canonical(made.cells.map(cellForm))) late = "the notebook changed again at once";
      else {
        try { await kept.history!.keep(asShown(rec1), { author: by, step: "after" }); } catch (err) { late = String((err as Error)?.message ?? err).slice(0, 300) || "refused"; }
      }
      return { ok: true, inserted, ...(late ? { late } : {}) };
      } finally { kept.history?.close(); }
    },
    canRun(ref) {
      if (!alive) return false;
      if (!nb || !attached) return docRef === null && guard === "open" && !frozen ? null : false;
      return bound && !frozen && guard === "open" && docRef === ref && owns(nb);
    },
    // (its cells by the notebook's own path, which may change meanwhile)
    pageRun(ref, _path, gone, may, left = () => false) {
      let comp: Nb = null;
      // (this pane's notebook, the one the run started in, still bound to `ref` and saving here; and the call's chat
      //  and turn still the page's (`may`))
      const here = () => may() && alive && !!comp && nb === comp && attached && bound && !frozen && guard === "open" && docRef === ref && owns(comp);
      let told = false, reading = true, woke!: () => void;
      // (the call ended (stop: Stop, run_stop, its deadline, a grant change, the page going): no cell of it starts after;
      //  and whether one of its cells is in the kernel now, the only run its stop may interrupt)
      let halted = false, inKernel = false;
      // (resolved when the pane lets the notebook go: the read below never waits past it, whatever it waits on)
      const released = new Promise<typeof GONE>((r) => (woke = () => r(GONE)));
      // (let go: the run is told, and ends; while its inputs are still being read, inputs() answers instead, at once
      //  (every wait of the read is raced with this): "fallback" if the person is going to another chat (`left`, which
      //  knows it while the chat's panes are let go, before the chat shown changes), else null, stopped)
      const tell = () => { if (!told) { told = true; pageRuns.delete(tell); woke(); if (!reading) gone(); } };
      const unlessReleased = <T,>(p: Promise<T>) => Promise.race([p, released]);
      pageRuns.add(tell);
      const text = (v: unknown) => (Array.isArray(v) ? v.join("") : typeof v === "string" ? v : "");
      const inputsOf = (d: any) => JSON.stringify((d?.cells ?? []).map((c: any) => [String(c.id), c.type ?? "code", String(c.code ?? "")]));
      const read = async (): Promise<Awaited<ReturnType<PageRun["inputs"]>>> => {
        // (not here, before any cell: the person went to another chat while the call's turn still runs ("left": its
        //  release may have told this run too), or this pane can't run it (its mount refused, read only, another tab
        //  the journal's writer): "fallback", nothing has started, today's run instead; else ended (this pane's
        //  notebook let go with the chat still shown, or the call's turn over): null, stopped)
        const lost = () => (left() ? "fallback" as const : told || !may() ? null : "fallback" as const);
        // (each wait raced with the pane letting go: a save held by another tab's hold on the workspace, or a mount
        //  still loading, never keeps the agent's run waiting once the pane has let the notebook go)
        if ((await unlessReleased(host.ready)) === GONE) return lost();
        comp = nb;
        if (!here()) return lost();
        comp.flush();
        if ((await unlessReleased(comp.saved().catch(() => {}))) === GONE) return lost();
        const r = here() ? await unlessReleased(ws.read(path).catch(() => null)) : null;
        if (r === GONE || !here()) return lost();
        const e = r?.entry as any;
        if (r && e?.kind === "notebook" && e.ref === ref && inputsOf(r.content) !== inputsOf(comp.snapshot())) {
          comp.applyRemote({ ...(r.content as any), rev: r.rev });
          await new Promise((go) => setTimeout(go, 0));
        }
        if (!here()) return lost();
        const s = comp.snapshot();
        // (a language this pane doesn't run: "fallback", whose run refuses it as the agent's error, no cell touched)
        if (cantRun(s.mode)) return "fallback";
        return { mode: typeof s.mode === "string" ? s.mode : "python", cells: s.cells.map((c: any) => ({ id: String(c.id), type: c.type ?? "code", code: String(c.code ?? "") })) };
      };
      return {
        // (the notebook as shown, caught up first: the person's edits saved, and the workspace's copy (an agent's write
        //  just made in it) applied here as any change from elsewhere is, so the run is of what both have)
        inputs: () => read().finally(() => { reading = false; }),
        current: here,
        cell: async (id: string, out: Kept) => {
          const images = { count: 0, bytes: 0 };
          const find = () => (here() ? comp.cells().find((x: any) => x.id === id && (x.type ?? "code") === "code") : null);
          // (the cell already queued or running in another run (its run once by itself when the agent created it, or
          //  the person's Run): a Run of it now would do nothing (notebook.js run), which this answered as "stopped" and
          //  the agent was told "skipped", for a run nobody stopped; so it runs once that one is over. The wait ends
          //  with the pane letting go or the call ending (stop), and then nothing of it runs)
          const busy = (x: any) => x.el.classList.contains("queued") || x.el.classList.contains("running");
          for (let x = find(); x && !told && !halted && busy(x); x = find()) await new Promise((go) => setTimeout(go, 50));
          const c = told || halted ? null : find();
          if (!c || told || halted) return { status: "stopped" as const, images };
          inKernel = true;
          const ran = await comp.runCells([id], { budget: 0 }).finally(() => { inKernel = false; });
          const r = Array.isArray(ran) ? ran[0] : ran;
          if (!here() || !r) return { status: "stopped" as const, images };
          for (const o of comp.snapshot().cells.find((x: any) => x.id === id)?.outputs ?? []) {
            if (o.output_type === "stream") out.add(text(o.text));
            else if (o.output_type === "error") out.add(text(o.traceback?.join?.("\n")) || `${o.ename}: ${o.evalue}\n`);
            else {
              for (const [k, v] of Object.entries(o.data ?? {})) if (k.startsWith("image/") && typeof v === "string") { images.count++; images.bytes += v.length; }
              const t = text(o.data?.["text/plain"]);
              if (t) out.add(t.endsWith("\n") ? t : t + "\n");
            }
          }
          // (a plain notebook's run says ok or stopped; the reactive scheduler's report, whether it ran, failed or was left
          //  stale (interrupted); either, the cell's own state, as the notebook page reads it)
          const has = (k: string) => Array.isArray(r[k]) && r[k].includes(id);
          const stopped = r.stopped || r.interrupted || has("stale") || has("cancelled") || (Array.isArray(r.ran) && !r.ran.includes(id) && !has("failed"));
          const failed = r.ok === false || has("failed") || c.el.classList.contains("error");
          return { status: stopped ? ("stopped" as const) : failed ? ("error" as const) : ("ok" as const), images };
        },
        // (saved only if the workspace's copy has the shown code cells and their outputs: a save can end in a refusal it
        //  only says)
        save: async () => {
          if (!here()) return false;
          comp.flush();
          try { await comp.saved(); } catch { return false; }
          const r = here() ? await ws.read(path).catch(() => null) : null;
          const outs = (d: any) => JSON.stringify((d?.cells ?? []).filter((c: any) => (c.type ?? "code") === "code").map((c: any) => [c.id, String(c.code ?? ""), c.outputs ?? []]));
          const e = r?.entry as any;
          return here() && e?.kind === "notebook" && e.ref === ref && outs(r!.content) === outs(comp.snapshot());
        },
        // (the call ended: a cell still waiting never starts; only this call's own cell in the kernel is interrupted,
        //  never the run it was waiting for)
        stop: () => { halted = true; if (inKernel && comp && nb === comp) comp.interrupt(); },
        close: () => { told = true; pageRuns.delete(tell); },
      };
    },
    reference: () => alive && attached && bound && !frozen ? docRef : null,
    copyText: () => (nb ? nb.cells().map((c: any) => c.ta.value).join("\n\n") : ""),
  };
  // A label on a cell (the agent wrote it, or changed it since its output): text, for assistive technology too, until the
  // person edits the cell or it runs.
  function markCell(c: any, text: string, cls = "nb-agent-mark") {
    c.el.querySelector(`.${cls}`)?.remove();
    const label = document.createElement("div");
    label.className = `nb-agent-mark ${cls}`;
    label.id = `${cls}-${c.id}`;
    label.textContent = text;
    // (under "Written by", when the cell has it: the two read in the order they happened)
    const written = c.el.querySelector(":scope > .nb-agent-mark:not(.nb-edit-mark)");
    if (written) written.after(label);
    else c.el.prepend(label);
    c.ta.setAttribute("aria-describedby", [c.ta.getAttribute("aria-describedby"), label.id].filter(Boolean).join(" "));
    const clear = () => {
      label.remove();
      c.ta.setAttribute("aria-describedby", (c.ta.getAttribute("aria-describedby") ?? "").split(" ").filter((x: string) => x && x !== label.id).join(" "));
      c.ta.removeEventListener("input", clear);
      ranObserver.disconnect();
    };
    c.ta.addEventListener("input", clear);
    const ranObserver = new MutationObserver(() => c.el.classList.contains("running") && clear());
    ranObserver.observe(c.el, { attributes: true, attributeFilter: ["class"] });
    return clear;
  }

  // Under sync's journal (as the notebook page's showWriter and takeOver, web/page/session.ts): read only while another
  // tab writes the notebook (it follows that tab, quietly, showing every change), and the writer once it is granted
  // the lock, reloaded then (the same component, the same store).
  function showWriter(comp: Nb) {
    if (!jstore || !alive || nb !== comp) return;
    handover ??= writerHandover({
      view: nbRoot,
      quiesce: () => comp.saved(),
      hold: () => comp.setReadOnly(true),
      follow: () => showWriter(comp),
      keyOf: (f) => (f.closest(".cell") as any)?.cell?.id ?? null,
      fieldFor: (k) => comp.cells().find((c: any) => c.id === k)?.ta ?? null,
      hasKey: (k) => comp.cells().some((c: any) => c.id === k),
      notApplied: (n) => ui.bar({ kind: "refused", text: `${n} input action${n === 1 ? "" : "s"} made here while it was taking over the notebook from another tab ${n === 1 ? "wasn't" : "weren't"} applied: enter that input again.` }),
      // (a whole write of the notebook asked of this pane while it writes it (an agent's workspace_write, through any page
      // of this browser): made as the notebook page makes it, a change made here, saved and recorded.  None while the
      // pane can't save it (closing, let go, frozen): the write is left to the tab that writes it next)
      shownDoc: () => (alive && nb === comp && attached && bound && !frozen && guard === "open" && comp.store === jstore ? comp.snapshot() : null),
      replaceDoc: (doc) => comp.replace(doc),
      takeBack: (was, wrote) => comp.takeBack(was, wrote),
    });
    handover.bind(jstore);
    const c = controlsOf(jstore);
    comp.setReadOnly(c.readOnly || frozen);
    if (c.bar) ui.bar({ kind: "readonly", text: c.bar });
    if (c.readOnly && jstore.onTakeover) jstore.onTakeover(() => void takeOver(comp));
  }
  async function takeOver(comp: Nb) {
    if (!jstore || !alive || nb !== comp || comp.store !== jstore) return;
    takingOver = true;
    try {
      await comp.attach(jstore);
    } catch (e) {
      // (it couldn't be reopened as the writer here: the lock let go at once, so another tab can take it, and said)
      console.warn("notebook:", e);
      takingOver = false;
      await jstore.release();
      const lost = handover?.failed() ?? 0;
      if (alive) ui.bar({ kind: "refused", text: `This notebook couldn't be opened for changes here: ${(e as Error).message}${lost ? ` (${lost} input action${lost === 1 ? "" : "s"} not applied)` : ""}` });
      return;
    }
    takingOver = false;
    if (!alive || nb !== comp) return;
    showWriter(comp);
    handover?.taken(jstore);
  }
  // (this pane writes the notebook now: the journal's lock held, its reload done; else asked for, as a use of the pane,
  // and waited for, TAKE_MS at most)
  function writable(): Promise<boolean> {
    const now = () => alive && !!jstore?.writer && !!jstore.ready && !takingOver && nb?.store === jstore;
    if (now()) return Promise.resolve(true);
    handover?.use();
    return new Promise((done) => {
      const t0 = Date.now();
      const tick = setInterval(() => {
        if (now()) { clearInterval(tick); done(true); }
        else if (!alive || Date.now() - t0 > TAKE_MS) { clearInterval(tick); done(false); }
      }, 50);
    });
  }

  // (its toolbar and cells are shown together, once they're all there: index.html .nb-opening; a slow one after a moment)
  box.classList.add("nb-opening");
  // (or let go while a step of its mount still waits, for this browser's storage, say)
  host.ready = Promise.race([mount().catch((e) => {
    if (alive) ui.bar({ kind: "refused", text: `Couldn't open this notebook: ${(e as Error).message}` });
  }), ended]);
  // (which cells are stale is known a moment after they're there: until nothing of it changes for a few frames, half a second at most)
  host.drawn = host.ready.then(() => new Promise<void>((done) => {
    const t0 = performance.now();
    let calm = 0;
    const seen = new MutationObserver(() => { calm = 0; });
    const timer = setInterval(() => {
      const t = performance.now() - t0;
      if (alive && t < 500 && (++calm < 4 || t < 60)) return;
      clearInterval(timer); seen.disconnect();
      box.classList.remove("nb-opening");
      done();
    }, 16);
    seen.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "hidden"] });
  }));
  return host;

  /** Gone. `letGo`: what was typed is saved, or in a copy, or let go of by the person; else it's there for the notebook's next view. */
  function end(letGo = false) {
    if (!alive) return;
    unwatch();
    endRuns();
    watchRunning.disconnect();
    const comp = nb;
    if (letGo) typedCells?.end(true); else typedCells?.wait();
    alive = false;
    askLeave(false);
    closed();
    bound = false;
    if (comp) {
      comp.detach();
      comp.destroy();
    }
    // (the journal's writer lock and its place in the lock's queue let go: another tab can write the notebook; the
    // takeover's channel, timers and listeners removed)
    void jstore?.release();
    handover?.dispose();
    handover = null;
    // (destroy leaves the page's one plot tooltip, shared by every notebook here: hidden, not removed)
    for (const t of document.querySelectorAll<HTMLElement>(".sbnb-tip")) t.hidden = true;
    python?.dispose();
    kernel = python = null;
    nb = null;
    chrome?.dispose();
    chrome?.top.remove();
    el.remove();
  }
  // Closing (NotebookHost.release): frozen, then saved, or kept as a copy, or (false) neither, and then it stays.
  async function doRelease(): Promise<{ ok: true } | { ok: false; why: string }> {
    if (!alive) return { ok: true };
    const comp = nb;
    if (!comp || !attached || !keepCopy || !stored) {
      end();
      return { ok: true };
    }
    // (0) frozen first, before anything is awaited: no edit and no Run from here (ART-C2b r4), so the content kept
    // below is the content shown; if it can't be kept, it stays frozen, with Try again / Close without keeping
    freeze(comp);
    endRuns(); // (an agent's run in it ends now: closing runs nothing more)
    // (1) what was edited is saved, while this pane may still save: CLOSE_SAVE_MS at most
    if (bound) {
      comp.flush();
      await Promise.race([comp.saved().catch(() => {}), new Promise((r) => setTimeout(r, CLOSE_SAVE_MS))]);
    }
    // (2) from here nothing is written to the document: a save still waiting is refused at its write transaction
    bound = false;
    // (3) is the content shown what the store has, all of it (ART-C2a r4)? (a save may have been refused with a
    // resolved "not saved", the pane may have let go with an edit pending, a save may still be waiting): if not, it
    // is kept as a copy first, whole (not a second time what Save as a copy… kept already)
    if (copying) await Promise.race([copying, new Promise((r) => setTimeout(r, CLOSE_COPY_MS))]);
    const snap = comp.snapshot();
    const mayKeep = !onlyEdits || unsaved;
    const rec = mayKeep ? await stored().catch(() => undefined) : undefined;
    if (mayKeep && (!rec || !showsRecord(rec, snap)) && !(copied && showsRecord(copied, snap))) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), CLOSE_COPY_MS);
      try {
        const { name, but } = await keepCopy(snap, ctl.signal);
        ui.notice(`${path}: your last changes weren't saved there; they were kept as ${name}${but}.`);
      } catch (e) {
        // (not kept: the notebook stays open, frozen, its content in it, and says so; nothing is dropped)
        const why = ctl.signal.aborted ? "the workspace is busy" : (e as Error).message;
        ui.saved("Not saved");
        kept = snap;
        keptReadable();
        return { ok: false, why: `Your last changes to ${path} couldn't be saved or kept as a copy (${why}).` };
      } finally {
        clearTimeout(timer);
      }
    }
    end(true);
    return { ok: true };
  }
  // (no edits and no Run while it closes: the notebook inert (no focus, no input, no click) and read only, its popups
  // closed, and it says so)
  // (a close that couldn't keep the content: readable again (not inert: a screen reader reads it, it can be selected and
  // copied by hand), still nothing that edits or runs it, BAC-8)
  function keptReadable() {
    guard = "kept";
    nbRoot.inert = false;
  }
  function freeze(comp: Nb) {
    frozen = true;
    guard = "closing";
    nbRoot.inert = true;
    el.classList.add("closing");
    comp.setReadOnly(true);
    for (const p of document.querySelectorAll<HTMLElement>(".sbnb-pop:not(dialog)")) p.hidden = true;
    ui.saved("Closing…");
  }

  async function mount() {
    const fail = (text: string) => ui.bar({ kind: "refused", text });
    const entry = await ws.stat(path).catch(() => undefined);
    if (!alive) return;
    if (!entry || entry.kind !== "notebook" || !entry.ref) return fail(ui.missing?.() ?? "This notebook isn't in this browser's workspace.");
    const db = ws.main;
    if (!db) return fail("This browser has no storage for notebooks.");
    const ref = entry.ref;
    // A copy beside it (a new file, never over another): "name (copy).ipynb", "name (copy 2).ipynb", ...
    // (another notebook, with its own folder: its pictures go into it, never as references to this one's, as Duplicate)
    keepCopy = async (snap, signal) => {
      const { doc, but } = await whole(snap, { signal });
      const stem = path.replace(/\.ipynb$/i, "");
      for (let i = 1; ; i++) {
        const name = `${stem} (copy${i > 1 ? ` ${i}` : ""}).ipynb`;
        try {
          await ws.createCopyOf(entry, name, { content: contentOf(doc), mode: doc.mode, ...(signal ? { signal } : {}) });
          return { name, but };
        } catch (e) {
          if ((e as { code?: string }).code !== "exists" || i >= 50) throw e;
        }
      }
    };
    const fence0 = await fenceOf(db);
    if (!alive) return;
    const journal = fence0?.phase === "journal";

    const mod: any = await import(new URL("sagebrush-notebook.js", SITE).href);
    if (!alive) return;
    toIpynb = mod.toIpynb;
    modRef = mod;
    cantRun = mod.WorkerKernel.cantRun;
    // (sync's journal writes this workspace's notebooks: its module, the notebook page's TimeTravel bundle, and the
    // history's storage, as the page's storeFor takes them)
    const hist: any = journal ? await import(new URL("sagebrush-history.js", SITE).href) : null;
    const hdb: IDBDatabase | null = journal ? await mod.openHistoryDb() : null;
    if (!alive) return;
    if (hist) void docTell.then((t) => Object.assign(hist.DOC_SYNC, t));
    if (journal && !hdb) return fail("This browser saves notebooks through sync, which needs storage that isn't available here.");
    python = mod.pageKernel({
      site: SITE.href, files: { ws, ref }, title: () => path.split("/").pop()!, shown: () => alive && !!el.offsetParent, say: (t: string) => ui.notice(t), comp: () => (attached ? nb : null),
      // (under the cell that wrote them, outside what is saved)
      unsaved: (id: string, lines: string[]) => {
        const at: HTMLElement | undefined = alive ? nb?.cells().find((c: any) => c.id === id)?.el : undefined;
        if (!at) return;
        at.querySelector(":scope > .nb-written")?.remove();
        if (!lines.length) return;
        const box = document.createElement("div");
        box.className = "nb-written";
        box.setAttribute("role", "status");
        box.append(...lines.map((t) => { const d = document.createElement("div"); d.textContent = t; return d; }));
        at.append(box);
      },
      // (said only if it takes a moment)
      saving: (on: boolean) => {
        clearTimeout(filesSoon);
        const now = () => { filesBusy = on; filesShown(); };
        if (!on) { if (filesBusy) now(); } else if (!filesBusy) filesSoon = window.setTimeout(now, 300);
      },
      // (the one in view recomputes what read them, as far as Auto goes; another's cells are marked stale)
      changed: (paths: string[]) => { if (attached && !frozen) void (el.offsetParent ? nb.filesChanged(paths) : kernel.reactive?.filesChanged(paths, true)); },
    });
    const k = (kernel = lazyKernel(mod, python!.kernel, () => frozen || !alive));
    k.on?.("status", (t: string) => { chrome?.kernelStatus(String(t)); ui.kernel?.(); });
    // (images in its Markdown cells kept as workspace files, #1872: shown from the workspace, and a pasted or dropped
    //  one saved in this notebook's own folder, /Attachments/nb-<its ref>, as on the notebook page)
    const images = {
      // (the folder of the document mounted here, by its ref as checked at mount: never looked up by path, so a rename
      //  and another notebook at the same path can't take this one's images)
      save: async (bytes: Uint8Array) => {
        const folder = imageFolder("nb", ref);
        return folder ? saveImage((p, b) => ws.createByPerson(p, { content: b }), folder, bytes) : { refused: "other" as const };
      },
      read: pictureBytes,
      say: (text: string) => ui.saved(text),
      // (the mounted document's own folder, by its ref: the only one its references may name)
      folder: () => imageFolder("nb", ref),
    };
    // (reactive in the next UI, as the notebook page and the prototype's pane are: a person's Run reruns what depends on
    //  what it changed; an agent's edit still runs nothing (applyEdits, run: false))
    const comp = (nb = mod.createNotebook(nbRoot, { kernel: k, cellButton: extras.cellButton, assetBase: SITE.href, ...(extras.reactive ? { reactive: reactiveHere(), analyzer } : { reactive: false }), remotePictures: "click", images, refuseRun, onExplicitRun: () => python?.beforeRun(), cantRun: (m: string) => !!cantRun(m) }));
    // (tests, loopback pages only: Run all, for which the pane has no button, test-agents-artifacts.mjs)
    if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) (globalThis as any).__sbTestPaneRunAll = () => comp.runAllGesture();

    // The store, bound to this document while the pane shows it. The database it writes through refuses every write
    // transaction once the pane lets go (gone, dispose), so a save already on its way (past this wrapper, waiting for
    // the workspace's lock) is refused where it would write, not only before it starts (ART-C2).
    const guardOf = (base: IDBDatabase) => new Proxy(base, {
      get(t, p) {
        if (p === "transaction")
          return (names: string | string[], mode?: IDBTransactionMode, o?: IDBTransactionOptions) => {
            if (mode === "readwrite" && !(bound && alive)) throw new Error("this notebook was let go by the pane");
            // (this store isn't behind the workspace's lock, which refuses the rest)
            if (mode === "readwrite" && ws.others) throw new Error(ws.othersWhy!);
            return t.transaction(names, mode, o);
          };
        const v = Reflect.get(t, p, t);
        return typeof v === "function" ? v.bind(t) : v;
      },
    });
    const guarded = guardOf(db);
    // (under the journal: the page's JournalStore over this page's own stores (one copy of stores.js, its gate and its
    // queues: notebook/journal.js journalClasses), attached itself, its save guarded as the plain store's is below)
    if (journal) {
      jstore = new (hist.journalClasses({ IdbStore: mod.IdbStore, IdbPatchStore: mod.IdbPatchStore }).JournalStore)(guarded, guardOf(hdb!), ref, undefined, hist);
      controlsOf = hist.pageControls;
      // (tests, loopback pages only: this pane's journal store, to put it in a hand-over's state, test-agents-artifacts-agent.mjs J10)
      if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) (globalThis as any).__sbTestPaneJournal = () => jstore;
      // (tests, loopback pages only: a close's first step alone (freeze), so the pane holds the writer lock while it can't
      // save the notebook; test-agents-artifacts-agent.mjs J15, J16)
      if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) (globalThis as any).__sbTestPaneFreeze = () => { if (nb) freeze(nb); };
    }
    const inner = jstore ?? new mod.IdbStore(guarded, ref);
    stored = () => inner.loadRecord();
    // The workspace saves the title when a notebook is renamed. Its notice can come before moved() or after it.
    // Check before applying the record so an edit that comes with a title change still says where it came from.
    const retitled = new WeakSet<object>();
    const plain = {
      load: () => inner.load(),
      save: (doc: unknown, o?: unknown) => {
        // (a test's refusal of a save, as the store answers one: loopback pages only, test-agents-artifacts-agent.mjs)
        const hook = (globalThis as any).__sbTestStoreSave;
        const refused = typeof hook === "function" && /^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? hook(doc) : null;
        if (typeof refused === "string") return Promise.resolve(refused);
        return bound && alive ? save(doc, o) : Promise.resolve("not saved: this notebook was let go by the pane");
      },
      subscribe: (f: (d: unknown) => void) => inner.subscribe((d: any) => {
        const titleChanged = d.name !== comp.meta.name && (moving || d.name === path.split("/").pop()!.replace(/\.ipynb$/i, ""));
        try {
          // The plain wrapper has no loadRecord. Compare with the previous record's counts
          // even here: reactive cells show positions, including [1] on a new, unrun cell.
          if (titleChanged && showsRecord(d, comp.storeSnapshot(true))) retitled.add(d);
        } finally { f(d); }
      }),
    };
    // (the save of an agent's edit, the one of exactly what it made: its version is the agent's, also when that save fails
    //  and is made again; any other lets that go)
    const save = jstore ? jstore.save.bind(jstore) : async (doc: any, o?: object) => {
      const m = marked;
      if (!m || m.cells !== canonical(doc.cells.map(cellForm))) { marked = null; return inner.save(doc, o); }
      const out = await inner.save(doc, { ...o, by: m.by });
      if (marked === m && out && typeof out === "object" && out.saved) marked = null;
      return out;
    };
    if (jstore) jstore.save = plain.save;
    const store = jstore ?? plain;
    const mine = store; // (callbacks check they still belong to this store)
    bound = true;
    await comp.attach(store);
    if (!alive || !bound || comp.store !== mine) {
      bound = false;
      comp.detach(); // (a late attach after dispose or a let-go: let go at once)
      return;
    }
    attached = true;
    docRef = ref;
    chrome?.wire();
    const owned = () => alive && nb === comp && comp.store === mine;
    ui.saved(filesBusy ? "Saving…" : "Saved");
    if (jstore) showWriter(comp);
    // (Saving… from the first touch until its change is saved. "dirty" comes with any touch, a change or not, and
    //  nothing follows one that changed nothing: with no "change" past the component's half second, the pane says
    //  again what it said last (Saved, or why the last save was refused: that save is still to make). It said
    //  "Editing…", for good, #1617. Never over Closing…)
    let idle = 0, last = "Saved";
    const say = (t: string) => owned() && !frozen && ui.saved(t === "Saved" && filesBusy ? "Saving…" : t);
    filesShown = () => { if (!touched && !unsaved) say(last); };
    comp.on("dirty", () => {
      if (owned() && !frozen) touched = true;
      if (!owned() || frozen) return;
      ui.saved("Saving…");
      clearTimeout(idle);
      idle = window.setTimeout(() => { if (!unsaved) touched = false; say(last); }, 900);
    });
    comp.on("change", () => {
      if (touched) unsaved = true;
      clearTimeout(idle);
      say("Saving…");
    });
    // (a save the store refused: shown as it says; if the workspace's fence moved (a reset, sync), the pane lets go)
    comp.on("saved", (t: unknown, info?: { more?: boolean }) => {
      if (!owned()) return;
      const refused = typeof t === "string" && t.startsWith("not saved");
      // (a save of what was there before something typed since: that is still to be saved)
      if (!refused && !info?.more) unsaved = touched = false;
      last = refused ? (t as string) : "Saved";
      say(last);
      // (not while closing: the close says what became of it)
      if (refused && !frozen) void check();
    });
    comp.on("remote", (doc: object) => {
      if (retitled.has(doc)) return;
      touched = false;
      last = "Saved";
      say("Updated from elsewhere");
    });
    // (a save of this notebook made after it was let go met a change made elsewhere: what it had is kept as a copy)
    // (or, `why`, a save refused or failed when sent again: said as that, not as a change made elsewhere)
    comp.onDetachedConflict(async (doc: any, _theirs: unknown, _key: unknown, why?: { refused: boolean; message: string } | null) => {
      const { name, but } = await keepCopy!(doc);
      if (alive) ui.bar({ kind: "conflict", text: why ? `Not saved (the save ${why.refused ? "was refused" : "failed"}: ${why.message}): your last changes here were kept as ${name}${but}.` : `Changed elsewhere (another tab, or Open in Sagebrush): your last changes here were kept as ${name}, not saved over it${but}.` });
    });

    // The file moved, went to Trash, was replaced, or the workspace was reset: stop saving here, keep what's shown.
    // (`to`: where it is now, for the person to go on there; `sure` false: a notebook with the same cells, which may be it)
    const gone = (why: string, to?: string, sure = true) => {
      if (!owned()) return;
      const all = !touched && sure;
      if (touched) unsaved = true; // (till it's saved as a copy)
      askLeave(touched);
      bound = false; // (first: the pending save detach flushes is refused)
      endRuns(); // (an agent's run in it ends now, not when its cell does)
      comp.detach();
      comp.setReadOnly(true);
      void jstore?.release();
      handover?.bind(null);
      ui.saved("Not saved");
      const open = to && ui.open ? [{ label: "Open it", run: () => ui.open!(to) }] : [];
      ui.bar({ kind: "gone", text: `${why} ${open.length && all ? "Open it to go on." : "What's shown here isn't saved anymore."}`, actions: [...open, ...(open.length && all ? [] : [{ label: "Save as a copy…", run: () => void saveCopy() }])] });
    };
    const saveCopy = () => (copying ??= copyNow().finally(() => { copying = null; }));
    const copyNow = async () => {
      const snap = alive && nb === comp ? comp.snapshot?.() : null;
      if (!snap) return;
      try {
        const { name, but } = await keepCopy!(snap);
        copied = snap;
        touched = unsaved = false;
        askLeave(false);
        typedCells?.end(true);
        if (alive) ui.bar({ kind: "readonly", text: `Saved as ${name}${but}.` });
        else ui.notice(`Saved as ${name}${but}.`);
      } catch (e) {
        if (alive) ui.bar({ kind: "refused", text: `Couldn't save a copy: ${(e as Error).message}`, actions: [{ label: "Save as a copy…", run: () => void saveCopy() }] });
      }
    };
    /** The one notebook that came since this was opened with the cells this one's file had when it was put in the Trash, and
     *  whether that's all that is shown here. */
    const like = async (): Promise<{ path: string; all: () => boolean } | null> => {
      const cells = (d: any) => { const l = (d?.cells ?? []).map((c: any) => [c.type ?? "code", c.code ?? ""]); return l.some(([, code]: string[]) => code.trim()) ? JSON.stringify(l) : null; };
      const was = (await ws.list(TRASH, { recursive: true })).find((x: any) => x.kind === "notebook" && x.ref === ref), had = was ? cells(await ws.contents(was)) : null;
      if (had === null) return null;
      const out: string[] = [];
      for (const x of (await ws.list("/", { recursive: true })) as any[]) if (x.kind === "notebook" && !x.trashed && !x.remote && x.created >= opened && cells(await ws.contents(x).catch(() => null)) === had) out.push(x.path);
      return out.length === 1 ? { path: out[0], all: () => cells(comp.snapshot()) === had } : null;
    };
    check = async () => {
      if (!owned() || moving) return;
      const at = path;
      const e = await ws.stat(at).catch(() => undefined);
      const f = await fenceOf(db);
      if (!owned() || moving || at !== path) return;
      // (the sync keeps both of two versions of it: this one is under another name then)
      if (!e || (e.ref !== ref && !(e as any).trashed)) {
        const now = await ws.list("/", { recursive: true }).then((l: any[]) => l.find((x) => x.kind === "notebook" && x.ref === ref && !x.trashed), () => undefined);
        if (!owned() || moving || at !== path) return;
        if (now) {
          // (found here before whoever moved it has said so, or nobody will: its tab goes along, the notebook as it is, what is
          //  being typed in it too. Said, where another has its name: the person didn't choose this one's)
          if (!fenceMoved(f, fence0) && host.goesAlong()) {
            if (ui.along?.(at, now.path)) { if (e) ui.notice(`The notebook you have open is now ${now.path}.`); return; }
            moving = along = false;
          }
          return gone(`This notebook is now ${now.path.split("/").pop()}.`, now.path);
        }
      }
      // (moved on another device: the one that came with it is another file here, and only its cells say it may be this one:
      //  offered, never gone on with)
      if (!e || (e as any).trashed) {
        const why = e ? "This notebook went to Trash." : "This notebook was moved or removed.", other = await like().catch(() => null);
        if (!owned() || moving || at !== path) return;
        if (other) return gone(`${why} ${other.path.split("/").pop()} has ${other.all() ? "the same cells" : "its cells as they were last saved, not what you typed after that"}.`, other.path, false);
      }
      if (!e) return gone("This notebook was moved or removed.");
      if ((e as any).trashed) return gone("This notebook went to Trash.");
      if (e.ref !== ref) return gone("Another notebook replaced this one at the same path.");
      if (fenceMoved(f, fence0)) gone("This workspace changed how it saves notebooks (sync, a reset, or a recovery).");
    };
    // (what changed while the mount read and loaded: checked now)
    await check();

    // (what's typed here and not saved as the page goes, back when the notebook is opened again: page/cells-kept.ts)
    typedCells = keepCells(comp, { ref, name: () => path, file: () => path, shown: owned, back: () => ui.notice(`${path}: what you typed here before, and wasn't saved, is back.`), ask: (b) => nbRoot.before(b) });

    // Written by the agent: a text label on each cell it wrote, while the cell still has that source and hasn't run.
    // (not awaited by the mount: a slow read here never holds the notebook or its closing)
    void agentCellsOf.catch(() => null).then((agentCells) => {
      if (!owned() || !agentCells?.size) return;
      for (const c of comp.cells()) {
        if (agentCells.get(c.id) !== c.ta.value) continue;
        const label = document.createElement("div");
        label.className = "nb-agent-mark";
        label.id = `nb-mark-${c.id}`;
        label.textContent = `Written by ${ui.agentName()}`;
        c.el.prepend(label);
        c.ta.setAttribute("aria-describedby", [c.ta.getAttribute("aria-describedby"), label.id].filter(Boolean).join(" "));
        const clear = () => {
          label.remove();
          agentCells.delete(c.id);
          c.ta.setAttribute("aria-describedby", (c.ta.getAttribute("aria-describedby") ?? "").split(" ").filter((x: string) => x && x !== label.id).join(" "));
          c.ta.removeEventListener("input", clear);
          ranObserver.disconnect();
        };
        c.ta.addEventListener("input", clear);
        const ranObserver = new MutationObserver(() => c.el.classList.contains("running") && clear());
        ranObserver.observe(c.el, { attributes: true, attributeFilter: ["class"] });
      }
    });
  }
}
