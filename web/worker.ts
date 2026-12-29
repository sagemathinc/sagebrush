// The pyjs runtime in a Web Worker: the notebook session (src/notebook-session.ts,
// whose header documents the protocol) plus the browser's files.  Notebook
// and console share __main__.  A runaway program can only hang this worker;
// the page terminates it.
//
// Also in:  {files: [[path, bytes]]}   the page's saved files, as the worker starts
//           {fsDir: path, present}     a workspace directory created or removed
//           {fsPut: path, data, tok?, after?}  a file uploaded (data) or deleted (null) in the page (tok: its version's, the
//                                       journal's; after: the last of Python's changes, by its `n`, that the page had by then)
//           {fsWrite: {epoch, state, trees}}  what this document may change (confinement phase 2: below)
//           {fsAskable: true}          the page answers a change a run waits on ({fsAsk} below); else refused at once
//           {mount: [[path, {url, sha256, size}]]}  a shared collection's files,
//                                       fetched when Python first reads them (web/shims/fs.ts)
//           {liveRoots: [path], livePlaces?: {place: path}}  these folders are the page's, each operation asked on the
//                                       file channel (web/file-relay.ts {fileReq}), an address of a place its path below
//                                       one of them; answered {liveRootsOn: boolean}
//           {init: {limits}}          the engine's limits (src/limits.ts), the
//                                       deployment's or course's JSON text or null
//                                       (the defaults): required before any run, and
//                                       accepted once; never from a document, a URL
//                                       or user code (plan-ff-limits r3)
// Also out: {fsChanged: path, data, n?}  Python wrote (data) or deleted (null) a file (n: which of its changes, counted for
//                                       a page that keeps folders too, {fsFolders}; an {fsRename} has it as well)
//           {fsRefused: path, what, why}  a change refused (why: "refused", or "changed"; ready's `epoch`: its shared word)
//           {fsAsk: {key, id, path, what, epoch}, buffer}  a change refused, asked while the run waits on buffer (below)
//           {fsRename: {from, to, changes}}  a rename, every path it moves, as one change
//           {id, target, input: {prompt, max, key}, buffer}  input() waits for a line
//                                       (stdin below: the page answers in `buffer`)
//           {id, target, liveData: {op, params, key}, buffer}  live data asked for
//                                       (liveData below: the page answers in `buffer`)
//           {initFailed: message}      the limits are invalid: this worker is done
//                                       (each run then answers with the message)
//           {ready, version, interrupt, progress, seeded, startup}  started (interrupt: the
//                                       shared flag, if any; progress: the shared progress
//                                       slots, src/runtime/progress.ts, if any; seeded,
//                                       startup: web/replay-env.ts)
// The Worker's name carries TimeTravel replay's parameters (web/replay-env.ts).
// first: the clock and entropy, before anything reads them (TimeTravel replay)
import { replayEnv } from "./replay-env";
import "./shims/process";
// the engines are a separate file, loaded (synchronously) the first time Python calls them
// (with its content hash, set by web/build.ts, so a new engine is never stale in a cache)
declare const __SB_ENGINE_HASH__: string;
// (in the runner, web/runner/index.html, the worker's URL is a blob: and its
// files are at __SB_BASE__)
const BASE: string = (globalThis as any).__SB_BASE__ ?? self.location.href;
// (in a downloaded file's runner, web/notebook/runner-worker.js's files mode,
// the files are blob: URLs: __SB_FILES__ maps their names to them)
const FILES: Record<string, string> | undefined = (globalThis as any).__SB_FILES__;
// Keep one copy of each lazy asset's pin in the worker. Downloaded files
// carry the main engine only. Leave absent optional modules unavailable
// there so their callers can use the same fallbacks as before.
function wasmAsset(key: string, hash: string) {
  const file = "sagebrush-" + key.toLowerCase() + ".wasm";
  const prefix = "__SAGEBRUSH_" + key;
  let url = FILES?.[file];
  if (!FILES || (key === "ENGINE" && url == null)) url = new URL(file + "?h=" + hash.slice(0, 16), BASE).href;
  (globalThis as any)[prefix + "_URL__"] = url;
  (globalThis as any)[prefix + "_SHA256__"] = hash;
}
declare const __SB_RASTER_HASH__: string;
declare const __SB_ND_HASH__: string;
declare const __SB_MP_HASH__: string;
declare const __SB_SKLTREE_HASH__: string;
wasmAsset("ENGINE", __SB_ENGINE_HASH__);
wasmAsset("RASTER", __SB_RASTER_HASH__);
wasmAsset("ND", __SB_ND_HASH__);
wasmAsset("MP", __SB_MP_HASH__);
wasmAsset("SKLTREE", __SB_SKLTREE_HASH__);
// (the build's id, version and notices; the library itself is fetched in
// chunks, web/lib-lazy.ts, which must come before src/compile)
import "../build/cli/lib-meta.gen.js";
import { chunkUrls, onChunkInstalled, onOfflineMissing, prefetchFiles, prefetchMode } from "./lib-lazy";
import { fetchMoving } from "./stall-fetch.js";
import { __hooks, load as loadFiles, mount, mediate, put as putFile, stale, putDir, scratch, setWritable, startIn } from "./shims/fs";
import { relayChannel } from "./file-relay";
import { consumeCtrlC } from "../src/runtime/interrupt";
import { listingEpoch } from "../src/runtime/listing-epoch";
import { dictDelete, raise, T } from "../src/runtime/object";
import { decide, policyOf } from "./notebook/confine.js";
import { startDirOf } from "./start-dir";
import { ndWarm, ndWarmAsked } from "../src/runtime/nd";
import { R, onOptionalUse } from "../src/compile";
import "./jit-keep";
import { setStreamClock } from "../src/runtime/builtins";
import { notebookSession } from "../src/notebook-session";
import { affectedRoots, type CachedModule } from "../src/notebook-modules";
import { sha256Hex } from "../src/runtime/sha256";
import { waitForLine } from "../src/stdin-wait";
import { LIVE_DEADLINE_MS, LIVE_MAX_BYTES, waitForAnswer, type LiveAnswer } from "../src/live-data";
import type { LiveRequest } from "../src/notebook-session";
import { LIMITS_MAX_BYTES, utf8Bytes, type LimitsText } from "../src/limits";
import { modeOfFlags } from "../src/modes";
import { useSet, prefetchFor, onPkgUse, SetUnfetched } from "./pkgset-browser";
import { runCommand, termMessageOf } from "./term-run";
import { brokerFetcher, BROKER_WAIT_MS } from "./broker-fetch";

