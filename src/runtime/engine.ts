// The Sagebrush engines (engine/web: modular symbols, a_p of elliptic
// curves, Dirichlet characters, dimensions) as the builtin module
// `_sbengine`: call(request JSON) -> reply JSON, the ABI of engine/web.
// The 450 KB WebAssembly module (wasm/sagebrush-engine.wasm) is compiled on
// first use, from wherever the host keeps it:
//   globalThis.__SAGEBRUSH_ENGINE__      its bytes, as base64 (the CLI bundle)
//   globalThis.__SAGEBRUSH_ENGINE_URL__  a URL to fetch synchronously (the
//                                        notebook's worker, where that is allowed)
//   else, in Node, the file wasm/sagebrush-engine.wasm above this module.

import { sha256Hex } from "./sha256";
import * as Obj from "./object";
import { newBuiltinModule, heapLimit } from "./modules";
import { mathHooks } from "./modules";
import { admitHeap } from "./heap";
import { bitLength } from "./ops";
import { JS_ENGINE, JS_HOST } from "./js-engine";
import { raiseCtrlC } from "./ctrlc";
import { INTR, INTR_CTRL_C, NATIVE_CONTROL_BYTE, readIntr, consumeCtrlC, ctrlCPending, rearmCtrlC, requestCtrlC, takeCtrlC, takeFlush } from "./interrupt";
import { loadNativeAddon } from "./native-load";
import { stdout, stderr } from "./builtins";
import * as P from "./progress";

interface Engine {
  memory: WebAssembly.Memory;
  /** Optional (engines from before progress lack it): the progress frames. */
  sb_progress_ptr?(): number;
  sb_panic_ptr?(): number;
  sb_clock_slot?(): number;
  sb_panic_len?(): number;
  // (optional, as the panic record)
  sb_refused_bytes?(): number;
  sb_alloc(len: number): number;
  sb_free(ptr: number, len: number): void;
  sb_call(ptr: number, len: number): number;
  sb_sym_call(ptr: number, len: number): number;
  sb_mp_call(ptr: number, len: number): number;
  // (optional: engines built before the binary entry point lack it)
  sb_bin_call?(ptr: number, len: number): number;
  sb_last_error(): number;
  sb_reply_len(): number;
  // (optional: engines built before item D0 lack it)
  sb_set_memory_share?(v: number): void;
  sb_set_memory_total?(bytes: number, status: number, uncertified: number): void;
  // (optional: engines built before C r16b lack it; status 3 is none)
  sb_set_instance_total?(bytes: number, status: number): number;
  sb_live_estimate?(): number;
  sb_outstanding_bytes?(): number;
  // (optional: engines built before C-2b lack them)
  sb_set_retired_bytes?(bytes: number, faulted: number): number;
  sb_reserve?(whatPtr: number, whatLen: number, bytes: number): number;
  sb_grow?(handle: number, bytes: number): number;
  sb_release?(handle: number): number;
  sb_reply_ptr?(): number;
}

// The live instance.  Assigned only by createInstance (an admitted
// creation) and retire (no-cliffs C r14-r17, C-2b-ii; a test greps for any
// other assignment).
let E: Engine | null = null;

class EngineUnavailable extends Error {}

