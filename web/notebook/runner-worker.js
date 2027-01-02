// The interpreter in the runner (web/runner/index.html; design/runner.md): a
// drop-in for `new Worker("sagebrush-worker.js")` that puts the worker inside
// an <iframe sandbox="allow-scripts">, whose origin is opaque and which has no
// network, so code that escaped Python's sandbox would have no storage, no
// page and no way to send anything anywhere.
//
//   new WorkerKernel({ createWorker: () => new RunnerWorker("/runner/", { name }) })
//
// This page fetches what the interpreter needs (its script, its engine and
// Python library, and the shared files it was told to mount) and hands
// the bytes over; nothing else.  Messages are relayed through the frame (page
// <-> frame by a MessagePort, frame <-> worker).  The interrupt flag stays in
// the frame, so Stop is a message (interrupt()).
//
// With `fallback` (a function making a plain worker), a frame that doesn't
// answer within a few seconds is given up for that worker: offline, the
// frame can't load (a service worker doesn't serve a sandboxed frame), and
// the notebook page still works with the user's own notebooks.  A page
// running someone else's code (a shared collection) gives no fallback.
// Nothing asked of the runner runs in the fallback by itself: what was
// waiting for it (a run, a question) is answered as not run, saying so, and
// only what is asked after that, as the person runs it again, runs there
// (the correctness review's CORR-CAP-4).  What isn't code (the files, the libraries) is
// given to it as it was to the runner.  With `handOver` too, a frame that
// never answered, offline say, was given nothing: what waited for it goes to the
// fallback as it was, a run too (the page's fallback then decides whose code
// runs there and what is asked first: notebook/page-kernel.ts).

/** What a run waiting for the runner is told when the runner is given up. */
export const NOT_RUN = "This code wasn't run: the sandboxed runner didn't start, and code doesn't run outside it by itself. Run it again to run it in this page's own interpreter.\n";

import { FILES_RUNNER } from "./files-runner.js";
import { fetchMoving, fetchMovingRetried } from "../stall-fetch.js";
import { Downloads, fileName } from "./download.js";

// A package set's index or chunk (pkgset/<sha256>.json, pkg/<sha256>.json). While a service worker controls the page,
// web/sw.js fetches these itself and answers any failure with 504, a redirect too, so the page can't tell a redirect
// from a dropped connection: those get the one try they had before the retry (#5437 review), and web/sw.js tries a 5xx
// or 429 for them again itself (pkgFetchRetried, #5847); every other URL, and these without a service worker, are tried
// again for a passing failure (web/stall-fetch.js fetchMovingRetried).
const SW_PACKAGE = /\/(?:pkg|pkgset)\/[0-9a-f]{64}\.json$/;
/** Whether the page's fetch of `raw` for the runner is tried again; `controlled`: a service worker controls the page. */
export const retriedFetch = (raw, controlled) => !(controlled && SW_PACKAGE.test(new URL(raw).pathname));
/** Whether a service worker controls this page: false where reading navigator.serviceWorker throws (a sandboxed
 *  frame's opaque origin, SecurityError), as no service worker can control one there. */
export function swControlled() {
  try { return !!globalThis.navigator?.serviceWorker?.controller; } catch { return false; }
}

// the files the runner may have the page fetch for its worker, exactly (G-10): the engine and the PNG module
// with their ?h=, the Python library's chunks (web/lib-lazy.ts) and the pinned zone data's index, as the build
// lists them (web/runner-fetch.mts, __SB_RUNNER_FETCH__); and the zone files that index lists, once its bytes
// have the build's SHA-256 and pass parseTzIndex. A bundle without the list allows nothing.
/* global __SB_RUNNER_FETCH__ */
// (one reference to the define, so the build writes the list once: a `typeof` guard is a second reference, and the
// bundler writes the whole list at each; unbuilt, as the unit test imports it, the name is undefined and throws)
let RUNNER_FETCH;
try { RUNNER_FETCH = __SB_RUNNER_FETCH__; } catch { RUNNER_FETCH = { files: [], sizes: [], tzIndex: null, algosIndex: null }; }