// The files each run reads and writes (the reactive notebook's file edges):
// sent with its `done` as {files: {reads, writes}}.  (The runtime's own
// library, under /$pyjs, is not a file of the notebook.)
let reads = new Set<string>(), missing = new Set<string>(), writes = new Set<string>(), sources = new Set<string>();
const mine = (p: string) => !p.startsWith("/$pyjs");
// (a document that came from elsewhere, which the page gives none of its files till the person lets it
// ({filesWithheld: boolean}): what its code looked for in vain is told with the run's `done`, so the page can ask)
let withheld = false, looked = new Set<string>(), ownDir = "/";
const look = (p: string) => { if (mine(p) && !scratch(p) && looked.size < 1000) looked.add(p); };
// Module source is a stale-only dependency. Never treat a search as a data read:
// putting a Python file in the workspace must not cause code to run.
const moduleDeps = new WeakMap<object, CachedModule>();
const loading = new Set<string>();
let cacheChanged = false;
let imports = new Set<string>(), roots = new Set<string>(), namespaceDirs: string[] = [];

// THE IMPORT RULE (the security review's ruling on PR #15107). A file appearing or changing in
// the workspace must never make workspace code run by itself: only a run the
// person started (Run, Run stale, Run all, an agent's explicit run) may.
// - An AUTOMATIC run (any other trigger: a data or file change, an upstream
//   rerun, a follow-up) may run a WORKSPACE module file (an import, a package
//   __init__.py, a submodule, importlib.import_module, __import__, a lazy
//   import inside library code, importlib.reload) only if an EXPLICIT run in
//   this session loaded that same (module name, resolved path, content
//   sha256). Otherwise the import raises ImportError before any of the file
//   runs, and the refusal is recorded here (so the cell is marked stale, kind
//   "module", even if its own try/except swallows the error).
// - An automatic run also refuses a cached workspace module built from a source
//   changed since the last explicit run (it would show the old module's results
//   as current).
// - Cached modules are evicted only before explicit runs. An automatic run keeps
//   the module cache of the last explicit run, so a workspace file named like an
//   already-imported library module never replaces it there.
// - Keyed on what explicit runs actually loaded, by hash, never on file age:
//   a shadow planted before an explicit run that didn't import it is refused.
// - Library modules (under /$pyjs) are not affected; in an explicit run
//   Python's normal path order applies unchanged.
// Enforced here, in the loader (R.loader.admit, src/compile.ts), not in the
// graph's recorded imports, so imports no earlier run recorded are covered too.
let explicitRun = true;
const loadedExplicitly = new Set<string>(), everLoaded = new Set<string>();
// The workspace source files each cached module was built from, with their hashes (its own and its imports').
const moduleSources = new WeakMap<object, Set<string>>();
let found = new Set<string>();
let refused = new Map<string, string>();
const utf8 = new TextEncoder();
function refuse(name: string, path: string, changed: boolean): never {
  refused.set(path, name);
  const why = changed ? "changed since the last run you started" : "has not been loaded by a run you started";
  return raise(T.ImportError, `${path} ${why}; run this cell to use it`);
}
R.loader.admit = (name: string, path: string, source: string) => {
  if (!mine(path)) return;
  found.add(path);
  const key = `${name}\0${path}\0${sha256Hex(utf8.encode(source))}`;
  if (explicitRun) {
    loadedExplicitly.add(key);
    everLoaded.add(path);
    return;
  }
  if (!loadedExplicitly.has(key)) refuse(name, path, everLoaded.has(path));
};
function admitCached(m: any, name: string) {
  const srcs = moduleSources.get(m);
  if (!srcs) return;
  for (const p of srcs) {
    found.add(p);
    if (!explicitRun && changedModules.has(p)) refuse(name || String(m?.__name__ ?? ""), p, true);
  }
}
R.loader.search = (base: string, isPackage: boolean) => {
  if (!mine(base)) return;
  if (!isPackage) imports.add(base + ".py");
  namespaceDirs.push(base);
  imports.add(base + "/__init__.py");
};
// (module freshness, round 14: the workspace modules a run used, by name, each with the workspace modules its own
// loading used; the scheduler checks each cell's view against what Run all would build, src/notebook-reactive.ts)
const nameDeps = new Map<string, string[]>();
let usedNames = new Set<string>(), loadedNames: [string, string[]][] = [], evictedNames = new Set<string>();
function useModule(m: any, name: string) {
  if (!name || !moduleSources.has(m)) return;
  usedNames.add(name);
  for (const d of nameDeps.get(name) ?? []) usedNames.add(d);
}
function includeModule(m: any) {
  const dep = moduleDeps.get(m);
  if (!dep) return;
  roots.add(dep.root);
  for (const root of dep.uses) roots.add(root);
  for (const p of dep.paths) imports.add(p);
}
R.loader.cached = (m: any, name = "") => {
  includeModule(m);
  // A circular import sees the module before its dependency record exists.
  if (loading.has(name)) roots.add(name.split(".")[0]);
  // A cached dotted import skips loading its parents too.
  for (let dot = name.indexOf("."); dot >= 0; dot = name.indexOf(".", dot + 1)) {
    const parent = R.sysModules.$m.get(name.slice(0, dot));
    includeModule(parent);
    admitCached(parent, name.slice(0, dot));
    useModule(parent, name.slice(0, dot));
  }
  admitCached(m, name);
  useModule(m, name || String(m?.__name__ ?? ""));
};
// Remember a module's own search and the imports its initialization used.
// Pass them to the enclosing import (or cell), even on an ImportError.
const loadModule = R.loader.load;
R.loader.load = (name: string, from?: any) => {
  const outer = imports, outerRoots = roots, dirs = namespaceDirs, outerFound = found, outerUsed = usedNames;
  imports = new Set();
  roots = new Set();
  namespaceDirs = [];
  found = new Set();
  usedNames = new Set();
  loading.add(name);
  try {
    const m = loadModule(name, from);
    if (m && found.size) {
      moduleSources.set(m, new Set(found));
      // (a workspace module loaded: its code ran now, with these workspace modules)
      usedNames.delete(name);
      nameDeps.set(name, [...usedNames]);
      loadedNames.push([name, [...usedNames]]);
      usedNames.add(name);
    }
    // Only without a regular module can a directory alone supply a
    // namespace package, including a missing parent of a dotted import.
    if (m === null || m.$ns) for (const dir of namespaceDirs) imports.add(dir);
    // (a module not found beside a notebook whose files are withheld: looked for there)
    if (m === null && withheld) for (const end of [".py", ""]) look(`${ownDir === "/" ? "" : ownDir}/${name.split(".")[0]}${end}`);
    if (m && imports.size) {
      const root = name.split(".")[0];
      moduleDeps.set(m, { root, paths: [...imports], uses: [...roots] });
      cacheChanged = true;
      outerRoots.add(root);
    }
    return m;
  } finally {
    loading.delete(name);
    for (const p of imports) outer.add(p);
    for (const root of roots) outerRoots.add(root);
    imports = outer;
    roots = outerRoots;
    namespaceDirs = dirs;
    for (const p of found) outerFound.add(p);
    found = outerFound;
    for (const n of usedNames) outerUsed.add(n);
    usedNames = outerUsed;
  }
};