function engineBytes(): Uint8Array {
  const g = globalThis as any;
  if (typeof g.__SAGEBRUSH_ENGINE__ === "string") {
    // (Node, Bun and Deno: the CLI's 13.5 MB in 5 ms, where atob and the loop below took 60 of each Sage start)
    if (g.process?.versions?.node && typeof g.Buffer === "function") return g.Buffer.from(g.__SAGEBRUSH_ENGINE__, "base64");
    const bin = atob(g.__SAGEBRUSH_ENGINE__);
    const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  if (g.__SAGEBRUSH_ENGINE_URL__) {
    let b: Uint8Array;
    // (in the runner, which has no network, the page fetches it: web/runner)
    if (typeof g.__SAGEBRUSH_FETCH_SYNC__ === "function") b = g.__SAGEBRUSH_FETCH_SYNC__(String(g.__SAGEBRUSH_ENGINE_URL__));
    else {
      const x = new XMLHttpRequest();
      x.open("GET", String(g.__SAGEBRUSH_ENGINE_URL__), false);
      x.responseType = "arraybuffer";
      x.send();
      if (x.status !== 200) throw new Error(`could not load the engine (HTTP ${x.status})`);
      b = new Uint8Array(x.response);
    }
    // (the browser's worker says which bytes it was built with: anything else,
    // a cached copy rewritten, say, is not run; design/security.md, SEC-522-1)
    if (typeof g.__SAGEBRUSH_ENGINE_SHA256__ === "string" && sha256Hex(b) !== g.__SAGEBRUSH_ENGINE_SHA256__) throw new Error("the engine fetched is not the one this page was built with");
    return b;
  }
  const fs = g.process?.getBuiltinModule?.("fs"), path = g.process?.getBuiltinModule?.("path");
  if (fs && path) {
    const start = typeof __dirname === "string" ? __dirname : g.process.cwd();
    for (let dir = start, i = 0; i < 6; i++, dir = path.dirname(dir)) {
      const f = path.join(dir, "wasm", "sagebrush-engine.wasm");
      if (fs.existsSync(f)) return new Uint8Array(fs.readFileSync(f));
    }
  }
  throw new EngineUnavailable("the Sagebrush engine (sagebrush-engine.wasm) is not available here");
}

/** The engine's progress frames (progress.ts), if this engine has them. */
let frames: Uint32Array | null = null;

/** The engine's clock slot (engine/interrupt's tick, the export
 *  sb_clock_slot): its address in the live instance (0: none, an engine before
 *  the tick), and a view of that instance's memory, made again when the
 *  memory has grown (the view is detached: length 0) or the instance is
 *  another. */
let clockSlot = 0;
let clock: Uint32Array | null = null;
let clockOf: WebAssembly.Memory | null = null;
/** The clock's writes (for test/engine-tick.test.ts). */
let clockWrites = 0;

// sagebrush.interrupted: Ctrl-C, polled by the engine's long loops
// (engine/interrupt); an interrupted call traps and the instance is retired.
// The same import copies the engine's progress frames into the shared slots
// (progress.ts), so progress needs no import of its own, and answers the
// page's flush request: what was printed before the call is sent while it runs.
// It also writes this host's clock (microseconds, modulo 2^30) into the
// engine's clock slot, so the engine asks again every 128 checks at most, and
// about once a millisecond when its checks are slower than that, whatever its
// loops' pace; an engine without the slot asks every 1024 checks.
function interrupted(): number {
  const a = clockSlot;
  if (a !== 0 && (a & 3) === 0 && E !== null) {
    const m = E.memory;
    if (clock === null || clockOf !== m || clock.length === 0) {
      clockOf = m;
      clock = new Uint32Array(m.buffer);
    }
    if (a >>> 2 < clock.length) {
      clock[a >>> 2] = ((performance.now() * 1000) >>> 0) & 0x3fffffff;
      clockWrites++;
    }
  }
  if (takeFlush()) {
    stdout.flush();
    stderr.flush();
  }
  if (frames !== null) {
    // (a view of memory that has since grown is detached: length 0; no
    // buffer getter is read on this path, which every poll takes)
    if (frames.length === 0) frames = frameView(E!);
    P.syncFrames(frames);
  }
  return readIntr() & INTR_CTRL_C;
}

/** The instance's clock slot (sb_clock_slot), or 0: none. */
function clockSlotOf(e: Engine): number {
  return typeof e.sb_clock_slot === "function" ? e.sb_clock_slot() >>> 0 : 0;
}

function engine(): Engine {
  // (a native session never makes a wasm instance: a call that reached here without asking native() first is a
  //  missed route, and fails in words rather than running half the session on another engine)
  if (NATIVE) throw new Error("internal: the wasm engine was asked for in a native session");
  if (busy !== null && inCall === 0) {
    if (E === null || E === busy) {
      retire(busy);
      callEnded(true);
    }
    busy = null;
  }
  return E ?? createInstance();
}

// ---------------------------------------------------------------------------
// The native backend (#7, design N1 r3 "How the runtime picks"): chosen once
// per session, before the first engine call, from the installation only.
// - SAGEBRUSH_ENGINE=wasm never loads the addon; SAGEBRUSH_ENGINE=native
//   requires a verified addon, and its absence or failure is an error in
//   words on every engine call (never a silent switch to wasm);
// - otherwise a verified addon (SAGEBRUSH_ADDON, SAGEBRUSH_ADDON_SHA256:
//   native-load.ts) means native;
// - otherwise wasm, with one diagnostic when an addon was given but unusable.
// The browser has no process: always wasm.  engineInfo() is the choice and
// its reason (sagebrush.engine_info(), caps.engine).
// ---------------------------------------------------------------------------

/** The backend in force and why. */
export interface EngineInfo {
  backend: "native" | "wasm";
  why: string;
}
// (undefined: not chosen yet; null: wasm)
let NATIVE: any = undefined;
// The app's engine threads (app/engine/thread.mjs) decide the load while they still have Node's process and leave
// only the outcome here: taken as this module loads, before any of the page's code runs, and removed.
const hosted: { want: string; given: boolean; ok: boolean; addon: any; why: string } | null = (() => {
  const h = (globalThis as any).__SAGEBRUSH_NATIVE__;
  if (h === undefined) return null;
  try {
    delete (globalThis as any).__SAGEBRUSH_NATIVE__;
  } catch {}
  return h && typeof h === "object" ? h : null;
})();
let nativeRefusal: Error | null = null;
let info: EngineInfo = { backend: "wasm", why: "no engine call yet" };
// the session's control words (interrupt.ts: in INTR's shared buffer) and
// its RUN: each native call is a run of its own, so a Stop (STOP_UPTO = RUN)
// ends the call in progress and never a later one
let control: Uint32Array | null = null;
let nativeRun = 0xffffffff;
const CONTROL_VERSION = 1;

/** The backend in force (choosing it if no engine call has yet). */
export function engineInfo(): EngineInfo {
  try {
    native();
  } catch {
    // (the refusal is the call's to report; info says why)
  }
  return { ...info };
}

/** The native addon in force, or null for wasm; throws the refusal when
 * SAGEBRUSH_ENGINE=native can't be honoured. */
function native(): any {
  if (nativeRefusal) throw nativeRefusal;
  if (NATIVE === undefined) chooseBackend();
  if (nativeRefusal) throw nativeRefusal;
  return NATIVE;
}

/** SAGEBRUSH_NATIVE_WHY as engine_info shows it: its first line, without control characters, at most 120
 *  characters; "" when it is unset or says nothing. */
function nativeWhy(v: string | undefined): string {
  if (typeof v !== "string") return "";
  return Array.from(v.split(/[\r\n]/)[0].replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim()).slice(0, 120).join("");
}

function chooseBackend(): void {
  NATIVE = null;
  const p = (globalThis as any).process;
  const env: Record<string, string | undefined> = p && typeof p === "object" && p.env ? p.env : {};
  const want = hosted ? hosted.want : env.SAGEBRUSH_ENGINE || "";
  const refuse = (why: string) => {
    info = { backend: "wasm", why };
    nativeRefusal = new Error(`SAGEBRUSH_ENGINE=native, but ${why}`);
  };
  if (want !== "" && want !== "native" && want !== "wasm") {
    info = { backend: "wasm", why: `SAGEBRUSH_ENGINE is "${want}", not native or wasm` };
    nativeRefusal = new Error(info.why);
    return;
  }
  if (want === "wasm") {
    info = { backend: "wasm", why: "SAGEBRUSH_ENGINE=wasm" };
    return;
  }
  const path = hosted ? (hosted.given ? "(the host's)" : "") : env.SAGEBRUSH_ADDON;
  if (!path) {
    // (the launcher's reason when it set no addon, SAGEBRUSH_NATIVE_WHY: shown, never parsed; its first line, at
    //  most 120 characters, control characters dropped)
    const said = hosted ? "" : nativeWhy(env.SAGEBRUSH_NATIVE_WHY);
    if (want === "native") return refuse(`no native engine is installed (${said || "SAGEBRUSH_ADDON is not set"})`);
    info = { backend: "wasm", why: said ? `no native engine is installed (${said})` : "no native engine is installed" };
    return;
  }
  const r = hosted ? (hosted.ok ? { ok: true as const, addon: hosted.addon } : { ok: false as const, why: hosted.why }) : loadNativeAddon(path, env.SAGEBRUSH_ADDON_SHA256 ?? "");
  let why = r.ok ? "" : r.why;
  if (r.ok) {
    try {
      startNative(r.addon);
      NATIVE = r.addon;
      info = { backend: "native", why: "a verified native engine" };
      return;
    } catch (err: any) {
      // (any thrown value, one without a string conversion included: the refusal is still said, in words)
      let said = "an error";
      try {
        said = String(err?.message ?? err);
      } catch {}
      why = `the native engine could not start (${said})`;
    }
  }
  if (want === "native") return refuse(why);
  info = { backend: "wasm", why };
  // (one diagnostic: an addon was given but is unusable; on the session's own stderr, so it is in the output of the cell
  //  that asked for the engine, and in the app too, whose threads have no process.stderr)
  try {
    stderr.write(`sagebrush: the native engine is not used: ${why}\n`);
    stderr.flush();
  } catch {}
}

/** Claim this process's native session: the control words installed in
 * INTR's shared buffer, no Stop pending, and the ledger's total source. */
function startNative(addon: any): void {
  if (!(INTR.buffer instanceof SharedArrayBuffer) || INTR.buffer.byteLength < NATIVE_CONTROL_BYTE + 16) {
    throw new Error("no shared memory for the native engine's control words");
  }
  const native = new Uint32Array(INTR.buffer, NATIVE_CONTROL_BYTE, 4);
  native[1] = 0xffffffff;
  native[2] = 0xffffffff;
  native[3] = 0;
  Atomics.store(native, 0, CONTROL_VERSION);
  addon.init(native, CONTROL_VERSION, nativeTotalSource);
  // (the capacity module's engine domain becomes this process's heap only once the addon is in force: an init that
  //  refuses leaves it the wasm engine's, as the session that falls back to wasm needs)
  Obj.callObj(Obj.getattr(Obj.hooks.importModule("_capacity"), "_set_native_engine"), []);
  control = native;
  nativeRun = 0xffffffff;
}

/** The ledger's total, asked by the addon on this thread inside a call
 * (design N1 r3.3): lib/_capacity.py's native_total_answer, a JSON text; the
 * runtime's KeyboardInterrupt is {"interrupted": true}, any other error
 * {"error": ...}. */
function nativeTotalSource(): string {
  try {
    const cap = Obj.hooks.importModule("_capacity");
    const r = Obj.callObj(Obj.getattr(cap, "native_total_answer"), []);
    return String(r);
  } catch (err: any) {
    let ki = false;
    try {
      ki = Obj.typeOf(Obj.toPyExc(err)).$mro.includes(Obj.T.KeyboardInterrupt);
    } catch {}
    if (ki) return '{"interrupted": true}';
    return JSON.stringify({ error: String(err?.message ?? err) });
  }
}

/** One native call: a run of its own (a Stop already pending applies to
 * it), the memory share on its cadence, and an interrupted call reported as
 * the runtime's Ctrl-C. */
function nativeCall<T>(addon: any, f: () => T): T {
  nativeRun = (nativeRun + 1) >>> 0;
  addon.setRun(nativeRun);
  if (ctrlCPending()) Atomics.store(control!, 1, nativeRun);
  pushNativeShare(addon);
  try {
    return f();
  } catch (err: any) {
    const m = String(err?.message ?? "");
    // (a fault: the process is faulted for good, every later call refused; in the app's engine the host is told,
    // and it ends this session's process with the fault frame (design N1 r3: app/engine/serve.mjs))
    if (!nativeInterrupted(err) && /^engine_fault:/.test(m)) {
      try {
        (globalThis as any).postMessage?.({ engineFault: m.slice(0, 4096) });
      } catch {}
    }
    // (memory the computer didn't give: the runtime's own kind of error for it, wherever it is caught)
    throw NO_MEMORY.test(m) ? new RangeError(m) : err;
  }
}

/** The addon's errors are "code: message"; an interrupted one (a call, or a reservation whose memory figures' refresh
 *  took the Ctrl-C) is the Ctrl-C that stopped it, raised again for the caller's engineError: true for those. */
function nativeInterrupted(err: any): boolean {
  if (!/^interrupted:/.test(String(err?.message ?? ""))) return false;
  Atomics.or(INTR, 0, INTR_CTRL_C);
  Atomics.notify(INTR, 0);
  return true;
}

/** An addon call outside nativeCall (a host reservation): an interrupted one is the Ctrl-C, as nativeCall's are. */
function nativeHost<T>(f: () => T): T {
  try {
    return f();
  } catch (err) {
    nativeInterrupted(err);
    throw err;
  }
}

let nativeShareAt = -Infinity;
function pushNativeShare(addon: any): void {
  const now = shareClock();
  if (now - nativeShareAt < SHARE_MAX_AGE_MS) return;
  const [share, ageMs] = memoryShare();
  nativeShareAt = now - ageMs;
  addon.setMemoryShare(share);
}

// ---------------------------------------------------------------------------
// Retired instances and admitted creation (no-cliffs C r14 section 2, r15
// sections 3-4, r16, r17 section 2; C-2b scope r2 section 2).
//
// A trapped or stopped instance is retired: its memory stays live until the
// collector frees it, so its bytes D_i (memory.buffer.byteLength after the
// last read of it) are pending in R_ret until BOTH its WebAssembly.Memory and
// that last ArrayBuffer are collected (two FinalizationRegistry callbacks,
// whose held values are the id only, never the targets).  A failed creation
// that may have allocated adds a debt D_fail = M0 per attempt, which nothing
// clears (no reference to wait for) and which makes the domain uncertified.
// R_ret is pushed to the live instance (sb_set_retired_bytes) on creation and
// on every change; the next instance is created only through
// createInstance's admission: phi (M0 + R_ret + O_host) <= E, with E the
// pushed total / 4 and phi = 21/8, the ledger's own figures.
// ---------------------------------------------------------------------------

const PAGE = 65536, MAX_SAFE = 2 ** 53 - 1;
const PHI_NUM = 21n, PHI_DEN = 8n, SHARE_DEN = 4n, NOMINAL_TOTAL = 2 ** 30;

/** What is pending in R_ret: a retired instance (until both of its
 * finalizers fire) or a failed creation's debt (until the process ends). */
interface Pending {
  bytes: number;
  debt: boolean;
  memoryGone: boolean;
  bufferGone: boolean;
}
const pending = new Map<number, Pending>();
let retiredSum = 0;
// sticky: a failed creation that may have allocated (the debt), or a sum
// that would not be exact; the domain is uncertified from then on
let fault = false, overflow = false;
let nextId = 1, liveId = 0;
/** The creation credit (M0) while a creation is in progress, else 0. */
let creating = 0;
/** Engine calls in progress (creation needs none). */
let inCall = 0;
/** The instance a call is using, or that is being created, from before its first step to after its last; else null.  Set
 * and cleared by plain assignments, which need no stack: a call that ended early (the stack ran out in it, or in the
 * clean-up after it) leaves its instance here, in no known state, and the next one retires it (engine). */
let busy: Engine | null = null;
/** The open host handles of this domain (O_host, by count) and their bytes. */
let oHost = 0, oHostBytes = 0;

/** Add to R_ret, exactly or fail closed (an inexact sum is a fault); once (a retirement cut short is done again). */
function addPending(id: number, p: Pending) {
  if (pending.has(id)) return;
  pending.set(id, p);
  if (retiredSum + p.bytes > MAX_SAFE) overflow = fault = true;
  else retiredSum += p.bytes;
}

// The finalizers (replaced by tests): each target's collection calls
// collected(id, kind).  Without FinalizationRegistry nothing is removed, and
// R_ret only grows: conservative.
type Register = (target: object, id: number, kind: "memory" | "buffer") => void;
function realRegister(): Register | null {
  const FR = (globalThis as any).FinalizationRegistry;
  if (typeof FR !== "function") return null;
  const mem = new FR((id: number) => collected(id, "memory"));
  const buf = new FR((id: number) => collected(id, "buffer"));
  return (target, id, kind) => (kind === "memory" ? mem : buf).register(target, id);
}
// (the one real pair, kept for the process: the test hooks restore it rather
// than building another, so a registry never becomes garbage while it still
// has targets)
const REAL_REGISTER: Register | null = realRegister();
let register: Register | null = REAL_REGISTER;

/** A finalizer fired: the entry goes once both have; repeats, and ids that
 * are a debt or gone, are no-ops. */
function collected(id: number, kind: "memory" | "buffer") {
  const p = pending.get(id);
  if (!p || p.debt) return;
  if (kind === "memory") p.memoryGone = true;
  else p.bufferGone = true;
  if (!(p.memoryGone && p.bufferGone)) return;
  pending.delete(id);
  if (!overflow) retiredSum -= p.bytes;
  // (a finalizer runs between calls: an instance still in use then is one whose call ended early, not to be called)
  if (busy === null) pushRetired();
}

/** Push R_ret and the failed-creation fault to the live instance. */
function pushRetired() {
  if (E === null || typeof E.sb_set_retired_bytes !== "function") return;
  // (an inexact sum pushes the largest exact page multiple, faulted)
  const bytes = overflow ? Math.floor(MAX_SAFE / PAGE) * PAGE : retiredSum;
  E.sb_set_retired_bytes(bytes, fault ? 1 : 0);
}

/** Retire the live instance after its last read (the caller has finished
 * every read of it, symCall's error included): freeze D_i, register both
 * finalizers, and drop every root this module holds (E, the frames view and
 * the share cache), so the old instance can be collected even when the
 * next creation is refused. */
function retire(e: Engine) {
  if (E !== e) return;
  const memory = e.memory, buffer = memory.buffer;
  const id = liveId;
  addPending(id, { bytes: buffer.byteLength, debt: false, memoryGone: false, bufferGone: false });
  if (register) {
    register(memory, id, "memory");
    register(buffer, id, "buffer");
  }
  E = null;
  liveId = 0;
  frames = null;
  clockSlot = 0;
  clock = clockOf = null;
  shareTo = null;
}

/** The module's own initial memory in bytes (M0), or null when it isn't one
 * plain defined memory (none, imported, shared, several, or unreadable). */
export function initialMemory(bytes: Uint8Array): number | null {
  let i = 8;
  const uleb = (): number => {
    let r = 0, s = 0, b: number;
    do {
      if (i >= bytes.length || s > 49) throw new Error("truncated");
      b = bytes[i++];
      r += (b & 0x7f) * 2 ** s;
      s += 7;
    } while (b & 0x80);
    return r;
  };
  try {
    if (bytes.length < 8 || bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) return null;
    let found: number | null = null;
    while (i < bytes.length) {
      const id = bytes[i++], size = uleb(), end = i + size;
      if (end > bytes.length) return null;
      if (id === 2) {
        // (an imported memory is not the module's own)
        for (let n = uleb(), k = 0; k < n; k++) {
          for (let s = 0; s < 2; s++) {
            const len = uleb(); // (read first: uleb moves i)
            i += len;
          }
          const kind = bytes[i++];
          if (kind === 2) return null;
          if (kind === 0) uleb();
          else if (kind === 1) {
            i++;
            const f = uleb();
            uleb();
            if (f & 1) uleb();
          } else if (kind === 3) i += 2;
          else if (kind === 4) {
            i++;
            uleb();
          } else return null;
        }
      } else if (id === 5) {
        if (uleb() !== 1) return null;
        const flags = uleb();
        if (flags & ~1) return null;
        found = uleb() * PAGE;
      }
      i = end;
    }
    return found;
  } catch {
    return null;
  }
}

/** A creation refused by the admission: raised as the memory guards'
 * refusal (lib/_memguard.py), with the retired bytes shown. */
class CreationRefused extends Error {
  constructor(
    /** the scope of the row that refused (C r16b): "instance" or "shared" */
    readonly row: "instance" | "shared",
    readonly need: bigint,
    readonly limit: bigint,
    readonly initial: number,
    readonly retired: number,
    readonly inexact: boolean,
  ) {
    super(
      row === "instance"
        ? `a new engine instance needs ${need} bytes of its own address space, but an instance is allowed ${limit} here`
        : `a new engine instance needs ${need} bytes with what retired instances still hold (${retired}), but the engine is allowed ${limit} here`,
    );
  }
}

// Test hooks (test/engine-retire.test.ts): another module (never the
// production one, so its failed creations are debt), another import object
// (not our frozen one: likewise), a total, and the finalizers.
let testModule: Uint8Array | null = null;
let testImports: object | null = null;
let testTotals: Totals | null = null;

/** The totals for the admission (memoryTotals; the ledger reads the same
 * push the same way). */
function admissionTotals(): Totals {
  return testTotals ?? memoryTotals();
}

/** E for a total as pushed: total / 4 (the nominal total when none). */
function allowanceOf([bytes, status]: [number, number]): bigint {
  const b = status >= 0 && status <= 2 && bytes >= 0 ? BigInt(bytes) : BigInt(NOMINAL_TOTAL);
  return b / SHARE_DEN;
}

/** What another of the runtime's own WebAssembly modules may use (src/runtime/skltree.ts; the decision-tree design note
 * r3 §6), from the rows creationCheck reads.  space: the address space of one of its instances, whole, since such a
 * module runs one call at a time in an instance and states all that call needs.  memory: a quarter of what the machine
 * has for the session (the nominal total when nothing says), or null when no row says so beside an instance's. */
export function moduleAllowance(): { space: bigint; memory: bigint | null } {
  const t = admissionTotals(), shared = sharedOf(t);
  const [bytes, status] = t.instance ?? [-1, -1];
  return { space: status >= 0 && status <= 2 && bytes >= 0 ? BigInt(bytes) : 2n ** 32n, memory: shared === null ? null : allowanceOf(shared) };
}

/** The creation admission (C r15 section 3.2 with C r16b's scopes): on the
 * instance row phi (M0 + O_host) <= E_inst, retired instances being
 * outside its scope; on the shared row, when one applies, phi (M0 + R_ret
 * + O_host) <= E_shared.  The refusal, or null; an inexact R_ret refuses
 * (fail closed). */
function creationCheck(m0: number, t: Totals): CreationRefused | null {
  const refuse = (row: "instance" | "shared", need: bigint, limit: bigint) =>
    new CreationRefused(row, (PHI_NUM * need + PHI_DEN - 1n) / PHI_DEN, limit, m0, row === "shared" ? retiredSum : 0, overflow);
  if (t.instance) {
    const limit = allowanceOf(t.instance);
    const need = BigInt(m0) + BigInt(oHostBytes);
    if (PHI_NUM * need > PHI_DEN * limit) return refuse("instance", need, limit);
  }
  const shared = sharedOf(t);
  if (shared || overflow) {
    const limit = allowanceOf(shared ?? [-1, -1]);
    const need = BigInt(m0) + BigInt(retiredSum) + BigInt(oHostBytes);
    if (overflow || PHI_NUM * need > PHI_DEN * limit) return refuse("shared", need, limit);
  }
  return null;
}

/** The engine's compiled module and its initial memory, kept for the session (a page's worker, a process) with the sum
 * its bytes were checked against: it holds no memory of an instance, and the instance after a Stop or a trap is made
 * from it, not from bytes fetched, checked and compiled once more.  Another sum (another build's engine) is another
 * module. */
let engineModule: { module: WebAssembly.Module; m0: number; sum: unknown } | null = null;
function keptModule(): { module: WebAssembly.Module; m0: number } {
  const sum = (globalThis as any).__SAGEBRUSH_ENGINE_SHA256__;
  if (engineModule === null || engineModule.sum !== sum) {
    engineModule = null;
    engineModule = { ...compiled(engineBytes()), sum };
  }
  return engineModule;
}
function compiled(bytes: Uint8Array): { module: WebAssembly.Module; m0: number } {
  const m0 = initialMemory(bytes);
  if (m0 === null) throw new Error("internal error: the engine module's initial memory can't be read");
  return { module: new WebAssembly.Module(bytes as any), m0 };
}

/** The creation transaction: the only way E gets a new instance. */
function createInstance(): Engine {
  // the genuine outer boundary: no open host handle, no call, no creation
  if (oHost !== 0 || inCall !== 0 || creating !== 0) {
    throw new Error(`internal error: an engine instance must be created at the outer boundary (open host handles ${oHost}, calls ${inCall}, creating ${creating})`);
  }
  const production = testModule === null;
  // phase 1: compile (no instance memory exists yet: a failure is refunded,
  // there being nothing to refund)
  const { module, m0 } = testModule ? compiled(testModule) : keptModule();
  // the admission, with the full state
  const totals = admissionTotals();
  const refused = creationCheck(m0, totals);
  if (refused) throw refused;
  const id = nextId++;
  creating = m0;
  try {
    // phase 2: our own import object, frozen plain functions
    const ours = testImports === null;
    const imports = testImports ?? Object.freeze({ sagebrush: Object.freeze({ interrupted }) });
    // phase 3: instantiation
    let exports: Engine;
    try {
      exports = new WebAssembly.Instance(module, imports as any).exports as unknown as Engine;
    } catch (err) {
      // refunded only for the validated production module with our import
      // object (its build check: no start section, segments in bounds, so
      // nothing can fail after its memory exists); anything else may have
      // allocated: a debt for this attempt, never coalesced
      if (!(production && ours)) {
        addPending(id, { bytes: m0, debt: true, memoryGone: false, bufferGone: false });
        fault = true;
      }
      // (no memory for a new instance: with the size of the memory it starts with)
      if (err instanceof RangeError && /out of memory/i.test(err.message)) throw new RangeError(refusal(m0));
      throw err;
    }
    // (in use until its last step here: one whose creation ends early is not kept)
    E = busy = exports;
    liveId = id;
  } finally {
    creating = 0;
  }
  const e = E;
  // the totals and R_ret, before anything runs on it
  if (typeof e.sb_set_memory_total === "function") pushTotals(e, totals);
  pushRetired();
  clockSlot = clockSlotOf(e);
  frames = typeof e.sb_progress_ptr === "function" ? frameView(e) : null;
  if (frames) {
    // (a call that does not come back leaves the instance in no known state: its error goes on, and busy stays)
    const reply = rawCall(e, '{"fn":"progress_tables"}');
    try {
      P.setEngineTables(JSON.parse(reply).ok);
    } catch {
      frames = null;
    }
  }
  busy = null;
  return e;
}

// The memory share of a default polynomial factorization (item D0,
// plan-d0-capacity-r2 §3): lib/_capacity.py's poly_share, pushed into the
// instance before a dispatch when the observation last pushed to it is
// 250 ms old or more (one clock comparison per call otherwise), so a
// factorization sees the share of its call's entry, and a long call keeps
// it.  The age is the observation's, not the push's: poly_share may hand
// over its own snapshot, up to 250 ms old, and the two caches share the one
// 250 ms budget (CORR-PR122-3).  An instance's
// dispatches are serialized.  The push is optional both ways: an engine
// without sb_set_memory_share is left alone, and a share that can't be had
// is pushed as -1 (none: the factorization keeps its 512 MiB).
let shareTo: Engine | null = null, shareAt = 0;
const SHARE_MAX_AGE_MS = 250, WASM_CEILING = 2 ** 32;
// (the clock, monotonic; replaced by tests)
let shareClock = () => performance.now();
export function setShareClock(f: (() => number) | null) {
  shareClock = f ?? (() => performance.now());
  shareTo = null;
}
export function pushShare(e: Engine) {
  if (typeof e.sb_set_memory_share !== "function") return;
  const now = shareClock();
  if (e === shareTo && now - shareAt < SHARE_MAX_AGE_MS) return;
  shareTo = e;
  shareAt = now;
  const [share, ageMs] = memoryShare();
  shareAt = now - ageMs;
  busy = e;
  e.sb_set_memory_share(share);
  busy = null;
  // the engine ledger's total (no-cliffs plan C r10 section 1), on the same
  // cadence; an engine without the export is left alone
  if (typeof e.sb_set_memory_total === "function") {
    const totals = admissionTotals();
    busy = e;
    pushTotals(e, totals);
    busy = null;
  }
}
/** The totals by row extent (no-cliffs C r16b): the instance-local one
 * (one memory's address space: retired instances are outside it), or null;
 * the shared one, or null when no shared row applies (pushed as status 3,
 * absent, never as zero). */
interface Totals {
  instance: [number, number] | null;
  shared: [number, number] | null;
  /** 1 when some applicable row of either extent is joint or unknown
   * (C r17 section 1.3: engine_uncertified), else 0 */
  uncertified: number;
}
/** The shared row in force (C r16b section 3.2, fail closed): none only
 * beside an instance row; with neither, the nominal total (absence is
 * never an empty set of checks). */
function sharedOf(t: Totals): [number, number] | null {
  return t.shared ?? (t.instance ? null : [-1, -1]);
}
/** Push both totals; an engine without sb_set_instance_total (before C
 * r16b) gets the one total of before. */
function pushTotals(e: Engine, t: Totals) {
  if (typeof e.sb_set_instance_total === "function") {
    e.sb_set_instance_total(t.instance ? t.instance[0] : 0, t.instance ? t.instance[1] : 3);
    // (absent: no shared row, only beside an instance row; uncertified
    // still comes with it)
    const shared = sharedOf(t);
    e.sb_set_memory_total!(shared ? shared[0] : 0, shared ? shared[1] : 3, t.uncertified);
  } else {
    const [bytes, status, uncertified] = memoryTotal();
    e.sb_set_memory_total!(bytes, status, uncertified);
  }
}
// (a Map, not a plain object: an inherited name such as "toString" or
// "__proto__" is no status; the correctness review's LIMIT-C2BII-1 r2 finding)
const TOTAL_STATUS: ReadonlyMap<string, number> = new Map([
  ["observed", 0],
  ["zero", 1],
  ["nominal", 2],
]);
/** A status name's code: only one of the known names, as a string; else
 * undefined (malformed). */
function statusCode(s: unknown): number | undefined {
  return typeof s === "string" ? TOTAL_STATUS.get(s) : undefined;
}
/** lib/_capacity.py engine_total as [bytes, status code, uncertified]: none
 * (status -1, which the engine reads as the nominal total) when it can't
 * be had.  uncertified (no-cliffs plan C r17 section 1.3) is 1 when
 * engine_rows finds an applicable row that is joint (it also bounds a host
 * domain: the instance has no fresh measure of it) or an incomplete
 * classification; engine_total's own joint flag covers only the rows at
 * the least limit, so it is not used for this. */
function memoryTotal(): [number, number, number] {
  try {
    const m = Obj.hooks.importModule("_capacity");
    const t: any = Obj.callObj(Obj.getattr(m, "engine_total"), []);
    const get = (o: any, k: string) => Obj.unbox(Obj.callObj(Obj.getattr(o, "get"), [k]));
    let bytes: any = get(t, "bytes");
    if (typeof bytes === "bigint") bytes = bytes <= 9007199254740991n && bytes >= 0n ? Number(bytes) : -1;
    const status = statusCode(get(t, "status")) ?? -1;
    return [typeof bytes === "number" && Number.isInteger(bytes) && bytes >= 0 ? bytes : -1, status, rowsUncertified(m)];
  } catch (e) {
    // (as memoryShare: a Ctrl-C seen by the collector is set again)
    try {
      if (Obj.typeOf(Obj.toPyExc(e)).$mro.includes(Obj.T.KeyboardInterrupt)) rearmCtrlC();
    } catch {}
    return [-1, -1, 0];
  }
}
/** lib/_capacity.py engine_totals (no-cliffs C r16b section 3.1): each
 * extent's least row as [bytes, status code], or null for an extent with
 * no row.  The shape is validated: a dict with both keys, each None or a
 * dict with a valid bytes and status.  The shared one is absent only when
 * it is an explicit None beside a VALID instance record; missing,
 * malformed, or None with no valid instance row, it is the nominal total
 * (as memoryTotal): never "absent" by mistake.  A malformed instance record
 * is no instance row. */
function memoryTotals(): Totals {
  try {
    const m = Obj.hooks.importModule("_capacity");
    const t: any = Obj.callObj(Obj.getattr(m, "engine_totals"), []);
    const isDict = (o: any) => o != null && typeof o === "object" && Obj.isinstance(o, Obj.T.dict);
    const has = (o: any, k: string) => Obj.unbox(Obj.callObj(Obj.getattr(o, "__contains__"), [k])) === true;
    const get = (o: any, k: string) => Obj.unbox(Obj.callObj(Obj.getattr(o, "get"), [k]));
    // a record: null for an explicit None, the tuple when valid, else
    // "malformed" (a missing key is malformed, never None)
    const one = (o: any, k: string): [number, number] | null | "malformed" => {
      if (!has(o, k)) return "malformed";
      const r = get(o, k);
      if (r === null || r === undefined) return null;
      if (!isDict(r) || !has(r, "bytes") || !has(r, "status")) return "malformed";
      let bytes: any = get(r, "bytes");
      if (typeof bytes === "bigint") bytes = bytes <= 9007199254740991n && bytes >= 0n ? Number(bytes) : -1;
      const status = statusCode(get(r, "status"));
      if (status === undefined || typeof bytes !== "number" || !Number.isInteger(bytes) || bytes < 0) return "malformed";
      return [bytes, status];
    };
    if (!isDict(t)) throw new Error("engine_totals: not a dict");
    const i = one(t, "instance");
    const sh = one(t, "shared");
    const instance = Array.isArray(i) ? i : null;
    const shared = Array.isArray(sh) ? sh : sh === null && instance ? null : ([-1, -1] as [number, number]);
    return { instance, shared, uncertified: rowsUncertified(m) };
  } catch (e) {
    try {
      if (Obj.typeOf(Obj.toPyExc(e)).$mro.includes(Obj.T.KeyboardInterrupt)) rearmCtrlC();
    } catch {}
    return { instance: null, shared: [-1, -1], uncertified: 0 };
  }
}
/** 0 only when _capacity.engine_uncertified() is exactly False
 * (fail-closed: any other error is 1).  A KeyboardInterrupt is rethrown, so
 * memoryTotal's catch sets the Ctrl-C again, as for the other collectors
 * (the correctness review's CORR-C2A-3: a Ctrl-C the helper consumed is not lost). */
function rowsUncertified(m: any): number {
  try {
    return Obj.unbox(Obj.callObj(Obj.getattr(m, "engine_uncertified"), [])) === false ? 0 : 1;
  } catch (e) {
    let ki = false;
    try {
      ki = Obj.typeOf(Obj.toPyExc(e)).$mro.includes(Obj.T.KeyboardInterrupt);
    } catch {}
    if (ki) throw e;
    return 1;
  }
}
/** [poly_share() as an integer from 0 to 4 GiB, or -1; the age of its
 * observation in ms, from 0 to 250]. */
function memoryShare(): [number, number] {
  try {
    const m = Obj.hooks.importModule("_capacity");
    // (0 unless poly_share says otherwise: a replacement for it, in a test,
    // has no snapshot)
    Obj.setattr(m, "_poly_age", 0);
    let v: any = Obj.callObj(Obj.getattr(m, "poly_share"), []);
    if (typeof v === "bigint") v = v <= BigInt(WASM_CEILING) && v >= 0n ? Number(v) : -1;
    let age: any = Obj.getattr(m, "_poly_age");
    age = age instanceof Obj.FloatBox ? age.v : Number(Obj.unbox(age));
    const ageMs = Number.isFinite(age) ? Math.min(SHARE_MAX_AGE_MS, Math.max(0, age * 1000)) : SHARE_MAX_AGE_MS;
    return [typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= WASM_CEILING ? v : -1, ageMs];
  } catch (e) {
    // (a Ctrl-C seen by the collector's Python code consumed the flag: set
    // it again, so the call it came before is interrupted, not this push;
    // rearmCtrlC, through requestCtrlC, also wakes a time.sleep waiting on
    // the word, as every producer of Ctrl-C does: #135; and one Stop's
    // collection is not repeated)
    try {
      if (Obj.typeOf(Obj.toPyExc(e)).$mro.includes(Obj.T.KeyboardInterrupt)) rearmCtrlC();
    } catch {}
    return [-1, 0];
  }
}

/** A view of the engine's frame area (again after its memory grows). */
function frameView(e: Engine): Uint32Array | null {
  const p = e.sb_progress_ptr!();
  return p ? new Uint32Array(e.memory.buffer, p, P.FRAME_WORDS) : null;
}

function rawCall(e: Engine, request: string): string {
  const req = new TextEncoder().encode(request);
  const p = blockIn(e, req.length);
  new Uint8Array(e.memory.buffer, p, req.length).set(req);
  let r: number;
  try {
    r = e.sb_call(p, req.length);
  } catch (err) {
    throw refusalOf(e, err);
  }
  e.sb_free(p, req.length);
  return new TextDecoder().decode(new Uint8Array(e.memory.buffer, r, e.sb_reply_len()));
}

/** A panic in the engine: a bug, raised as SystemError (engineError). */
export class EnginePanic extends Error {}

/** The words for memory the engine asked for and didn't get (Obj.toPyExc makes them a MemoryError). */
const refusal = (bytes: number, full = false) =>
  `no_memory: ${full ? "the engine's memory is full, at most 4 GiB as WebAssembly" : "the computer couldn't give the memory needed"} (${bytes} more bytes were asked for)`;

/** After a trap, before the instance is retired: memory the engine asked for and didn't get (engine/web
 *  sb_refused_bytes) as the MemoryError it is anywhere else, with its size; another trap as it is. */
function refusalOf(e: Engine, err: unknown): unknown {
  // (Rust ends a call it can't go on with by the `unreachable` instruction, as V8, JavaScriptCore and Firefox name it)
  if (!(err instanceof WebAssembly.RuntimeError) || !/unreachable/i.test(err.message) || typeof e.sb_refused_bytes !== "function") return err;
  try {
    const bytes = e.sb_refused_bytes() >>> 0;
    if (bytes === 0) return err;
    const full = e.memory.buffer.byteLength + bytes > WASM_CEILING;
    return new RangeError(refusal(bytes, full));
  } catch {
    return err;
  }
}

/** A block in the engine's memory for a request.  (A refusal traps, and `busy`, which the caller has set, stays: the
 *  next call has a new instance) */
function blockIn(e: Engine, bytes: number): number {
  try {
    return e.sb_alloc(bytes);
  } catch (err) {
    throw refusalOf(e, err);
  }
}

/** After a trap, before the instance is retired: the engine's panic record
 *  (engine/web sb_panic_ptr) as an EnginePanic, or the trap as it is (an
 *  interruption, a host error, an engine without the record, or none). */
function panicOf(e: Engine, err: unknown): unknown {
  const refused = refusalOf(e, err);
  if (refused !== err) return refused;
  if (!(err instanceof WebAssembly.RuntimeError) || typeof e.sb_panic_len !== "function" || typeof e.sb_panic_ptr !== "function") return err;
  try {
    const n = e.sb_panic_len() >>> 0;
    if (n === 0 || n > 512) return err;
    const bytes = new Uint8Array(e.memory.buffer, e.sb_panic_ptr() >>> 0, n);
    // (whole characters: the record is cut at 512 bytes, maybe inside one)
    let text = "";
    for (let k = n; k >= n - 3 && k > 0; k--) {
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, k));
        break;
      } catch {
        text = "";
      }
    }
    if (text === "") return err;
    // ("panicked at <file:line:col>:\n<message>", std's form)
    const m = /^panicked at ([^\n]*?):\n([\s\S]*)$/.exec(text);
    return new EnginePanic(m ? `${m[2].replace(/\s+/g, " ").trim()} (at ${m[1]})` : text.replace(/\s+/g, " ").trim());
  } catch {
    return err;
  }
}

