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
// With `fallback` (a function making a plain worker), a frame whose page can't
// be had is given up for that worker: offline, the frame can't load (a
// service worker doesn't serve a sandboxed frame), and the notebook page
// still works with the user's own notebooks.  Only then: the frame's page
// says it is here before anything else (web/runner/index.html), and from
// then on there is no fallback.  However long the interpreter takes to
// download or start, it is waited for (Stop ends the wait); an error before
// its first word is said, and what waited is answered as not run (fail).
// A page running someone else's code (a shared collection) gives a fallback
// that runs nothing.
// Nothing asked of the runner runs in the fallback by itself: what was
// waiting for it (a run, a question) is answered as not run, saying so, and
// only what is asked after that, as the person runs it again, runs there
// (the correctness review's CORR-CAP-4).  What isn't code (the files, the libraries) is
// given to it as it was to the runner.  A fallback that asks the person before
// it runs anything (its `asks`: notebook/page-kernel.ts) is given the runs too;
// so is one for which the page has said so before (outsideFrame's `goesOn`):
// the last frame it asked for couldn't be had either.

/** What a run waiting for the runner is told when the runner is given up. */
export const NOT_RUN = "This code wasn't run: the sandboxed runner didn't start, and code doesn't run outside it by itself. Run it again to run it in this page's own interpreter.\n";
/** `worker`, a plain one made where the frame couldn't be had (its fallback, or one made at once as the frame was given up
 * before): it says so of itself, for the page to say (runner-pill.js), after a restart too. `goesOn`: what waited for the
 * frame runs there, as the page couldn't have the frame before this one either; never an agent's run. */
export const outsideFrame = (worker, goesOn = false) => Object.assign(worker, { outside: true, asks: goesOn });
/** And when the runner is there but its interpreter couldn't start, `why`. */
const notStarted = (why) => `Python couldn't start in its sandbox (${why}). Reload the page, or restart the interpreter, to try again.`;
// (after the frame's page was sent the interpreter, how long it has to say it is here, which it did before that unless
// it is an error page; how long a frame may load before this page asks for its page itself; and, that page had whole,
// how much longer before the frame is said not to load)
const HERE_MS = 3000, LOAD_MS = 5000, BLOCKED_MS = 30000;