function cachedModules(): CachedModule[] {
  const modules: CachedModule[] = [];
  for (const [name, m] of R.sysModules.$m) {
    const dep = moduleDeps.get(m);
    if (typeof name !== "string" || !dep) continue;
    const root = name.split(".")[0];
    modules.push(root === dep.root ? dep : { ...dep, root });
  }
  return modules;
}
const changedModules = new Set<string>();
// (the modules the scheduler asks to load afresh before an explicit run, with every cached workspace module that used
// one of them, transitively; "*": every workspace module, before Run all's first run)
function evictModules(evict: string[]) {
  const gone = new Set(evict);
  if (gone.has("*")) for (const [name, mod] of R.sysModules.$m) if (typeof name === "string" && moduleSources.has(mod)) gone.add(name);
  for (let grew = true; grew;) {
    grew = false;
    for (const [n, deps] of nameDeps) if (!gone.has(n) && deps.some((d) => gone.has(d))) { gone.add(n); grew = true; }
  }
  for (const name of gone) {
    const mod = R.sysModules.$m.get(name);
    if (mod !== undefined && moduleSources.has(mod)) { dictDelete(R.sysModules, name); evictedNames.add(name); }
  }
  cacheChanged = true;
}
function forgetChangedModules() {
  if (!changedModules.size) return;
  const stale = affectedRoots(cachedModules(), changedModules);
  if (stale.size) {
    cacheChanged = true;
    for (const name of [...R.sysModules.$m.keys()]) {
      if (typeof name === "string" && stale.has(name.split(".")[0])) { dictDelete(R.sysModules, name); evictedNames.add(name); }
    }
  }
  changedModules.clear();
}

