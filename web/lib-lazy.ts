// The Python library in the browser's worker, fetched in chunks
// (web/lib-chunks.mts, made by web/build.ts): this worker carries only the
// manifest, and globalThis.__PYJS_LIB__ (src/compile.ts) is an object with a
// property per library file whose getter fetches that file's group the first
// time any of its files is read (an import: synchronously, as the engine is
// fetched).  A mode's start fetches its groups beforehand, asynchronously
// (prefetchMode).  A chunk is used only if its bytes have the SHA-256 in the
// manifest: a cached copy is origin storage, which any script of the origin
// can write (design/security.md, SEC-8D6-1).  Sources must be there to import
// a module; compiled code ("pre") is used when it is, and otherwise the
// module compiles from its source.
//
// The packages' files (packages/, src/compile.ts) are fetched the same way,
// as globalThis.__SAGEBRUSH_PACKAGES__ {registry, files}. The worker carries
// each package's registry entry without its per-file pins and the package's
// directory, not each file: the pins are in the package's own src chunk, read
// from the same checked bytes as its files when the chunk is installed, and
// held to them strictly (pkgChunk).
//
// It must be imported before src/compile.ts, which reads __PYJS_LIB__ and
// __SAGEBRUSH_PACKAGES__ when it is loaded.
import { sha256Hex } from "../src/runtime/sha256";
import { retrySync } from "./fetch-retry";
import { needsOnce } from "./needs-once.js";
import type { ChunkRef, LibManifest } from "./lib-chunks.mts";

declare const __SB_LIB__: LibManifest;
const g = globalThis as any;
const M = __SB_LIB__;
type Kind = "src" | "pre";
const sources: Record<string, string> = Object.create(null);
const pkgSources: Record<string, string> = Object.create(null);
// (each installed package group's pins: "<dir>/<path>" -> SHA-256, from its src chunk)
const pkgPins: Record<string, Record<string, string>> = Object.create(null);
// (and its known differences from CPython, a PyPI package's: the docs search's)
const pkgKnown: Record<string, unknown[]> = Object.create(null);
const DIRS: Record<string, string> = M.packages.dirs;
const HEX64 = /^[0-9a-f]{64}$/;
// The package group a package path "<dir>/<path>" is in, by its directory, or undefined: only a well-formed path (no
// empty, "." or ".." segment, no leading "/", backslash or NUL) of a known directory, matched at the segment boundary,
// and never a path the library owns
function pkgGroupOf(path: unknown): string | undefined {
  if (typeof path !== "string" || path.startsWith("/") || path.includes("\\") || path.includes("\0")) return undefined;
  const parts = path.split("/");
  if (parts.length < 2 || parts.some((x) => x === "" || x === "." || x === "..")) return undefined;
  if (!Object.hasOwn(DIRS, parts[0]) || Object.hasOwn(M.files, path)) return undefined;
  return DIRS[parts[0]];
}
// A package's src chunk, checked whole before any of it is used: its pins an object of its own paths -> 64 hex
// digits, exactly its files (a file without a pin, or a pin without its file, refuses the package), every path its
// own directory's
function pkgChunk(group: string, c: any): { files: Record<string, string>; pins: Record<string, string> } {
  const files = c?.files, pins = c?.pins?.files;
  const bad = (why: string) => new Error(`the package chunk ${group} is refused: ${why}`);
  if (files === null || typeof files !== "object" || Array.isArray(files)) throw bad("no files");
  if (pins === null || typeof pins !== "object" || Array.isArray(pins)) throw bad("no pins");
  const reg: any = M.packages.registry;
  const id = c.pins.id;
  if (typeof id !== "string" || !Object.hasOwn(reg?.packages ?? {}, id) || DIRS[reg.packages[id].dir] !== group) throw bad("its pins are not this package's");
  // (the pins are the registry's, by the path in the package; its files are "<dir>/<path>")
  const dir: string = reg.packages[id].dir;
  for (const [path, pin] of Object.entries(pins)) {
    if (typeof pin !== "string" || !HEX64.test(pin)) throw bad(`${path}'s pin is not 64 hex digits`);
    if (pkgGroupOf(dir + "/" + path) !== group) throw bad(`${path} is not one of its own paths`);
    if (!Object.hasOwn(files, dir + "/" + path)) throw bad(`${path} is pinned but not there`);
  }
  for (const [path, text] of Object.entries(files)) {
    if (typeof text !== "string") throw bad(`${path} is not text`);
    if (pkgGroupOf(path) !== group) throw bad(`${path} is not one of its own paths`);
    if (!Object.hasOwn(pins, path.slice(dir.length + 1))) throw bad(`${path} has no pin`);
  }
  return { files, pins };
}
const installed = new Set<string>(); // group + "." + kind
const precompiled = { build: M.build, modules: Object.create(null) };
g.__SAGEBRUSH_PRECOMPILED__ = precompiled;

