// A model on this browser's GPU (WebLLM), from the page's side (in the open models' chunk, om/chunk.ts): WebGPU checked
// before anything of WebLLM is loaded; the worker (worker.ts, /agents/webllm-worker.js) made only when a chat uses such a
// model; one request at a time from this page; the model got ready (downloaded once, checked, loaded at its context)
// with its progress said as model_prep events (a card in the turn, never Thinking); and a step the GPU drops (its device
// lost: out of memory, a driver reset) reloaded from this browser's cache and tried again, once a turn.
import { errText, type Backend, type ChatOpts, type Msg, type Reply } from "../harness";
import { PINS, pinned } from "./pins";

// ---- WebGPU, checked in the page before anything of WebLLM is loaded
export type Gpu = { ok: true; vendor: string; description: string; f16: boolean; integrated: boolean; deviceMemoryGB: number | null } | { ok: false; why: string };
export async function probeGpu(): Promise<Gpu> {
  const gpu = (navigator as any).gpu;
  if (!gpu) return { ok: false, why: "WebGPU isn't available in this browser. Use a recent Chrome or Edge (113+) on a computer with a GPU, or Safari 26+; or use OpenRouter." };
  let a: any = null;
  try { a = await gpu.requestAdapter({ powerPreference: "high-performance" }); } catch (e) { return { ok: false, why: `WebGPU refused an adapter: ${errText(e)}` }; }
  if (!a) return { ok: false, why: "WebGPU is here but gave no adapter (the GPU may be blocklisted, or hardware acceleration is off: chrome://gpu says which)." };
  const info = a.info ?? {};
  const v = `${info.vendor ?? ""} ${info.architecture ?? ""} ${info.description ?? ""}`.toLowerCase();
  // (WebGPU says no GPU memory size: an integrated GPU, which shares the computer's memory, is guessed by its vendor and
  //  architecture: Intel's (but Arc), Apple's, phones' and laptops' ARM ones)
  const integrated = /intel|xe-?lp|gen-?1[12]|apple|qualcomm|adreno|arm|mali|powervr|integrated/.test(v) && !/arc|xe-?hpg|nvidia|geforce|radeon rx/.test(v);
  return {
    ok: true, vendor: [info.vendor, info.architecture].filter(Boolean).join(" ").slice(0, 80) || "unknown", description: String(info.description || "").slice(0, 120), f16: a.features.has("shader-f16"), integrated,
    deviceMemoryGB: typeof (navigator as any).deviceMemory === "number" ? (navigator as any).deviceMemory : null,
  };
}
let gpuOnce: Promise<Gpu> | null = null;
export const gpuInfo = () => (gpuOnce ??= probeGpu().catch((e) => ({ ok: false as const, why: errText(e) })));

/** How likely a model is to fit, from its need (MB) and what's known of this GPU (WebGPU reports no memory size). */
export function fitOf(needMB: number, g: Extract<Gpu, { ok: true }>): { verdict: "fits" | "tight" | "unlikely"; why: string } {
  if (g.integrated) {
    // (an integrated GPU shares the computer's memory, and browsers let a page use about half of it or less, at most about
    //  4 GB in practice; deviceMemory is capped at 8 GB, so above that it says little)
    const ram = g.deviceMemoryGB, budget = Math.min(ram ? (ram * 1024) / 2 : 4096, 4096);
    if (needMB > budget * 1.1) return { verdict: "unlikely", why: `an integrated GPU (it shares the computer's${ram ? ` ${ram} GB` : ""} memory): about ${(budget / 1024).toFixed(1)} GB for it at most, this model needs ${(needMB / 1024).toFixed(1)} GB` };
    if (needMB > budget * 0.7) return { verdict: "tight", why: `an integrated GPU: this model's ${(needMB / 1024).toFixed(1)} GB is most of what it likely gets` };
  }
  return { verdict: "fits", why: `needs ${(needMB / 1024).toFixed(1)} GB of GPU memory` };
}

