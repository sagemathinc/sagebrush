// run_python and search for the open models (the next UI's chats in this browser), ported from the prototype's
// spike-local/tools.ts onto the production locations:
//   - run_python runs Python on Sagebrush's own engine in this browser, in the frame a notebook runs in
//     (notebook/page-worker.js) and never outside it (each call answered "not run" where it can't be had), its worker made at the first run, Sage's functions in its namespace (one quiet run in Sage mode), the
//     model's code then run as plain Python (Python's / and **). At most RUN_MS a run, then interrupted (and the
//     interpreter restarted if that doesn't stop it); Stop interrupts it too, and ends one still starting (START_MS at
//     most) or waiting for another's. One run at a time in this page; its
//     variables last from one run to the next of the same chat, never into another chat's (a chat's first run after
//     another's starts a fresh interpreter).
//   - Its working folder is the chat's own in this browser, browser:/Agents/<chat>/ (open-model.ts names it): its files
//     are given to the interpreter before each run (and only that chat's), and what the run made or changed there is
//     saved back through the file tools (file-tools.ts save: the same rules as write, so who it's by is the page's
//     author for the chat's model, a file is never written over unless it is the version the run was given, nothing is
//     written outside this browser, and a notebook or a board isn't saved from bytes). Nothing else the run wrote is kept.
//   - Where My files is on, the person's files are at /cloud there too, read as Python opens them and saved after the run
//     (py-cloud.ts), within what the person lets this chat do.
//   - search finds Sagebrush's functions by what they do (search.ts).
// notebook_check's code cells run here too (runCells): on a fresh interpreter of their own, in the notebook's language,
// in a scratch folder, its files never saved.
import { WorkerKernel } from "../../notebook/worker-kernel.js";
import { agentWorker, refusal } from "../../notebook/page-worker.js";
import { answerTo, RELAY_STATUS } from "../../file-relay";
import type { ToolOut, ToolSpec } from "./harness";
import type { CellRun } from "./file-tools";
import { CALL_MAX, fileId, plotOf, plotPicture, shaOf } from "./pictures";
import { searchFunctions } from "./search";
import { CLOUD_ROOT, MY_FILES_AT } from "../../workspace/cloud-at";
import type { PyCloud } from "./py-cloud";

const S = { type: "string" };
/** run_python's limit (ms), and how much of its output the model reads. */
export const RUN_MS = 20_000, OUT_MAX = 4000;
/** The most an interpreter may take to start and load its language, before the run's own limit counts (ms). */
export const START_MS = 60_000;
/** How long a file a run made may still take to be saved once Stop is pressed (ms; less than open-model.ts's STOP_MS). */
const SAVE_STOP_MS = 3000;
/** notebook_check's limits: each cell, and all of them. */
export const CELL_MS = 20_000, CHECK_MS = 60_000;
/** The most of a cell's error that's said (characters). */
const ERROR_MAX = 600;
/** What else plots are saved as, which a model isn't shown (an SVG only if it's too large). */
const UNSHOWN = /\.(svgz?|pdf|eps|ps|tiff?|bmp)$/i;
/** The most of the working folder given to Python: files, all their bytes (each one's at most what's saved from a run,
 *  PAGE_READ_MAX), and how deep its folders go. */
export const FOLDER_FILES = 200, FOLDER_MAX = 24 << 20, FOLDER_DEPTH = 16;