/** After an engine call: its progress frames' calls end (all of them, and a
 *  new engine generation, when the call trapped and the instance is gone). */
function callEnded(trapped: boolean) {
  if (trapped) frames = null;
  P.endFrames(trapped);
}

/** The error for a call the computer didn't give its memory: the native engine's own, and refusalOf's. */
const NO_MEMORY = /^no_memory: /;

/** The characters from which a native text request goes as bytes. */
const NATIVE_BYTES_MIN = 1 << 20;

/** A text request for the addon.  A large one is its UTF-8 bytes, in memory JavaScript makes: when the computer can't
 *  give it, that is a RangeError (engineError's MemoryError), where the addon's own copy of a string can't be refused
 *  and ends the process. */
function nativeText(request: string): string | Uint8Array {
  return request.length < NATIVE_BYTES_MIN ? request : new TextEncoder().encode(request);
}

export function engineCall(request: string): string {
  const addon = native();
  if (addon) {
    const req = nativeText(request);
    return nativeCall(addon, () => addon.engineCall(req));
  }
  const e = engine();
  pushShare(e);
  // an ASCII request (every engine request so far) is written straight
  // into the engine's memory: no request-sized copy outside it (plan F4
  // r4 §2a: a 1024 x 1024 echelon request is 20 MiB); otherwise as before
  let n = request.length;
  busy = e;
  let p = blockIn(e, n);
  if (new TextEncoder().encodeInto(request, new Uint8Array(e.memory.buffer, p, n)).read !== n) {
    e.sb_free(p, n);
    const req = new TextEncoder().encode(request);
    n = req.length;
    p = blockIn(e, n);
    new Uint8Array(e.memory.buffer, p, n).set(req);
  }
  let r: number;
  inCall++;
  try {
    r = e.sb_call(p, n);
  } catch (err) {
    // a Rust panic (wasm unreachable) leaves the instance unusable
    inCall--;
    const why = panicOf(e, err);
    retire(e);
    callEnded(true);
    busy = null;
    throw why;
  }
  inCall--;
  callEnded(false);
  e.sb_free(p, n);
  busy = null;
  return new TextDecoder().decode(new Uint8Array(e.memory.buffer, r, e.sb_reply_len()));
}