// A chunk's URL: beside this worker, or (a downloaded file's runner, files
// mode) the blob: URL it was given, or none (that file doesn't carry it)
function chunkUrl(file: string): string | null {
  const files: Record<string, string> | undefined = g.__SB_FILES__;
  if (files) return files[file] ?? null;
  return new URL(file, g.__SB_BASE__ ?? self.location.href).href;
}

export async function digestHex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  // (the native digest where there is one: 15 MB took 130 ms in the
  // synchronous JS SHA-256, 11 ms natively; the runner's worker is not a
  // secure context, so no crypto.subtle there: the synchronous one)
  const subtle = g.isSecureContext ? globalThis.crypto?.subtle : undefined;
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!subtle) return sha256Hex(view);
  const h = new Uint8Array(await subtle.digest("SHA-256", view));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Told each chunk fetched from the site and installed (its file, lib/...):
// the page has the service worker keep it, which a chunk fetched before the
// service worker controlled the page (a first visit) went past (web/sw.js).
// Not told one that is online only: it is never kept
let onInstalled: ((file: string) => void) | null = null;
export function onChunkInstalled(f: (file: string) => void) {
  onInstalled = f;
}

// Install a chunk whose bytes were checked: only its own group's files and
// modules (by the manifest), so a chunk can't stand in for another group's.
function install(group: string, kind: Kind, bytes: Uint8Array) {
  if (installed.has(group + "." + kind)) return;
  const c = JSON.parse(new TextDecoder().decode(bytes));
  if (c?.build !== M.build || c.group !== group || c.kind !== kind) throw new Error("not this build's chunk");
  if (kind === "src" && Object.values(DIRS).includes(group)) {
    // (a package's: checked whole first, so a refused one installs nothing)
    const { files, pins } = pkgChunk(group, c);
    for (const [path, text] of Object.entries(files)) pkgSources[path] = text as string;
    pkgPins[group] = pins;
    pkgKnown[group] = Array.isArray(c.pins.known) ? c.pins.known : [];
  } else if (kind === "src") {
    for (const [path, text] of Object.entries(c.files ?? {})) {
      if (typeof text !== "string") continue;
      if (Object.hasOwn(M.files, path) && M.files[path] === group) sources[path] = text;
    }
  } else {
    // (a package's compiled code only once its sources are installed, checked whole: never for a refused package. The
    // async prefetch may have it first; it is then installed after the sources, by the next use, loadSync)
    if (Object.values(DIRS).includes(group) && !installed.has(group + ".src")) return;
    // (a library file's, or a package file's: "pkg:<dir>/<path>", src/compile.ts)
    const groupOf = (p: unknown) => (typeof p !== "string" ? undefined : p.startsWith("pkg:") ? pkgGroupOf(p.slice(4)) : Object.hasOwn(M.files, p) ? M.files[p] : undefined);
    for (const [key, m] of Object.entries<any>(c.modules ?? {})) if (m && groupOf(m.path) === group) precompiled.modules[key] = m;
  }
  installed.add(group + "." + kind);
  // (not a downloaded file's own copy: web/runner, files mode)
  if (!g.__SB_FILES__ && !M.onlineOnly?.includes(group)) {
    try {
      onInstalled?.(M.chunks[group][kind]!.file);
    } catch {}
  }
}

