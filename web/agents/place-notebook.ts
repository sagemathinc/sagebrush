// A notebook of another place (a Cloud volume, a paired machine: web/workspace/locations.ts) beside the chat, in the
// next UI: the notebook component (/sagebrush-notebook.js) with the notebook page's toolbar (notebook-chrome.ts). A
// notebook of one of the person's hosts runs on that host (page/host-kernel.ts), or in this browser if the person says so
// (⋯) or the host can't; another place's runs in this browser (its own worker). Its file is read and written through
// the place's LocationDoc (web/workspace/location-doc.ts): every save written on the version it started from; a change
// made elsewhere meanwhile (an agent's write, another tab's) shown in place, cells matched by id so the others keep
// their outputs, and put together with what isn't saved here where that is plain (notebook-merge.ts); else the
// pane's bar asks (Keep mine / Reload theirs), never a silent overwrite either way. On Close: saved, or what couldn't
// be written kept as a copy beside it, or (neither) it stays, downloadable. Its outputs are another place's: drawn
// isolated (the component's hostOutputs), never in this page's DOM.
import { addressOf } from "../workspace/address";
import type { FileLocation } from "../workspace/locations";
import { readOnlyWords } from "../workspace/copied";
import { LocationDoc, type Sent } from "../workspace/location-doc";
import { cellMark } from "./page/bookmark-files";
import { emptyNotebook } from "../workspace/files-tree";
import { historyOf, notebookChrome, notebookModule } from "./notebook-chrome";
import { type DownloadFile, wholeNotebook } from "./notebook-whole";
import { mergeNotebookText } from "./notebook-merge";
import { withCellIds } from "../notebook/nbformat.js";
import { analyzer, reactiveHere } from "./nb-analyzer";
import { HostKernelWorker, installProgram, ranMark, runsHere, sameSent, sameText, setRunsHere, stopsThere, stopThere, takeBack, textMark, type HostPlace, type Run, type Taken } from "./page/host-kernel";

const SITE = new URL("../", import.meta.url);
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const NOT_TEXT = "not a text file"; // (LocationDoc's word for it)
let asks = 0;
type Released = { ok: true } | { ok: false; why: string };

export type PlaceNotebook = {
  /** Settles when the notebook is shown, or being closed before that. */
  ready: Promise<void>;
  /** Closed, or being closed: nothing typed in it now would be saved. */
  shut(): boolean;
  doc: LocationDoc;
  /** Closing: saved first (at most a few seconds), what isn't written kept as a copy beside it; else it stays. */
  release(): Promise<Released>;
  /** Closed without saving: its kernel ended, nothing more written. */
  dispose(): Promise<void>;
  /** Its place connected again (or gone: a stand-in that says so): its file read and written through that one. */
  connect(loc: FileLocation): void;
  /** Its file is about to be renamed or moved: what's typed saved first; one with a kernel then waits till it's told
   *  where it went (moved), or that it didn't (stay). */
  settle(): Promise<void>;
  stay(): void;
  /** It's at `path` of its place now: the notebook goes on as it is there, with its kernel; false: it has none. */
  moved(path: string): boolean;
  flush(): Promise<void>;
  /** What the person changed saved now if need be: true only once the file has the notebook as it is shown. */
  leave(): Promise<boolean>;
  /** The notebook as .ipynb text (Copy, Download a copy). */
  text(): string;
  isRunning(): boolean;
  interrupt(): void;
  /** What it runs its cells on now (notebook-artifact.ts NotebookHost). */
  kernel(): { running: boolean; host?: string; id?: string } | null;
  stopKernel(): void;
  /** Some of the person's edits aren't in the file (typed, refused, or asked about): leaving the page asks first. */
  unsaved(): boolean;
  /** …and all that isn't is what cells wrote: nothing is asked. */
  onlyRuns(): boolean;
  /** …of cells that run on its host, still: they go on without this page, and it comes again from there. */
  comesAgain(): boolean;
  /** the version of the file its edits came from; null: not known, or the file as it is now can't be shown */
  baseSha(): string | null;
  keepMine(): Promise<void>;
  reloadTheirs(): Promise<void>;
  download(): DownloadFile | null;
};

// (a save that was still on its way as this tab's page before went may land yet. It's noted by its mark as the page goes,
//  for the next page alone: a file with just that text is no other's change)
const LATE = "sb-nb-late";
const late: string[] = (() => { try { const v = JSON.parse(sessionStorage.getItem(LATE) ?? "[]"); sessionStorage.removeItem(LATE); return Array.isArray(v) ? v : []; } catch { return []; } })();
let leaving: Set<string> | null = null;
function onItsWay(doc: LocationDoc) {
  const x = leaving && doc.unanswered();
  if (x) try { sessionStorage.setItem(LATE, JSON.stringify([...leaving!.add(textMark("", x.text))])); } catch {}
}
if (typeof addEventListener === "function") addEventListener("pageshow", () => { leaving = null; });
/** How long its place is gone before a notebook takes no typing and says so. */
const AWAY_MS = 4000;
/** The notebook at `path` of `loc`, mounted into `box`. `state()`: the LocationDoc's state changed (the page paints its
 *  bar from doc.state()). `address`: its canonical address (File ▸ Copy address). */