// The init gate: awaiting-init -> validating -> ready | failed.  The session's
// runtime waits for the init message's limits, and runs nothing before it is
// given them (src/notebook-session.ts); runs that come earlier wait; failed
// is final, and every run is then answered with its message.
// (this worker's files are a cocalc.ai project's, on the page's file channel: {projectFiles}, at most once)
let projectMode = false;
// (…asked for where this worker shares no memory, so it can't wait for an answer: every path of the project's is refused
// in these words, nothing read as missing and nothing written as if it were kept)
const AWAY = "Python can't reach this project's files in this browser";
const away = (why: string) => ({ request(): never { throw Object.assign(new Error(why), { code: "EACCES" }); } });
// (these folders are the page's ({liveRoots}: an agent's Python, My files), at most once)
let liveRootsMode = false;
let gate: "awaiting-init" | "validating" | "ready" | "failed" = "awaiting-init";
let failure = "";
let giveLimits: (l: LimitsText) => void = () => {}, refuseLimits: (e: Error) => void = () => {};
const limits = new Promise<LimitsText>((ok, no) => ((giveLimits = ok), (refuseLimits = no)));
// input(): a line typed in the page.  This run posts {input, buffer} and waits
// on the buffer, which the page fills: Int32 [0] the state (0 waiting, 1 a
// line, 2 end of input), [1] the line's length in bytes, then its UTF-8 bytes.
// It waits in slices, so a Stop (the shared interrupt flag) still ends it.
// Only where this worker shares memory (a cross-origin isolated page; not in
// WebKit 27.2's sandboxed frame); elsewhere input() reads end of input, and
// the session says so.  Each request has its own key (this worker's
// tag and a count), which the answer names: an answer to an earlier question
// of the same run, one asked before a Stop say, can't fill a later one
// (web/runner/index.html, web/notebook/worker-kernel.js).
const INPUT_MAX = 1 << 16;
const INPUT_TAG = Math.random().toString(36).slice(2, 10);
const canWait = typeof SharedArrayBuffer === "function" && R.INTR.buffer instanceof SharedArrayBuffer;
let inputCount = 0;
function stdin(req: { id: number; target: number | null; prompt: string }) {
  const buffer = new SharedArrayBuffer(8 + INPUT_MAX);
  const key = `${INPUT_TAG}.${++inputCount}`;
  postMessage({ id: req.id, target: req.target, input: { prompt: req.prompt.slice(0, 4096), max: INPUT_MAX, key }, buffer });
  // (a Stop wins over an answer, even one landing during the same wait: src/stdin-wait.ts)
  return waitForLine(buffer, R.INTR);
}
// Live data (src/live-data.ts): lib/_sbdata_live.py's closed operations,
// asked of the page as input() asks for a line: {id, target, liveData: {op,
// params, key}, buffer}, the run waiting on its own buffer (a Stop wins; past
// LIVE_DEADLINE_MS it is a timeout).  The key correlates the answer, nothing
// more; the page checks the message again (web/notebook/live-data.js), and the
// reader's FRED key never comes here.  No shared memory: unavailable.
const LIVE_TAG = Math.random().toString(36).slice(2, 10);
let liveCount = 0;
function liveData(req: LiveRequest): LiveAnswer | null {
  if (typeof SharedArrayBuffer !== "function" || !(R.INTR.buffer instanceof SharedArrayBuffer) || !(globalThis as any).crossOriginIsolated) return null;
  const buffer = new SharedArrayBuffer(8 + LIVE_MAX_BYTES);
  const key = `${LIVE_TAG}.${++liveCount}`;
  postMessage({ id: req.id, target: req.target, liveData: { op: req.op, params: req.params, key }, buffer });
  return waitForAnswer(buffer, R.INTR, LIVE_DEADLINE_MS, undefined, undefined, req.op);
}
// (the streams flush by the real clock, not the one a run's replay records: web/replay-env.ts)
setStreamClock(replayEnv.now);
const session = notebookSession((m) => postMessage(m), {
  stdin: canWait ? stdin : undefined,
  liveData,
  limits,
  runs: {
    begin: (m) => {
      adopt();
      running = true;
      askRun = Number.isInteger(m.id) ? m.id : null;
      // (a reactive run is explicit only when the scheduler says so: the person's; a plain run, a non-reactive
      // notebook's or the Console's, is always the person's)
      explicitRun = !m.mangle || m.explicit === true;
      usedNames = new Set();
      loadedNames = [];
      evictedNames = new Set();
      if (m.mangle && explicitRun) {
        // (modules the scheduler asks to load afresh: every workspace module, before Run all's first run)
        if (Array.isArray(m.evict)) evictModules(m.evict.filter((r: unknown): r is string => typeof r === "string"));
        forgetChangedModules();
      } else if (!m.mangle && m.cell) changedModules.clear();
      refused = new Map();
      found = new Set();
      imports = new Set();
      roots = new Set();
      reads = new Set();
      looked = new Set();
      missing = new Set();
      writes = new Set();
      sources = new Set();
      replayEnv.begin(m.clock);
    },
    end: () => {
      running = false;
      askRun = null;
      adopt();
      // The graph needs every path, even a failed lookup. Only files actually found can be shared.
      const files = {
        reads: [...reads], writes: [...writes],
        ...(imports.size ? { imports: [...imports] } : {}),
        ...(roots.size ? { roots: [...roots] } : {}),
        ...(cacheChanged ? { moduleCache: cachedModules() } : {}),
        ...(missing.size ? { found: [...reads].filter((p) => !missing.has(p)) } : {}),
        ...(looked.size ? { looked: [...looked] } : {}),
        ...(sources.size ? { sources: [...sources] } : {}),
        ...(refused.size ? { refused: [...refused.keys()] } : {}),
        ...(usedNames.size ? { mods: [...usedNames] } : {}),
        ...(loadedNames.length ? { loaded: loadedNames } : {}),
        ...(evictedNames.size ? { evicted: [...evictedNames] } : {}),
      };
      cacheChanged = false;
      return { ...(replayEnv.end() as any), ...(reads.size || looked.size || writes.size || sources.size || imports.size || roots.size || files.moduleCache || refused.size || usedNames.size || evictedNames.size ? { files } : {}) };
    },
  },
});
__hooks.write = (fd, text) => session.write(fd, text);
__hooks.changed = (path, data) => {
  // (scratch, for a document that may not change everything: kept in this worker only, never sent to the page)
  if (policySet && held?.state !== "on" && scratch(path)) return;
  if (mine(path)) writes.add(path);
  if (path.endsWith(".py")) changedModules.add(path);
  postMessage({ fsChanged: path, data, ...numbered([path]) });
};
// What Python did to a path since the page last heard stands: a file on its way here from before that is passed over, and the
// page, which hears of the change next, settles the two (web/notebook/page-kernel.ts).
let changeCount = 0;
const changeAt = new Map<string, number>();
const numbered = (paths: string[]) => { if (!keepsFolders) return {}; changeCount++; for (const p of paths) changeAt.set(p, changeCount); return { n: changeCount }; };
const outdated = (path: string, after: unknown) => typeof after === "number" && (changeAt.get(path) ?? 0) > after;
// (a change refused: the page shows its prompt for that path; `why` "changed": the permissions changed meanwhile)
__hooks.refused = (path, what, why) => postMessage({ fsRefused: path, what, why });
// A change outside what this document may change, asked of the person while the run waits (the write-wait design, SEC
// ruling of Nov 22, 2026): {fsAsk: {key, id, path, what, epoch}, buffer}, and the run waits on its own buffer as input()
// does (src/stdin-wait.ts: in slices, a Stop wins). A blocked worker takes no message, so the answer itself carries the
// whole new policy: the buffer holds {key, policy: {epoch, state, trees}}, and its holder (the page, or the runner's
// frame, or the engine) stores that epoch in the shared word BEFORE it writes the answer. It is adopted here, at once,
// only if it names this request, is a policy, is newer than both the one held and the epoch the request was made at,
// and the shared word holds exactly its epoch (a torn or stale answer: no). Anything else, end of input, or a Stop:
// not allowed. One request at a time, and only from a run, whose id it carries (the page answers only a request of the
// run in flight, never one of a run stopped or over); none without shared memory or outside a run (the refusal and the
// prompt go on as before), nor before the holder says it answers them ({fsAskable: true}: the notebook page only).
const ASK_MAX = 96 * 1024;
const ASK_TAG = Math.random().toString(36).slice(2, 10);
let askCount = 0, asking = false, askRun: number | null = null, askable = false, keepsFolders = false;
__hooks.ask = (path, what) => {
  if (!askable || !epochWord || !policySet || asking || askRun === null || !(R.INTR.buffer instanceof SharedArrayBuffer)) return "unavailable";
  asking = true;
  try {
    const buffer = new SharedArrayBuffer(8 + ASK_MAX);
    const key = `${ASK_TAG}.${++askCount}`;
    const from = Atomics.load(epochWord, 0);
    postMessage({ fsAsk: { key, id: askRun, path, what, epoch: from }, buffer });
    const got = waitForLine(buffer, R.INTR);
    if (typeof got !== "string") return "denied";
    let a: any = null;
    try { a = JSON.parse(got); } catch {}
    if (!a || typeof a !== "object" || a.key !== key) return "denied";
    const pol = policyOf(a.policy);
    if (!pol || pol.epoch <= from || pol.epoch <= (held?.epoch ?? 0) || Atomics.load(epochWord, 0) !== pol.epoch) return "denied";
    held = pol;
    pending = null;
    return "allowed";
  } finally {
    asking = false;
  }
};
// (where its files are withheld: whether one it doesn't have is there, asked the same way before it makes one. Where a run
// can't wait for the answer, the page keeps no such file, and says so)
const unseen = (path: string) => __hooks.ask!(path, "new") === "denied";
// What this document may change (confinement phase 2, write trees; design: PACKET-r3, the correctness review's and the hardening review's DESIGN
// CLEAR): the page sends {fsWrite: {epoch, state, trees}} before anything runs, and again at every change of it.
// - One word shared with whoever holds this worker (the page, or the runner's frame) holds only the epoch: the holder
//   stores the new epoch BEFORE it posts the policy, so a run in flight, at its next change, sees an epoch that isn't
//   the one of the policy it holds and refuses ("changed"), whatever the policy says, `on` included; a torn view (an
//   old policy with a new epoch, or a new one with the old epoch) always refuses.
// - A policy arriving is adopted only when the next run begins (runs.begin), or at once while nothing runs: what a cell
//   or callback already running may change never widens; a narrowing reaches it by the epoch.
// - No SharedArrayBuffer (files mode): the epoch is the newest delivered; the page ends the interpreter on a narrowing.
// - Never told (a board's or the console's interpreter, whose files the page keeps none of): writable, as before.
type Policy = { epoch: number; state: "on" | "off" | "scoped"; trees: string[] };
const epochWord = typeof SharedArrayBuffer === "function" && (globalThis as any).crossOriginIsolated ? new Int32Array(new SharedArrayBuffer(4)) : null;
let policySet = false, running = false, delivered = 0;
let held: Policy | null = null, pending: Policy | null = null;
function adopt() { if (pending) { held = pending; pending = null; } }
setWritable((p) => (policySet ? decide(held, epochWord ? Atomics.load(epochWord, 0) : delivered, p) : true));
__hooks.source = (origin) => sources.add(origin);
__hooks.read = (path, origin, missed) => {
  if (mine(path)) {
    if (missed && !reads.has(path)) missing.add(path);
    if (missed && withheld) look(path);
    if (!missed) missing.delete(path);
    reads.add(path);
  }
  // (the versions of the page's files whose own bytes the run read: the replay bundle carries only these, web/notebook/bundle-blobs.mjs)
  if (origin !== undefined) sources.add(origin);
};