// Told when a group's sources can't be had (plan-b8-offline §10): the worker passes it to the page, which shows a
// download button for the item under the error; nothing is ever downloaded because of it
export type OfflineMissing = { code: "SB_OFFLINE_MISSING" | "SB_FETCH_FAILED"; item: string; group: string; offline: boolean; status?: number };
let onMissing: ((m: OfflineMissing) => void) | null = null;
export function onOfflineMissing(f: (m: OfflineMissing) => void) {
  onMissing = f;
}
const ITEM_NAMES: Record<string, string> = { python: "Python library", scientific: "Scientific Python library", sage: "Sage library", matlab: "MATLAB library", magma: "Magma library", rill: "R library", modules: "Python module" };

// (a synchronous fetch ends within this, a stalled connection's included: the import that needed it then fails, naming
// the chunk, and nothing of the group is installed, so the next use tries again; a worker's synchronous request may
// have a timeout, a page's may not).  A dropped connection, a 5xx or 429 is tried twice more first (web/fetch-retry.ts)
export const SYNC_FETCH_MS = 60_000;
function fetchSync(url: string, again = false): Uint8Array {
  // (in the runner, which has no network, the page fetches it: web/runner)
  if (typeof g.__SAGEBRUSH_FETCH_SYNC__ === "function") return g.__SAGEBRUSH_FETCH_SYNC__(url, again);
  return again ? fetchOnce(url, true) : retrySync(() => fetchOnce(url));
}
// The bytes at `url` if they have the SHA-256 `want`. Wrong ones may be a bad copy the browser's own cache keeps (these
// files may be cached for a year), which every later try would get again: so the server is asked once more, past that
// cache, and its answer is held to the same check; `wrong` is the error, saying the file was tried twice.  A file whose
// first answer a mode's start already found wrong (prefetchMode) has had its first try.  (A downloaded file's own copy,
// files mode, has no server to ask.)
const foundWrong = new Set<string>();
function fetchChecked(url: string, want: string, wrong: string): Uint8Array {
  let bytes: Uint8Array;
  if (!foundWrong.delete(url) || g.__SB_FILES__) {
    bytes = fetchSync(url);
    if (sha256Hex(bytes) === want) return bytes;
    if (g.__SB_FILES__) throw new Error(wrong);
  }
  try {
    bytes = fetchSync(url, true);
  } catch (e: any) {
    throw Object.assign(new Error(`${wrong}; asked for again, which failed: ${e?.message ?? e}`), typeof e?.status === "number" ? { status: e.status } : {});
  }
  if (sha256Hex(bytes) === want) return bytes;
  throw new Error(`${wrong} (tried twice)`);
}
function fetchOnce(url: string, again = false): Uint8Array {
  const x = new XMLHttpRequest();
  x.open("GET", url, false);
  // (past the browser's cache: Safari ignores the first header here, and the second, naming no copy there is, makes any
  // browser ask the server; the service worker knows the first and asks with cache: "reload": web/sw.js fetchAndKeep)
  if (again) for (const [k, v] of [["Cache-Control", "no-cache"], ["If-None-Match", '"again"']]) x.setRequestHeader(k, v);
  x.responseType = "arraybuffer";
  x.timeout = SYNC_FETCH_MS;
  try {
    x.send();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw Object.assign(new Error(`no answer within ${SYNC_FETCH_MS / 1000} s`), { timeout: true });
    throw e;
  }
  if (x.status !== 200) throw Object.assign(new Error(`HTTP ${x.status}`), { status: x.status });
  return new Uint8Array(x.response);
}