/** A symbolic-engine call (engine/sym/src/api.rs).  Errors come back in
 *  band ("err\x1fKind\x1fmessage"), also when they abort the instance. */
export function symCall(request: string): string {
  const n = native();
  if (n) {
    // (outside the try: a request that can't be made is no call, and has no error of the engine's to read)
    const req = nativeText(request);
    try {
      return nativeCall(n, () => n.symCall(req));
    } catch (err: any) {
      if (NO_MEMORY.test(String(err?.message ?? ""))) throw err;
      // (as the wasm path: an aborted call's error, when it left one)
      let msg = "";
      try {
        msg = n.lastError();
      } catch {}
      if (msg) return msg;
      throw err;
    }
  }
  const e = engine();
  pushShare(e);
  const req = new TextEncoder().encode(request);
  busy = e;
  const p = blockIn(e, req.length);
  new Uint8Array(e.memory.buffer, p, req.length).set(req);
  let r: number;
  inCall++;
  try {
    r = e.sb_sym_call(p, req.length);
  } catch (err) {
    inCall--;
    // an error or an interrupt trapped: read the error (an engine call that
    // may grow the memory: before D_i is frozen; after the panic record,
    // which that call could overwrite), then retire the instance
    const why = panicOf(e, err);
    let msg = "";
    if (!NO_MEMORY.test(String((why as any)?.message ?? ""))) try {
      const q = e.sb_last_error();
      msg = new TextDecoder().decode(new Uint8Array(e.memory.buffer, q, e.sb_reply_len()));
    } catch {
      // the instance is gone
    }
    retire(e);
    callEnded(true);
    busy = null;
    if (msg) return msg;
    throw why;
  }
  inCall--;
  callEnded(false);
  e.sb_free(p, req.length);
  busy = null;
  return new TextDecoder().decode(new Uint8Array(e.memory.buffer, r, e.sb_reply_len()));
}