import { FILES_RUNNER } from "./files-runner.js";
import { fetchMoving, fetchMovingRetried } from "../stall-fetch.js";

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
// @ts-ignore (the build's name, no script's)
try { RUNNER_FETCH = __SB_RUNNER_FETCH__; } catch { RUNNER_FETCH = { files: [], tzIndex: null, algosIndex: null }; }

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
   * @param {{name?: string, fallback?: () => any, had?: () => void, files?: Record<string, ArrayBuffer>, notRun?: string}} [o]
   *   the worker's name (TimeTravel replay's parameters); a plain worker to use
   *   if the frame's page can't be had, and what's called once it is there; or, with src null, the engine's files
   *   themselves (sagebrush-worker.js, sagebrush-engine.wasm and the
   *   library's chunks, lib/...), for files mode; and what a run that isn't
   *   run says (NOT_RUN or notStarted unless given)
   */
  constructor(src, { name = "", fallback, had, files, notRun } = {}) {
    this.onmessage = null;
    this.onerror = null;
    // (called with what a run is told, as the frame is given up for the fallback and before anything is answered:
    // worker-kernel.js, whose runs may wait for its own start, not yet asked of this)
    this.ongiveup = null;
    this.queue = [];
    this.port = null;
    this.interruptible = false;
    this.closed = false;
    // (the page's fetches for this runner end with it, retries included: web/stall-fetch.js fetchMovingRetried)
    this.fetches = new AbortController();
    this.inner = null;
    // (whether the interpreter has said anything: until then, what was sent
    // is kept in the queue too, for a fallback to be given)
    this.alive = false;
    this.keep = !!fallback;
    this.notRun = notRun;
    // (why the interpreter couldn't start, once it said so before anything else: fail)
    this.failed = null;
    // (whether the frame's page is there: from then on it is never given up for the fallback)
    this.here = false;
    const here = () => {
      if (!this.here) had?.();
      this.here = true;
      clearTimeout(this.timer);
      this.deaf();
    };
    this.hello = (e) => { if (e.source && e.source === this.frame.contentWindow && e.data?.sagebrushRunnerHere === 1) here(); };
    if (fallback) addEventListener("message", this.hello);
    this.deaf = () => { if (fallback) removeEventListener("message", this.hello); };
    const giveUp = () => {
      if (this.here || this.closed || this.inner || this.failed || !fallback) return;
      console.warn("sagebrush: the runner did not start; Python runs in a plain worker");
      clearTimeout(this.timer);
      this.deaf();
      this.frame.remove();
      const w = (this.inner = fallback());
      w.onmessage = (e) => this.onmessage?.(e);
      w.onerror = (e) => this.onerror?.(e);
      // (what isn't code given to it; what is, answered as not run: it runs there only as it is
      // asked again)
      const held = [];
      for (const m of this.queue) {
        if (!w.asks && m && typeof m === "object" && m.id !== undefined) held.push(m);
        else w.postMessage(m);
      }
      this.queue = [];
      if (!w.asks) this.ongiveup?.(this.why);
      for (const m of held) this.refuse(m);
    };
    // a frame that hasn't loaded: slow, or (WebKit and Firefox, whose frame has no load event then) its page couldn't be
    // had.  This page asks for it too, which tells: not had, the fallback; had, the frame is waited for, and one that
    // still has nothing long after (something in the browser refuses it) is said, never the fallback
    this.timer = fallback ? setTimeout(() => {
      fetch(f.src, { cache: "no-store", signal: this.fetches.signal }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)))).then(() => {
        if (!this.here && !this.closed && !this.loaded) this.timer = setTimeout(() => this.fail("its page didn't load"), BLOCKED_MS);
      }, () => { if (!this.loaded) giveUp(); });
    }, LOAD_MS) : null;
    // what the interpreter may ask this page to fetch: its own files under
    // base, and the files it was told to mount (by URL); in files mode,
    // nothing: it has its files already, and this page fetches nothing for
    // it (SEC-CAC-1)
    const runner = new URL(src ?? "about:blank", location.href);
    this.base = files ? null : new URL("../", runner).href;
    this.mounted = new Set();
    // (the exact URLs, each in its canonical form; the zones join once their index has been checked)
    this.allowed = new Set(this.base ? RUNNER_FETCH.files.map((f) => new URL(f, this.base).href) : []);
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
        if (this.inner || this.failed) return;
        here();
        this.port = ch.port1;
        for (const m of this.queue) this.port.postMessage(m, this.transfers?.get(m) ?? []);
        if (!fallback) this.queue = [];
        return;
      }
      if (this.inner || this.failed) return;
      // (an error before the interpreter said anything: it didn't start)
      if (typeof d.runnerError === "string" && !this.alive && this.keep) return this.fail(d.runnerError.slice(0, 300) || "an error in the interpreter");
      if (!this.alive) {
        this.alive = true;
        here();
        this.queue = [];
      }
      if (typeof d.runnerFetch === "number") return void this.fetchFor(d.runnerFetch, d.url, d.again === true);
      if (typeof d.runnerError === "string") return this.onerror?.({ message: d.runnerError });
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
    // ("*": the frame's origin is opaque, and newer WebKit (27.2) doesn't take it for its src's, which is what the word
    //  alone allows: not isolated, the frame has no shared memory and its interpreter can't start)
    f.setAttribute("allow", "cross-origin-isolated *");
    f.src = runner.href;
    // (ended with this runner: a stopped one's download never keeps the next one's waiting)
    const script = fetch(new URL("sagebrush-worker.js", this.base), { signal: this.fetches.signal }).then((r) => {
      if (!r.ok) throw new Error(`the interpreter could not be loaded (HTTP ${r.status})`);
      return r.text();
    });
    script.catch(() => {}); // (said where it is awaited, if the frame loads)
    // (the frame's origin is opaque, so "*" is the only target that reaches
    // it; what it carries, the port, is only useful to that frame)
    f.addEventListener("load", async () => {
      this.loaded = true;
      clearTimeout(this.timer);
      try {
        // (no clock on this download: a slow one is waited for)
        f.contentWindow?.postMessage({ sagebrushRunner: 1, name, base: this.base, script: await script }, "*", [ch.port2]);
      } catch (e) {
        // (not this runner's to say once it is given up or closed: a fallback
        // runs now, CORR-FED-2)
        if (this.closed || this.inner) return;
        const why = String(e?.message ?? e);
        return this.keep ? this.fail(why) : void this.onerror?.({ message: why });
      }
      // (a frame that loaded but hasn't said it is here, nor answers now, is an error page: offline, say.  Counted from
      // here, not from its load, as a runner page of an older build, kept by the browser, says nothing until it is sent
      // the interpreter, and then answers at once)
      if (fallback && !this.here && !this.closed) this.timer = setTimeout(giveUp, HERE_MS);
    }, { once: true });
    document.body.appendChild(f);
  }
  /** The interpreter couldn't start, `why`, though its frame may be there: said (onerror), and what waits, or is asked
   * later, is answered as not run.  Never the fallback, and nothing of it runs later: the frame goes. */
  fail(why) {
    if (this.closed || this.inner || this.failed) return;
    console.warn("sagebrush: the runner: " + why);
    this.failed = why;
    clearTimeout(this.timer);
    this.deaf();
    this.fetches.abort(new Error("the runner didn't start"));
    this.port?.close();
    this.port = null;
    this.frame.remove();
    // (`answered`: what waits on it is, or will be, answered here, so nothing need be restarted for it; `note`: with what)
    this.onerror?.({ message: notStarted(why), answered: true, note: this.why });
    for (const m of this.queue.splice(0)) this.refuse(m);
  }
  /** What a run that isn't run says. */
  get why() { return this.notRun ?? (this.failed ? `This code wasn't run: ${notStarted(this.failed)}\n` : NOT_RUN); }
  /** Answer `m`, a run or a question, as not run (`notRun`: a cell keeps the output it has, web/notebook/worker-kernel.js). */
  refuse(m) {
    if (!m || typeof m !== "object" || m.id === undefined) return;
    const say = (d) => this.onmessage?.({ data: d });
    if (m.code !== undefined || m.interact !== undefined) {
      say({ id: m.id, stream: "stderr", text: this.why, notRun: true });
      say({ id: m.id, done: true, error: true, ms: 0 });
    } else say({ id: m.id, skipped: true });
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
    let u = reload ? null : await this.ahead.get(raw);
    this.ahead.delete(raw);
    try {
      if (!u) u = await get(raw, { redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", signal: this.fetches.signal, ...(reload ? { cache: "reload" } : {}) });
    } catch (e) {
      if (get === fetchMoving) giveUp();
      throw e;
    } finally {
      this.fetches.signal.removeEventListener("abort", giveUp);
    }
    // (its own buffer when the bytes fill it, as one piece does: no copy of a 13.6 MB chunk)
    return u.byteOffset === 0 && u.byteLength === u.buffer.byteLength ? u.buffer : u.slice().buffer;
  }
  /** Fetch library files the interpreter will ask for (web/worker.ts `need`), only those it may (allowed); whether all
   * could be had. They are kept until it asks, or until the next such request: the interpreter waits for a file it
   * asks for, and a cell run meanwhile would wait with it. */
  async early(urls) {
    for (const u of this.ahead.keys()) if (!urls.includes(u)) this.ahead.delete(u);
    if (!urls.every((u) => this.allowed.has(u))) return false;
    for (const u of urls) if (!this.ahead.has(u)) this.ahead.set(u, fetchMovingRetried(u, { redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", signal: this.fetches.signal }).catch(() => null));
    return (await Promise.all(urls.map((u) => this.ahead.get(u)))).every(Boolean);
  }
  async fetchFor(id, url, again = false) {
    let bytes = null, why;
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
        if (again && !askAgain(raw)) throw refused(TOO_SOON);
        bytes = await this.askFor(raw, again);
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
    }
    if (this.closed) return;
    this.port?.postMessage({ runnerFetched: id, url, bytes, ...(why === undefined ? {} : { why }) }, bytes ? [bytes] : []);
  }
  // (`transfer`: buffers moved with the message, kept with it while it waits for the frame; never with a fallback, which
  // may need the message again)
  postMessage(m, transfer = []) {
    if (this.inner) return this.inner.postMessage(m);
    if (this.failed) return void queueMicrotask(() => this.closed || this.refuse(m));
    if (this.keep) transfer = [];
    // (a shared collection's files: the interpreter may ask for these)
    if (m && Array.isArray(m.mount)) for (const [, r] of m.mount) if (r && typeof r.url === "string") this.mounted.add(new URL(r.url).href);
    // (the package set this interpreter uses, one for its life as in the worker: its index the page may fetch)
    if (m && /^[0-9a-f]{64}$/.test(m.pkgset) && this.base && !this.pkgset) this.indexes.set(new URL(`pkgset/${(this.pkgset = m.pkgset)}.json`, this.base).href, [m.pkgset, parsePkgsetIndex]);
    if (!this.port) { if (transfer.length) (this.transfers ??= new Map()).set(m, transfer); return void this.queue.push(m); }
    this.port.postMessage(m, transfer);
    // (kept until the interpreter answers: answered as not run if it can't start)
    if (!this.alive && this.keep) this.queue.push(m);
  }
  /** Whether the interpreter runs outside the frame, in the plain worker it was given up for (outsideFrame). */
  get outside() { return this.inner?.outside === true; }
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
    clearTimeout(this.timer);
    this.deaf();
    this.inner?.terminate();
    this.port?.close();
    this.frame.remove();
  }
}