function checkedBytes(ref: Pick<ChunkRef, "file" | "sha256">): Uint8Array {
  const url = chunkUrl(ref.file);
  if (url === null) throw new Error("not in this file's engine");
  return fetchChecked(url, ref.sha256, "not the chunk this worker was built with");
}

// Offline only when the browser says so: an online failure never says "offline".  A part of Rill's that is online only
// (web/build.ts, ONLINE_ONLY) is in no offline item, so there is nothing to offer for download; Rill puts the function's
// name for "This function" (lib/_rill/parts/__init__.py).
function missing(group: string, file: string, e: any, item = M.items?.[group] ?? (group.startsWith("rill-") ? "rill" : group)) {
  const offline = navigator.onLine === false;
  if (offline && group.startsWith("rill-") && M.onlineOnly?.includes(group)) return "This function needs a connection: this part of R isn't kept for offline use.";
  // (kept only once used: in no offline item either)
  if (offline && M.keptOnce?.includes(group)) return needsOnce(`The Python package ${group.replace(/^(?:mod|pkg(?:-pypi)?)-/, "")}`);
  const what = item.startsWith("pkg-") ? `The package ${item.slice(4)}` : `The ${ITEM_NAMES[item] ?? item} (${group})`;
  try {
    onMissing?.({ code: offline ? "SB_OFFLINE_MISSING" : "SB_FETCH_FAILED", item, group, offline, ...(typeof e?.status === "number" ? { status: e.status } : {}) });
  } catch {}
  return offline ? `${what} is not on this device and this device is offline. Storage → Offline lists what is downloaded`
    : `Could not fetch the Python library's ${group} modules (${file}: ${e?.message ?? e})`;
}

// A group, now: its sources (or an error saying why not), and its compiled
// code if it can have it
function loadSync(group: string) {
  for (const kind of ["src", "pre"] as Kind[]) {
    const ref = M.chunks[group]?.[kind];
    if (!ref || installed.has(group + "." + kind)) continue;
    try {
      install(group, kind, checkedBytes(ref));
    } catch (e) {
      if (kind === "src") throw new Error(missing(group, ref.file, e));
    }
  }
}

// Called once per worker, by the dispatcher. Only the pinned bytes may
// supply code. The strict factory has private exports and no require.
export function loadJit(host: typeof import("./jit-host")): typeof import("../src/jit/compiler") | null {
  const ref = M.jit;
  if (!ref) return null;
  try {
    const compiler = runCode("jitHost", host, JSON.parse(new TextDecoder().decode(checkedBytes(ref))));
    if (!g.__SB_FILES__) {
      try { onInstalled?.(ref.file); } catch {}
    }
    return compiler;
  } catch (e) {
    const why = missing("mod-jit", ref.file, e, "modules");
    try { host.R.stderr.write(`JIT unavailable, running interpreted. ${why}\n`); } catch {}
    return null;
  }
}
// (a part of the runtime fetched at its first use, web/lazy-code.mts)
function runCode(name: string, host: unknown, code: string): any {
  return new Function(name, `"use strict"; const module = { exports: {} };
${code}
return module.exports;`)(host);
}