/** The zone data's index (web/tzdata-chunks.mts), read by a closed grammar: the set of its packs' paths
 * (lib/tzdata/<sha>.tzif, each some zones' files), or null for anything else. Each bound is its own check (G-10 plan r2.3). */
export function parseTzIndex(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 262144) return null;
  let o;
  try {
    o = JSON.parse(new TextDecoder("utf-8").decode(bytes));
  } catch {
    return null;
  }
  const plain = (x) => x !== null && typeof x === "object" && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype;
  if (!plain(o)) return null;
  const keys = Object.keys(o);
  if (keys.length !== 3 || !["format", "version", "zones"].every((k) => keys.includes(k))) return null;
  if (o.format !== "sagebrush-tzdata") return null;
  if (typeof o.version !== "string") return null;
  if (o.version.length < 1 || o.version.length > 32) return null;
  if (!/^[0-9A-Za-z._-]+$/.test(o.version)) return null;
  if (!plain(o.zones)) return null;
  const names = Object.keys(o.zones);
  if (names.length < 1) return null;
  if (names.length > 2000) return null;
  const set = new Set();
  for (const name of names) {
    if (!/^[A-Za-z0-9_+./-]+$/.test(name)) return null;
    if (name.length < 1 || name.length > 64) return null;
    if (name.includes("..")) return null;
    if (name.startsWith("/")) return null;
    const v = o.zones[name];
    if (typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v)) return null;
    set.add(`lib/tzdata/${v}.tzif`);
  }
  return set;
}

/** The packs' index (web/algos-chunk.mts), read by a closed grammar: the set of the paths of the modules and of the Python
 * files it lists (lib/algos/<sha256>.wasm and .json), or null for anything else. */
export function parseAlgosIndex(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 1048576) return null;
  let o;
  try {
    o = JSON.parse(new TextDecoder("utf-8").decode(bytes));
  } catch {
    return null;
  }
  const plain = (x) => x !== null && typeof x === "object" && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype;
  if (!plain(o) || Object.keys(o).sort().join() !== "areas,code,format,python" || o.format !== "sagebrush-algos" || typeof o.code !== "string") return null;
  const set = new Set();
  for (const [list, name, type] of [[o.areas, /^[a-z][a-z0-9]{0,31}$/, "wasm"], [o.python, /^_packs\/[a-z_][a-z0-9_]{0,63}\.py$/, "json"]]) {
    if (!plain(list) || Object.keys(list).length > 2000) return null;
    for (const [k, v] of Object.entries(list)) {
      if (!name.test(k) || typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v)) return null;
      set.add(`lib/algos/${v}.${type}`);
    }
  }
  return set;
}

/** The least time between two requests past the browser's cache for one file, in this page (fetchFor). */
export const ASK_AGAIN_MS = 10000;
// (the files asked of the server past the browser's cache, as their first answer had the wrong bytes: each file's last
// time. The page's, not an interpreter's: a restarted one doesn't start the count anew)
const asked = new Map();
/** Whether `url` may be asked for past the browser's cache now, and that it then is. */
function askAgain(url, now = Date.now()) {
  for (const [u, t] of asked) if (now - t >= ASK_AGAIN_MS) asked.delete(u);
  return !asked.has(url) && !!asked.set(url, now);
}
const TOO_SOON = `the server was asked for it again less than ${ASK_AGAIN_MS / 1000} s ago; run it again in a moment`;
/** Why a fetch failed, as the interpreter is told: an HTTP status, a stall, or this file's own words; else nothing. */
const whyNot = (e) => (typeof e?.status === "number" ? `HTTP ${e.status}` : e?.stalled || e?.said ? String(e.message) : undefined);
const refused = (message) => Object.assign(new Error(message), { said: true });

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** A package set's index (src/pkgset.ts), whose bytes already have the id the page pinned: the pkg/<sha256>.json
 * chunks its Python packages pin (source and precompiled), or null if one isn't a pin.  (The worker admits the
 * index itself, fully; this only decides which URLs the page fetches.  A js package's chunk is the terminal's.) */
