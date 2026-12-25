// A notebook of another place (a Cloud volume, a paired machine: web/workspace/locations.ts) beside the chat, in the
// next UI: the notebook component (/sagebrush-notebook.js) with the notebook page's toolbar (notebook-chrome.ts), run in
// this browser (its own worker, as the Agents prototype's notebook in My files is), its file read and written through
// the place's LocationDoc (web/workspace/location-doc.ts): every save written on the version it started from; a change
// made elsewhere meanwhile (an agent's write, another tab's) shown in place when nothing typed here is unsaved, cells
// matched by id so the others keep their outputs; else the pane's bar asks (Keep mine / Reload theirs), never a silent
// overwrite either way. On Close: saved, or what couldn't be written kept as a copy beside it, or (neither) it stays,
// downloadable. Its outputs are another place's: drawn isolated (the component's hostOutputs), never in this page's DOM.
import type { FileLocation } from "../workspace/locations";
import { LocationDoc, type Sent } from "../workspace/location-doc";
import { emptyNotebook } from "../workspace/files-tree";
import { notebookChrome, notebookModule } from "./notebook-chrome";
import { type DownloadFile, wholeNotebook } from "./notebook-whole";
import { analyzer, reactiveHere } from "./nb-analyzer";

const SITE = new URL("../", import.meta.url);
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const NOT_TEXT = "not a text file"; // (LocationDoc's word for it)
type Released = { ok: true } | { ok: false; why: string };

export type PlaceNotebook = {
  ready: Promise<void>;
  doc: LocationDoc;
  /** Closing: saved first (at most a few seconds), what isn't written kept as a copy beside it; else it stays. */
  release(): Promise<Released>;
  /** Closed without saving: its kernel ended, nothing more written. */
  dispose(): Promise<void>;
  /** Its place connected again (or gone: a stand-in that says so): its file read and written through that one. */
  connect(loc: FileLocation): void;
  flush(): Promise<void>;
  /** What the person changed saved now if need be: true only once the file has the notebook as it is shown. */
  leave(): Promise<boolean>;
  /** The notebook as .ipynb text (Copy, Download a copy). */
  text(): string;
  isRunning(): boolean;
  interrupt(): void;
  /** Its interpreter now (notebook-artifact.ts NotebookHost). */
  kernel(): { running: boolean } | null;
  stopKernel(): void;
  /** Some of the person's edits aren't in the file (typed, refused, or asked about): leaving the page asks first. */
  unsaved(): boolean;
  /** the version of the file its edits came from; null: not known, or the file as it is now can't be shown */
  baseSha(): string | null;
  keepMine(): Promise<void>;
  reloadTheirs(): Promise<void>;
  download(): DownloadFile | null;
};

/** The notebook at `path` of `loc`, mounted into `box`. `state()`: the LocationDoc's state changed (the page paints its
 *  bar from doc.state()). `address`: its canonical address (File ▸ Copy address). */