// The packs (web/algos-chunk.mts): their index, fetched at the first import of `_packs`, `_algos` or `_skltree`, and the
// files it lists, each at its first use; the index's SHA-256 is in the manifest, the files' in the index. A pack has
// no name in this worker.
type AlgosIndex = { areas: Record<string, string>; python: Record<string, string>; code: string };
let algosIndex: AlgosIndex | null = null;
function algosFile(file: string, sha256: string): Uint8Array {
  try {
    return checkedBytes({ file, sha256 });
  } catch (e) {
    // (in no offline item: web/algos-chunk.mts)
    if (navigator.onLine === false) throw new Error("This function needs a connection: its compiled part isn't kept for offline use.");
    throw new Error(missing("mod-algos", file, e, "modules"));
  }
}
function packs(): AlgosIndex {
  if (algosIndex === null) {
    const ref = M.algos;
    if (!ref) throw new Error("this worker carries no packs");
    const index = JSON.parse(new TextDecoder().decode(algosFile(ref.file, ref.sha256)));
    if (index?.format !== "sagebrush-algos") throw new Error("not the packs' index");
    for (const [path, sha] of Object.entries<string>(index.python)) {
      if (path === PACKS) continue;
      Object.defineProperty(lib, path, { enumerable: true, get: () => (sources[path] ??= packSource(sha)) });
    }
    algosIndex = index;
  }
  return algosIndex!;
}
const packSource = (sha: string): string => JSON.parse(new TextDecoder().decode(algosFile(`lib/algos/${sha}.json`, sha)));
/** The code of `_algos` and `_skltree` (src/runtime/algos-chunk.ts), given this worker's runtime. */
export const loadAlgos = (host: typeof import("./algos-host")): typeof import("../src/runtime/algos-chunk") => runCode("algosHost", host, packs().code);
/** The WebAssembly module of an area of the packs' kernels. */
export function areaBytes(area: string): Uint8Array {
  const { areas } = packs();
  if (!Object.hasOwn(areas, area)) throw new Error(`this build has no area ${area}`);
  return algosFile(`lib/algos/${areas[area]}.wasm`, areas[area]);
}

// The deflater is a checked library chunk too. Only the worker shim can
// request it, so reading or listing the Python library never loads it.
const MAT_DEFLATE = "_mat_deflate.js";
export function matDeflateSource(): string {
  loadSync(M.files[MAT_DEFLATE]);
  return sources[MAT_DEFLATE];
}

// The Unicode names, for "\N{...}" in Python source (web/shims/unames-worker.ts): a checked chunk of their own, as the deflater,
// fetched at the first such escape.
const UNAMES = "_unames.json";
export function unamesSource(): string {
  loadSync(M.files[UNAMES]);
  return sources[UNAMES];
}

const lib: Record<string, string> = {};
for (const [path, group] of Object.entries(M.files)) {
  if (path === MAT_DEFLATE || path === UNAMES) continue;
  Object.defineProperty(lib, path, {
    enumerable: true,
    get() {
      if (!(path in sources)) loadSync(group);
      return sources[path];
    },
  });
}
const PACKS = "_packs/__init__.py";
if (M.algos) Object.defineProperty(lib, PACKS, { enumerable: true, get: () => (sources[PACKS] ??= packSource(packs().python[PACKS])) });
g.__PYJS_LIB__ = lib;
// (a package's files and pins: its group fetched the first time either is asked for, src/compile.ts mountPackage)
const pkgLoaded = (group: string) => {
  if (!installed.has(group + ".src")) loadSync(group);
};
const pkgFiles = new Proxy(Object.create(null) as Record<string, string>, {
  get(_t, key) {
    const group = pkgGroupOf(key);
    if (group === undefined) return undefined;
    pkgLoaded(group);
    return pkgSources[key as string];
  },
  has(_t, key) {
    const group = pkgGroupOf(key);
    if (group === undefined) return false;
    pkgLoaded(group);
    return Object.hasOwn(pkgSources, key as string);
  },
  // (the files installed so far: enumerating fetches nothing)
  ownKeys() {
    return Object.keys(pkgSources);
  },
  getOwnPropertyDescriptor(_t, key) {
    const group = pkgGroupOf(key);
    if (group === undefined) return undefined;
    pkgLoaded(group);
    return Object.hasOwn(pkgSources, key as string) ? { value: pkgSources[key as string], enumerable: true, configurable: true, writable: false } : undefined;
  },
});
const reg: any = M.packages.registry;
const pkgEntries: Record<string, unknown> = {};
for (const [id, entry] of Object.entries<any>(reg?.packages ?? {})) {
  const e = { ...entry };
  const group = DIRS[entry.dir];
  // (not enumerable: the registry's JSON, for importlib.metadata and the docs search (src/compile.ts
  // __pyjs_package_registry__), never asks for it, so a query about one package fetches no package's chunk)
  Object.defineProperty(e, "files", {
    enumerable: false,
    get() {
      if (group === undefined) throw new Error(`the package ${id} has no chunk in this worker`);
      pkgLoaded(group);
      return pkgPins[group];
    },
  });
  if (e.pypi && group !== undefined && !Object.hasOwn(e.pypi, "known")) {
    e.pypi = Object.defineProperty({ ...e.pypi }, "known", {
      enumerable: false,
      get() {
        pkgLoaded(group);
        return pkgKnown[group];
      },
    });
  }
  pkgEntries[id] = e;
}
g.__SAGEBRUSH_PACKAGES__ = { registry: { ...reg, packages: pkgEntries }, files: pkgFiles };