/** A multivariate polynomial call (engine/mpoly): binary request and reply
 *  (sagebrush_mpoly::call_framed); errors come back in band ("er..."). */
export function mpCall(req: Uint8Array): Uint8Array {
  const n = native();
  if (n) return nativeCall(n, () => n.mpCall(req)); // (a fresh Uint8Array over its own ArrayBuffer)
  const e = engine();
  pushShare(e);
  busy = e;
  const p = blockIn(e, req.length);
  new Uint8Array(e.memory.buffer, p, req.length).set(req);
  let r: number;
  inCall++;
  try {
    r = e.sb_mp_call(p, req.length);
  } catch (err) {
    // an interrupt (or a bug) trapped: retire the instance
    inCall--;
    const why = panicOf(e, err);
    retire(e);
    callEnded(true);
    busy = null;
    throw why;
  }
  inCall--;
  callEnded(false);
  e.sb_free(p, req.length);
  busy = null;
  return new Uint8Array(e.memory.buffer, r, e.sb_reply_len()).slice();
}

/** A binary call (SBW1, engine/wire): binary request and reply, errors in
 *  band ("er" records); null when the engine predates the entry point (the
 *  caller keeps its JSON path). */
export function binCall(req: Uint8Array): Uint8Array | null {
  const n = native();
  if (n) return nativeCall(n, () => n.binCall(req)); // (a fresh Uint8Array over its own ArrayBuffer)
  const e = engine();
  if (!e.sb_bin_call) return null;
  pushShare(e);
  busy = e;
  const p = blockIn(e, req.length);
  new Uint8Array(e.memory.buffer, p, req.length).set(req);
  let r: number;
  inCall++;
  try {
    r = e.sb_bin_call(p, req.length);
  } catch (err) {
    // an interrupt, memory it wasn't given (or a bug) trapped: retire the instance
    inCall--;
    const why = refusalOf(e, err);
    retire(e);
    callEnded(true);
    busy = null;
    throw why;
  }
  inCall--;
  callEnded(false);
  e.sb_free(p, req.length);
  busy = null;
  return new Uint8Array(e.memory.buffer, r, e.sb_reply_len()).slice();
}