// In the runner (web/runner/index.html) this worker has no network at all:
// its frame sends, as the first message, a broker (two SharedArrayBuffers),
// and a file it needs (the engine, a shared collection's file) is fetched by
// the page and copied through it, a chunk at a time, while this worker waits
// on Atomics.wait.  The page fetches only the interpreter's own files and the
// files it mounted.
const BROKERED = !!(globalThis as any).__SB_BROKERED__;
let brokerSet: () => void = () => {};
const brokered = new Promise<void>((r) => (brokerSet = r));
let ctrl: Int32Array | null = null, chunk: Uint8Array | null = null;
let viaBroker: ((url: string, again?: boolean) => Uint8Array) | null = null;
function fetchSync(url: string, again = false): Uint8Array {
  if (!viaBroker) throw new Error("no broker");
  return viaBroker(url, again);
}
function setBroker(b: { ctrl: SharedArrayBuffer; data: SharedArrayBuffer }) {
  ctrl = new Int32Array(b.ctrl);
  chunk = new Uint8Array(b.data);
  viaBroker = brokerFetcher(ctrl, chunk, (m) => postMessage(m), (globalThis as any).__sbBrokerWaitMs ?? BROKER_WAIT_MS);
  (globalThis as any).__SAGEBRUSH_FETCH_SYNC__ = fetchSync;
  brokerSet();
}

