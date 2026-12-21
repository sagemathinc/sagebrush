// run_python and search for the open models (the next UI's chats in this browser), ported from the prototype's
// spike-local/tools.ts onto the production locations:
//   - run_python runs Python on Sagebrush's own engine in this browser (sagebrush-worker.js, as a notebook runs it), in a
//     Web Worker of its own made at the first run, Sage's functions in its namespace (one quiet run in Sage mode), the
//     model's code then run as plain Python (Python's / and **). At most RUN_MS a run, then interrupted (and the
//     interpreter restarted if that doesn't stop it); Stop interrupts it too. One run at a time in this page; its
//     variables last from one run to the next of the same chat, never into another chat's (a chat's first run after
//     another's starts a fresh interpreter).
//   - Its working folder is the chat's own in this browser, browser:/Agents/<chat>/ (open-model.ts names it): its files
//     are given to the interpreter before each run (and only that chat's), and what the run made or changed there is
//     saved back through the file tools (file-tools.ts save: the same rules as write, so who it's by is the page's
//     author for the chat's model, a file is never written over unless it is the version the run was given, nothing is
//     written outside this browser, and a notebook or a board isn't saved from bytes). Nothing else the run wrote is kept.
//   - search finds Sagebrush's functions by what they do (search.ts).
// notebook_check's code cells run here too (runCells): on a fresh interpreter of their own, in a scratch folder, its
// files never saved.
import { WorkerKernel } from "../../notebook/worker-kernel.js";
import type { ToolOut, ToolSpec } from "./harness";
import type { CellRun } from "./file-tools";
import { searchFunctions } from "./search";

const S = { type: "string" };
/** run_python's limit (ms), and how much of its output the model reads. */
export const RUN_MS = 20_000, OUT_MAX = 4000;
/** notebook_check's limits: each cell, and all of them. */
export const CELL_MS = 20_000, CHECK_MS = 60_000;
/** The most of the working folder given to Python: files, each one's size, and all of them. */
const FOLDER_FILES = 200, FILE_MAX = 4 << 20, FOLDER_MAX = 24 << 20;

export const PY_TOOLS: ToolSpec[] = [
  { name: "run_python", args: { code: S }, required: ["code"], doc: `Run Python in this browser (** for powers) with Sage's functions built in (prime_pi, factor, EllipticCurve, ...), numpy and a subset of matplotlib; no installs. print() what you need. It runs in your working folder (the identity line says its address): open("data.csv"), savefig("plot.png"); what it saves there is kept (the result says [saved: …]) and the person can open it. Addresses (browser:/…) don't work inside Python: use names relative to the working folder. ${RUN_MS / 1000} s limit.` },
  { name: "search", args: { query: S }, required: ["query"], doc: `Find Sagebrush's functions by what they do ("count primes", "plot a curve"): each one's call, what it does and an example. Use it before guessing a function's name.` },
];
/** The same tools in a few words each (a model with a small context): the same names and arguments. */
export const PY_TOOLS_LEAN: ToolSpec[] = [
  { ...PY_TOOLS[0], doc: `run Python with Sage's functions, numpy and matplotlib in your working folder; print() what you need; savefig("x.png") keeps a file; ${RUN_MS / 1000} s` },
  { ...PY_TOOLS[1], doc: "find Sagebrush's functions by what they do" },
];

/** The chat's working folder, as a run of Python sees it: its files given to the interpreter, what it made saved back. */
export type PyFolder = {
  /** its path in this browser ("/Agents/x 1a2b") and its address ("browser:/Agents/x 1a2b/") */
  path: string;
  address: string;
  /** its files now, by path in this browser, each with the sha256 of the bytes given */
  files(): Promise<{ path: string; bytes: Uint8Array; sha256: string }[]>;
  /** keep what the run made or changed (base: the sha256 of the version it was given; null: a new file) */
  save(path: string, bytes: Uint8Array, base: string | null, signal?: AbortSignal): Promise<{ shown: string; ok: boolean; why?: string }>;
};

type Sink = { out: string; images: number; wrote: Map<string, Uint8Array | null> | null };
const defaultWorker = () => new Worker(new URL("../sagebrush-worker.js", import.meta.url), { type: "module", name: "sagebrush-agents-python" });
let makeWorker: () => Worker = defaultWorker;
/** A test's stand-in for the engine's worker (the same messages web/worker.ts speaks); none: the site's. */
export function setPythonWorker(f: (() => Worker) | null) { makeWorker = f ?? defaultWorker; engine?.close(); engine = null; }