// ---- WebLLM in its worker
type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; progress?: (p: any) => void };
export class LocalEngine {
  private w: Worker | null = null;
  private n = 0;
  private pending = new Map<number, Pending>();
  /** the model loaded, and at what context */
  model = "";
  context = 0;
  constructor(private workerUrl: string) {}
  private worker(): Worker {
    if (this.w) return this.w;
    const w = (this.w = new Worker(this.workerUrl, { type: "module", name: "sagebrush-webllm" }));
    w.onmessage = (e) => {
      const m = e.data ?? {};
      const p = typeof m.id === "number" ? this.pending.get(m.id) : undefined;
      if (!p) return;
      if (m.progress) return p.progress?.(m.progress);
      this.pending.delete(m.id);
      if (m.error) { const x: any = new Error(String(m.error.message ?? "the model failed")); x.name = String(m.error.name ?? "Error"); if (m.error.lost) x.lost = m.error.lost; p.reject(x); } else p.resolve(m.result);
    };
    // (a worker that failed (its script didn't load, it crashed) is let go: its pending requests fail, and the next
    //  request makes a new one, never posting to a dead worker that would never answer)
    w.onerror = (e) => { if (this.w === w) this.terminate(`the model's worker failed: ${e.message || "an error"}`); };
    return w;
  }
  get started() { return !!this.w; }
  rpc<T = any>(op: string, a: Record<string, unknown> = {}, progress?: (p: any) => void): Promise<T> {
    const id = ++this.n;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject, progress }); this.worker().postMessage({ id, op, ...a }); });
  }
  terminate(why = "the model's worker was stopped") { this.w?.terminate(); this.w = null; for (const p of this.pending.values()) p.reject(new Error(why)); this.pending.clear(); this.model = ""; this.context = 0; }
}

/** A step's longest wait: a 4B model on a laptop answers in well under this; past it, the step is stopped. */
const TURN_MS = 240_000;
/** A download given up after this long with no bytes; a GPU load (shaders included) after this long in all. */
export const STALL_MS = 120_000, LOAD_MS = 600_000;
/** `p`, ended at once by Stop, or when `over()` says why (checked each second): either way `onStop` is called (the
 *  worker told to stop its fetches, or ended during a load). */
function bounded<T>(p: Promise<T>, signal: AbortSignal, onStop: () => void, over: () => string): Promise<T> {
  return new Promise((resolve, reject) => {
    const ab = () => { onStop(); reject(stopped()); };
    if (signal.aborted) return ab();
    const t = setInterval(() => { const why = over(); if (why) { onStop(); reject(new Error(why)); } }, 1000);
    signal.addEventListener("abort", ab, { once: true });
    p.then(resolve, reject).finally(() => { clearInterval(t); signal.removeEventListener("abort", ab); });
  });
}
function withAbort<T>(p: Promise<T>, signal: AbortSignal, onAbort: () => void, ms = TURN_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { onAbort(); reject(new Error(`no reply in ${ms / 1000} s`)); }, ms);
    const ab = () => { onAbort(); reject(new DOMException("stopped", "AbortError")); };
    if (signal.aborted) { clearTimeout(t); return ab(); }
    signal.addEventListener("abort", ab, { once: true });
    p.then(resolve, reject).finally(() => { clearTimeout(t); signal.removeEventListener("abort", ab); });
  });
}
export function localBackend(eng: LocalEngine): Backend {
  return {
    get label() { return `WebLLM ${eng.model}`; },
    async chat(messages: Msg[], o: ChatOpts): Promise<Reply> {
      const t0 = performance.now();
      const r = await withAbort(eng.rpc("chat", { messages, schema: o.schema, max_tokens: o.maxTokens, temperature: o.temperature }), o.signal, () => void eng.rpc("stop").catch(() => {}));
      return { ...r, ms: Math.round(performance.now() - t0) };
    },
  };
}

// ---- this page's one engine, its worker beside the open models' chunk (/agents/webllm-worker.js)
let engine: LocalEngine | null = null;
let workerUrl = (): string => new URL("./webllm-worker.js", import.meta.url).href;
export const theEngine = () => (engine ??= new LocalEngine(workerUrl()));
/** Tests: the worker's URL (a stand-in that speaks the same messages). */
export function setWorkerUrl(u: string) { workerUrl = () => u; engine?.terminate(); engine = null; }

/** What a model getting ready says: model_prep's fields. */
export type Prep = { state: "download" | "load" | "shaders" | "ready" | "failed"; text: string; done?: number; total?: number; frac?: number; ms?: number };
/** The contexts the person may choose (Model settings), each at most the model's pinned one. */
export const CONTEXTS = [2048, 4096, 8192];
/** The context a model runs with: the person's choice, else "auto": a 4B-class model (about 3 GB of GPU memory or
 *  more) on a laptop's GPU (integrated, or a computer of 16 GB or less, or one that doesn't say) gets 4096 tokens, its
 *  KV cache's memory being what pushes such a GPU over; else the model's pinned context. Never more than the pin's. */
