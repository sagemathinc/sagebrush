// One interpreter of the engine (app/engine/main.mjs): the page's own worker,
// web/worker.ts as web/build.ts builds it (sagebrush-worker.js), run unchanged
// in a Node worker thread.  This file gives it what a browser's Web Worker
// would: self, postMessage and onmessage, its location, crossOriginIsolated,
// and fetch, but only of its own files, under the engine's root folder; the
// interpreter's synchronous reads (the engines' modules, the library's
// chunks) use the same reader (__SAGEBRUSH_FETCH_SYNC__).  Then Node's own
// globals are removed, so the bundle runs as it does in a browser: its file
// system is web/shims/fs, never Node's (design/native-desktop.md §5: the
// engine enforces the page's permissions, with no OS sandbox).  No network:
// WebSocket, EventSource and Node's storage are removed too, and no import()
// reaches anything but the engine's own files (no Node module).
import { parentPort, workerData } from "node:worker_threads";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { engineRoot, localFile } from "./files.mjs";
import { loadNativeAddon } from "./native-load.mjs";

const where = engineRoot(workerData.root);
const bundle = where.base;
const local = (u) => localFile(where, u);
const port = parentPort;
const g = globalThis;
g.self = g;
g.name = typeof workerData.name === "string" ? workerData.name : "";
g.location = new URL(bundle);
g.crossOriginIsolated = true;
// (the memory this interpreter's heap may grow to, in bytes: all of the computer's memory, or the tests' --memory
// (serve.mjs); read by its heap guards (src/runtime/heap.ts hostMemory), which can't ask Node once its globals are gone
// below, and telling it that it runs on the person's own computer: no array cap (numpy.ts ARRAY_LIMITS))
if (Number.isFinite(workerData.memory) && workerData.memory > 0) g.__SAGEBRUSH_MEMORY__ = workerData.memory * 2 ** 20;
g.__SAGEBRUSH_FETCH_SYNC__ = (u) => new Uint8Array(readFileSync(local(u)));
// (the answer is a plain object with what the bundle reads of a Response. Node's own Response and Headers need Node's
// Buffer as they first load, and arrayBuffer() and text() need it at each read; Buffer is removed below, and the
// bundle puts its own stand-in there. So no Response could be made, no package set loaded, and "import pandas" failed
// (#11908))
g.fetch = async (u) => {
  const p = local(typeof u === "string" || u instanceof URL ? u : u.url);
  return answer(new Uint8Array(readFileSync(p)));
};
function answer(bytes) {
  // (given only when it is asked for, so that a read or a cancel is seen: the body is used from then on)
  let used = false;
  const body = new ReadableStream({ pull: (c) => { used = true; if (bytes.length) c.enqueue(bytes); c.close(); }, cancel: () => { used = true; } }, { highWaterMark: 0 });
  const headers = new Map([["content-length", String(bytes.length)]]);
  // (the whole body, once, as a Response gives it: used or being read, it is refused)
  const all = async () => {
    if (used || body.locked) throw new TypeError("the body is used already");
    return (await body.getReader().read()).value ?? new Uint8Array(0);
  };
  const text = async () => new TextDecoder().decode(await all());
  return {
    ok: true, status: 200, body, text, get bodyUsed() { return used; },
    headers: { get: (k) => headers.get(String(k).toLowerCase()) ?? null, has: (k) => headers.has(String(k).toLowerCase()) },
    arrayBuffer: async () => (await all()).buffer,
    json: async () => JSON.parse(await text()),
  };
}
g.postMessage = (m) => port.postMessage(m);
// (messages that come while the bundle loads wait for it, in order: the page sends its init and files at once)
let early = [];
port.on("message", (data) => (early ? early.push(data) : g.onmessage?.({ data })));
// (the bundle is an ES module, as a browser loads it, whatever the package.json above it says: the repository's
// says commonjs)
// (and from here on, nothing is loaded but the engine's own files: an import() of a Node module ("node:…", or a bare
// name), of another scheme, or of a file outside the root is refused as it resolves. This file's own imports were
// resolved before it ran. The engine's guard is the interpreter, with no OS sandbox (#1562): a bug in it must not
// reach Node's modules this way)
registerHooks({
  resolve: (specifier, context, next) => {
    const r = next(specifier, context);
    let own = false;
    try { own = r.url === bundle || (r.url.startsWith("file:") && !!local(r.url)); } catch {}
    if (!own) throw new Error(`the engine loads only its own files, not ${String(specifier).slice(0, 200)}`);
    return r;
  },
  load: (url, context, next) => (url === bundle ? { ...next(url, context), format: "module" } : next(url, context)),
});
// The native engine (#7, design N1 r3), decided here while this thread still has Node's process: the bundle can't
// read the environment or load an addon once process is gone below. The interpreter gets only the outcome, read and
// removed by src/runtime/engine.ts as its module loads (before any of the page's code runs): what the installation
// asked for (SAGEBRUSH_ENGINE), whether an addon was given, and the checked addon or why not.
{
  const env = process.env, want = env.SAGEBRUSH_ENGINE ?? "", path = env.SAGEBRUSH_ADDON ?? "";
  const r = want !== "wasm" && path ? loadNativeAddon(path, env.SAGEBRUSH_ADDON_SHA256 ?? "", process) : null;
  g.__SAGEBRUSH_NATIVE__ = Object.freeze({ want, given: !!path, ok: !!r?.ok, addon: r?.ok ? r.addon : null, why: r && !r.ok ? r.why : "" });
  // (the host's own notice of the outcome, before the interpreter's first message: app/engine/serve.mjs reports it
  // in the session's ready as engine {backend, why})
  port.postMessage({ nativeEngine: { loaded: !!r?.ok, why: r ? (r.ok ? "a verified native engine" : r.why) : (want === "wasm" ? "SAGEBRUSH_ENGINE=wasm" : "no native engine is installed") } });
}
// (Node's globals, which no browser worker has: the bundle's shims (web/shims/process.ts) stand in for process)
for (const k of ["process", "Buffer", "global", "setImmediate", "clearImmediate"]) delete g[k];
// (and the network a browser worker would have: the interpreter's own fetch above reads only the engine's files; Node's
// WebSocket, EventSource and storage are gone, so nothing in the interpreter can reach a host)
for (const k of ["WebSocket", "WebSocketStream", "EventSource", "localStorage", "sessionStorage"]) delete g[k];
await import(bundle);
for (const data of early) g.onmessage?.({ data });
early = null;