// The pinned zone data (web/tzdata-chunks.mts), for the browser's time
// (lib/_pytime.py, through _time._pinned): a zone's TZif file, or null where
// the pinned data has none; the index and the pack with the zone's file are
// fetched the first time they are needed, each checked against its SHA-256 (the
// index's in the manifest, the pack's in the index). A checked pack is kept, so
// its other zones fetch nothing; one that failed isn't, so the next use tries again.
let tzIndex: Record<string, string> | null = null;
const loadTzIndex = (): Record<string, string> => {
  const ref = M.tzdata;
  if (!ref) throw new Error("this worker carries no zone data");
  if (tzIndex === null) {
    const url = chunkUrl(ref.file);
    if (url === null) throw new Error("the zone data is not in this file's engine");
    const bytes = fetchChecked(url, ref.sha256, "the zone data's index is not the one this worker was built with");
    const index = JSON.parse(new TextDecoder().decode(bytes));
    if (index?.format !== "sagebrush-tzdata" || typeof index.zones !== "object") throw new Error("not a zone data index");
    tzIndex = index.zones as Record<string, string>;
  }
  return tzIndex;
};
// (the zones' names, for zoneinfo's available_timezones and its tzdata package)
g.__SAGEBRUSH_TZDATA_ZONES__ = (): string[] => Object.keys(loadTzIndex());
const tzPacks = new Map<string, { zones: Record<string, [number, number]>; files: Uint8Array }>();
g.__SAGEBRUSH_TZDATA__ = (zone: string): Uint8Array | null => {
  const tzIndex = loadTzIndex();
  if (!Object.hasOwn(tzIndex, zone)) return null;
  const sha = tzIndex[zone];
  let pack = tzPacks.get(sha);
  if (pack === undefined) {
    const url = chunkUrl(`lib/tzdata/${sha}.tzif`);
    if (url === null) throw new Error("the zone data is not in this file's engine");
    const bytes = fetchChecked(url, sha, `the zone data's ${zone} is not the one this worker was built with`);
    const end = bytes.indexOf(10) + 1;
    pack = { zones: JSON.parse(new TextDecoder().decode(bytes.subarray(0, end))).zones, files: bytes.subarray(end) };
    tzPacks.set(sha, pack);
  }
  const [at, length] = pack.zones[zone];
  return pack.files.slice(at, at + length); // (a copy: the caller's to change)
};

/** The URLs of the chunks holding these library files that are not here yet. */
export function chunkUrls(paths: readonly string[]): string[] {
  const groups = [...new Set(paths.map((p) => M.files[p]))];
  return groups.flatMap((group) => (["src", "pre"] as Kind[]).flatMap((kind) => {
    const ref = M.chunks[group]?.[kind], key = group + "." + kind;
    return (ref && !installed.has(key) && aheadTried.get(key) !== null && chunkUrl(ref.file)) || [];
  }));
}

/** Fetch the chunks holding these library files, ahead of the import that needs them: "here" (nothing to fetch),
 * "fetched", or "failed" (some sources couldn't be had, or a checked chunk isn't this build's; an import then fetches
 * them itself). Compiled code that couldn't be had is done without, and is not asked for again. */