// A mode's library (web/lib-lazy.ts), fetched the first time it runs (a run
// waits for it; the page says "loading Sage…" if that takes a while), or
// when it is checked (without waiting).
const fetchBytes = async (url: string): Promise<ArrayBuffer | Uint8Array> => {
  if (BROKERED) {
    await brokered;
    return fetchSync(url).slice();
  }
  // (bounded between pieces of data: a request that stops never holds a run, web/stall-fetch.js)
  return fetchMoving(url);
};
const libLoading = (what: string | null) => postMessage({ libLoading: what });
onChunkInstalled((file) => postMessage({ libChunk: file }));
onOfflineMissing((m) => postMessage({ offlineMissing: m }));

// This interpreter's optional package set (web/pkgset-browser.ts): its index
// is fetched when the page sends {pkgset: S}, and runs wait for it; a set that
// can't be used is said once, and imports from it then fail saying why.  An
// index that couldn't be fetched (offline, its first visit's copy not kept) is
// not one that can't be used: it is asked for again at the next run, quietly.
let pkgsetReady: Promise<void> = Promise.resolve();
let pkgsetUnfetched: string | null = null;
const loadSet = (S: string) => {
  pkgsetUnfetched = null;
  pkgsetReady = useSet(S, fetchBytes).catch((e) => {
    if (e instanceof SetUnfetched) pkgsetUnfetched = S;
    else postMessage({ pkgsetError: String(e?.message ?? e).slice(0, 1024) });
  });
};
onPkgUse((digests) => postMessage({ pkgUsed: digests }));
// (the set's first use by an import: the page pins it in the notebook then, web/index.html)
onOptionalUse((S) => postMessage({ pkgsetUsed: S }));

/** The init message's limits, or the reason they are refused before any
 * parsing (the validator, lib/_limits.py, checks the rest). */
// Only {limits: null} means the defaults: an envelope that isn't
// {limits: text | null}, or limits that aren't text, are settings supplied
// wrongly, and refused like invalid ones, never taken as the defaults
// (the correctness review CORR-FF93-1).
const kind = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "an array" : typeof v === "object" ? "an object" : `a ${typeof v}`);
function initLimits(init: any): LimitsText | string {
  if (init === null || typeof init !== "object" || Array.isArray(init)) return `limits: the init message must be {limits: a JSON text or null}, not ${kind(init)}`;
  if (!Object.prototype.hasOwnProperty.call(init, "limits") || init.limits === undefined) return "limits: the init message has no limits (a JSON text, or null for the defaults)";
  const l = init.limits;
  if (l === null) return null;
  if (typeof l !== "string") return `limits: the limits must be a JSON text, not ${kind(l)}`;
  if (utf8Bytes(l) > LIMITS_MAX_BYTES) return `limits: the limits are larger than ${LIMITS_MAX_BYTES} bytes`;
  return { text: l, name: null };
}
const failed = (message: string) => {
  gate = "failed";
  failure = message;
  postMessage({ initFailed: message });
};

// A Terminal command (PR 3a (b1), web/term-run.ts): this worker runs that one command and answers {termDone}; the
// page terminates it then.  After the init, as every run: the session's runtime and limits first, then the mode's
// library.  A message that isn't one is refused whole.
let termStarted = false;
async function term(m: any) {
  const t = termMessageOf(m);
  if (!t || termStarted) return postMessage({ termRefused: termStarted ? "this worker has run its command" : "a malformed command" });
  termStarted = true;
  await session.ready;
  if (t.plan.mode !== "python") await prefetchMode(t.plan.mode, fetchBytes, libLoading);
  runCommand(t, (msg) => postMessage(msg));
}