export async function contextFor(m: { model: string; context?: number }, gpu?: { integrated?: boolean; deviceMemoryGB?: number | null } | null): Promise<number> {
  const pin = pinned(m.model);
  const max = pin?.context ?? 4096;
  if (m.context) return Math.min(m.context, max);
  if (!pin || pin.vram_required_MB < 3000) return max;
  const g = gpu === undefined ? await gpuInfo().then((x) => (x.ok ? x : null), () => null) : gpu;
  // (navigator.deviceMemory is capped at 8 GB in Chrome, so it can't tell a laptop: an integrated GPU, or one that
  //  can't be probed, is what gets the smaller context)
  const laptop = !g || g.integrated;
  return laptop ? Math.min(4096, max) : max;
}
// (one WebLLM request at a time from this page, and across this browser's tabs (Web Locks where there are): a step's
//  load-then-generate is never split by another chat's load (the worker queues its requests too). A turn stopped while
//  it waits leaves at once, and never runs. When a tab starts loading a model, the other tabs' idle engines are let go,
//  so two tabs never hold models on one GPU (theirs reload from this browser's cache when they're used next).)
let lock: Promise<unknown> = Promise.resolve();
let busy = 0;
const stopped = () => new DOMException("stopped", "AbortError");
export function withEngine<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const locks = (globalThis.navigator as any)?.locks;
  const body = async (): Promise<T> => {
    if (signal?.aborted) throw stopped();
    busy++;
    try { return locks?.request ? await locks.request("sagebrush-webllm", signal ? { signal } : {}, () => (signal?.aborted ? Promise.reject(stopped()) : fn())) : await fn(); }
    finally { busy--; }
  };
  const run = lock.then(body, body);
  lock = run.catch(() => {});
  if (!signal) return run;
  return new Promise<T>((resolve, reject) => {
    const ab = () => reject(stopped());
    if (signal.aborted) return ab();
    signal.addEventListener("abort", ab, { once: true });
    run.then(resolve, reject).finally(() => signal.removeEventListener("abort", ab));
  });
}
const tabs: BroadcastChannel | null = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("sagebrush-webllm") : null;
if (tabs) tabs.onmessage = (e) => { if (e.data?.loading && !busy && engine?.started) engine.terminate("another tab is using the GPU"); };
const secs = (ms: number) => (ms < 10_000 ? (ms / 1000).toFixed(1) : String(Math.round(ms / 1000)));
/** A model loaded on this browser's GPU (downloaded and checked first, once), at its context; how far it got said as
 *  model_prep events: the download's bytes, the GPU load's fraction, the shaders; then ready, with how long it took. */
export async function ensureLocal(m: { model: string; name: string; context?: number }, prep: (p: Prep) => void, signal: AbortSignal, why = "", eng: LocalEngine = theEngine()) {
  const pin = pinned(m.model);
  if (!pin) throw new Error(`${m.name} isn't one of the models this browser can run`);
  const context = await contextFor(m);
  if (eng.model === m.model && eng.context === context) return;
  if (!(navigator as any).gpu) throw new Error("WebGPU isn't available in this browser, so a model can't run here. Choose an OpenRouter model or your own endpoint (the model's name in the header).");
  const t0 = performance.now();
  let last = 0, fetched = -1, shown = "";
  const name = m.name;
  // (at most about three updates a second; a new phase (download, load, shaders) and a finished download said at once)
  const say = (p: Prep, final = false) => { const t = performance.now(); if (p.state === shown && t - last < 300 && !final) return; last = t; shown = p.state; prep(p); };
  const progress = (p: { done?: number; total?: number; text?: string; frac?: number }) => {
    // (the download's first report says how much was already in this browser: what's left is what's fetched)
    if (p.total && fetched < 0) fetched = Math.max(0, p.total - (p.done ?? 0));
    if (p.total) { if (fetched > 0) say({ state: "download", text: `${why}Downloading ${name}`, done: p.done ?? 0, total: p.total }, p.done === p.total); return; }
    const shaders = /shader/i.test(p.text ?? ""), n = /\[(\d+)\/(\d+)\]/.exec(p.text ?? "");
    const frac = typeof p.frac === "number" && p.frac >= 0 && p.frac <= 1 ? { frac: p.frac } : {};
    say(shaders ? { state: "shaders", text: `${why}Compiling shaders${n ? ` · ${n[1]}/${n[2]}` : ""}`, ...frac } : { state: "load", text: `${why}Loading ${name} onto the GPU`, ...frac });
  };
  say({ state: "load", text: `${why}Getting ${name} ready on this browser's GPU` });
  tabs?.postMessage({ loading: m.model });
  // (Stop during a download: the worker told at once ("stop" isn't queued behind it), its fetches aborted; nothing half
  //  fetched is cached, each file being checked before it is. A download that makes no progress for STALL_MS is given
  //  up. Stop during the GPU load: the worker is ended (WebLLM's load can't be interrupted), and a load longer than
  //  LOAD_MS too; the next step makes a new worker, the model's files already in this browser.)
  let touched = performance.now();
  const touch = (p: any) => { touched = performance.now(); progress(p); };
  try {
    if (signal.aborted) throw stopped();
    await bounded(eng.rpc("download", { model: m.model }, touch), signal, () => void eng.rpc("stop").catch(() => {}), () => performance.now() - touched > STALL_MS ? `the download made no progress for ${STALL_MS / 1000} s` : "");
    if (signal.aborted) throw stopped();
    const t1 = performance.now();
    await bounded(eng.rpc("load", { model: m.model, context }, progress), signal, () => eng.terminate("stopped while loading the model"), () => performance.now() - t1 > LOAD_MS ? `loading it onto the GPU took over ${LOAD_MS / 60_000} minutes` : "");
  } catch (e) {
    // (the worker unloads the model it had before it loads another: whatever happened, this page no longer knows a
    //  loaded model, so the next step loads its own)
    eng.model = ""; eng.context = 0;
    if (!signal.aborted) prep({ state: "failed", text: `${name} couldn't get ready: ${errText(e)}` });
    throw e;
  }
  eng.model = m.model; eng.context = context;
  const ms = Math.round(performance.now() - t0);
  if (why) { prep({ state: "ready", text: `The GPU dropped ${name} (likely out of memory): reloaded it from this browser in ${secs(ms)} s (context ${context.toLocaleString()} tokens) and tried that step again.`, ms }); return; }
  prep({ state: "ready", text: `${name} ready (${fetched > 0 ? `downloaded ${(fetched / 1e9).toFixed(2)} GB, ` : "loaded from this browser, "}${secs(ms)} s; context ${context.toLocaleString()} tokens)`, ms });
}
/** A failure that means the GPU dropped the model (out of memory, or a driver reset): what the worker's "mapAsync ...
 *  unmapped" read error, or a lost device, says. */