export function mountPlaceNotebook(o: {
  box: HTMLElement; loc: FileLocation; path: string; address: string | null;
  /** the host it's a file of, where it can run */
  host?: HostPlace | null;
  workspace?: () => Promise<unknown>; toast: (text: string, ms?: number) => void;
  /** closed, what wasn't in the file kept as the copy `as`: `text` says so */
  copied(as: string, text: string): void;
  state(): void; running?(on: boolean): void; /** its interpreter started, is ready, or has ended */ kernelChanged?(): void;
  /** the person changed it (a cell typed, added, run), or what they changed is saved now: whether some of it isn't in the
   *  file may have changed */
  edited?(changed: boolean): void;
  /** …or did just now, each time, also while the bar asks and nothing is saved */
  touched?(): void;
  /** what the line says of a save under way, and what the person is to know of it beside that */
  stay?(said: string): string;
  /** unsaved text of this notebook kept from before (its place connected again, the file renamed), put back */
  kept?: { text: string; base: string | null; sent?: Sent | null } | null;
}): PlaceNotebook {
  let name = o.path.split("/").pop() || o.path;
  const art = el("div", "nb-artifact"), nbRoot = el("div", "nb-root");
  art.append(nbRoot);
  let loc = o.loc;
  let alive = true, closing = false, comp: any = null, kernel: any = null, mod: any = null, rev = 0, running = 0;
  // (the component from its making; `comp` only once it shows the file (attached): till then it's an empty notebook, which
  //  nothing here may take for the person's text, least of all a close while a kernel is waited for)
  let made: any = null;
  // (the notebook as the file last had it, as far as this page knows (loaded, saved, or read from there), in the
  //  component's own .ipynb: a snapshot that differs from it has edits here not yet saved)
  let shownText = "";
  const MORE = " "; // (no notebook's text: something shown has still to be saved)
  // (…and the file's own text it stands for: closed or saved with nothing edited, the file isn't written at all)
  let fileText = "";
  // (…and the last of those texts that is a notebook: what's shown again when the person's edits are dropped while the
  //  file can't be shown)
  let good = "";
  // (a text of the file read before the component was there to show it)
  let pending: string | null = null;
  // (…and one waited for: the file read first isn't a notebook)
  let again: ((t: string) => void) | null = null;
  // (the file as it is now can't be shown (not a notebook (doc.unshown), or not text): said; nothing typed while the
  //  document couldn't keep it (doc.holds: the file isn't text, or wasn't when its place went))
  let warned = false, locked = false;
  const lock = () => {
    const on = !loc.writable() || !doc.holds();
    if (!comp || closing || on === locked) return;
    comp.setReadOnly?.((locked = on));
    if (away() || doc.state().kind === "clean") chrome.saved(kept());
  };
  // (its place gone for now, or connected: said where "Saved" is, as the notebook takes no typing meanwhile)
  const away = () => !loc.writable() && loc.status() !== "online";
  // (…or shown from the place's saved copy: that, and when it was saved)
  const kept = () => (loc.writable() ? `Saved in ${loc.label}` : away() && !loc.copied?.(o.path) ? `Read only while ${loc.label} is away` : readOnlyWords(loc, o.path));
  // (gone for some seconds, not only a moment: known before anything is typed)
  let gone = 0, offWay = () => {};
  const way = () => { clearTimeout(gone); if (loc.writable()) lock(); else gone = window.setTimeout(lock, AWAY_MS); };
  const follow = () => { offWay(); offWay = loc.onChange(way); };
  // (edited since it was last shown or saved, as far as is known without writing the whole notebook out at each key)
  let dirty = false;
  // (a save the component was told didn't go; written since by the document itself (Try again, Keep mine, its place back):
  //  the component told)
  let owed = false;
  // (each time the file's text was shown, counted, and the notebook as it was then: a save that was merged on its way with
  //  a change there says so)
  let shows = 0, asShown: unknown = null;
  // (what was changed there and here, put together, and the file it was put together with)
  let merged: { text: string; there: string } | null = null;
  const caughtUp = () => {
    if (!alive || closing || !owed || !comp || !mod || doc.state().kind !== "clean" || doc.unsaved()) return;
    owed = false;
    const t = now();
    if (t === doc.text()) { shownText = fileText = good = t; dirty = false; }
    o.edited?.(dirty);
    comp.flush();
  };
  const now = () => mod.toIpynb(made.snapshot());
  const typed = (): string | null => { if (!comp || !mod) return null; const t = now(); return t === shownText ? fileText : t; };
  // (the person's edits dropped by their choice, with nothing of the file's to show instead: the cells as the file last had
  //  them, so what comes next is never merged with what was dropped)
  const drop = () => { comp.adopt({ ...docOf(good), rev: ++rev }); shownText = now(); dirty = owed = false; o.edited?.(false); };
  // (the component's subscriber: a document from elsewhere, merged in by cell id (notebook.js applyRemote))
  let remote: ((d: unknown) => void) | null = null;
  // (Reload theirs asked: the next text read is shown as it is, the person's edits dropped by their choice)
  let reloading = false;
  let keptText: string | null = null;
  // (as it is shown now; its pictures are all in it: a place's notebook keeps none as files of its own)
  const whole = () => wholeNotebook({ doc: comp.snapshot(), folder: null, read: async () => null, comp });
  // (where it runs: its host, unless the person chose this browser)
  const host = o.host ?? null;
  let onHost = !!host && !runsHere(host, o.path), took: Taken | null = null;
  // (the cells its kernel there ran without an error, and what each ran: kept for a page that takes it back)
  let ran = new Map<string, string>();
  // (…and every cell that has run, whatever became of it or its text since: what it showed is out of date, not missing)
  const hadRun = new Set<string>();
  // (…and those whose run ended on this page, however it ended)
  const endedHere = new Set<string>();
  if (host) void stopThere(host);
  const runOn = (there: boolean) => {
    if (!host || there === onHost) return;
    onHost = there;
    setRunsHere(host, o.path, !there);
    kernelSays = "";
    if (!warned) chrome.unwarn();
    // (a kernel that ran where it was ends; the next Run starts one where it runs now)
    if (kernel?.worker) { kernel.close("\nThis notebook runs in another place now; its variables are gone.\n"); kernel.emit("restart"); }
    chrome.status("");
    chrome.moved();
  };
  // (what the person saw as they pressed the Runs that go on or wait: one that starts later, in another kernel, runs that
  //  and nothing written to the file since. Kept from the first press till nothing runs, with each later press's own cells)
  let pressed: Seen | null = null, pressedBook = "";
  // (…and each of those Runs, in the order they were pressed: the cells it was for (none: Run all), what the person saw, and
  //  whether the notebook was then already other than its file (`other`: the bar asks, or it can't be shown); and how many
  //  changes of the file had been taken in (`at`), and the notebook's language)
  type Seen = Map<string, { code?: string; version?: unknown }>;
  type Press = { ids?: string[]; seen: Seen; other: boolean; at: number; mode: string };
  let presses: Press[] = [], taken = 0;
  const otherThanFile = () => ["conflict", "gone"].includes(doc.state().kind) || doc.unshown();
  const pressedNow = (ids: string[] | undefined, seen: Seen = comp.seenNow()): Press => {
    pressedBook = "";
    const first = !pressed || !(comp.reactive?.busy || nbRoot.querySelector(".cell.running, .cell.queued")), p = { ids, seen, other: otherThanFile(), at: taken, mode: comp.mode };
    presses = [...(first ? [] : presses), p];
    if (first || !pressed) pressed = new Map(seen);
    else for (const id of ids ?? seen.keys()) if (seen.has(id)) pressed.set(id, seen.get(id)!);
    return p;
  };
  /** Those Runs asked for anew, their kernel gone: each by itself, in the order they were pressed, as a Run that waited its
   *  turn, so a cell changed in the file since isn't run, nor one edited here since, and that's said. A Stop, or another
   *  kernel, ends it. */
  let replays = 0;
  const replay = async (l: Press[]) => {
    const n = ++replays, on = () => alive && !closing && n === replays;
    // (the runs that ended with it first)
    await new Promise((r) => setTimeout(r));
    while (on() && comp.reactive?.busy) await new Promise((r) => setTimeout(r, 20));
    for (const { ids, seen, mode } of l) {
      if (!on()) return;
      comp.leaveEdited(seen, mode);
      const one = ids?.length === 1 ? comp.cells().find((c: any) => c.id === ids[0] && c.type === "code") : null;
      if (!ids) void comp.runAll({ seen });
      else if (ids.length > 1) void comp.runCells(ids, { seen });
      else if (one) void comp.run(one, { seen });
      // (what a cell needs is looked for before it's in the line: the next one comes after it)
      await comp.reactive?.plan([]);
    }
  };
  /** The runs that wait for a kernel, asked for anew once `end` has ended it. */
  const anew = (end: () => void) => {
    const l = presses, waits = l.length ? [] : comp?.cells().filter((c: any) => c.el.matches(".running, .queued")).map((c: any) => c.id) ?? [];
    end();
    if (l.length || waits.length) void replay(l.length ? l : [{ ids: waits, seen: comp.seenNow(), other: false, at: taken, mode: comp.mode }]);
  };
  /** …in this browser instead. */
  const runHere = () => anew(() => runOn(false));
  /** Whether the notebook's cells aren't those, in that order and with those texts, that the person saw as they pressed Run,
   *  its file having changed; or one is gone. (Only edited here since: what they pressed Run on runs, as it was then.) */
  const otherNow = () => {
    const is = [...(comp.seenNow() as Seen)];
    return presses.some(({ seen, at }) => (at !== taken || [...seen.keys()].some((id) => !is.some(([x]) => x === id))) && (seen.size !== is.length || [...seen].some(([id, c], i) => is[i][0] !== id || is[i][1].version !== c.version)));
  };
  /** …or whether, as the bar asks about it, its file has just those (what differs is what cells wrote, say). */
  const sameThere = async () => {
    try {
      const d = mod.fromFile(name, new TextDecoder().decode((await loc.read(doc.path)).bytes)), is = (d.cells ?? []).filter((c: any) => (c.type ?? "code") === "code");
      return (d.mode ?? "python") === comp.mode && presses.every(({ seen }) => seen.size === is.length && [...seen].every(([id, c], i) => is[i].id === id && is[i].code === c.code));
    } catch { return false; }
  };
  /** Something the person has to say yes to before the cell they ran can run, asked in the middle of the screen while the
   *  cell waits. `go`: what yes does, told how far it is (0 to 1); true once it's done. */
  let ask: HTMLDialogElement | null = null;
  function askFirst(title: string, text: string, yes: string, go: ((far: (part: number) => void, going: () => boolean) => Promise<void>) | null): Promise<boolean> {
    ask?.close();
    const d = (ask = el("dialog", "nb-ask")), h = el("h3", "", title), p = el("p", "", text), bar = document.createElement("progress"), row = el("div", "row");
    h.id = `nb-ask-${++asks}`; d.setAttribute("aria-labelledby", h.id);
    bar.max = 1; bar.style.visibility = "hidden"; bar.setAttribute("aria-label", title);
    const button = (label: string, cls: string, run: () => void) => { const b = Object.assign(el("button", cls, label), { type: "button", onclick: run }); row.append(b); return b; };
    d.append(h, p, ...(go ? [bar] : []), row);
    document.body.append(d);
    return new Promise((settle) => {
      let done = false;
      const over = (v: boolean) => { if (done) return; done = true; settle(v); d.close(); };
      d.addEventListener("close", () => { over(false); d.remove(); if (ask === d) ask = null; }, { once: true });
      button("Cancel", "", () => over(false));
      const here = button("Run in this browser", "", () => { over(false); runHere(); });
      const main = go && button(yes, "primary", () => {
        main!.disabled = here.disabled = true;
        bar.value = 0; bar.style.visibility = "visible"; p.textContent = "Installing…";
        go((part) => { bar.value = part; }, () => !done).then(() => over(true), (e) => {
          if (done) return;
          bar.style.visibility = "hidden"; p.textContent = `It wasn't installed: ${String((e as Error)?.message ?? e).slice(0, 300)}`;
          main!.textContent = "Try again"; main!.disabled = here.disabled = false; main!.focus();
        });
      });
      d.showModal();
      (main ?? here).focus();
    });
  }
  /** what the host's kernel said last that's still on the warning line */
  let kernelSays = "";
  const sayKernel = (text: string, actions: { label: string; run: () => void }[] = []) => { if (warned || !alive) return; kernelSays = text; chrome.warn(text, actions); };
  const chrome = notebookChrome({
    art, nbRoot, path: o.path, savedIn: loc.label,
    where: () => (onHost ? `Runs on ${host!.label}` : "Runs in this browser"), runsIn: () => (onHost ? host!.label : "this browser"),
    whereTitle: () => (onHost ? `Its code runs on ${host!.label}, in its folder there, with that computer's files and as you.` : `Its file is in ${loc.label}; its code runs here, in this browser, with its own files (Python's files), not ${loc.label}'s.`),
    other: host ? () => (onHost
      ? { label: "Run in this browser", title: `Its code runs here from now on, without ${host.label}'s files; its variables there are gone`, run: () => runOn(false) }
      : { label: `Run on ${host.label}`, title: `Its code runs on ${host.label} from now on, with that computer's files; its variables here are gone`, run: () => runOn(true) }) : undefined,
    comp: () => comp, mod: () => mod, kernel: () => kernel, stopKernel: () => me.stopKernel(), whole: async () => { if (!alive || !comp || !shownText) throw new Error("the notebook isn't loaded"); return whole(); }, flush: () => me.flush(),
    address: o.address, history: historyOf(loc.id, o.path), pyFiles: true, workspace: o.workspace, toast: o.toast,
    saveCopy: o.loc.writable() ? async (n, bytes) => {
      const dir = o.path.replace(/\/[^/]*$/, "");
      const m = /^(.*?)(\.[^.]*)?$/.exec(n)!;
      for (let i = 1; i <= 50; i++) {
        const p = `${dir}/${m[1]} (copy${i > 1 ? ` ${i}` : ""})${m[2] ?? ""}`;
        try { await loc.create(p, bytes); return `${p} in ${loc.label}`; } catch (e) { if ((e as { code?: string }).code !== "exists") throw e; }
      }
      throw new Error("no free name for a copy");
    } : undefined,
  });
  o.box.replaceChildren(chrome.top, art, chrome.warning);
  const leave = () => { leaving ??= new Set(); onItsWay(doc); };
  addEventListener("pagehide", leave);
  const watch = new MutationObserver(() => {
    const n = nbRoot.querySelectorAll(".cell.running, .cell.queued").length;
    const was = running;
    running = n;
    if ((n > 0) !== (was > 0)) o.running?.(n > 0);
  });
  watch.observe(nbRoot, { subtree: true, attributes: true, attributeFilter: ["class"] });

  // (the file's first text, or why it can't be read; the doc keeps the place's version for every write after)
  let first: ((t: string) => void) | null = null, waiting = false;
  const firstText = new Promise<string>((ok) => { first = ok; });
  const saving = () => o.stay?.(doc.saving()) ?? doc.saving();
  const said = () => {
    const st = doc.state();
    onItsWay(doc);
    // (not read yet: said, and opened when it can be (Try again, or the place back))
    if (first && (st.kind === "gone" || st.kind === "away")) { waiting = true; chrome.saved(""); chrome.warn(`Couldn't open it: ${st.why}`); o.state(); return; }
    if (st.kind === "conflict") chrome.saved("Not saved");
    else if (st.kind === "saving") chrome.saved(saving());
    else if (st.kind === "failed") chrome.saved(`Not saved: ${st.why}`);
    else if (st.kind === "clean") chrome.saved(kept());
    else if (comp && st.kind === "away" && away()) chrome.saved(kept());
    if (comp && st.kind === "gone" && st.why === NOT_TEXT) { warned = true; chrome.warn(`${name}: ${st.why} now in ${loc.label}.`); }
    else if (warned && st.kind === "clean" && !doc.unshown()) { warned = false; chrome.unwarn(); }
    lock();
    if (owed && st.kind === "clean") queueMicrotask(caughtUp);
    o.state();
  };
  const doc = new LocationDoc(loc, o.path, {
    text: (t) => {
      if (first) { const f = first; first = null; if (waiting) { waiting = false; chrome.unwarn(); } f(t); return; }
      theirs(t);
    },
    state: said,
    moves: () => { if (doc.state().kind === "saving") chrome.saved(saving()); },
    typed,
    // (changed there and here: put together where that is plain, else asked)
    merge: (base, mine, there) => {
      const text = comp && mod ? mergeNotebookText(mod, name, base, mine, there, late.includes(textMark("", there)), endedHere) : null;
      merged = text === null ? null : { text, there };
      return text;
    },
    // (TimeTravel's: which version of the file is whose)
    reading: (since, current) => { const heard = chrome.reading(since, current); return (t, version) => { const d = mod ? notebookOf(t) : undefined; heard(() => (d === undefined ? notebookOf(t) : d), t, version); }; },
    writing: (t, on) => chrome.writing(notebookOf(t), t, on),
  });
  if (o.kept) { void doc.restore(o.kept.text, o.kept.base, o.kept.sent ?? null); const f = first! as (t: string) => void; first = null; f(doc.text()); }

  /** A document from the file's text, its cells marked as another place's (outputs drawn isolated). A cell the file gives
   *  no id (an agent that wrote the notebook whole, or one older than ids) takes the id of the cell shown here with the
   *  same type and text, in order, so it's matched (its outputs kept) rather than made a new one; any other, one by its
   *  place: the same in every tab, and each time it's read. */
  function docOf(text: string): any {
    const d = mod.fromFile(name, text);
    let raw: any[] = [];
    try { const j = JSON.parse(text); raw = j.cells ?? j.worksheets.flatMap((w: any) => w?.cells ?? []); } catch {}
    if (raw.length === d.cells.length && raw.some((c, i) => c?.id !== d.cells[i].id)) {
      const here: any[] = comp?.snapshot().cells ?? [], taken = new Set<unknown>(raw.map((c) => c?.id));
      d.cells.forEach((c: any, i: number) => {
        if (c.id === raw[i]?.id) return;
        c.id = here.find((h) => !taken.has(h.id) && (h.type ?? "code") === (c.type ?? "code") && h.code === c.code)?.id ?? "";
        taken.add(c.id);
      });
      d.cells = withCellIds("", d.cells);
    }
    // (no time: none, also in place of the one shown)
    for (const c of d.cells) if (!c.type) { c.metadata = mod.withMark(c.metadata, "hostOutputs", true); c.ms ??= null; }
    return d;
  }
  const notebookOf = (text: string) => { try { return docOf(text); } catch { return null; } };
  /** The file changed where it is, and nothing of the person's was unsaved in the doc: shown in place (an agent's edit
   *  refreshes live); after Reload theirs, shown as it is. */
  function theirs(text: string) {
    if (!alive) return;
    if (!comp || !mod) { if (again) { const f = again; again = null; f(text); } else pending = text; return; }
    // (the same file, read again: nothing to show)
    if (!reloading && text === fileText && now() === shownText) return;
    let d: any;
    try { d = docOf(text); }
    catch (e) {
      doc.cantShow();
      fileText = text;
      // (Reload theirs: the edits dropped all the same)
      if (reloading) { reloading = false; drop(); }
      warned = true;
      chrome.warn(`${name} was changed in ${loc.label}, and it can't be read as a notebook now (${String((e as Error)?.message ?? e).slice(0, 160)}).`);
      return;
    }
    chrome.unwarn();
    warned = false;
    taken++;
    // (a result that came just now isn't in the file yet, and stays: what's shown is more than the file then)
    // (merged with it: the doc has it, and saves it)
    const both = text === merged?.text ? merged : null, more = !reloading && !both && now() !== shownText;
    merged = null;
    const shown = both ? docOf(both.there) : structuredClone(d);
    if (reloading) { reloading = false; chrome.recordTaken(shown); comp.adopt({ ...d, rev: ++rev }); }
    else remote?.({ ...d, rev: ++rev });
    shownText = now();
    dirty = more && shownText !== text;
    if (dirty) shownText = MORE;
    fileText = good = text;
    shows++; asShown = comp.snapshot();
    // (TimeTravel: the notebook here then is a version of its own, if more was typed in it than the file has)
    chrome.record(asShown, shown);
    chrome.mode();
    chrome.saved("Updated from the file");
    o.edited?.(dirty);
  }

  let closed = () => {};
  const ended = new Promise<void>((r) => { closed = r; });
  const shown = (async () => {
    let text = await firstText;
    mod = await notebookModule();
    if (!alive) return;
    if (pending !== null) { text = pending; pending = null; }
    // (an empty file (0 bytes, or only blanks: just made, or emptied): a new notebook, one empty code cell, written at
    //  once as valid .ipynb, so the file is a notebook from now on, here and for any other program)
    if (!text.trim() && doc.writable()) { text = emptyNotebook(); doc.edit(text); await doc.save(); }
    let d: any;
    // (not a notebook (being written, say): said, and opened once it is)
    for (;;) {
      try { d = docOf(text); break; }
      catch (e) { chrome.saved(""); chrome.warn(`Couldn't open it: ${name} isn't a notebook this page can read (${String((e as Error)?.message ?? e).slice(0, 160)}).`); }
      text = pending ?? (await new Promise<string>((f) => { again = f; }));
      pending = null;
      if (!alive) return;
      chrome.unwarn();
    }
    // (the kernel: this browser's, started on the first Run, not before; Python's files given to each new interpreter,
    //  and what it writes kept with them)
    let asleep = false;
    const k: any = (kernel = new mod.WorkerKernel({
      createWorker: () => {
        // (its file is from another place: whose it is, isn't known here)
        if (!onHost) return mod.sealedWorker({ site: SITE.href, name: "sagebrush-place-notebook", key: `${loc.id}\0${o.path}`, title: () => name, own: () => false, shown: () => alive && !!o.box.offsetParent });
        if (kernelSays) { kernelSays = ""; chrome.unwarn(); }
        const here = { label: "Run in this browser", run: () => runOn(false) };
        const w: HostKernelWorker = new HostKernelWorker({ place: host!, path: o.path, ...(took ? { took } : {}), status: (t) => { if (alive && onHost) chrome.status(t); },
          // (its variables gone with nothing waiting on it: the outputs are stale; with something, restart() says so)
          ended: () => { if (alive && k.worker === w) k.emit("restart"); },
          // (another in its place waits for the next run: nothing is started there, or asked, that nobody wants yet)
          asleep,
          failing: (tell) => { asleep = true; try { tell(); } finally { asleep = false; } },
          leftChanged: () => { if (alive && k.worker === w) o.kernelChanged?.(); },
          say: (t) => sayKernel(t),
          cannot: async (t) => { if (!running || !o.box.offsetParent) { sayKernel(t, [here]); return false; } await askFirst(`This can't run on ${host!.label}`, t, "", null); return true; },
          install: async (t, offer) => (o.box.offsetParent ? askFirst(`Set up notebooks on ${host!.label}?`, t, `Install and run (${Math.round(offer.size / 1e6)} MB)`, (far, going) => installProgram(host!, far, going)) : false),
          again: async () => {
            const no = (why: string) => `Not run: ${why}. Run it again after that.`;
            try { await doc.look(); }
            catch (e) { return (e as { code?: string })?.code === "offline" ? null : no(`${name} can't be read in ${loc.label} now (${String((e as Error)?.message ?? e).slice(0, 160)})`); }
            if (!alive || closing || k.worker !== w) return null;
            if (otherThanFile() && !presses.some((p) => p.other) && !(doc.state().kind === "conflict" && (await sameThere()))) return no(doc.state().kind === "conflict" ? `${name} was changed in ${loc.label} too: choose which one to keep` : `${name} can't be shown as it is in ${loc.label} now`);
            if (!alive || k.worker !== w) return null;
            // (the first Run is sent as it was pressed. Those behind it take their texts as they begin: not one typed since)
            if (!otherNow()) { for (const { seen, mode } of presses) comp.leaveEdited(seen, mode); return false; }
            anew(() => { k.close("\nNot run.\n"); k.emit("restart"); });
            return true;
          },
          answered: (there) => { const l = early; early = null; if (!there && l?.length) { o.toast(`The kernel on ${host!.label} had ended: this runs in a new one.`, 5000); void replay(l); } },
          cellOf: (id) => cellOf.get(id), about: (id) => about.get(id) });
        took = null;
        return w;
      },
      onStart: (w: Worker) => { const f = onHost ? [] : chrome.pyFilesNow(); if (f.length) w.postMessage({ files: f }); },
      onMessage: (m: any) => chrome.pyFileMessage(m),
    }));
    k.hostOutputs = true;
    // (what ended it stays said while the one in its place waits for a run)
    k.on("status", (t: string) => { if (!asleep || /^error: /.test(String(t))) chrome.kernelStatus(String(t)); o.kernelChanged?.(); });
    // (which cell each run is of, for the kernel's own record of what it still runs)
    const cellOf = new Map<number, string>(), about = new Map<number, Pick<Run, "text" | "book">>();
    const book = (mode: string, seen: Map<string, any>) => textMark(mode, JSON.stringify([...seen].map(([id, c]) => [id, c.code])));
    // (the cells whose runs of the page before are taken up again, and the kernel they're on)
    let resumed: { w: HostKernelWorker; cells: Set<string> } | null = null;
    // A different result can arrive while this page is away, even under identical code.
    const resultMark = (c: any) => textMark("", made.resultKey(c));
    const saveRan = () => {
      const w = k.worker, code = new Set(comp?.cells().filter((c: any) => c.type === "code").map((c: any) => c.id));
      if (alive && w instanceof HostKernelWorker) w.setRan(new Map([...hadRun].filter((id) => code.has(id)).map((id) => [id, (!k.reactive?.stale?.has(id) && ran.get(id)) || "-"])));
    };
    // (run here, what its code writes is in this page alone (⋯, Python's files), not beside the notebook: said under the
    //  cell, outside what is saved. A file it has deleted or renamed since isn't there to name)
    const withFiles = (at: HTMLElement | undefined, sink: any) => !at || !sink ? sink : onHost ? {
      ...sink,
      // (run there, it writes there: what a run here said of its files is over)
      start() { at.querySelector(":scope > .nb-written")?.remove(); sink.start?.(); },
    } : {
      ...sink,
      start() { at.querySelector(":scope > .nb-written")?.remove(); sink.start?.(); },
      done(ms: number, info: any) {
        const result = sink.done?.(ms, info), has = new Set(chrome.pyFilesNow().map(([path]) => path));
        const files: string[] = (info?.files?.writes ?? []).filter((path: string) => has.has(path));
        if (!files.length || !alive || onHost || !at.isConnected) return result;
        const line = el("div", "nb-written"), more = files.length > 4 ? files.length - 3 : 0;
        line.setAttribute("role", "status");
        line.textContent = files.slice(0, more ? 3 : 4).map((path) => path.replace(/^\//, "")).join(", ") + (more ? ` and ${more.toLocaleString("en-US")} more` : "") +
          (files.length === 1 ? " is only in this page, not in " : " are only in this page, not in ") + `${loc.label}: ${files.length === 1 ? "it's" : "they're"} gone when the notebook is closed or the page is loaded again. To keep files, download them from ⋯, Python's files.`;
        at.querySelector(":scope > .nb-written")?.remove();
        at.append(line);
        return result;
      },
    };
    const interact = k.interact.bind(k);
    k.interact = (id: string, values: unknown, sink: any, opts: unknown) => interact(id, values, withFiles(comp?.cells().find((c: any) => c.interactRun?.iid === id)?.el, sink), opts);
    const execute = k.execute.bind(k);
    k.execute = (code: string, opts: unknown, sink: any) => {
      if (!alive || closing) return sink?.stopped?.("\nNot run: this notebook was closed.\n");
      // (only names to delete, a removed cell's: no interpreter, none to delete, and none is started for it)
      if (!code && (opts as { cell?: string })?.cell === undefined && (!k.worker || k.worker.dead || k.worker.asleep)) return sink?.done?.(0);
      const { cell, mode } = (opts ?? {}) as { cell?: string; mode?: string };
      // (a run of the page before, or one after it, that its kernel took with it: never run anew in another)
      // An emptied cell still has an id and may have a run to take back. Only a cleanup has no cell.
      if (resumed && cell) {
        const { w, cells } = resumed;
        if ((cells.delete(cell) && !w.goesOn(cell)) || k.worker !== w || w.dead) return sink?.stopped?.(`\n${w.why || "Not run: run it again."}\n`);
      }
      if (!k.worker || k.worker.dead) { try { k.start(); } catch (e) { return sink?.stopped?.(`\nNot run: ${String((e as Error)?.message ?? e)}\n`); } }
      if (k.worker.asleep) { chrome.kernelStatus("loading…"); k.worker.wake(); }
      if (onHost && cell && sink) {
        const c = comp?.cells().find((x: any) => x.id === cell), mark = ranMark(mode ?? "", c?.ranText ?? c?.ta.value ?? code, code), done = sink.done;
        const w = k.worker;
        // (till it ends, it isn't as it ran: a page that takes the kernel back meanwhile runs it again)
        ran.delete(cell); saveRan();
        sink.done = (ms: number, info: any) => {
          endedHere.add(cell);
          hadRun.add(cell);
          const result = done.call(sink, ms, info);
          if (w === k.worker && c && !info?.error && k.ran.has(cell)) ran.set(cell, `${mark} ${resultMark(c)}`);
          return result;
        };
      }
      if (onHost && cell) {
        const c = comp.cells().find((x: any) => x.id === cell);
        cellOf.set(k.nextId, cell);
        about.set(k.nextId, { text: textMark(mode ?? "", c?.ranText ?? c?.ta.value ?? code), book: pressed ? (pressedBook ||= book(mode ?? "", pressed)) : book(mode ?? "", comp.seenNow()) });
        for (const kept of [cellOf, about]) if (kept.size > 500) kept.delete(kept.keys().next().value!);
      }
      return execute(code, opts, withFiles(cell ? comp?.cells().find((c: any) => c.id === cell)?.el : undefined, sink));
    };
    const there = () => (k.worker instanceof HostKernelWorker && !k.worker.dead && !k.worker.asleep ? k.worker : null);
    // (what runs there is the page before's, its cell here not there yet, or none: that alone is stopped)
    stopsThere(k, there, () => !k.pending.size && ((!!resumed && resumed.w === k.worker) || !!there()?.earlier), host?.label ?? "", (t) => o.toast(t, 5000));
    const interrupt = k.interrupt.bind(k);
    k.interrupt = (message?: string) => { if (early) early = []; replays++; interrupt(message); };
    const store = {
      load: async () => ({ ...structuredClone(d), rev }),
      save: async (sd: any) => {
        const { baseRev: _b, rev: _r, ...rest } = sd ?? {};
        const out = mod.toIpynb(rest);
        if (!alive) return "not saved: this notebook was closed";
        if (!comp) return "not saved: its file isn't shown yet";
        // (nothing edited since the file was shown: nothing to write)
        const text = out === shownText ? fileText : out;
        // (written by the doc, on the version it started from; a change there meanwhile is the doc's conflict, asked
        //  on the pane's bar, never written over)
        doc.edit(text);
        if (doc.unshown() && doc.unsaved()) doc.dispute();
        const before = shows;
        await doc.save();
        const st = doc.state();
        owed = st.kind !== "clean";
        if (st.kind === "conflict") return { policy: "ask", conflict: null };
        if (st.kind === "loading") return "not saved: its file isn't read yet";
        if (st.kind === "failed" || st.kind === "away" || st.kind === "gone") return `not saved: ${st.why}`;
        if (shows !== before) { dirty = now() !== shownText; o.edited?.(dirty); return { saved: "saved", rev: ++rev, doc: asShown }; }
        shownText = out;
        fileText = text;
        if (text === out) good = out; // (else nothing was edited: the file's own text, a notebook or not)
        dirty = now() !== out; // (typed while it was written)
        o.edited?.(false);
        return { saved: "saved", rev: ++rev };
      },
      subscribe: (f: (d: unknown) => void) => { remote = f; return () => { if (remote === f) remote = null; }; },
    };
    // (a language the interpreter doesn't run (GNU Octave, GNU R, CPython): a Run is refused before it clears a cell, said
    //  on the pane's warning line, and nothing done here replaces a saved output)
    const cantRun = (m: unknown): string | null => mod.WorkerKernel.cantRun(m);
    let refused = false;
    const refuseRun = () => {
      const why = cantRun(comp?.mode);
      if (why) { chrome.warn(why); refused = true; } else if (refused) { refused = false; if (!warned) chrome.unwarn(); }
      return !!why;
    };
    // (what the person runs before the kernel taken back has answered: it runs in another one if that one is gone.
    //  Null: it has answered)
    let early: Press[] | null = null;
    made = mod.createNotebook(nbRoot, { kernel: k, cellButton: cellMark, assetBase: SITE.href, staleOnLoad: true, reactive: reactiveHere(), analyzer, remotePictures: "click", timesOfCode: true, holdRemote: () => onHost, refuseRun, onExplicitRun: (ids?: string[], seen?: Map<string, unknown>) => { const p = pressedNow(ids, seen as Seen | undefined); early?.push(p); }, cantRun: (m: string) => !!cantRun(m), ...((locked = !doc.writable()) ? { readOnly: true } : {}) });
    if (!alive) { made.destroy?.(); return; }
    // (a kernel this browser had for it, from before a reload or a closed tab, is taken back now, with its variables; none
    //  is started by opening a notebook. What it ran already isn't run again for a cell that uses it, if it would run the
    //  same now)
    const back0 = onHost ? await takeBack(host!, o.path) : null;
    if (!alive) { back0?.release(); return; }
    k.hadRun = hadRun;
    if (back0) {
      for (const id of [...Object.keys(back0.ran ?? {}), ...(back0.runs ?? []).map((r) => r.cell)]) hadRun.add(id);
      ran = new Map(Object.entries(back0.ran ?? {}).filter(([id, m]) => (d.cells ?? []).some((c: any) => c.id === id && (c.type ?? "code") === "code" && sameText(m, d.mode ?? "python", String(c.code ?? "")) && m.split(" ")[2] === resultMark(c))));
      k.ran = new Set(ran.keys());
      k.ranAs = (id: string, mode: string, sent: string) => sameSent(ran.get(id), mode, sent) || (ran.delete(id), false);
    }
    k.on("restart", () => { presses = []; replays++; ran = new Map(); delete k.ranAs; });
    try { await made.attach(store); } catch (e) { back0?.release(); throw e; }
    if (!alive) { back0?.release(); return; }
    comp = made;
    shownText = now();
    fileText = good = text;
    chrome.wire();
    chrome.saved(kept());
    // (what the document said while there was no notebook to say it of; one that's being closed takes no typing)
    said();
    follow(); way();
    if (closing) comp.setReadOnly?.(true);
    // ("Saving…" from the first keystroke, and only where what's to be saved is another text: drawing its cells and
    //  formulas as it opens touches the notebook too, and is nobody's change. One undone in time: back to what it said)
    let back = 0, changedSince = false;
    comp.on("dirty", () => {
      if (closing) return;
      o.touched?.();
      queueMicrotask(() => {
        if (!alive || closing || !comp) return;
        if (!dirty && now() !== shownText) { dirty = true; o.edited?.(true); }
        if (dirty && ["clean", "saving", "failed"].includes(doc.state().kind) && !away()) chrome.saved(saving());
      });
      changedSince = false;
      clearTimeout(back);
      back = window.setTimeout(() => {
        if (!alive || closing || changedSince || now() !== shownText) return;
        dirty = false;
        o.edited?.(false);
        if (doc.state().kind === "clean") chrome.saved(`Saved in ${loc.label}`);
      }, 1500);
    });
    comp.on("change", (dd: any) => { changedSince = true; if (now() !== shownText) { dirty = true; o.edited?.(true); } chrome.record(dd); });
    chrome.startHistory(!!o.kept);
    comp.on("saved", (t: unknown) => { if (!away() && typeof t === "string" && t.startsWith("not saved")) chrome.saved(`Not saved: ${t.replace(/^not saved:?\s*/, "")}`); });
    // Another page's result is stale here even if the source later
    // matches our last run. Forget that run before a reload can reclaim it.
    if (host) comp.on("remote", (_doc: unknown, replaced: string[]) => {
      if (!onHost) return;
      let changed = false;
      for (const id of replaced) {
        k.ran?.delete(id);
        if (ran.delete(id)) changed = true;
      }
      if (changed) saveRan();
    });
    if (host) comp.on("running", (on: boolean) => {
      if (!on) setTimeout(saveRan);
    });
    // (cells of it that still run there, or wait to: running here again, what they wrote meanwhile shown. Nothing else runs
    //  for them; what depends on them does after them, unless the notebook changed since Run was pressed)
    const goOn = (runs: Run[], w: HostKernelWorker) => {
      const cells = new Map<string, any>(comp.cells().map((c: any) => [c.id, c])), mine = runs.filter((r) => cells.has(r.cell)), now = book(comp.mode, comp.seenNow());
      const going = { w, cells: new Set(mine.map((r) => r.cell)) };
      w.only(going.cells);
      if (!mine.length) return;
      resumed = going;
      // (one whose text isn't what runs there: what it shows is the other text's, so it's stale once it ends)
      const changed = () => mine.filter((r) => r.text !== textMark(comp.mode, cells.get(r.cell).ta.value)).map((r) => r.cell);
      void comp.runCells(mine.map((r) => r.cell), { goesOn: { readers: !changed().length && mine.every((r) => r.book === now) } }).then(() => {
        const other = changed();
        for (const id of other) { ran.delete(id); k.ran?.delete(id); k.reactive?.staleFromElsewhere(id); }
        if (other.length) saveRan();
      }).finally(() => { if (resumed === going) resumed = null; w.only(new Set()); });
    };
    if (back0 && onHost) { took = back0; try { k.start(); } catch {} took = null; if (k.worker instanceof HostKernelWorker) goOn(back0.runs ?? [], k.worker); early = []; } else back0?.release();
    // (the file changed while all this loaded)
    if (pending !== null) { const t = pending; pending = null; theirs(t); }
  })();
  // (closed while its file is still being read, or isn't a notebook yet: whoever waits for it hears so)
  const ready = Promise.race([shown, ended]);
  ready.catch((e) => { if (alive) { chrome.saved(""); chrome.warn(`Couldn't open it: ${String((e as Error)?.message ?? e)}`); } });

  const dispose = async () => {
    if (!alive) return;
    alive = false;
    closed();
    ask?.close();
    watch.disconnect();
    removeEventListener("pagehide", leave);
    chrome.dispose();
    doc.dispose();
    offWay(); clearTimeout(gone);
    try { made?.detach?.(); } catch {}
    // (closed whole: a Stop on its way to a cell would else start another interpreter, for nobody)
    try { kernel?.close("\nThis notebook was closed.\n"); } catch {}
    try { made?.destroy?.(); } catch {}
    for (const t of document.querySelectorAll<HTMLElement>(".sbnb-tip")) t.hidden = true;
  };
  // (runs its host goes on with from before this page, whose cell isn't here)
  const left = () => (kernel?.worker instanceof HostKernelWorker ? kernel.worker.unshown : 0);
  /** Whether the notebook is as in its file but for what cells wrote: those cells, or null for any. */
  const sameBut = (on: Set<string> | null) => {
    const but = (t: string) => {
      const d = JSON.parse(t);
      if (!on) { const { seed: _s, ...sb } = d.metadata?.sagebrush ?? {}; d.metadata = { ...d.metadata, sagebrush: sb }; }
      for (const c of d.cells ?? []) if (!on || on.has(c.id)) { delete c.outputs; delete c.execution_count; const { ms: _m, hostOutputs: _h, failed: _f, ...sb } = c.metadata?.sagebrush ?? {}; c.metadata = { ...c.metadata, sagebrush: sb }; }
      return JSON.stringify(d);
    };
    try { return but(now()) === but(shownText); } catch { return false; }
  };
  const me: PlaceNotebook = {
    ready,
    shut: () => !alive || closing,
    doc,
    async release() {
      if (!alive) return { ok: true };
      closing = true;
      closed();
      if (comp) {
        comp.flush();
        await Promise.race([Promise.resolve(comp.saved()).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
        comp.setReadOnly?.(true);
      }
      // (the newest text written, or kept as a copy beside it; if neither, it stays, downloadable)
      const mine = typed();
      if (mine !== null) doc.edit(mine);
      if (doc.unshown() && doc.unsaved()) doc.dispute();
      const kept = await doc.close();
      if (kept) {
        keptText = kept.text;
        closing = false;
        locked = true;
        lock();
        return { ok: false, why: `Your last changes to ${o.path} couldn't be saved or kept as a copy (${kept.why}).` };
      }
      if (doc.keptSay) o.copied(doc.keptSay.as, doc.keptSay.text);
      await dispose();
      return { ok: true };
    },
    dispose,
    connect(l) {
      loc = l;
      follow();
      void doc.connect(l).then(() => { if (alive) lock(); });
    },
    // (one with a kernel stays as it is, its cells running on: what they write is saved once it's known where)
    async settle() {
      await me.flush().catch(() => {});
      if (me.kernel()) await doc.hold();
    },
    stay: () => doc.stay(),
    moved(path) {
      if (closing || !comp || !me.kernel()) return false;
      o.path = path;
      name = path.split("/").pop() || path;
      o.address = addressOf(loc, path);
      if (kernel.worker instanceof HostKernelWorker) kernel.worker.moved(path);
      chrome.renamed(path, o.address ?? null, historyOf(loc.id, path));
      void doc.moved(path);
      return true;
    },
    async leave() {
      if (!alive) return true;
      // (its cells still being put in place: they are the file's; none yet: nothing typed, unless put back from before)
      if (comp && !shownText) await ready.catch(() => {});
      if (alive && comp && shownText) { comp.flush(); await comp.saved(); }
      return !alive || (!me.unsaved() && (!comp || !shownText || now() === shownText));
    },
    async flush() { if (alive && comp) { comp.flush(); await comp.saved(); } },
    text: () => (comp && mod ? now() : doc.text()),
    isRunning: () => running > 0 || !!left(),
    kernel: () => (alive && kernel?.worker && !kernel.worker.dead && !kernel.worker.asleep ? { running: me.isRunning(), ...(onHost ? { host: host!.label, id: kernel.worker.id as string } : {}) } : null),
    stopKernel() { if (alive && kernel?.worker) { kernel.close("\nStopped.\n"); kernel.emit("restart"); chrome.kernelStatus("ended"); o.kernelChanged?.(); } },
    interrupt: () => { if (running || !left()) comp?.interrupt(); else kernel.interrupt(); },
    baseSha: () => doc.baseSha(),
    // (while it closes too: until the close has written or copied it, the edit is only here)
    unsaved: () => alive && (doc.unsaved() || doc.state().kind === "conflict" || doc.state().kind === "failed" || dirty),
    onlyRuns: () => {
      if (!alive || closing || !comp || !shownText || !["clean", "saving"].includes(doc.state().kind)) return false;
      // (a cell that runs goes on only on its host; what one wrote is sent as the page goes, and it can be run again)
      if (comp.cells().some((c: any) => c.el.matches(".running, .queued")) && !(onHost && kernel?.worker instanceof HostKernelWorker && !kernel.worker.dead)) return false;
      return sameBut(null);
    },
    comesAgain: () => {
      if (!alive || closing || !onHost || !comp || !shownText || !(kernel?.worker instanceof HostKernelWorker) || kernel.worker.dead || !["clean", "saving"].includes(doc.state().kind)) return false;
      const on = new Set<string>(comp.cells().filter((c: any) => c.el.matches(".running, .queued")).map((c: any) => c.id));
      return on.size > 0 && sameBut(on);
    },
    // (Keep mine: the person's notebook written over the version there now; then saved as usual)
    keepMine: async () => {
      owed = true;
      await doc.keepMine();
      caughtUp();
    },
    // (Reload theirs: the file as it is now, the person's unsaved edits dropped by their choice)
    reloadTheirs: async () => {
      reloading = true;
      await doc.reloadTheirs();
      if (doc.state().kind !== "clean") reloading = false;
      if (doc.state().kind === "gone" && comp && mod) drop();
    },
    download: () => (keptText === null ? null : { name: name.replace(/\.ipynb$/i, "") + " (copy).ipynb", type: "application/x-ipynb+json", text: async () => {
      if (!comp || !shownText) return { text: keptText!, but: "" };
      const w = await whole();
      return { text: mod.toIpynb(w.doc), but: w.but };
    } }),
  };
  return me;
}