// The run of bytes binCallPieces copies into or out of the engine's memory
// between two checks for Ctrl-C; the frame cap (engine/wire FRAME_CAP) and
// the most pieces a request may come in (engine/py src/lib.rs, the same).
const BIN_CHUNK = 1 << 20;
export const BIN_FRAME_CAP = 1 << 28;
export const BIN_MAX_PIECES = 1 << 16;

/** A pieces request refused before anything is allocated: past the frame
 *  cap, or in too many pieces. */
export class BinRequestRefused extends Error {}

/** A native pieces request whose staged copy the ledger refused: its figures (the native ledger's refusal record). */
export class StagingRefused extends Error {
  constructor(readonly memory: any) {
    super("the gathered request's memory was refused");
  }
}

/** binCall with the request in pieces and the reply in pieces of at most
 *  BIN_CHUNK bytes (the Sage-mode echelon's frame-sized calls): neither copy
 *  is one step, and a pending Ctrl-C is seen after each run (before the
 *  engine runs, or after its reply: the builtin's catch raises it as
 *  KeyboardInterrupt).  null when the engine predates the entry point. */
export function binCallPieces(pieces: Uint8Array[]): Uint8Array[] | null {
  // (before anything is allocated, the engine's memory included: the
  // pieces' count and their summed size against the frame cap, whatever
  // they are made of, one array repeated included)
  const total = admitPieces(pieces, (a) => a.length);
  // (native: the same pieces in, the same pieces out and the same checks for Ctrl-C, through the addon's one
  //  binCall; never the wasm engine once native is in force)
  const n = native();
  if (n) {
    // (the gathered request is a copy in this process's heap, outside the addon's own accounting: it is reserved on the
    //  native ledger before it is made, and a refusal is the memory guard's, before anything is allocated or called;
    //  the reply is one array over memory JavaScript allocates, the pieces views of it)
    const reserve = (bytes: number) => {
      const held = hostReserve("a binary engine request gathered from its pieces", bytes);
      if ("memory" in held) throw new StagingRefused(held.memory);
      return () => hostRelease(held);
    };
    return binCallPiecesVia(
      (req) => {
        const b: Uint8Array = nativeCall(n, () => n.binCall(req));
        return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
      },
      pieces,
      total,
      BIN_CHUNK,
      reserve,
    );
  }
  const e = engine();
  if (!e.sb_bin_call) return null;
  pushShare(e);
  return binCallPiecesOn(e, pieces, total, BIN_CHUNK);
}

/** binCallPieces through a call that takes the whole request and gives the whole reply (the native addon's
 *  binCall): the request gathered and the reply split in runs of `chunk` bytes, a pending Ctrl-C seen after each
 *  run, as binCallPiecesOn does with the engine's memory. */
function binCallPiecesVia(
  call: (req: Uint8Array) => Uint8Array,
  pieces: Uint8Array[],
  total: number,
  chunk: number,
  reserve: (bytes: number) => () => void = () => () => {},
): Uint8Array[] {
  // (the request's staged copy reserved first: a refusal throws before it is allocated or anything is called)
  const release = reserve(total);
  try {
    return gatherCallSplit(call, pieces, total, chunk);
  } finally {
    release();
  }
}

/** binCallPiecesVia's body: the request gathered, one call, the reply split into views of at most `chunk` bytes (the
 *  call's reply is a fresh buffer no one else holds, so its views are its pieces). */
function gatherCallSplit(call: (req: Uint8Array) => Uint8Array, pieces: Uint8Array[], total: number, chunk: number): Uint8Array[] {
  const req = new Uint8Array(total);
  let at = 0;
  let since = 0;
  for (const a of pieces) {
    for (let i = 0; i < a.length; i += chunk) {
      const part = a.subarray(i, Math.min(a.length, i + chunk));
      req.set(part, at);
      at += part.length;
      since += part.length;
      if (since >= chunk) {
        since = 0;
        if (readIntr() & INTR_CTRL_C) throw new Error("interrupted while copying the request");
      }
    }
  }
  const r = call(req);
  const out: Uint8Array[] = [];
  for (let i = 0; i < r.length; i += chunk) {
    out.push(r.subarray(i, Math.min(r.length, i + chunk)));
    if (readIntr() & INTR_CTRL_C) throw new Error("interrupted while copying the reply");
  }
  return out;
}

/** The pieces' summed size, or BinRequestRefused: too many pieces (checked
 *  first, before any piece is looked at), or a sum past the frame cap
 *  (checked as it grows: no overflow).  sizeOf may raise for a piece of
 *  the wrong kind; nothing is allocated per piece. */
function admitPieces<T>(pieces: T[], sizeOf: (x: T) => number): number {
  if (pieces.length > BIN_MAX_PIECES) throw new BinRequestRefused(`a request in more than ${BIN_MAX_PIECES} pieces`);
  let total = 0;
  for (let i = 0; i < pieces.length; i++) {
    total += sizeOf(pieces[i]);
    if (total > BIN_FRAME_CAP) throw new BinRequestRefused(`a request past the frame cap of ${BIN_FRAME_CAP} bytes`);
  }
  return total;
}

/** The views of a pieces request's pieces, made only once the request is
 *  admitted (the builtin's list: a view per piece is metadata the size of
 *  the list, so it comes after the count and size checks). */
function pieceViews<T>(pieces: T[], sizeOf: (x: T) => number, viewOf: (x: T) => Uint8Array): Uint8Array[] {
  admitPieces(pieces, sizeOf);
  return pieces.map(viewOf);
}

/** binCallPieces on engine e, copying in runs of `chunk` bytes. */
function binCallPiecesOn(e: Engine, pieces: Uint8Array[], total: number, chunk: number): Uint8Array[] {
  busy = e;
  const p = blockIn(e, total);
  try {
    let at = 0;
    let since = 0;
    for (const a of pieces) {
      for (let i = 0; i < a.length; i += chunk) {
        const part = a.subarray(i, Math.min(a.length, i + chunk));
        new Uint8Array(e.memory.buffer, p + at, part.length).set(part);
        at += part.length;
        since += part.length;
        if (since >= chunk) {
          since = 0;
          if (readIntr() & INTR_CTRL_C) throw new Error("interrupted while copying the request");
        }
      }
    }
  } catch (err) {
    e.sb_free(p, total);
    busy = null;
    throw err;
  }
  let r: number;
  inCall++;
  try {
    r = e.sb_bin_call!(p, total);
  } catch (err) {
    // an interrupt, memory it wasn't given (or a bug) trapped: retire the instance
    inCall--;
    const why = refusalOf(e, err);
    retire(e);
    callEnded(true);
    busy = null;
    throw why;
  }
  inCall--;
  callEnded(false);
  e.sb_free(p, total);
  busy = null;
  const len = e.sb_reply_len();
  const out: Uint8Array[] = [];
  for (let i = 0; i < len; i += chunk) {
    out.push(new Uint8Array(e.memory.buffer, r + i, Math.min(chunk, len - i)).slice());
    if (readIntr() & INTR_CTRL_C) throw new Error("interrupted while copying the reply");
  }
  return out;
}

