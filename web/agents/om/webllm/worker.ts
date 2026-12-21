// WebLLM in a Web Worker of its own (built apart: /agents/webllm-worker.js, web/build.ts), made only when a chat in
// this browser uses a model on this browser's GPU: the page, and its open models' chunk, never load WebLLM otherwise.
//
// Pinned: WebLLM is the npm package @mlc-ai/web-llm at the exact version (package.json, pnpm-lock.yaml's integrity).
// Each model is pinned in models.json by exact URLs (a Hugging Face revision, a commit of mlc-ai/binary-mlc-llm-libs)
// with each file's size and sha256. We download those files ourselves and check each one's sha256 BEFORE it goes into
// WebLLM's cache (the Cache API's "webllm/model", "webllm/config", "webllm/wasm", under the very URLs WebLLM asks for),
// so WebLLM finds them there and fetches nothing; and WebLLM is given the SRI of the config, the library and the
// tokenizer too (its own check, on every load). After a load the caches are audited: an entry that isn't a pinned URL
// is reported.
//
// One request at a time: WebLLM's engine isn't safe to use from two at once (a load's unload under a running generate
// destroys the buffers that generate reads: exactly "mapAsync ... unmapped before mapping was resolved"). "stop" alone
// goes at once, and "cache" reads only the Cache API.
/// <reference lib="webworker" />
import * as webllm from "@mlc-ai/web-llm";
import { PINS, cacheState, items, pinOf, type Item, type Pin } from "./pins";

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sri = (h: string) => "sha256-" + btoa(String.fromCharCode(...h.match(/../g)!.map((x) => parseInt(x, 16))));

// ---- the GPU device WebLLM makes, watched: a lost device (out of memory, or a driver's timeout on a long dispatch on an
//      integrated GPU) is what a pending read sees as "mapAsync ... Buffer was unmapped before mapping was resolved", so
//      its reason and message are told to the page, and every request after it is refused with them
let lost: { reason: string; message: string } | null = null;
// (a read that failed with "mapAsync ... unmapped" waits a moment for the device's lost promise, which settles just
//  after it, so the error can say WHY: out of memory, a driver reset)
let lostWaiters: (() => void)[] = [];
const lostSoon = (ms: number) => (lost ? Promise.resolve() : new Promise<void>((r) => { const t = setTimeout(r, ms); lostWaiters.push(() => { clearTimeout(t); r(); }); }));
{
  const A = (globalThis as any).GPUAdapter?.prototype;
  const requestDevice = A?.requestDevice;
  if (requestDevice) A.requestDevice = async function (this: unknown, ...a: unknown[]) {
    const d = await requestDevice.apply(this, a);
    lost = null;
    // (reason "destroyed": the device was ended on purpose (WebLLM's unload on a model switch); only "unknown" is the GPU
    //  dropping it (out of memory, a driver reset))
    d.lost.then((info: { reason?: string; message?: string }) => { if (info?.reason === "destroyed") return; lost = { reason: String(info?.reason ?? "unknown").slice(0, 40), message: String(info?.message ?? "").slice(0, 500) }; post({ gpuLost: lost }); for (const w of lostWaiters.splice(0)) w(); });
    d.addEventListener?.("uncapturederror", (e: any) => post({ gpuError: `${e?.error?.constructor?.name ?? "GPUError"}: ${String(e?.error?.message ?? "").slice(0, 400)}` }));
    return d;
  };
}

function appConfig(m: Pin, context: number, chunk?: number) {
  return {
    cacheBackend: "cache",
    model_list: [{
      model: m.model, model_id: m.id, model_lib: m.lib.url, vram_required_MB: m.vram_required_MB, required_features: ["shader-f16"],
      // (the prefill chunk: smaller is less activation memory, what an integrated GPU may need; a model's own settings
      //  from models.json, as data)
      overrides: { context_window_size: context, ...(chunk ? { prefill_chunk_size: chunk } : {}), ...((m as any).overrides ?? {}) },
      integrity: { config: sri(m.files["mlc-chat-config.json"][1] as string), model_lib: sri(m.lib.sha256), tokenizer: { "tokenizer.json": sri(m.files["tokenizer.json"][1] as string) }, onFailure: "error" },
    }],
  };
}