const NO_ADDRESSES = "Addresses (browser:/…) don't work inside Python: use names relative to the working folder.";
export const PY_TOOLS: ToolSpec[] = [
  { name: "run_python", changes: true, args: { code: S }, required: ["code"], doc: `Run Python in this browser (** for powers) with Sage's functions built in (prime_pi, factor, EllipticCurve, ...), numpy and a subset of matplotlib; no installs. print() what you need. It runs in your working folder (the identity line says its address): open("data.csv"), plt.savefig("plot.png"); what it saves there is kept (the result says [saved: …]) and the person can open it. ${NO_ADDRESSES} ${RUN_MS / 1000} s limit.` },
  { name: "search", args: { query: S }, required: ["query"], doc: `Find Sagebrush's functions by what they do ("count primes", "plot a curve"): each one's call, what it does and an example. Use it before guessing a function's name.` },
];
/** The same tools in a few words each (a model with a small context): the same names and arguments. */
export const PY_TOOLS_LEAN: ToolSpec[] = [
  { ...PY_TOOLS[0], doc: `run Python with Sage's functions, numpy and matplotlib in your working folder; print() what you need; plt.savefig("x.png") keeps a file; ${RUN_MS / 1000} s` },
  { ...PY_TOOLS[1], doc: "find Sagebrush's functions by what they do" },
];

/** The tools as told where Python has the person's files at /cloud. */
export const withCloud = (specs: ToolSpec[]): ToolSpec[] => specs.map((t) => (t.name !== "run_python" ? t : {
  ...t, doc: t.doc.includes(NO_ADDRESSES)
    ? t.doc.replace(NO_ADDRESSES, `The person's files are there too, below ${MY_FILES_AT}/ (browser:/data/x.csv is open("${MY_FILES_AT}/data/x.csv")): open, os.listdir and glob work; what it writes there is saved when the run ends; it can't delete or rename what was there. Your own files: names relative to the working folder.`)
    : `${t.doc}; the person's browser:/x.csv is open("${MY_FILES_AT}/x.csv")`,
}));
/** …and as told to a model that sees pictures. */
export const withEyes = (specs: ToolSpec[]): ToolSpec[] => specs.map((t) => (t.name === "read" ? { ...t, args: { ...t.args, plot: { type: "integer", minimum: 1 } }, doc: `${t.doc.replace(/\.$/, "")}. A notebook's saved plots come as pictures with the lines of their cells, at most ${CALL_MAX}; plot: 5 shows its fifth and the next ones, without the text.` } : t.name !== "run_python" ? t : { ...t, doc: `${t.doc.replace(/\.$/, "")}. The plots a run shows and the pictures it saves in your working folder come back to you as pictures, at most ${CALL_MAX}: look at them.` }));
/** Whether Python can ask this page for files while it runs (memory shared with its worker). */
export const canAsk = () => typeof SharedArrayBuffer === "function" && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated !== false;

/** The chat's working folder, as a run of Python sees it: its files given to the interpreter, what it made saved back. */
export type PyFolder = {
  /** its path in this browser ("/Agents/x 1a2b") and its address ("browser:/Agents/x 1a2b/") */
  path: string;
  address: string;
  /** its files now, by path in this browser, each with the sha256 of the bytes given (bytes null: there, but not given
   *  to Python: over the limits above, or it couldn't be read) */
  files(): Promise<{ path: string; bytes: Uint8Array | null; sha256: string }[]>;
  /** keep what the run made or changed (base: the sha256 of the version it was given; null: a new file) */
  save(path: string, bytes: Uint8Array, base: string | null, signal?: AbortSignal): Promise<{ shown: string; ok: boolean; why?: string }>;
  /** the person's files for one run, at /cloud there; null (or none): not here */
  cloud?(): PyCloud | null;
  /** the model is given its plots as pictures */
  sees?(): boolean;
};
type Plot = { png?: string; svg?: string };

type Sink = { out: string; images: number; plots: Plot[]; failed: { text: string; name: string; message: string } | null; wrote: Map<string, Uint8Array | null> | null };
const defaultWorker = () => agentWorker(new URL("../", import.meta.url), "sagebrush-agents-python") as unknown as Worker;
let makeWorker: () => Worker = defaultWorker;
/** A test's stand-in for the engine's worker (the same messages web/worker.ts speaks); none: the site's. */
export function setPythonWorker(f: (() => Worker) | null) { makeWorker = f ?? defaultWorker; engine?.close(); engine = null; }