/** For test/ffmat-echelon-bin-copy.test.ts only: the pieces call on a given
 *  engine (a fake one: memory, sb_alloc, sb_free, sb_bin_call,
 *  sb_reply_len) with a given run length (the omission mutant: one run of
 *  the whole buffer), after the same admission. */
export const binPiecesTest = {
  run(e: any, pieces: Uint8Array[], chunk: number = BIN_CHUNK): Uint8Array[] {
    return binCallPiecesOn(e, pieces, admitPieces(pieces, (a) => a.length), chunk);
  },
  /** The native path's gathering and splitting, through a given whole-request call and staging reservation. */
  runVia(call: (req: Uint8Array) => Uint8Array, pieces: Uint8Array[], chunk: number = BIN_CHUNK, reserve?: (bytes: number) => () => void): Uint8Array[] {
    return binCallPiecesVia(call, pieces, admitPieces(pieces, (a) => a.length), chunk, reserve);
  },
  views: pieceViews,
  BIN_CHUNK,
};

// ---------------------------------------------------------------------------
// Host participants' obligations in the live instance's ledger (no-cliffs C
// r15 section 3.1): engine.ts opens and closes them, so it counts them
// (O_host), and creation requires none.  A handle can't outlive its
// instance: one opened on a retired instance is still counted until its
// holder closes it.  While a creation is in progress, none may be opened.
// ---------------------------------------------------------------------------

/** The native session's instance id in host handles (wasm ids are >= 0). */
const NATIVE_INSTANCE = -1;

/** An open host obligation (hostReserve), closed by hostRelease. */
export interface HostHandle {
  readonly instance: number;
  readonly handle: number;
  bytes: number;
  open: boolean;
}

/** The engine's reply after a refusal (sb_reply_ptr, sb_reply_len). */
function hostReply(e: Engine): string {
  return new TextDecoder().decode(new Uint8Array(e.memory.buffer, e.sb_reply_ptr!(), e.sb_reply_len()));
}

/** Reserve `bytes` for `what` in the live instance's ledger: the handle, or
 * {memory} (the ledger's typed refusal) when it refuses. */
export function hostReserve(what: string, bytes: number): HostHandle | { memory: any } {
  if (creating !== 0) throw new Error("internal error: a host reservation while an engine instance is being created");
  const n = native();
  if (n) {
    const reply = JSON.parse(nativeHost(() => n.reserve(what, bytes)));
    if (typeof reply.handle === "number") {
      oHost++;
      oHostBytes += bytes;
      return { instance: NATIVE_INSTANCE, handle: reply.handle, bytes, open: true };
    }
    if (reply.memory) return { memory: reply.memory };
    throw new Error(`internal error: reserve: ${reply.error}`);
  }
  const e = engine();
  if (typeof e.sb_reserve !== "function") throw new Error("internal error: this engine has no host reservations");
  const w = new TextEncoder().encode(what);
  busy = e;
  const p = w.length ? blockIn(e, w.length) : 0;
  if (w.length) new Uint8Array(e.memory.buffer, p, w.length).set(w);
  const h = e.sb_reserve(p, w.length, bytes);
  if (w.length) e.sb_free(p, w.length);
  busy = null;
  if (h > 0) {
    oHost++;
    oHostBytes += bytes;
    return { instance: liveId, handle: h, bytes, open: true };
  }
  const reply = JSON.parse(hostReply(e));
  if (h === 0 && reply.memory) return { memory: reply.memory };
  throw new Error(`internal error: sb_reserve: ${reply.error ?? h}`);
}

/** Grow an open host obligation by `bytes`: null, or {memory} refused. */
export function hostGrow(t: HostHandle, bytes: number): null | { memory: any } {
  if (creating !== 0) throw new Error("internal error: a host reservation while an engine instance is being created");
  if (t.instance === NATIVE_INSTANCE) {
    if (!t.open) throw new Error("internal error: a closed host handle");
    const reply = JSON.parse(nativeHost(() => native().grow(t.handle, bytes)));
    if (reply.ok) {
      t.bytes += bytes;
      oHostBytes += bytes;
      return null;
    }
    if (reply.memory) return { memory: reply.memory };
    throw new Error(`internal error: grow: ${reply.error}`);
  }
  if (!t.open || t.instance !== liveId || E === null) throw new Error("internal error: a host handle of a retired engine instance");
  const s = E.sb_grow!(t.handle, bytes);
  if (s === 0) {
    t.bytes += bytes;
    oHostBytes += bytes;
    return null;
  }
  const reply = JSON.parse(hostReply(E));
  if (s === 1 && reply.memory) return { memory: reply.memory };
  throw new Error(`internal error: sb_grow: ${reply.error ?? s}`);
}

/** Close a host obligation (once; on a retired instance only the count). */
export function hostRelease(t: HostHandle): void {
  if (!t.open) return;
  t.open = false;
  oHost--;
  oHostBytes -= t.bytes;
  if (t.instance === NATIVE_INSTANCE) native().release(t.handle);
  else if (t.instance === liveId && E !== null) E.sb_release!(t.handle);
}

/** The memory guards' refusal for a refused creation (lib/_memguard.py). */
function creationRefusal(err: CreationRefused): any {
  const g = Obj.hooks.importModule("_memguard");
  const mb = (n: number) => `${Math.round(n / 1048576)} MB`;
  const what = err.row === "shared" && err.retired > 0 ? `A new engine instance (with ${mb(err.retired)} still held by retired engine instances)` : "A new engine instance";
  const record = Obj.newDict();
  Obj.dictSet(record, "row", err.row);
  Obj.dictSet(record, "initial", err.initial);
  Obj.dictSet(record, "retired", err.retired);
  if (err.inexact) Obj.dictSet(record, "inexact", true);
  const int = (n: bigint) => (n <= BigInt(MAX_SAFE) ? Number(n) : n);
  return Obj.callObj(Obj.getattr(g, "memory_guard"), [what, int(err.need), int(err.limit), err.row === "instance" ? "one engine instance" : "the engine", record]);
}

/** The memory guard's refusal for a native pieces request whose staged copy the ledger refused: the ledger's own
 *  formatter (_memguard.engine_refusal, as the Python-side engine calls' "memory" replies), whose limit is the room
 *  the ledger had left, not its whole allowance. */
function stagingRefusal(err: StagingRefused): any {
  const g = Obj.hooks.importModule("_memguard");
  const m = err.memory ?? {};
  const record = Obj.newDict();
  for (const k of Object.keys(m)) if (typeof m[k] === "string" || typeof m[k] === "number" || typeof m[k] === "boolean") Obj.dictSet(record, k, m[k]);
  return Obj.callObj(Obj.getattr(g, "engine_refusal"), [record]);
}

/** The builtins' catch: a Ctrl-C, a refused creation, or another error. */
function engineError(err: any): any {
  // (a Stop traps the engine and retires the instance, whose memory, tens of
  // MB after an F4 matrix, V8 frees only at a major collection: takeCtrlC's,
  // here in the builtins' catch, not in the call's own, whose frame still
  // holds the retired instance; a native session has no instance to free, so
  // its Ctrl-C is only taken)
  raiseCtrlC(NATIVE ? consumeCtrlC : takeCtrlC);
  // (the stack ran out: as anywhere else a RecursionError, which toPyExc makes where there is stack for it)
  if (err instanceof RangeError && (err.message === "Maximum call stack size exceeded" || err.message === "Maximum call stack size exceeded.")) throw err;
  if (err instanceof CreationRefused) throw Obj.raiseExc(creationRefusal(err));
  if (err instanceof StagingRefused) throw Obj.raiseExc(stagingRefusal(err));
  if (err instanceof EnginePanic) return Obj.raise(Obj.T.SystemError, `internal error in the Sagebrush engine (a bug; please report it): ${err.message}`);
  // (memory the computer couldn't give, for a request or a reply: the MemoryError it is anywhere else, in its words.
  //  "Invalid typed array length" is left out: here it is a view past a buffer's end, a bug and no limit)
  if (err instanceof RangeError && !/^Invalid typed array length/.test(err.message)) {
    const exc = Obj.toPyExc(err);
    if (Obj.isinstance(exc, Obj.T.MemoryError)) throw Obj.raiseExc(exc);
  }
  if (NO_MEMORY.test(String(err?.message ?? ""))) return Obj.raise(Obj.T.MemoryError, String(err.message).replace(NO_MEMORY, ""));
  return Obj.raise(Obj.T.RuntimeError, `Sagebrush engine: ${err?.message ?? err}`);
}