export function mountPlaceNotebook(o: {
  box: HTMLElement; loc: FileLocation; path: string; address: string | null;
  workspace?: () => Promise<unknown>; toast: (text: string, ms?: number) => void;
  /** closed, what wasn't in the file kept as the copy `as`: `text` says so */
  copied(as: string, text: string): void;
  state(): void; running?(on: boolean): void; /** its interpreter started, is ready, or has ended */ kernelChanged?(): void;
  /** the person changed it (a cell typed, added, run), or what they changed is saved now: whether some of it isn't in the
   *  file may have changed */
  edited?(changed: boolean): void;
  /** …or did just now, each time, also while the bar asks and nothing is saved */
  touched?(): void;
  /** unsaved text of this notebook kept from before (its place connected again, the file renamed), put back */
  kept?: { text: string; base: string | null; sent?: Sent | null } | null;
}): PlaceNotebook {
  const name = o.path.split("/").pop() || o.path;
  const art = el("div", "nb-artifact"), nbRoot = el("div", "nb-root");
  art.append(nbRoot);
  let loc = o.loc;
  let alive = true, closing = false, comp: any = null, kernel: any = null, mod: any = null, rev = 0, running = 0;
  // (the notebook as the file last had it, as far as this page knows (loaded, saved, or read from there), in the
  //  component's own .ipynb: a snapshot that differs from it has edits here not yet saved)
  let shownText = "";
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
    if (comp && !closing && on !== locked) comp.setReadOnly?.((locked = on));
  };
  // (edited since it was last shown or saved, as far as is known without writing the whole notebook out at each key)
  let dirty = false;
  // (a save the component was told didn't go; written since by the document itself (Try again, Keep mine, its place back):
  //  the component told)
  let owed = false;
  const caughtUp = () => {
    if (!alive || closing || !owed || !comp || !mod || doc.state().kind !== "clean" || doc.unsaved()) return;
    owed = false;
    const t = now();
    if (t === doc.text()) { shownText = fileText = good = t; dirty = false; }
    o.edited?.(dirty);
    comp.flush();
  };
  const now = () => mod.toIpynb(comp.snapshot());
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
  const chrome = notebookChrome({
    art, nbRoot, path: o.path, where: "Runs in this browser", savedIn: loc.label,
    whereTitle: `Its file is in ${loc.label}; its code runs here, in this browser, with its own files (Python's files), not ${loc.label}'s.`,
    comp: () => comp, mod: () => mod, kernel: () => kernel, whole: async () => { if (!alive || !comp || !shownText) throw new Error("the notebook isn't loaded"); return whole(); }, flush: () => me.flush(),
    address: o.address, history: `place:${loc.id}:${o.path}`, pyFiles: true, workspace: o.workspace, toast: o.toast,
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
  const doc = new LocationDoc(loc, o.path, {
    text: (t) => {
      if (first) { const f = first; first = null; if (waiting) { waiting = false; chrome.unwarn(); } f(t); return; }
      theirs(t);
    },
    state: () => {
      const st = doc.state();
      // (not read yet: said, and opened when it can be (Try again, or the place back))
      if (first && (st.kind === "gone" || st.kind === "away")) { waiting = true; chrome.saved(""); chrome.warn(`Couldn't open it: ${st.why}`); o.state(); return; }
      if (st.kind === "conflict") chrome.saved("Not saved");
      else if (st.kind === "saving") chrome.saved("Saving…");
      else if (st.kind === "failed") chrome.saved(`Not saved: ${st.why}`);
      else if (st.kind === "clean") chrome.saved(loc.writable() ? `Saved in ${loc.label}` : "Read only");
      if (comp && st.kind === "gone" && st.why === NOT_TEXT) { warned = true; chrome.warn(`${name}: ${st.why} now in ${loc.label}.`); }
      else if (warned && st.kind === "clean" && !doc.unshown()) { warned = false; chrome.unwarn(); }
      lock();
      if (owed && st.kind === "clean") queueMicrotask(caughtUp);
      o.state();
    },
    typed,
  });
  if (o.kept) { void doc.restore(o.kept.text, o.kept.base, o.kept.sent ?? null); const f = first! as (t: string) => void; first = null; f(doc.text()); }

  /** A document from the file's text, its cells marked as another place's (outputs drawn isolated). A cell the file gives
   *  no id (an agent that wrote the notebook whole) takes the id of the cell shown here with the same type and text, in
   *  order, so it's matched (its outputs kept) rather than made a new one. */
  function docOf(text: string): any {
    const d = mod.fromFile(name, text);
    let raw: any[] = [];
    try { const j = JSON.parse(text); raw = Array.isArray(j?.cells) ? j.cells : []; } catch {}
    const valid = (id: unknown) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
    if (comp && raw.length === d.cells.length && raw.some((c) => !valid(c?.id))) {
      const here: any[] = comp.snapshot().cells ?? [];
      const taken = new Set<string>(d.cells.filter((_c: any, i: number) => valid(raw[i]?.id)).map((c: any) => c.id));
      d.cells.forEach((c: any, i: number) => {
        if (valid(raw[i]?.id)) return;
        const m = here.find((h) => !taken.has(h.id) && (h.type ?? "code") === (c.type ?? "code") && h.code === c.code);
        if (m) { c.id = m.id; taken.add(m.id); }
      });
    }
    for (const c of d.cells) if (!c.type) c.metadata = mod.withMark(c.metadata, "hostOutputs", true);
    return d;
  }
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
    if (reloading) { reloading = false; comp.adopt({ ...d, rev: ++rev }); }
    else remote?.({ ...d, rev: ++rev });
    shownText = now();
    fileText = good = text;
    dirty = false;
    chrome.mode();
    chrome.saved("Updated from the file");
    o.edited?.(false);
  }

  const ready = (async () => {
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
    const k = (kernel = new mod.WorkerKernel({
      createWorker: () => new Worker(new URL("sagebrush-worker.js", SITE), { type: "module", name: "sagebrush-place-notebook" }),
      onStart: (w: Worker) => { const f = chrome.pyFilesNow(); if (f.length) w.postMessage({ files: f }); },
      onMessage: (m: any) => chrome.pyFileMessage(m),
    }));
    k.hostOutputs = true;
    k.on("status", (t: string) => { chrome.kernelStatus(String(t)); o.kernelChanged?.(); });
    const execute = k.execute.bind(k);
    k.execute = (code: string, opts: unknown, sink: any) => {
      if (!alive || closing) return sink?.stopped?.("\nNot run: this notebook was closed.\n");
      if (!k.worker) { try { k.start(); } catch (e) { return sink?.stopped?.(`\nNot run: ${String((e as Error)?.message ?? e)}\n`); } }
      return execute(code, opts, sink);
    };
    const store = {
      load: async () => ({ ...structuredClone(d), rev }),
      save: async (sd: any) => {
        const { baseRev: _b, rev: _r, ...rest } = sd ?? {};
        const out = mod.toIpynb(rest);
        if (!alive) return "not saved: this notebook was closed";
        // (nothing edited since the file was shown: nothing to write)
        const text = out === shownText ? fileText : out;
        // (written by the doc, on the version it started from; a change there meanwhile is the doc's conflict, asked
        //  on the pane's bar, never written over)
        doc.edit(text);
        if (doc.unshown() && doc.unsaved()) doc.dispute();
        await doc.save();
        const st = doc.state();
        owed = st.kind !== "clean";
        if (st.kind === "conflict") return { policy: "ask", conflict: null };
        if (st.kind === "loading") return "not saved: its file isn't read yet";
        if (st.kind === "failed" || st.kind === "away" || st.kind === "gone") return `not saved: ${st.why}`;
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
    comp = mod.createNotebook(nbRoot, { kernel: k, assetBase: SITE.href, reactive: reactiveHere(), analyzer, remotePictures: "click", refuseRun, cantRun: (m: string) => !!cantRun(m), ...((locked = !doc.writable()) ? { readOnly: true } : {}) });
    if (!alive) { comp.destroy?.(); return; }
    await comp.attach(store);
    if (!alive) return;
    shownText = now();
    fileText = good = text;
    chrome.wire();
    chrome.saved(loc.writable() ? `Saved in ${loc.label}` : "Read only");
    // ("Saving…" from the first keystroke; a flush that finds nothing changed saves nothing and says nothing: then it's
    //  back to what it said)
    let back = 0, changedSince = false;
    comp.on("dirty", () => { if (closing) return; o.touched?.(); queueMicrotask(() => { if (alive && comp && !dirty && now() !== shownText) { dirty = true; o.edited?.(true); } }); chrome.saved("Saving…"); changedSince = false; clearTimeout(back); back = window.setTimeout(() => { if (!alive || closing || changedSince || now() !== shownText) return; dirty = false; o.edited?.(false); if (doc.state().kind === "clean") chrome.saved(`Saved in ${loc.label}`); }, 1500); });
    comp.on("change", (dd: any, base: any) => { changedSince = true; if (now() !== shownText) { dirty = true; o.edited?.(true); } chrome.record(dd, base); });
    chrome.startHistory();
    comp.on("saved", (t: unknown) => { if (typeof t === "string" && t.startsWith("not saved")) chrome.saved(`Not saved: ${t.replace(/^not saved:?\s*/, "")}`); });
    // (the file changed while all this loaded)
    if (pending !== null) { const t = pending; pending = null; theirs(t); }
  })();
  ready.catch((e) => { if (alive) { chrome.saved(""); chrome.warn(`Couldn't open it: ${String((e as Error)?.message ?? e)}`); } });

  const dispose = async () => {
    if (!alive) return;
    alive = false;
    watch.disconnect();
    chrome.dispose();
    doc.dispose();
    try { comp?.detach?.(); } catch {}
    // (closed whole: a Stop on its way to a cell would else start another interpreter, for nobody)
    try { kernel?.close("\nThis notebook was closed.\n"); } catch {}
    try { comp?.destroy?.(); } catch {}
    for (const t of document.querySelectorAll<HTMLElement>(".sbnb-tip")) t.hidden = true;
  };
  const me: PlaceNotebook = {
    ready,
    doc,
    async release() {
      if (!alive) return { ok: true };
      closing = true;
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
      void doc.connect(l).then(() => { if (alive) lock(); });
    },
    async leave() {
      if (!alive) return true;
      // (its cells still being put in place: they are the file's; none yet: nothing typed, unless put back from before)
      if (comp && !shownText) await ready.catch(() => {});
      if (alive && comp && shownText) { comp.flush(); await comp.saved(); }
      return !alive || (!me.unsaved() && (!comp || !shownText || now() === shownText));
    },
    async flush() { if (alive && comp) { comp.flush(); await comp.saved(); } },
    text: () => (comp && mod ? mod.toIpynb(comp.snapshot()) : doc.text()),
    isRunning: () => running > 0,
    kernel: () => (alive && kernel?.worker ? { running: running > 0 } : null),
    stopKernel() { if (alive && kernel?.worker) { kernel.close("\nStopped.\n"); kernel.emit("restart"); chrome.kernelStatus("ended"); o.kernelChanged?.(); } },
    interrupt: () => comp?.interrupt(),
    baseSha: () => doc.baseSha(),
    // (while it closes too: until the close has written or copied it, the edit is only here)
    unsaved: () => alive && (doc.unsaved() || doc.state().kind === "conflict" || doc.state().kind === "failed" || dirty),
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