/** (`failed`: the exception that ended it, its text as printed, its name and its message) */
/** (`refused`: nothing ran, as Python's frame can't be had) */
type Ran = { text: string; error: boolean; refused?: string; failed?: Sink["failed"]; images: number; plots?: Plot[]; stopped: boolean };
const NOT_RUN = "(not run: stopped)";
/** One interpreter in a worker: its files as this page gave them (by path: the sha256 given, or "py" for what a run
 *  wrote), its working folder, and its language (`load`) loaded once a generation, which its runs are in unless `mode`
 *  says otherwise (run_python: Sage's functions loaded, the code plain Python). */
class Interp {
  constructor(readonly load: string, readonly mode = load) {}
  k: any = null;
  private made: unknown = null;
  held = new Map<string, string>();
  dir = "";
  primed = -1;
  sink: Sink | null = null;
  /** the run's /cloud, and whether this interpreter asks for it (once it does, it does to its end) */
  cloud: PyCloud | null = null;
  /** the run's plots are for a model that sees */
  sees = false;
  asks = false;
  /** …and it can't: it shares no memory with the page's frame (WebKit 27.2) */
  shut = false;
  kernel() {
    if (this.k) return this.k;
    this.k = new (WorkerKernel as any)({
      createWorker: () => (this.made = makeWorker()),
      // (every new interpreter, a restart's too: nothing of the page's files is there yet)
      onStart: () => { this.held.clear(); this.dir = ""; this.asks = false; },
      // (what Python wrote or deleted, while a run is in progress: kept for its end)
      onMessage: (m: any, w: Worker) => {
        if (m?.liveRootsOn !== undefined) this.shut = !m.liveRootsOn;
        if (m?.liveRootsOn !== undefined || m?.fileTaken !== undefined) return true;
        // (a file below /cloud: answered whatever comes, as Python waits for it)
        if (m?.fileReq !== undefined) {
          const reply = answerTo(m, w);
          if (this.cloud) void this.cloud.answer(m, reply);
          else reply(RELAY_STATUS.ERROR, new TextEncoder().encode(JSON.stringify({ code: "EACCES", message: "the person's files aren't open to Python now" })));
          return true;
        }
        if (m?.fsChanged === undefined) return false;
        const p = String(m.fsChanged);
        this.held.set(p, "py");
        this.sink?.wrote?.set(p, m.data == null ? null : m.data instanceof Uint8Array ? m.data : new Uint8Array(m.data));
        return true;
      },
    });
    this.k.start();
    return this.k;
  }
  /** The interpreter's files made `files` (and nothing else of the page's), its working folder `dir`. */
  sync(dir: string, files: { path: string; bytes: Uint8Array; sha256: string }[]) {
    const k = this.kernel(), w = k.worker;
    if (!w) return;
    const want = new Map(files.map((f) => [f.path, f]));
    for (const f of files) if (this.held.get(f.path) !== f.sha256) { w.postMessage({ fsPut: f.path, data: f.bytes }); this.held.set(f.path, f.sha256); }
    for (const p of [...this.held.keys()]) if (!want.has(p)) { w.postMessage({ fsPut: p, data: null }); this.held.delete(p); }
    if (this.dir !== dir) { w.postMessage({ startDir: dir }); this.dir = dir; }
    if (this.cloud && !this.asks) { w.postMessage({ liveRoots: [CLOUD_ROOT], livePlaces: { browser: MY_FILES_AT } }); this.asks = true; }
  }
  /** The interpreter started and its language loaded (one quiet run in it), once for each new one, in at most `ms`:
   *  null, or why not. Stopped, out of time or failed, it's let go (closed), so nothing asked of it ever runs. */
  private begin(k: any, ms: number, signal?: AbortSignal): Promise<string | null> {
    const gen = k.generation;
    return new Promise((resolve) => {
      let over = false, out = "";
      const end = (why: string | null) => {
        if (over) return; over = true;
        clearTimeout(timer); signal?.removeEventListener("abort", onAbort);
        if (why === null) this.primed = gen; else this.close();
        resolve(why);
      };
      const onAbort = () => end(NOT_RUN), failed = (m = "") => end((out + m).trim() || "Python didn't start");
      const timer = setTimeout(() => end(`[stopped: Python didn't start within ${ms / 1000} s]`), ms);
      if (signal?.aborted) return onAbort();
      signal?.addEventListener("abort", onAbort);
      const q = () => {};
      k.execute(this.load === "python" || this.load === "sage" ? "pass" : "", { mode: this.load }, { start: q, out(t: string) { out += t; }, display: q, interact: q, clear: q,
        done(_ms: number, o: { error?: boolean } = {}) { if (o.error) failed(); else end(null); }, stopped: failed, skipped: (o?: { note?: string }) => failed(o?.note), input: (_p: string, r: (s: null) => void) => r(null) });
    });
  }
  /** Runs `code`, at most `ms` once the interpreter has started (`startMs` for that): its output, figures and error. */
  async exec(code: string, ms: number, signal?: AbortSignal, wrote: Map<string, Uint8Array | null> | null = null, startMs = START_MS): Promise<Ran> {
    const k = this.kernel();
    const why = this.primed !== k.generation ? await this.begin(k, startMs, signal) : null;
    const refused = refusal(this.made);
    if (refused && !signal?.aborted) { this.close(); return { text: refused, refused, error: true, images: 0, stopped: false }; }
    if (why !== null || signal?.aborted) return { text: why ?? NOT_RUN, error: true, images: 0, stopped: true };
    return new Promise((resolve) => {
      const sees = this.sees;
      const sink: Sink = { out: "", images: 0, plots: [], failed: null, wrote };
      this.sink = sink;
      let settled = false, stopped = false, limit = "";
      const finish = (error: boolean) => { if (settled) return; settled = true; this.sink = null; clearTimeout(timer); signal?.removeEventListener("abort", onAbort); resolve({ text: sink.out, error, failed: sink.failed, images: sink.images, plots: sink.plots, stopped }); };
      const timer = setTimeout(() => { stopped = true; sink.out += (limit = `\n[stopped: the ${ms / 1000} s limit]`); k.interrupt(); }, ms);
      const onAbort = () => { stopped = true; k.interrupt(); };
      signal?.addEventListener("abort", onAbort);
      k.execute(code, { mode: this.mode }, {
        start() {},
        out(t: string, _err?: boolean, is?: { exception?: { ename?: unknown; evalue?: unknown } }) { sink.out += t; if (is?.exception) sink.failed = { text: t, name: String(is.exception.ename ?? ""), message: String(is.exception.evalue ?? "") }; },
        display(bundle: Record<string, unknown>) {
          const raster = bundle?.["image/png"] ?? bundle?.["image/jpeg"];
          if (typeof raster === "string" || typeof bundle?.["image/svg+xml"] === "string") {
            sink.images++;
            const seen = sees && sink.plots.length < CALL_MAX;
            if (seen) sink.plots.push(typeof raster === "string" ? { png: raster } : { svg: String(bundle["image/svg+xml"]) });
            sink.out += `[figure ${sink.images}: ${seen ? "for you to see; the person doesn't, and it's " : sees ? `not shown to you (at most ${CALL_MAX} a run), and ` : ""}not kept. To keep one, run it again: plt.savefig("name.png") before plt.show(), or for a plot of Sage's G = plot(...), then G.save("name.png")]\n`;
            return;
          }
          const p = bundle?.["text/plain"];
          sink.out += typeof p === "string" ? p + "\n" : "[a display: " + Object.keys(bundle ?? {}).join(", ") + "]\n";
        },
        interact() { sink.out += "[an interact: not shown here]\n"; },
        // (clear_output(): what was shown so far is gone, as in a notebook; what we said of the limit stays)
        clear() { sink.out = limit; sink.images = 0; sink.plots = []; },
        input(_p: string, reply: (s: string | null) => void) { sink.out += "[input() isn't available here]\n"; reply(null); },
        done(_ms: number, o: { error?: boolean } = {}) { finish(!!o.error); },
        stopped(m: string) { stopped = true; sink.out += m; finish(true); },
        skipped() { sink.out += "(not run)"; finish(true); },
      });
    });
  }
  close() { try { this.k?.close?.(); } catch {} this.k = null; this.held.clear(); this.dir = ""; this.primed = -1; }
}
let engine: Interp | null = null, owner = "";
/** The interpreter for a chat's runs (by its working folder): the one it had, or a fresh one if another chat ran since. */
const engineFor = (chat: string) => { if (engine && owner !== chat) { engine.close(); engine = null; } owner = chat; return (engine ??= new Interp("sage", "python")); };
/** One run (or check) at a time in this page; one stopped while it waits its turn answers `stopped` at once. */
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>, signal: AbortSignal | undefined, stopped: T): Promise<T> => {
  let begun = false;
  const go = () => { begun = true; return signal?.aborted ? Promise.resolve(stopped) : f(); };
  const p = queue.then(go, go);
  queue = p.catch(() => {});
  if (!signal) return p;
  return new Promise<T>((res, rej) => {
    const onAbort = () => { if (!begun) res(stopped); };
    if (signal.aborted) onAbort(); else signal.addEventListener("abort", onAbort, { once: true });
    p.then(res, rej).finally(() => signal.removeEventListener("abort", onAbort));
  });
};