/** One interpreter in a worker: its files as this page gave them (by path: the sha256 given, or "py" for what a run
 *  wrote), its working folder, and Sage's functions loaded once a generation. */
class Interp {
  k: any = null;
  held = new Map<string, string>();
  dir = "";
  primed = -1;
  sink: Sink | null = null;
  kernel() {
    if (this.k) return this.k;
    this.k = new (WorkerKernel as any)({
      createWorker: () => makeWorker(),
      // (every new interpreter, a restart's too: nothing of the page's files is there yet)
      onStart: () => { this.held.clear(); this.dir = ""; },
      // (what Python wrote or deleted, while a run is in progress: kept for its end)
      onMessage: (m: any) => {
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
  }
  /** Runs `code` (mode: "python" with Sage's names, once primed), at most `ms`: its output, figures and error. */
  exec(code: string, ms: number, signal?: AbortSignal, wrote: Map<string, Uint8Array | null> | null = null): Promise<{ text: string; error: boolean; images: number; stopped: boolean }> {
    const k = this.kernel();
    const quietly = (c: string, mode: string) => new Promise<void>((res) => { const q = () => {}, d = () => res(); k.execute(c, { mode }, { start: q, out: q, display: q, interact: q, clear: q, done: d, stopped: d, skipped: d, input: (_p: string, r: (s: null) => void) => r(null) }); });
    // (Sage into the namespace, once for each new interpreter: one run in Sage mode; the code then runs as plain Python)
    const ready = this.primed !== k.generation ? ((this.primed = k.generation), quietly("pass", "sage")) : Promise.resolve();
    return ready.then(() => new Promise((resolve) => {
      const sink: Sink = { out: "", images: 0, wrote };
      this.sink = sink;
      let settled = false, stopped = false;
      const finish = (error: boolean) => { if (settled) return; settled = true; this.sink = null; clearTimeout(timer); signal?.removeEventListener("abort", onAbort); resolve({ text: sink.out, error, images: sink.images, stopped }); };
      const timer = setTimeout(() => { stopped = true; sink.out += `\n[stopped: the ${ms / 1000} s limit]`; k.interrupt(); }, ms);
      const onAbort = () => { stopped = true; k.interrupt(); };
      if (signal?.aborted) onAbort(); else signal?.addEventListener("abort", onAbort);
      k.execute(code, { mode: "python" }, {
        start() {},
        out(t: string) { sink.out += t; },
        display(bundle: Record<string, unknown>) {
          if (typeof bundle?.["image/png"] === "string" || typeof bundle?.["image/svg+xml"] === "string") { sink.images++; sink.out += `[figure ${sink.images}: not kept; savefig("name.png") saves it in your working folder]\n`; return; }
          const p = bundle?.["text/plain"];
          sink.out += typeof p === "string" ? p + "\n" : "[a display: " + Object.keys(bundle ?? {}).join(", ") + "]\n";
        },
        interact() { sink.out += "[an interact: not shown here]\n"; },
        clear() {},
        input(_p: string, reply: (s: string | null) => void) { sink.out += "[input() isn't available here]\n"; reply(null); },
        done(_ms: number, o: { error?: boolean } = {}) { finish(!!o.error); },
        stopped(m: string) { sink.out += m; finish(true); },
        skipped() { sink.out += "(not run)"; finish(true); },
      });
    }));
  }
  close() { try { this.k?.close?.(); } catch {} this.k = null; this.held.clear(); this.dir = ""; this.primed = -1; }
}
let engine: Interp | null = null, owner = "";
/** The interpreter for a chat's runs (by its working folder): the one it had, or a fresh one if another chat ran since. */
const engineFor = (chat: string) => { if (engine && owner !== chat) { engine.close(); engine = null; } owner = chat; return (engine ??= new Interp()); };
/** One run (or check) at a time in this page. */
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => { const p = queue.then(f, f); queue = p.catch(() => {}); return p; };

const clip = (t: string) => (t.length > OUT_MAX ? t.slice(0, OUT_MAX) + `\n[... cut: ${t.length - OUT_MAX} more characters]` : t).trim();
/** An error's next step, for a model: the function search, and plain paths rather than addresses in Python. */
export function hintFor(text: string, folder: string): string {
  let t = text.replace(/\s*\(to find what is: sagebrush --search (\S+)[^)]*\)/g, (_m, w) => `. Try search("${w}")`);
  const attr = /'([A-Za-z_][\w.]*)' object has no attribute '([^']+)'/.exec(t);
  const name = attr ? `${attr[1]} ${attr[2]}` : /NameError: name '([^']+)' is not defined/.exec(t)?.[1] ?? /No module named '([^'.]+)/.exec(t)?.[1];
  if (name && !/Try search\(/.test(t)) t += `\nTry search("${name}") to find what Sagebrush has for it.`;
  if (/(FileNotFoundError|No such file)[^\n]*'[a-z0-9-]{2,}:/.test(t)) t += `\nIn Python, use plain relative paths such as "plot.png" or "data/x.csv": the working folder is ${folder}. Addresses (browser:/…) don't work inside Python.`;
  return t;
}

/** run_python: `code` in the chat's working folder, what it saved there kept (by the file tools' rules). */
export function runPython(folder: PyFolder, code: string, signal?: AbortSignal, ms = RUN_MS): Promise<ToolOut> {
  return serial(async () => {
    if (signal?.aborted) return { text: "(not run: stopped)", isError: true };
    // (its folder's files now: given to the interpreter, each one's sha256 kept as the base of a change to it)
    const files = await folder.files().catch((): Awaited<ReturnType<PyFolder["files"]>> => []);
    const base = new Map<string, string>(files.map((f) => [f.path, f.sha256]));
    const py = engineFor(folder.path);
    py.sync(folder.path, files);
    const wrote = new Map<string, Uint8Array | null>();
    const r = await py.exec(code, ms, signal, wrote);
    // (what it made or changed in its working folder, saved there; a delete, or a file elsewhere, isn't kept)
    const saved: string[] = [], failed: string[] = [], elsewhere: string[] = [];
    const pre = folder.path.replace(/\/$/, "") + "/";
    for (const [p, bytes] of wrote) {
      if (bytes === null) continue;
      if (!p.startsWith(pre)) { if (!/^\/(tmp|\$)/.test(p)) elsewhere.push(p); continue; }
      const s = await folder.save(p, bytes, base.get(p) ?? null, signal);
      if (s.ok) saved.push(s.shown); else failed.push(`${s.shown} (${s.why ?? "not saved"})`);
    }
    const text = [r.error ? hintFor(clip(r.text), folder.address) : clip(r.text),
      saved.length ? `[saved: ${saved.join(", ")}]` : "",
      failed.length ? `[not saved: ${failed.join("; ")}]` : "",
      elsewhere.length ? `[not kept, outside your working folder: ${elsewhere.slice(0, 5).join(", ")}]` : ""].filter(Boolean).join("\n");
    return { text: text || "(no output: print what you need)", ...(r.error || failed.length ? { isError: true } : {}) };
  });
}

/** notebook_check's code cells, run in order on a fresh interpreter (Sage's functions loaded) in a scratch folder:
 *  each cell's result; its files never kept; at most CELL_MS a cell and CHECK_MS for all (the rest said not run). */
export function runCells(cells: string[], signal?: AbortSignal): Promise<CellRun[]> {
  return serial(async () => {
    const py = new Interp();
    try {
      py.sync("/check", []);
      const out: CellRun[] = [];
      const t0 = Date.now();
      for (const code of cells) {
        const left = CHECK_MS - (Date.now() - t0);
        if (signal?.aborted || left <= 0) { out.push({ ok: false, error: signal?.aborted ? "not run: stopped" : `not run: the check's ${CHECK_MS / 1000} s limit` }); continue; }
        if (!code.trim()) { out.push({ ok: true }); continue; }
        const r = await py.exec(code, Math.min(CELL_MS, left), signal);
        out.push(r.error ? { ok: false, error: r.text.trim().split("\n").filter(Boolean).at(-1)?.slice(0, 300) ?? "failed" } : { ok: true });
      }
      return out;
    } finally { py.close(); }
  });
}

/** search: Sagebrush's functions by what they do. */
export async function search(query: unknown): Promise<ToolOut> {
  try { return { text: await searchFunctions(String(query ?? "").slice(0, 200)) }; }
  catch (e) { return { text: `search isn't available now: ${String((e as Error)?.message ?? e).slice(0, 200)}`, isError: true }; }
}