export const isGpuLoss = (e: unknown) => !!(e as { lost?: unknown })?.lost || /mapAsync|GPUBuffer|device (was )?lost|GPU device|DXGI|OperationError/i.test(errText(e));
/** A step's prep says it's a reload after a loss: the card's words. */
export const RELOAD_WHY = "The GPU dropped the model (likely out of memory); reloading it, then trying that step again. ";
const TOO_BIG = (said: string, twice: boolean) => `This model is too big for this device right now: the GPU dropped it ${twice ? "twice" : "again"} (${said}). Try a smaller model, a smaller context (Model settings, the line under the composer), or close other tabs that use the GPU.`;
/** A model on this browser's GPU as a chat's backend: each step loads its model if it isn't (another chat's, or after a
 *  loss) and generates, under one lock; a step the GPU drops is reloaded from this browser's cache and tried again,
 *  once a turn, said on the model's card; a second loss is said plainly, with what to do. */
export function recoveringLocal(m: { model: string; name: string; context?: number }, prep: (p: Prep) => void, onReply?: (r: Reply) => void): Backend {
  // (the engine a step used: a reset marks it, and the retry, under the lock, ends it only if it's still this page's
  //  engine. Two chats whose steps failed on one loss: the first retry ends it and makes a new one, the second finds
  //  the new one and uses it; never a worker left running orphaned)
  let used: LocalEngine | null = null, stale: LocalEngine | null = null;
  return recoveringBackend(`WebLLM ${m.model}`,
    (msgs, o, why = "") => withEngine(async () => {
      if (stale && engine === stale) { stale.terminate("the GPU dropped the model"); engine = null; }
      stale = null;
      const e = (used = theEngine());
      await ensureLocal(m, prep, o.signal, why, e);
      return localBackend(e).chat(msgs, o);
    }, o.signal),
    // (a new worker: a lost device's engine can't be used again)
    () => { stale = used; },
    onReply);
}
/** recoveringLocal's logic, its step and its reset given (tests' stand-ins). */
export function recoveringBackend(label: string, step: (msgs: Msg[], o: ChatOpts, why?: string) => Promise<Reply>, reset: () => void, onReply?: (r: Reply) => void): Backend {
  let retried = false;
  return {
    get label() { return label; },
    async chat(msgs, o) {
      try { const r = await step(msgs, o); onReply?.(r); return r; }
      catch (e) {
        if (o.signal.aborted || !isGpuLoss(e)) throw e;
        const why = (e as { lost?: { reason?: string; message?: string } }).lost;
        const said = why ? `${why.reason ?? "lost"}${why.message ? `: ${why.message}` : ""}` : errText(e);
        if (retried) throw new Error(TOO_BIG(said, false));
        retried = true;
        reset();
        const r = await step(msgs, o, RELOAD_WHY).catch((e2) => {
          if (o.signal.aborted || !isGpuLoss(e2)) throw e2;
          throw new Error(TOO_BIG(said, true));
        });
        onReply?.(r);
        return r;
      }
    },
  };
}
/** The models this browser may run, as the picker lists them. */
export const WEBLLM_MODELS = PINS.models;