self.onmessage = async (ev: MessageEvent) => {
  let m = ev.data;
  if (m.broker && BROKERED && !ctrl) return setBroker(m.broker);
  if (m.term !== undefined && m.init === undefined) {
    if (gate === "failed") return postMessage({ termRefused: `This engine's settings are invalid: ${failure}` });
    return term(m.term);
  }
  if (m.init !== undefined) {
    // (once: a second init, or any later reconfiguration, is refused)
    if (gate !== "awaiting-init") return postMessage({ initRefused: "this engine's limits are set already" });
    gate = "validating";
    const l = initLimits(m.init);
    if (typeof l === "string") {
      // (the session's runtime then never starts: runs waiting for it are refused)
      failed(l);
      refuseLimits(new Error(l));
      return;
    }
    giveLimits(l);
    return;
  }
  if (gate === "failed") {
    if (m.id !== undefined) {
      postMessage({ id: m.id, stream: "stderr", target: null, text: `This engine's settings are invalid: ${failure}; ask the site's administrator.\n` });
      postMessage({ id: m.id, done: true, ms: 0, error: true });
    }
    return;
  }
  if (m.pkgset !== undefined) {
    loadSet(String(m.pkgset));
    return;
  }
  // (the older form, {fsWritable: boolean}, still sent where nothing is scoped (the LaTeX editor's Run keeps its session
  // read-only with it): a policy of off or on, at the next epoch, taken as {fsWrite} is)
  // (the page can answer a change a run waits on (the notebook page's prompt): asked only once it says so; any other
  // holder (an agent's run, the LaTeX editor's) never answers one, and its refusals go on as before, at once)
  if (typeof m.filesWithheld === "boolean") {
    withheld = m.filesWithheld;
    __hooks.looked = withheld ? look : null;
    __hooks.unseen = withheld ? unseen : null;
    return;
  }
  // (this page keeps folders too, those made, removed and renamed; another isn't told of them)
  if (m.fsFolders === true) {
    keepsFolders = true;
    __hooks.folder = (path, present) => { if (mine(path) && !scratch(path)) postMessage({ fsFolder: path, present }); };
    return;
  }
  if (m.fsAskable === true) {
    askable = true;
    return;
  }
  if (typeof m.fsWritable === "boolean") {
    const next = Math.max(held?.epoch ?? 0, pending?.epoch ?? 0, epochWord ? Atomics.load(epochWord, 0) : delivered) + 1;
    m = { fsWrite: { epoch: next, state: m.fsWritable ? "on" : "off", trees: m.fsWritable ? ["/"] : [] } };
  }
  if (m.fsWrite !== undefined) {
    const pol = policyOf(m.fsWrite);
    if (!policySet) {
      policySet = true;
      // (a rename told as one change, which the page admits whole: only to a page that keeps this document's files)
      __hooks.renamed = (from, to, changes, dirs) => {
        const sent = held?.state === "on" ? changes : changes.filter(([p]) => !scratch(p));
        for (const [p] of sent) if (mine(p)) writes.add(p);
        if (keepsFolders && dirs.length ? !(scratch(from) && scratch(to)) : sent.length) postMessage({ fsRename: { from, to, changes: sent, ...(keepsFolders ? { dirs } : {}) }, ...numbered(sent.map(([p]) => p)) });
      };
    }
    if (!pol) { held = pending = null; return; } // (malformed: fail closed until a good one is adopted)
    if (!epochWord) delivered = pol.epoch;
    // (the first policy comes before the holder has this word (the ready message hands it over): raised here to the
    // policy's epoch, never lowered; every later one, the holder stored first)
    else if (Atomics.load(epochWord, 0) < pol.epoch) Atomics.store(epochWord, 0, pol.epoch);
    pending = pol;
    if (!running) adopt();
    return;
  }
  if (m.startDir !== undefined) {
    // (the notebook's own folder: the working folder and sys.path[0], as Jupyter runs a notebook (Nov 4 ruling), so it
    // opens and imports what is beside it; set as it arrives: the page sends it in onStart, which every run and
    // question waits for (web/notebook/worker-kernel.js), and it holds even sent before the init)
    const d = startDirOf(m.startDir);
    if (d === null) return;
    startIn(d);
    ownDir = d;
    const sys = R.importModule("sys");
    if (sys.path[0] !== d) sys.path.unshift(d);
    return;
  }
  if (m.projectFiles === true) {
    // (a notebook inside a cocalc.ai project, the Jan 4 plan's S10: every path but the scratch trees is the project's,
    // each operation asked of the page as input() asks for a line, on a buffer of its own (web/file-relay.ts); nothing
    // of the project is kept here.  Once, before any run; with no shared memory, every operation is refused (AWAY).
    // Answered {projectFilesOn}: the page says it before anything runs, and runs nothing without shared memory until then)
    if (projectMode) return;
    mediate(canWait ? relayChannel((x) => postMessage(x), R.INTR) : away(AWAY), () => {
      consumeCtrlC(R.INTR);
      return raise(T.KeyboardInterrupt);
    });
    postMessage({ projectFilesOn: canWait });
    projectMode = true;
    listingEpoch.n++;
    return;
  }
  if (m.liveRoots !== undefined) {
    // (an agent's Python in the Agents page: these folders are the page's (/cloud, My files), each operation on them asked
    // of the page on the channel a project's use; every other path stays this worker's own. Once, never with a project's,
    // and only with shared memory: without, every operation there is refused in words. Answered {liveRootsOn}, so the
    // page knows)
    const roots = Array.isArray(m.liveRoots) ? m.liveRoots.filter((x: unknown) => typeof x === "string" && startDirOf(x) !== null && x !== "/") : [];
    if (!projectMode && !liveRootsMode && roots.length > 0) {
      mediate(canWait ? relayChannel((x) => postMessage(x), R.INTR) : away("Python can't reach the person's files in this browser"), () => {
        consumeCtrlC(R.INTR);
        return raise(T.KeyboardInterrupt);
      }, roots, m.livePlaces ?? {});
      liveRootsMode = true;
      listingEpoch.n++;
    }
    postMessage({ liveRootsOn: liveRootsMode && canWait });
    return;
  }
  if (m.fsDir !== undefined) {
    changedModules.add(m.fsDir);
    return putDir(m.fsDir, m.present);
  }
  if (m.files) {
    for (const p of m.folders ?? []) putDir(p, true);
    loadFiles(m.files.filter(([p]: [string]) => !outdated(p, m.after)));
    if (m.given !== undefined) postMessage({ filesGiven: m.given });
    return;
  }
  if (m.fsStale !== undefined) return stale(m.fsStale);
  if (m.fsPut !== undefined) {
    if (outdated(m.fsPut, m.after)) return;
    if (m.fsPut.endsWith(".py")) changedModules.add(m.fsPut);
    return putFile(m.fsPut, m.data, typeof m.tok === "string" ? m.tok : undefined);
  }
  if (m.mount) return mount(m.mount);
  const mode = modeOfFlags(m);
  if (mode) {
    const p = prefetchMode(mode, fetchBytes, libLoading);
    // (a run, and the questions that load the language first: Tab, check, a
    // warm-up, X1; the session's admission comes after this await)
    if (m.code !== undefined || m.complete !== undefined || m.check !== undefined || m.warm !== undefined) {
      try {
        await p;
      } catch (e: any) {
        // (its library didn't load, a chunk's fetch having stalled: a run says so and ends, a question is answered
        // as not asked; nothing waits for good)
        if (m.id === undefined) return;
        if (m.code === undefined) return postMessage({ id: m.id, skipped: true });
        postMessage({ id: m.id, stream: "stderr", target: null, text: `${String(e?.message ?? e)}\n` });
        return postMessage({ id: m.id, done: true, ms: 0, error: true });
      }
    } else p.catch(() => {});
  }
  if (m.warm !== undefined && m.ahead === true && mode) {
    // (the page is idle: the next module's files are fetched in one request and imported in the next, so a cell run
    // meanwhile goes first; without them nothing is imported here, never by the import's own synchronous fetch. In the
    // runner a fetch holds this worker, so the page is told the files first, `need`, and has them when it asks again,
    // `got`: web/notebook/runner-worker.js early)
    const need = BROKERED && m.got !== true ? chunkUrls(session.aheadFiles(mode)) : [];
    if (need.length) return postMessage({ id: m.id, warmed: mode, ahead: 1, need, mode, modeReady: true });
    const got = await prefetchFiles(session.aheadFiles(mode), fetchBytes);
    if (got !== "here") return postMessage({ id: m.id, warmed: got === "fetched" ? mode : null, ahead: got === "fetched" ? 1 : 0, mode, modeReady: true });
  }
  if (m.code !== undefined) {
    // (inside a project, its folders can change between runs, elsewhere: the import search lists them again)
    if (projectMode || liveRootsMode) listingEpoch.n++;
    if (pkgsetUnfetched !== null) loadSet(pkgsetUnfetched);
    await pkgsetReady;
    await prefetchFor(m.code, fetchBytes);
  }
  try {
    await session.handle(m);
    // (a run that imported numpy: engine/nd's module is compiled now, while the worker is idle, so linear algebra's
    // first call only instantiates it; the same bits as without, src/runtime/nd.ts)
    if (m.code !== undefined && ndWarmAsked()) setTimeout(() => void ndWarm(fetchBytes), 0);
  } catch (e) {
    // (the session never became ready: its limits are invalid)
    if (gate !== "failed") throw e;
    if (m.id !== undefined) {
      postMessage({ id: m.id, stream: "stderr", target: null, text: `This engine's settings are invalid: ${failure}; ask the site's administrator.\n` });
      postMessage({ id: m.id, done: true, ms: 0, error: true });
    }
  }
};
// The interrupt flag, shared with the page when it is cross-origin isolated
// (Stop then raises KeyboardInterrupt here instead of restarting the worker).
const interrupt = typeof SharedArrayBuffer === "function" && R.INTR.buffer instanceof SharedArrayBuffer ? R.INTR.buffer : null;
// and the progress slots, which the page can read while a run holds this
// thread (R.progress.snapshot()'s layout, src/runtime/progress.ts)
const progressSlots = interrupt && R.progress.buffer.buffer instanceof SharedArrayBuffer ? R.progress.buffer.buffer : null;
// ready once the interpreter is: `startup` is the clock values read until
// then (recorded, or replayed), `seeded` whether the entropy is reproducible
session.ready.then(
  () => {
    if (gate === "failed") return;
    gate = "ready";
    // (context: what this worker itself sees, for the app's self-test report)
    postMessage({ ready: true, version: (globalThis as any).__SAGEBRUSH_VERSION__, interrupt, progress: progressSlots, epoch: epochWord?.buffer ?? null, seeded: replayEnv.seeded, startup: replayEnv.endStartup(), context: { isolated: (self as any).crossOriginIsolated, sab: typeof SharedArrayBuffer } });
  },
  (e) => gate !== "failed" && failed(String(e?.message ?? e).slice(0, 1024)),
);