let aborter: AbortController | null = null;
/** The pinned files not cached yet, fetched, checked and cached; `progress` as the bytes come. */
async function download(m: Pin, id: number) {
  aborter = new AbortController();
  const signal = aborter.signal;
  const all = items(m), total = all.reduce((a, b) => a + b.bytes, 0);
  let done = 0, last = 0;
  const tell = (file: string) => { const t = performance.now(); if (t - last > 250) { last = t; post({ id, progress: { done, total, file } }); } };
  const queue: Item[] = [];
  for (const it of all) { if (await cachedOk(it)) done += it.bytes; else queue.push(it); }
  // (room for what's left, said plainly before a byte is fetched)
  const need = queue.reduce((a, it) => a + it.bytes, 0), est = await (navigator as any).storage?.estimate?.().catch(() => null);
  if (need && est?.quota) { const free = est.quota - (est.usage ?? 0); if (free < need * 1.05) throw new Error(`not enough room in this browser's storage: ${(free / 1e9).toFixed(1)} GB free, ${(need / 1e9).toFixed(1)} GB needed. Remove a model you don't use (the model chooser), or free space`); }
  post({ id, progress: { done, total, file: "" } });
  const one = async (it: Item) => {
    const r = await fetch(it.url, { signal, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    if (!r.ok || !r.body) throw new Error(`${it.name}: HTTP ${r.status}`);
    // (exactly the pinned size, held in one buffer: never more read than that, so a server can't fill memory)
    const buf = new Uint8Array(it.bytes);
    let at = 0;
    for (const rd = r.body.getReader(); ;) {
      const { done: end, value } = await rd.read();
      if (end) break;
      if (at + value.length > it.bytes) { void rd.cancel().catch(() => {}); throw new Error(`${it.name}: more than the pinned ${it.bytes} bytes`); }
      buf.set(value, at); at += value.length; done += value.length; tell(it.name);
    }
    if (at !== it.bytes) throw new Error(`${it.name}: ${at} bytes, pinned ${it.bytes}`);
    const h = hex(await crypto.subtle.digest("SHA-256", buf));
    if (h !== it.sha) throw new Error(`${it.name}: sha256 ${h}, pinned ${it.sha}: refused, not cached`);
    await (await caches.open(it.scope)).put(it.url, new Response(buf, { headers: { "content-type": "application/octet-stream", "content-length": String(it.bytes) } }));
  };
  // (three at a time; the first failure stops the others, so nothing unchecked is left half-fetched or cached)
  const workers = Array.from({ length: 3 }, async () => { for (let it; (it = queue.shift()); ) await one(it); });
  try { await Promise.all(workers); } catch (e) { aborter.abort(); throw e; }
  post({ id, progress: { done: total, total, file: "" } });
  return cacheState(m);
}

/** A cached pinned file that's really there: its size as pinned, and its sha256 too when it's small (the configs, the
 *  tokenizer, tensor-cache.json: what WebLLM reads to know the rest). A file that isn't is deleted, to be fetched again. */
const SMALL = 64 << 20;
async function cachedOk(it: Item): Promise<boolean> {
  const c = await caches.open(it.scope), r = await c.match(it.url);
  if (!r) return false;
  const b = await r.blob();
  const ok = b.size === it.bytes && (it.bytes > SMALL || hex(await crypto.subtle.digest("SHA-256", await b.arrayBuffer())) === it.sha);
  if (!ok) await c.delete(it.url);
  return ok;
}
/** Entries in WebLLM's caches that aren't pinned URLs (an older revision's files, or something fetched past our check):
 *  deleted, so they neither linger nor load. */
async function audit() {
  const pinned = new Set(PINS.models.flatMap((m) => items(m).map((i) => i.url)));
  const removed: string[] = [];
  for (const s of ["webllm/model", "webllm/config", "webllm/wasm"]) { const c = await caches.open(s); for (const k of await c.keys()) if (!pinned.has(k.url)) { await c.delete(k); removed.push(k.url); } }
  return removed;
}

let engine: any = null, loaded = "";
async function load(m: Pin, context: number, id: number, chunk?: number) {
  await audit();
  // (every file checked again before WebLLM reads it; anything missing or wrong fetched, checked and cached first)
  if (!(await Promise.all(items(m).map(cachedOk))).every(Boolean)) await download(m, id);
  if (engine) { await engine.unload().catch(() => {}); engine = null; loaded = ""; }
  const t0 = performance.now();
  engine = await webllm.CreateMLCEngine(m.id, { appConfig: appConfig(m, context, chunk) as any, logLevel: "WARN", initProgressCallback: (r: { text: string; progress: number }) => post({ id, progress: { text: String(r.text).slice(0, 200), frac: r.progress } }) });
  loaded = m.id;
  return { ms: Math.round(performance.now() - t0), removed: (await audit()).length, context, chunk: chunk ?? null };
}

async function chat(a: { messages: unknown[]; schema: object | null; max_tokens: number; temperature: number }) {
  if (!engine) throw new Error("no model loaded");
  const r = await engine.chat.completions.create({
    messages: a.messages, max_tokens: a.max_tokens, temperature: a.temperature, stream: false,
    // (a model's own settings, as data in models.json: Qwen3's thinking off, say)
    ...((pinOf(loaded) as any).extra_body ? { extra_body: (pinOf(loaded) as any).extra_body } : {}),
    ...(a.schema ? { response_format: { type: "json_object", schema: JSON.stringify(a.schema) } } : {}),
  });
  const c = r.choices?.[0], u = r.usage ?? {};
  return { content: c?.message?.content ?? "", finish: c?.finish_reason, usage: { prompt_tokens: u.prompt_tokens, completion_tokens: u.completion_tokens, prefill_tps: u.extra?.prefill_tokens_per_s, decode_tps: u.extra?.decode_tokens_per_s } };
}

let chain: Promise<unknown> = Promise.resolve();
self.onmessage = (ev: MessageEvent) => {
  const op = ev.data?.op;
  if (op === "stop" || op === "cache") { void handle(ev); return; }
  chain = chain.then(() => handle(ev), () => handle(ev));
};
async function handle(ev: MessageEvent) {
  const { id, op, ...a } = ev.data ?? {};
  try {
    let r: unknown;
    if (op === "cache") r = await Promise.all(PINS.models.map(async (m) => ({ id: m.id, ...(await cacheState(m)) })));
    else if (op === "download") r = await download(pinOf(a.model), id);
    else if (op === "load") r = await load(pinOf(a.model), a.context, id, a.chunk);
    else if (op === "chat") { if (lost) throw Object.assign(new Error(`the GPU device was lost (${lost.reason}${lost.message ? `: ${lost.message}` : ""})`), { lost }); r = await chat(a as any); }
    else if (op === "stop") { aborter?.abort(); engine?.interruptGenerate?.(); r = true; }
    else if (op === "unload") { await engine?.unload?.(); engine = null; loaded = ""; r = true; }
    else if (op === "delete") {
      const m = pinOf(a.model);
      if (loaded === m.id) { await engine?.unload?.(); engine = null; loaded = ""; }
      for (const it of items(m)) await (await caches.open(it.scope)).delete(it.url);
      r = await cacheState(m);
    } else throw new Error(`no op ${op}`);
    post({ id, result: r });
  } catch (e) {
    const x = e as { name?: string; message?: string };
    // (a failed GPU read: a moment for the device's loss to be told, so the error carries its reason)
    if (!lost && /mapAsync|GPUBuffer|device (was )?lost|DXGI|OperationError/i.test(`${x?.name} ${x?.message}`)) await lostSoon(1500);
    // (a lost device: the error says why, and the engine is let go; the page ends this worker and loads the model again
    //  in a new one)
    if (lost) { engine = null; loaded = ""; }
    post({ id, error: { name: String(x?.name ?? "Error").slice(0, 60), message: String(x?.message ?? e).slice(0, 1000), ...(lost ? { lost } : {}) } });
  }
}
// (an error outside any request, a lost GPU device's say: told to the page)
self.addEventListener("unhandledrejection", (e) => post({ fatal: String((e as PromiseRejectionEvent).reason?.message ?? (e as PromiseRejectionEvent).reason).slice(0, 1000) }));
self.addEventListener("error", (e) => post({ fatal: String((e as ErrorEvent).message).slice(0, 1000) }));
post({ ready: true, webllm: PINS.webllm.version });