/** What the model reads of a run's output: as printed, its spaces too, without the last line's end. */
const clip = (t: string) => (t.length > OUT_MAX ? t.slice(0, OUT_MAX) + `\n[... cut: ${t.length - OUT_MAX} more characters]` : t.replace(/\n$/, ""));
/** What ended a cell, in a few words: from its exception's own line on (its name, a message of several lines, its notes);
 *  else (another kind of error) the last line it printed. */
function endOf(r: Ran): string {
  const f = r.failed;
  // (the line that begins with its name, and the message's start; a class of a module's says that before it)
  const its = f?.name ? [...f.text.matchAll(/^([\w.]*\.)?(\w+)(?=:|$)/gm)].filter((m) => m[2] === f.name && (!f.message || f.text.startsWith(`: ${f.message.trimEnd()}`, m.index + m[0].length))) : [];
  const t = its.length ? f!.text.slice(its.at(-1)!.index).trim() : r.text.trim().split("\n").filter(Boolean).at(-1) ?? "";
  return (t.length > ERROR_MAX ? `${t.slice(0, ERROR_MAX)}…` : t) || "failed";
}
/** An error's next step, for a model: the function search, and plain paths rather than addresses in Python. */
export function hintFor(text: string, folder: string, cloud = false): string {
  let t = text.replace(/\s*\(to find what is: sagebrush --search (\S+)[^)]*\)/g, (_m, w) => `. Try search("${w}")`);
  const attr = /'([A-Za-z_][\w.]*)' object has no attribute '([^']+)'/.exec(t);
  const name = attr ? `${attr[1]} ${attr[2]}` : /NameError: name '([^']+)' is not defined/.exec(t)?.[1] ?? /No module named '([^'.]+)/.exec(t)?.[1];
  if (name && !/Try search\(/.test(t)) t += `\nTry search("${name}") to find what Sagebrush has for it.`;
  if (/(FileNotFoundError|No such file)[^\n]*'[a-z0-9-]{2,}:/.test(t)) t += `\nIn Python, use plain relative paths such as "plot.png" or "data/x.csv": the working folder is ${folder}. ${cloud ? `The person's files are below ${MY_FILES_AT}/ (browser:/x.csv is "${MY_FILES_AT}/x.csv"); no other address works inside Python.` : "Addresses (browser:/…) don't work inside Python."}`;
  return t;
}

/** `p`, or `else_` once Stop was pressed and SAVE_STOP_MS have passed: a save that never answers holds up no other run. */
function soonOnceStopped<T>(p: Promise<T>, signal: AbortSignal | undefined, else_: T): Promise<T> {
  if (!signal) return p;
  return new Promise<T>((res, rej) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => { timer = setTimeout(() => res(else_), SAVE_STOP_MS); };
    if (signal.aborted) onAbort(); else signal.addEventListener("abort", onAbort, { once: true });
    p.then(res, rej).finally(() => { clearTimeout(timer); signal.removeEventListener("abort", onAbort); });
  });
}
/** run_python: `code` in the chat's working folder, what it saved there kept (by the file tools' rules; `saved`: those
 *  files' addresses, as the page knows them, whatever the code printed). */
export function runPython(folder: PyFolder, code: string, signal?: AbortSignal, ms = RUN_MS, startMs = START_MS): Promise<ToolOut> {
  return serial<ToolOut>(async () => {
    // (its folder's files now: given to the interpreter, each one's sha256 kept as the base of a change to it)
    const all = await folder.files().catch((): Awaited<ReturnType<PyFolder["files"]>> => []);
    if (signal?.aborted) return { text: NOT_RUN, isError: true };
    const files = all.filter((f): f is typeof f & { bytes: Uint8Array } => !!f.bytes), pre = folder.path.replace(/\/$/, "") + "/";
    const left = all.filter((f) => !f.bytes).map((f) => (f.path.startsWith(pre) ? f.path.slice(pre.length) : f.path));
    const base = new Map<string, string>(files.map((f) => [f.path, f.sha256]));
    const py = engineFor(folder.path), cloud = canAsk() ? folder.cloud?.() ?? null : null;
    py.cloud = cloud;
    py.sees = !!folder.sees?.();
    py.sync(folder.path, files);
    const wrote = new Map<string, Uint8Array | null>();
    const r = await py.exec(code, ms, signal, wrote, startMs).finally(() => { py.cloud = null; });
    if (r.refused) { await cloud?.save(signal); return { text: r.refused, isError: true }; }
    // (what it made or changed in its working folder, saved there; a delete, or a file elsewhere, isn't kept)
    const saved: string[] = [], failed: string[] = [], elsewhere: string[] = [], drawn: { shown: string; bytes: Uint8Array; p: NonNullable<ReturnType<typeof plotOf>> }[] = [], other: string[] = [];
    for (const [p, bytes] of wrote) {
      if (bytes === null) continue;
      if (!p.startsWith(pre)) { if (!/^\/(tmp|\$)/.test(p)) elsewhere.push(p); continue; }
      const s = await soonOnceStopped(folder.save(p, bytes, base.get(p) ?? null, signal), signal, { shown: p, ok: false, why: "stopped before it answered: it may still be saved" });
      const pic = s.ok ? plotOf(p, bytes) : null;
      if (pic) drawn.push({ shown: s.shown, bytes, p: pic }); else if (s.ok && UNSHOWN.test(p)) other.push(s.shown);
      if (s.ok) saved.push(s.shown); else failed.push(`${s.shown} (${s.why ?? "not saved"})`);
    }
    if (cloud) {
      const c = await cloud.save(signal, (p, else_) => soonOnceStopped(p, signal, else_), !!r.stopped);
      saved.push(...c.saved); failed.push(...c.failed);
    }
    // (its plots, for a model that sees: those it showed, then those it saved; one drawn the same as another only once, as
    //  the file it is)
    const images: string[] = [], kept: NonNullable<ToolOut["kept"]> = [], given: string[] = [], unseen: string[] = [];
    // (asked again: the person may have said meanwhile that it doesn't see)
    const sees = py.sees && !!folder.sees?.();
    if (py.sees && !sees) r.text = r.text.replace(/^(\[figure \d+: )for you to see; the person doesn't, and it's /gm, "$1");
    if (sees && !signal?.aborted) {
      const plots = [...(r.plots ?? []).map((p, i) => ({ name: `figure ${i + 1}`, p, bytes: null })), ...drawn.map((x) => ({ name: x.shown, p: x.p, bytes: x.bytes }))];
      let tried = 0;
      for (const { name, p, bytes } of plots) {
        const full = `${name} (at most ${CALL_MAX} a run)`;
        if (bytes && ++tried > CALL_MAX) { unseen.push(full); continue; }
        const u = await plotPicture(p, signal);
        if (typeof u !== "string") { unseen.push(`${name} (${u.why})`); continue; }
        const file = bytes && { at: name, id: fileId(await shaOf(bytes)) }, same = images.indexOf(u);
        if (same >= 0) { if (file && !kept[same]) { kept[same] = file; given[same] += ` = ${name}`; } continue; }
        if (images.length >= CALL_MAX) { unseen.push(full); continue; }
        images.push(u); given.push(name); kept.push(file);
      }
      unseen.push(...other.map((x) => `${x} (not a kind of file you can be shown: save a .png to see it)`));
    }
    // (a run that saved a picture isn't told how to save one)
    if (drawn.length) r.text = r.text.replace(/^(\[figure \d+: .*?)not kept\. To keep one, .*\]$/gm, "$1a display, not a file]");
    const text = [r.error ? hintFor(clip(r.text), folder.address, !!cloud) : clip(r.text),
      cloud && py.shut ? `[the person's files aren't at ${CLOUD_ROOT} in this browser: use the read and write tools]` : "",
      saved.length ? `[saved: ${saved.join(", ")}]` : "",
      given.length ? `[shown to you, in this order: ${given.join(", ")}]` : "",
      unseen.length ? `[couldn't be shown to you: ${unseen.join("; ")}]` : "",
      failed.length ? `[not saved: ${failed.join("; ")}]` : "",
      elsewhere.length ? `[not kept, outside your working folder: ${elsewhere.slice(0, 5).join(", ")}]` : "",
      left.length ? `[in your working folder but not given to Python (at most ${FOLDER_FILES} files, ${FOLDER_MAX >> 20} MB in all): ${left.slice(0, 5).join(", ")}${left.length > 5 ? `, and ${left.length - 5} more` : ""}]` : ""].filter(Boolean).join("\n");
    return { text: text || "(no output: print what you need)", saved, ...(images.length ? { images, kept } : {}), ...(r.error || failed.length ? { isError: true } : {}) };
  }, signal, { text: NOT_RUN, isError: true });
}

/** notebook_check's code cells, run in order on a fresh interpreter in the notebook's language (`mode`: "python",
 *  "sage", "magma", "matlab" or "r"; as the notebook runs them, nothing more loaded) in a scratch folder: each cell's
 *  result, or why none ran; its files never kept; at most CELL_MS a cell and CHECK_MS for all (the rest said not run). */
export function runCells(cells: string[], signal?: AbortSignal, mode = "python"): Promise<CellRun[] | { refused: string }> {
  return serial<CellRun[] | { refused: string }>(async () => {
    const py = new Interp(mode);
    try {
      py.sync("/check", []);
      const out: CellRun[] = [];
      const t0 = Date.now();
      for (const code of cells) {
        const left = CHECK_MS - (Date.now() - t0);
        if (signal?.aborted || left <= 0) { out.push({ ok: false, error: signal?.aborted ? "not run: stopped" : `not run: the check's ${CHECK_MS / 1000} s limit` }); continue; }
        if (!code.trim()) { out.push({ ok: true }); continue; }
        const r = await py.exec(code, Math.min(CELL_MS, left), signal, null, Math.min(START_MS, left));
        if (r.refused) return { refused: r.refused };
        out.push(r.error ? { ok: false, error: endOf(r) } : { ok: true });
      }
      return out;
    } finally { py.close(); }
  }, signal, cells.map(() => ({ ok: false, error: "not run: stopped" })));
}

/** search: Sagebrush's functions by what they do. */
export async function search(query: unknown): Promise<ToolOut> {
  try { return { text: await searchFunctions(String(query ?? "").slice(0, 200)) }; }
  catch (e) { return { text: `search isn't available now: ${String((e as Error)?.message ?? e).slice(0, 200)}`, isError: true }; }
}