/** For test/engine-retire.test.ts only. */
export const retireTest = {
  setModule(bytes: Uint8Array | null) {
    testModule = bytes;
  },
  setImports(imports: object | null) {
    testImports = imports;
  },
  /** A shared total alone ([bytes, status, uncertified]; null: the real ones). */
  setTotal(t: [number, number, number] | null) {
    testTotals = t ? { instance: null, shared: [t[0], t[1]], uncertified: t[2] } : null;
  },
  /** Both totals (C r16b). */
  setTotals(t: Totals | null) {
    testTotals = t;
  },
  /** Replace the finalizers (null: the real ones). */
  setRegister(r: Register | null) {
    register = r ?? REAL_REGISTER;
  },
  collected,
  /** A pending debt of `bytes` (the overflow test: sums near 2^53). */
  inject(bytes: number) {
    addPending(nextId++, { bytes, debt: true, memoryGone: false, bufferGone: false });
  },
  /** Retire the live instance as a trap would (after its last read). */
  retire() {
    if (E) retire(E);
  },
  live: () => E,
  /** The totals as memoryTotals parses them (before sharedOf). */
  parsed: () => memoryTotals(),
  state: () => ({
    retired: retiredSum,
    fault,
    overflow,
    creating,
    inCall,
    oHost,
    oHostBytes,
    liveId,
    pending: [...pending].map(([id, p]) => ({ id, ...p })),
    roots: { E: E !== null, frames: frames !== null, clock: clockOf !== null, shareTo: shareTo !== null },
    clockWrites,
  }),
  /** Forget all retirement state (between tests). */
  reset() {
    E = busy = null;
    liveId = 0;
    frames = null;
    clockSlot = 0;
    clock = clockOf = null;
    shareTo = null;
    pending.clear();
    retiredSum = 0;
    fault = overflow = false;
    creating = inCall = oHost = oHostBytes = 0;
    testModule = testImports = testTotals = null;
    register = REAL_REGISTER;
  },
  /** The test-only async creation (r15 section 3.3's pause hook): the same
   * transaction, with WebAssembly.instantiate and a hook awaited while the
   * credit is held. */
  async createAsync(pause: () => Promise<void>): Promise<void> {
    if (oHost !== 0 || inCall !== 0 || creating !== 0 || E !== null) throw new Error("internal error: an engine instance must be created at the outer boundary");
    const bytes = testModule ?? engineBytes();
    const m0 = initialMemory(bytes);
    if (m0 === null) throw new Error("internal error: the engine module's initial memory can't be read");
    const refused = creationCheck(m0, admissionTotals());
    if (refused) throw refused;
    creating = m0;
    try {
      await pause();
      const { instance } = await WebAssembly.instantiate(bytes as any, Object.freeze({ sagebrush: Object.freeze({ interrupted }) }) as any);
      E = instance.exports as unknown as Engine;
      liveId = nextId++;
      clockSlot = clockSlotOf(E);
    } finally {
      creating = 0;
    }
    pushRetired();
  },
};

// Same signed-hex protocol as sage_all._zz. Euclid (null) where there is no
// engine, or no room: the heap's for the operands' digits and the request,
// or the engine's for its work. A Stop or an engine error is terminal.
// Before the engine is loaded, Euclid (null) until what it has cost so far
// is what loading the engine costs, so that a short program never waits for
// a load it can't repay and a long one waits for at most one load's worth.
// Counted from the operands' lengths alone, never from a clock: Euclid takes
// about 0.04 n + 0.000084 n^2 us for n bits (15.8 us at 256, 8.4 ms at 10^4),
// and the first load about 150 ms (Node 24, wasm).
let gcdOwed = 0; // us
export const GCD_LOAD_US = 150_000;
// (shorter operands' strings are too short to count)
const GCD_LONG = 1n << 65536n;
/** (tests) What Euclid has cost before the load, and setting it. */
export const gcdDebt = { get: () => gcdOwed, set: (us: number) => void (gcdOwed = us) };
mathHooks.gcd = (a, b) => {
  if (E === null && !NATIVE && gcdOwed < GCD_LOAD_US) {
    const n = Math.min(bitLength(a), bitLength(b));
    const us = 0.04 * n + 0.000084 * n * n;
    // (one that alone costs more than the load goes to the engine at once)
    if ((gcdOwed += us) < GCD_LOAD_US) return null;
  }
  let text: string;
  if (a >= GCD_LONG || b >= GCD_LONG) {
    try {
      // (a byte a bit: the digits, the request made of them, and as much again
      // for the reply and for strings that grow as they are built)
      admitHeap(bitLength(a) + bitLength(b), "a gcd's request");
    } catch {
      return null;
    }
  }
  try {
    text = engineCall(JSON.stringify({ fn: "zz_gcd", a: a.toString(16), b: b.toString(16) }));
  } catch (err) {
    // (nativeRefusal: SAGEBRUSH_ENGINE=native can't be honoured)
    if (err instanceof EngineUnavailable || err === nativeRefusal) return null;
    return engineError(err);
  }
  const reply = JSON.parse(text);
  if (reply.memory) return null;
  if (!reply.ok) {
    // Preserve the Python bridge's typed error replies.
    const bridge = Obj.hooks.importModule("_sagebrush_lib._engine");
    return Obj.callObj(Obj.getattr(bridge, "reply"), [text]);
  }
  return BigInt("0x" + reply.ok.g);
};

newBuiltinModule("_sbengine", (m) => {
  // the backend in force and why: {"backend": "native" | "wasm", "why": ...}
  m.info = Obj.builtin(() => {
    const i = engineInfo();
    const d = Obj.newDict();
    Obj.dictSet(d, "backend", i.backend);
    Obj.dictSet(d, "why", i.why);
    return d;
  }, "info");
  m.mp = Obj.builtin((req: any) => {
    try {
      const a = req instanceof Obj.PyBytes ? req.a.subarray(0, req.n) : new TextEncoder().encode(String(req));
      return new Obj.PyBytes(mpCall(a));
    } catch (err: any) {
      return engineError(err);
    }
  }, "mp");
  // None: the engine predates the binary entry point
  m.bin = Obj.builtin((req: any) => {
    // (bytes: one reply; a list of bytes pieces: binCallPieces, the reply in
    // pieces; anything else, a bytearray included, a TypeError)
    const isBytes = (x: any): boolean => x instanceof Obj.PyBytes && !(x instanceof Obj.PyByteArray);
    const sizeOf = (x: any): number => (isBytes(x) ? x.n : Obj.raise(Obj.T.TypeError, "bin takes bytes, or a list of bytes pieces"));
    const bytesOf = (x: any): Uint8Array => {
      const n = sizeOf(x);
      return x.a.subarray(0, n);
    };
    // (a list, as CPython's binding takes: not a tuple, which this runtime
    // also keeps as an array, tagged $t; its count, kinds and summed size
    // admitted before a view of any piece is made)
    let pieces: Uint8Array[] | null = null;
    if (Array.isArray(req) && (req as any).$t !== true) {
      try {
        pieces = pieceViews(req, sizeOf, bytesOf);
      } catch (err: any) {
        if (err instanceof BinRequestRefused) return Obj.raise(Obj.T.ValueError, `bin: ${err.message}`);
        throw err;
      }
    }
    const a = pieces === null ? bytesOf(req) : null;
    try {
      if (pieces !== null) {
        const r = binCallPieces(pieces);
        return r === null ? null : r.map((b) => new Obj.PyBytes(b));
      }
      const r = binCall(a!);
      return r === null ? null : new Obj.PyBytes(r);
    } catch (err: any) {
      return engineError(err);
    }
  }, "bin");
  m.sym = Obj.builtin((req: any) => {
    try {
      return symCall(String(req));
    } catch (err: any) {
      return engineError(err);
    }
  }, "sym");
  m.call = Obj.builtin((req: any) => {
    try {
      return engineCall(String(req));
    } catch (err: any) {
      return engineError(err);
    }
  }, "call");
  // The runtime's parts of the memory capacity (lib/_capacity.py, item D0):
  // (source, limit, used, includes, constrains), bytes, used None when
  // unknown; never guessed in Python, and nothing here calls the engine.
  // The domains (plan-d0-domains-r2): the engine row counts and bounds only
  // the engine instance's own Memory; the JS heap's used_heap_size and
  // usedJSHeapSize count neither ArrayBuffer backing stores nor any wasm
  // Memory, and its limit bounds only the heap.  The engine's instance has at
  // most 4 GiB (wasm32); the JS heap is V8's (or the browser's) limit and
  // use, without a collection.
  m.capacity_parts = Obj.builtin(() => {
    const only = (d: string) => Obj.tuple([d]);
    // (its extent, C r16b: this one instance's address space, the wasm32
    // ceiling of one Memory; a retired instance occupies none of it)
    const parts: any[] = [Obj.tuple(["wasm engine", WASM_CEILING, E ? E.memory.buffer.byteLength : 0, only("wasm-engine"), only("wasm-engine"), "instance"])];
    let used: number | null = null;
    try {
      const p = (globalThis as any).process;
      if (p?.versions?.v8 && !p.versions.bun && !p.versions.deno) used = p.getBuiltinModule?.("node:v8")?.getHeapStatistics?.().used_heap_size ?? null;
      else used = (globalThis as any).performance?.memory?.usedJSHeapSize ?? null;
    } catch {
      used = null;
    }
    parts.push(Obj.tuple(["js heap", heapLimit(), typeof used === "number" && used >= 0 ? Math.floor(used) : null, only("js-heap"), only("js-heap")]));
    return Obj.tuple(parts);
  }, "capacity_parts");
  // The JavaScript engine, for the estimates whose object sizes are its own
  // (./js-engine.ts: decided once, before any user code).
  m.js_engine = Obj.builtin(() => JS_ENGINE, "js_engine");
  m.js_host = Obj.builtin(() => JS_HOST, "js_host");
  // Sage mode gives Python ints Sage's Integer methods ((12).factor()), and
  // builtin types refuse new attributes from Python code (as in CPython).
  // (lib/sage.py, lib/_sage_integers.py: object.ts sageLayer)
  m.python_layer = Obj.builtin((after: any = undefined) => {
    if (after !== undefined) {
      Obj.sageLayer.python = true;
      Obj.sageLayer.after = after;
    }
    return Obj.sageLayer.python;
  }, "python_layer");
  m.set_plain = Obj.builtin((name: any, f: any, plain: any) => (Obj.setPlain(String(name), f, plain), null), "set_plain");
  m.set_sage = Obj.builtin((f: any, sage: any) => ((f.$sage = sage), null), "set_sage");
  m.set_integer = Obj.builtin((cls: any) => ((Obj.sageLayer.integer = cls), null), "set_integer");
  m.extend_type = Obj.builtin((cls: any, name: any, value: any) => {
    cls.$dict.set(String(name), value);
    return null;
  }, "extend_type");
});