export function parsePkgsetIndex(bytes) {
  try {
    const set = new Set();
    for (const p of Object.values(JSON.parse(new TextDecoder().decode(bytes)).packages))
      if (!p.js)
        for (const r of [p.src, ...Object.values(p.pre)]) {
          if (!/^[0-9a-f]{64}$/.test(r.sha256)) return null;
          set.add(`pkg/${r.sha256}.json`);
        }
    return set;
  } catch {
    return null;
  }
}

// Files mode: the runner for a page that has the engine's files itself (a
// board downloaded as one HTML file).  A file:// page is never cross-origin
// isolated, so there is no SharedArrayBuffer and no broker: the frame (a
// srcdoc of its own, opaque, sandboxed) makes blob: URLs of the files, and
// the worker reads them (the engine and the library's chunks by synchronous
// XHR or fetch; __SB_FILES__ in web/worker.ts, web/lib-lazy.ts).  Its policy allows no
// network but those blob: URLs.  No interrupt flag: Stop restarts the
// worker.  (A srcdoc frame also inherits its parent's policy: the page must
// allow its inline script, as a downloaded file, with no policy, does, and
// the frame other sites show a board in does by its hash: files-runner.js.)
export class RunnerWorker {
  /**
   * @param {string} src the runner page's URL
   * @param {{name?: string, fallback?: () => any, handOver?: boolean, files?: Record<string, ArrayBuffer>, notRun?: string, open?: (url: string) => Promise<ArrayBuffer | null>}} [o]
   *   the worker's name (TimeTravel replay's parameters); a plain worker to use
   *   if the frame doesn't answer; or, with src null, the engine's files
   *   themselves (sagebrush-worker.js, sagebrush-engine.wasm and the
   *   library's chunks, lib/...), for files mode; and what a run held when
   *   the fallback is given says it wasn't run (NOT_RUN unless given); open: the bytes of a mounted file this page has another way
   *   than from its address (a private link's, sealed there), or null; a buffer of its own, moved to the interpreter
   */
  constructor(src, { name = "", fallback, handOver = false, files, notRun = NOT_RUN, open } = {}) {
    this.open = open;
    this.onmessage = null;
    this.onerror = null;
    this.queue = [];
    this.port = null;
    this.interruptible = false;
    this.closed = false;
    // (the page's fetches for this runner end with it, retries included: web/stall-fetch.js fetchMovingRetried)
    this.fetches = new AbortController();
    // (what it waits for, said by the page while it is on its way: web/notebook/download.js)
    this.ondownload = null;
    this.down = new Downloads((s) => this.ondownload?.(s));
    this.sizes = new Map();
    this.given = new Set();
    this.inner = null;
    // (whether the interpreter has said anything: until then, what was sent
    // is kept in the queue too, for a fallback to be given)
    this.alive = false;
    this.keep = !!fallback;
    this.watchdog = null;
    const giveUp = () => {
      if (this.alive || this.closed || this.inner || !fallback) return;
      console.warn("sagebrush: the runner did not start; Python runs in a plain worker");
      clearTimeout(this.timer);
      clearTimeout(this.watchdog);
      const given = !!this.port;
      this.port?.close();
      this.port = null;
      this.down.close();
      this.frame.remove();
      const w = (this.inner = fallback());
      w.onmessage = (e) => this.onmessage?.(e);
      w.onerror = (e) => this.onerror?.(e);
      // (what isn't code given to it; what is, answered as not run: it runs there only as it is
      // asked again)
      const held = [];
      for (const m of this.queue) {
        if ((given || !handOver) && m && typeof m === "object" && m.id !== undefined) held.push(m);
        else w.postMessage(m);
      }
      this.queue = [];
      for (const m of held) {
        const say = (d) => this.onmessage?.({ data: d });
        if (m.code !== undefined || m.interact !== undefined) {
          say({ id: m.id, stream: "stderr", text: notRun });
          say({ id: m.id, done: true, error: true, ms: 0 });
        } else say({ id: m.id, skipped: true });
      }
    };
    this.timer = fallback ? setTimeout(giveUp, 10000) : null;
    // a frame that answered but whose interpreter says nothing once it has
    // something to do (a browser where the worker can't start in it: WebKit)
    this.watch = () => {
      if (fallback && !this.alive && !this.watchdog) this.watchdog = setTimeout(giveUp, 8000);
    };
    // what the interpreter may ask this page to fetch: its own files under
    // base, and the files it was told to mount (by URL); in files mode,
    // nothing: it has its files already, and this page fetches nothing for
    // it (SEC-CAC-1)
    const runner = new URL(src ?? "about:blank", location.href);
    this.base = files ? null : new URL("../", runner).href;
    this.mounted = new Set();
    // (the exact URLs, each in its canonical form; the zones join once their index has been checked)
    this.allowed = new Set(this.base ? RUNNER_FETCH.files.map((f, i) => { const u = new URL(f, this.base).href; this.sizes.set(u, RUNNER_FETCH.sizes?.[i] ?? null); return u; }) : []);
    // (the indexes the runner checks, by exact URL: [the SHA-256 their bytes must have, their grammar]; the zone
    // data's, from the build, and the optional package set's the page pins; the files they list join `zones`)
    this.indexes = new Map();
    if (this.base && RUNNER_FETCH.tzIndex) this.indexes.set(new URL(RUNNER_FETCH.tzIndex.file, this.base).href, [RUNNER_FETCH.tzIndex.sha256, parseTzIndex]);
    if (this.base && RUNNER_FETCH.algosIndex) this.indexes.set(new URL(RUNNER_FETCH.algosIndex.file, this.base).href, [RUNNER_FETCH.algosIndex.sha256, parseAlgosIndex]);
    this.zones = new Set();
    // (library files fetched before the interpreter asks for them, by URL: early)
    this.ahead = new Map();
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => {
      const d = e.data;
      if (!d || typeof d !== "object" || this.closed) return;
      if (d.runnerReady) {
        if (this.inner) return;
        clearTimeout(this.timer);
        this.port = ch.port1;
        for (const m of this.queue) this.port.postMessage(m, this.transfers?.get(m) ?? []);
        if (!fallback) this.queue = [];
        else if (this.queue.length) this.watch();
        return;
      }
      // (an error before the interpreter said anything: it didn't start)
      if (typeof d.runnerError === "string" && !this.alive && fallback) return giveUp();
      if (!this.alive) {
        this.alive = true;
        clearTimeout(this.watchdog);
        this.queue = [];
      }
      if (typeof d.runnerFetch === "number") return void this.fetchFor(d.runnerFetch, d.url, d.again === true);
      if (typeof d.runnerError === "string") return this.onerror?.({ message: d.runnerError });
      if (Array.isArray(d.libFiles)) this.plan(String(d.libLoading), d.libFiles);
      if (d.libLoading === null) this.down.what = undefined;
      if (d.ready) this.interruptible = !!d.interruptible;
      // (the answer of a step read ahead is passed on once its files are here; what else the interpreter says is not held)
      if (Array.isArray(d.need)) return void this.early(d.need).then((ok) => this.closed || this.onmessage?.({ data: ok ? d : { ...d, ahead: 0 } }));
      this.onmessage?.({ data: d });
    };
    const f = (this.frame = document.createElement("iframe"));
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("aria-hidden", "true");
    f.tabIndex = -1;
    f.style.display = "none";
    if (files) {
      f.srcdoc = FILES_RUNNER;
      f.addEventListener("load", () => f.contentWindow?.postMessage({ sagebrushRunnerFiles: 1, name, files }, "*", [ch.port2]), { once: true });
      document.body.appendChild(f);
      return;
    }
    f.setAttribute("allow", "cross-origin-isolated");
    f.src = runner.href;
    // (while its script is still coming, a frame that hasn't loaded isn't given up: on a slow connection the two share it)
    let loaded = false;
    const script = this.script(() => {
      if (loaded || !this.timer || this.inner || this.closed) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(giveUp, 10000);
    });
    script.catch(() => {});
    // (the frame's origin is opaque, so "*" is the only target that reaches
    // it; what it carries, the port, is only useful to that frame)
    f.addEventListener("load", async () => {
      loaded = true;
      clearTimeout(this.timer);
      try {
        const text = await script;
        if (this.closed || this.inner) return;
        // (a frame that loaded but doesn't answer is an error page: offline, say. Counted from when it has its script: a
        // slow connection may take longer than this over the script itself)
        if (fallback) this.timer = setTimeout(giveUp, 3000);
        f.contentWindow?.postMessage({ sagebrushRunner: 1, name, base: this.base, script: text }, "*", [ch.port2]);
      } catch (e) {
        // (not this runner's to say once it is given up or closed: a fallback
        // runs now, CORR-FED-2; before that, with one, it is given up)
        if (this.closed || this.inner) return;
        if (fallback) return giveUp();
        this.onerror?.({ message: String(e?.message ?? e) });
      }
    }, { once: true });
    document.body.appendChild(f);
  }
  /** The interpreter's script, counted as it comes; `moved`: told at each piece. */
  async script(moved) {
    const url = new URL("sagebrush-worker.js", this.base).href, there = this.down.ask(url);
    try {
      return new TextDecoder().decode(await this.counted(fetchMoving, url, {}, undefined, moved));
    } catch (e) {
      throw typeof e?.status === "number" ? new Error(`the interpreter could not be loaded (HTTP ${e.status})`) : e;
    } finally {
      there();
    }
  }
  /** `get` (fetchMoving or fetchMovingRetried) of `raw` for the interpreter, counted, and begun anew when the person asks. */
  async counted(get, raw, init, anew, moved) {
    // (through a service worker a package comes whole, checked there first: nothing to count before its end)
    const whole = swControlled() && SW_PACKAGE.test(new URL(raw).pathname);
    const mounted = this.mounted.has(raw);
    for (;;) {
      const ac = new AbortController(), all = this.fetches.signal;
      if (all.aborted) throw all.reason;
      const relay = () => ac.abort(all.reason);
      all.addEventListener("abort", relay, { once: true });
      let again = false;
      const it = this.down.begin(raw, { size: this.sizes.get(raw) ?? null, name: mounted ? "a file" : fileName(raw), first: !mounted, whole, again: () => { again = true; ac.abort(new Error("asked for again")); } });
      const own = { ...init, signal: ac.signal };
      let n0 = 0;
      const got = (n, r) => {
        // (a size the build didn't list: the length of an answer that isn't compressed; a compressed one's is the packed length)
        if (n0 === 0 && !whole && !this.sizes.get(raw) && !r.headers.get("content-encoding")) it.size(Number(r.headers.get("content-length")) || null);
        it.got((n0 = n));
        moved?.();
      };
      try {
        const u = await (get === fetchMoving ? fetchMoving(raw, own, undefined, got) : get(raw, own, { moved: got }));
        it.end();
        return u;
      } catch (e) {
        // (past the browser's cache, which would have it wait for the request that stopped)
        if (again && !all.aborted) { anew?.(); init = { ...init, cache: "reload" }; continue; }
        it.end();
        throw e;
      } finally {
        all.removeEventListener("abort", relay);
      }
    }
  }
  /** How many of the milliseconds since `t0` it waited for files this page fetched: not its code's time. */
  downloadMs(t0) { return this.down.waitedMs(t0); }
  /** Every file on its way asked for anew: the person's "Try again" for a download that stopped. */
  retryDownload() { this.down.again(); }
  /** A language's files, all it will ask for one after another (web/worker.ts libLoading): fetched together now. */
  plan(name, urls) {
    const todo = [...new Set(urls.slice(0, 64))].filter((u) => typeof u === "string" && this.allowed.has(u) && !this.given.has(u));
    this.down.what = name;
    for (const u of todo) if (!this.ahead.has(u)) this.ahead.set(u, this.fetchAhead(u, true));
  }
  /** `planned`: a failure is kept, with the promise's `over`: one that came while the interpreter waited is its answer (askFor). */
  fetchAhead(u, planned = false) {
    const p = this.counted(fetchMovingRetried, u, { redirect: "error", credentials: "omit", referrerPolicy: "no-referrer" }).catch((e) => { if (planned) p.over = true; return planned ? { failed: e } : null; });
    return p;
  }
  /** The bytes at `raw`, a URL fetchFor allowed, in a buffer of their own; `reload`: past the browser's cache, one try. */
  async askFor(raw, reload) {
    // (bounded between pieces of data, as the plain worker's own fetches, and tried twice more for a 5xx or 429,
    // unless the service worker answers it: retriedFetch, web/stall-fetch.js; a redirect is refused and never asked
    // again)
    const get = !reload && retriedFetch(raw, swControlled()) ? fetchMovingRetried : fetchMoving;
    // (the service worker's own tries again end when this runner's fetches do, or when this fetch failed (its stall
    // bound, say): nobody waits for its answer then.  It is told, as Chromium doesn't pass the abort on to it;
    // web/sw.js pkgGiveUps)
    const giveUp = () => { try { navigator.serviceWorker.controller?.postMessage({ pkgGiveUp: raw }); } catch {} };
    if (get === fetchMoving) this.fetches.signal.addEventListener("abort", giveUp, { once: true });
    // (a file read ahead is given once, and never to `reload`: its bytes are the ones found wrong)
    const ahead = reload ? null : this.ahead.get(raw), waited = !ahead?.over;
    let u = await ahead;
    this.ahead.delete(raw);
    try {
      if (u?.failed) {
        if (waited) throw u.failed;
        u = null;
      }
      if (!u) u = await this.counted(get, raw, { redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", ...(reload ? { cache: "reload" } : {}) }, get === fetchMoving ? giveUp : undefined);

    } catch (e) {
      if (get === fetchMoving) giveUp();
      throw e;
    } finally {
      this.fetches.signal.removeEventListener("abort", giveUp);
    }
    this.given.add(raw);
    // (its own buffer when the bytes fill it, as one piece does: no copy of a 13.6 MB chunk)
    return u.byteOffset === 0 && u.byteLength === u.buffer.byteLength ? u.buffer : u.slice().buffer;
  }
  /** Fetch library files the interpreter will ask for (web/worker.ts `need`), only those it may (allowed); whether all
   * could be had. They are kept until it asks, or until the next such request: the interpreter waits for a file it
   * asks for, and a cell run meanwhile would wait with it. */
  async early(urls) {
    for (const u of this.ahead.keys()) if (!urls.includes(u)) this.ahead.delete(u);
    if (!urls.every((u) => this.allowed.has(u))) return false;
    for (const u of urls) if (!this.ahead.has(u)) this.ahead.set(u, this.fetchAhead(u));
    return (await Promise.all(urls.map((u) => this.ahead.get(u)))).every(Boolean);
  }
  async fetchFor(id, url, again = false) {
    let bytes = null, why;
    const there = this.down.ask(String(url));
    try {
      // (only a request already in its canonical form, and exactly one of the allowed URLs, the checked zones or
      // the mounted files: nothing the interpreter could vary, a query, a fragment, a dot segment, gets through)
      const raw = String(url);
      const ix = this.indexes.get(raw);
      if (this.base && raw === new URL(raw).href && (this.allowed.has(raw) || ix || this.zones.has(raw) || this.mounted.has(raw))) {
        // (one request past the browser's cache for a file in ASK_AGAIN_MS, so the interpreter can't have this page ask the
        // server over and over, and a cell run again later can still get a file the server has put right;
        // `again`: the interpreter's word that the first answer had the wrong bytes; too soon, nothing is asked: the
        // browser's cache would only give the same bytes)
        // (a private link's file: sealed at its address, and opened by the page, which has the key)
        const own = this.open && this.mounted.has(raw) ? await this.open(raw) : null;
        if (!own && again && !askAgain(raw)) throw refused(TOO_SOON);
        bytes = own ?? await this.askFor(raw, again);
        // (an index is checked here, so asked for again here)
        const good = async () => hex(await crypto.subtle.digest("SHA-256", bytes)) === ix[0];
        if (ix && !(await good())) {
          const wrong = "its bytes don't have the SHA-256 they must have";
          if (again) throw refused(`${wrong} (tried twice)`);
          if (!askAgain(raw)) throw refused(`${wrong}; ${TOO_SOON}`);
          bytes = await this.askFor(raw, true).catch((e) => { throw refused(`${wrong}; asked for again, which failed: ${whyNot(e) ?? "no answer"}`); });
          if (!(await good())) throw refused(`${wrong} (tried twice)`);
        }
        if (ix) {
          // (an index: its bytes must have its SHA-256, then its grammar; the files it lists are admitted all at
          // once, before the index is answered, so the interpreter's next request, one of them, finds them)
          const set = ix[1](new Uint8Array(bytes));
          if (set === null) throw refused("it isn't an index this page can read");
          for (const f of set) this.zones.add(new URL(f, this.base).href);
        }
      }
    } catch (e) {
      bytes = null;
      // (a reason for the build's and the package set's own files only, never for a mounted one)
      if (!this.mounted.has(String(url))) why = whyNot(e);
    } finally {
      there();
    }
    if (this.closed) return;
    this.port?.postMessage({ runnerFetched: id, url, bytes, ...(why === undefined ? {} : { why }) }, bytes ? [bytes] : []);
  }
  // (`transfer`: buffers moved with the message, kept with it while it waits for the frame; never with a fallback, which
  // may need the message again)
  postMessage(m, transfer = []) {
    if (this.inner) return this.inner.postMessage(m);
    if (this.keep) transfer = [];
    // (a shared collection's files: the interpreter may ask for these)
    if (m && Array.isArray(m.mount)) for (const [, r] of m.mount) if (r && typeof r.url === "string") this.mounted.add(new URL(r.url).href);
    // (the package set this interpreter uses, one for its life as in the worker: its index the page may fetch)
    if (m && /^[0-9a-f]{64}$/.test(m.pkgset) && this.base && !this.pkgset) this.indexes.set(new URL(`pkgset/${(this.pkgset = m.pkgset)}.json`, this.base).href, [m.pkgset, parsePkgsetIndex]);
    if (!this.port) { if (transfer.length) (this.transfers ??= new Map()).set(m, transfer); return void this.queue.push(m); }
    this.port.postMessage(m, transfer);
    if (!this.alive && this.keep) {
      // (kept for a fallback, until the interpreter answers)
      this.queue.push(m);
      this.watch();
    }
  }
  /** Stop the run with this id (KeyboardInterrupt), if the frame has the flag. */
  get interrupt() {
    if (this.inner) return this.inner.interrupt;
    return this.interruptible ? (id) => this.postMessage({ runnerInterrupt: id }) : undefined;
  }
  /** Ask the run in flight for the output it has written (the flush request), if the frame has the flag. */
  get flush() {
    if (this.inner) return this.inner.flush;
    return this.interruptible ? () => this.postMessage({ runnerFlush: 1 }) : undefined;
  }
  terminate() {
    this.closed = true;
    this.fetches.abort(new Error("the runner was closed"));
    this.down.close();
    this.ahead.clear();
    clearTimeout(this.timer);
    clearTimeout(this.watchdog);
    this.inner?.terminate();
    this.port?.close();
    this.frame.remove();
  }
}