const aheadTried = new Map<string, Promise<void> | null>(); // (null: over)
export async function prefetchFiles(paths: readonly string[], fetchBytes: (url: string) => Promise<ArrayBuffer | Uint8Array>): Promise<"here" | "fetched" | "failed"> {
  let got: "here" | "fetched" = "here";
  for (const group of new Set(paths.map((p) => M.files[p]))) {
    for (const kind of ["src", "pre"] as Kind[]) {
      const ref = M.chunks[group]?.[kind], key = group + "." + kind;
      if (!ref || installed.has(key)) continue;
      // (asked again while an earlier request's fetch, which a Stop gave up, is still on its way: that one is awaited)
      let p = aheadTried.get(key);
      if (p === null) continue;
      got = "fetched";
      if (!p) {
        p = (async () => {
          const url = chunkUrl(ref.file);
          const bytes = url === null ? null : await fetchBytes(url);
          if (bytes && !installed.has(key) && (await digestHex(bytes)) === ref.sha256) install(group, kind, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
        })().catch(() => {}).then(() => void aheadTried.set(key, null));
        aheadTried.set(key, p);
      }
      await p;
    }
    if (!installed.has(group + ".src")) return "failed";
  }
  return got;
}

const MODE_NAMES: Record<string, string> = { sage: "Sage", matlab: "MATLAB", magma: "Magma", r: "R" };
// (a mode's groups, by the name its library's groups go by: R's interpreter is lib/_rill, the "rill" groups)
const MODE_GROUPS: Record<string, string> = { r: "rill" };
const pending = new Map<string, Promise<void>>();
/** Fetch the groups mode `mode` starts with, if not here yet; `loading` is
 * told when that has to fetch something (with the mode's name), and when it
 * is done (null).  What failed is fetched again, synchronously, when a module
 * needs it (and that says why it can't be), except sources whose fetch stalled
 * twice (web/stall-fetch.js: no data for its bound, then again on one retry):
 * that rejects, naming the chunk, as a synchronous fetch of it could hang the
 * run, and the next call starts afresh.  Compiled code that stalled twice is
 * done without: its modules compile from their sources. */
export function prefetchMode(mode: string, fetchBytes: (url: string) => Promise<ArrayBuffer | Uint8Array>, loading: (what: string | null) => void): Promise<void> {
  const todo = (M.modes[MODE_GROUPS[mode] ?? mode] ?? []).flatMap((group) => (["src", "pre"] as Kind[]).filter((k) => M.chunks[group]?.[k] && !installed.has(group + "." + k)).map((k) => [group, k] as [string, Kind]));
  if (!todo.length) return Promise.resolve();
  const p =
    pending.get(mode) ??
    (async () => {
      loading(MODE_NAMES[mode] ?? mode);
      const stalled: string[] = [];
      try {
        await Promise.all(
          todo.map(async ([group, kind]) => {
            const ref = M.chunks[group][kind]!;
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                const url = chunkUrl(ref.file);
                if (url === null) return;
                const bytes = await fetchBytes(url);
                if ((await digestHex(bytes)) !== ref.sha256) return void foundWrong.add(url);
                install(group, kind, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
                return;
              } catch (e: any) {
                // (a stall is tried once more; anything else is left to the synchronous fetch, as before; compiled
                // code that stalled twice is done without (its modules compile from their sources), sources aren't)
                if (!e?.stalled) return;
                if (attempt === 1 && kind === "src") stalled.push(`${ref.file}: ${e.message}`);
                else if (attempt === 1) console.warn(`sagebrush: ${ref.file} didn't load (${e.message}); its modules compile from their sources`);
              }
            }
          }),
        );
        if (stalled.length) throw new Error(`The ${MODE_NAMES[mode] ?? mode} library didn't load (${stalled.join("; ")}): run the cell again`);
      } finally {
        pending.delete(mode);
        loading(null);
      }
    })();
  pending.set(mode, p);
  return p;
}
