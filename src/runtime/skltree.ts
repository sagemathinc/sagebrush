// The decision-tree kernel (engine/skltree, wasm/sagebrush-skltree.wasm; the decision-tree design note r3) as
// the private builtin module `_skltree`, which lib/sagebrush/skltree.py makes public as sagebrush.skltree.
// This first part hands datasets over: dataset(X, y, mask) copies X (C-contiguous float32), y (float64) and
// the missing-value mask into the module once, checks them there, and returns an opaque token; release(token)
// frees them.  The trees that use them come later.
//
// The module is compiled at the first dataset(), never before (an import of sagebrush.skltree makes nothing),
// from wherever the host keeps it (src/runtime/wasm-asset.ts, key SKLTREE).  There is no TypeScript fallback:
// a second implementation would be a second set of bits to keep equal, so where WebAssembly is off the call
// says so.
//
// What this module and those of the packs' kernels (engine/algos-<area>) have in common is here too: src/runtime/algos.ts runs
// those, in instances of its own.  Neither file is in what a page starts with (src/runtime/algos-load.ts).
//
// Memory (§6, LIMITS' L1-L3): two bounds, checked before anything is allocated (`room`):
// - one instance's memory (its committed bytes, memory.size, and the call's growth) by WebAssembly's address space, 4 GiB;
// - everything the module holds (the committed bytes of its instances, the retired debt, the call's growth and the
//   call's own arrays in JavaScript's memory) by a quarter of the machine's memory for the session (engine.ts
//   moduleAllowance: 256 MiB when nothing says how much there is) and by ARRAY_LIMITS.bytes.
// One array in a module can't be over 2 GiB (`algoArray`).  B is the lesser bound;
// the growth charged page-rounded (with a page of the allocator's own rounding per buffer), and the heap's
// page bound (wasmheap, skt_begin) set to exactly the pages charged, so the module can't grow past what was
// admitted even if the estimate were short: a refusal there is the same explained MemoryError.  Free space
// inside the committed memory is credited only where the whole growth doesn't fit the bounds (`admit`, and `plan` in
// algos.ts).  A retired instance's memory stays charged until it is
// collected (src/runtime/retired-debt.ts, the engine's mechanism).  A growth within the
// bounds that the browser or the system refuses is a MemoryError too, and the instance is given up.  The copies in are
// straight from the arrays' storage into the module's buffers.
//
// Stop: the module's loops poll it (engine/interrupt, every 4096 elements of work), and an interrupt traps;
// the copies in poll between chunks of 4096 elements.  A trap retires the instance and every dataset in it
// (a new instance is made at the next dataset()); a stale token raises on use and releases silently.

import { assetBytes } from "./wasm-asset";
import * as Obj from "./object";
import * as O from "./ops";
import { memoryGuard } from "./modules";
import { areaBytes } from "./algos-modules";
import { INTR, INTR_CTRL_C } from "./interrupt";
import { initialMemory, moduleAllowance } from "./engine";
import { ARRAY_LIMITS, NDArray } from "./numpy";
import { RetiredDebt } from "./retired-debt";

interface Kernel {
  memory: WebAssembly.Memory;
  skt_dataset_new(n: number, f: number, outputs: number, masked: number): number;
  skt_dataset_x(h: number): number;
  skt_dataset_y(h: number): number;
  skt_dataset_mask(h: number): number;
  skt_dataset_seal(h: number): number;
  skt_dataset_release(h: number): number;
  skt_detail_row(): number;
  skt_detail_col(): number;
  skt_live_bytes(): number;
  skt_begin(pages: number): void;
  skt_last_refusal(): number;
}

const PAGE = 65536;
// (the allocator's own rounding: dlmalloc may take a fresh 64 KiB segment for each buffer, and one more for the
// table's node; charged on top of the bytes asked for)
const SLACK_PAGES = 4;
// The elements a copy in moves between two polls of Stop (engine/skltree's work::STRIDE).
const STRIDE = 4096;
// The address space of a wasm32 memory: B's own cap.
const ADDRESS_SPACE = 2n ** 32n;
// A memory more than this many times a new dataset's need, with no dataset live in it, is retired for a fresh
// one (E4: one big fit doesn't pin its high-water mark for the session), unless the bounds then leave no room for a
// dataset like the last large one: there the memory stays held.
const FRESH_RATIO = 4;
const WHO = "the decision-tree kernel";

/** A module of kernels, compiled at its first use: its file's name and its bytes, and then the module and the memory
 * a new instance has before any call. */
export interface KernelModule {
  readonly file: string;
  readonly bytes: () => Uint8Array;
  mod: WebAssembly.Module | null;
  start: number;
  readonly held: Held;
}
/** The memory the instances of src/runtime/algos.ts hold, and that of the instances given up.  One bound is for all of it:
 * the decision trees' module has its own, the areas of the packs have one together. */
interface Held {
  bytes: number;
  readonly debt: RetiredDebt;
}
const nothingHeld = (): Held => ({ bytes: 0, debt: new RetiredDebt() });
const kernelModule = (file: string, bytes: () => Uint8Array, held: Held): KernelModule => ({ file, bytes, mod: null, start: 0, held });
/** The decision trees (engine/skltree). */
export const SKLTREE = kernelModule("sagebrush-skltree.wasm", () => assetBytes("SKLTREE", "sagebrush-skltree.wasm", "decision-tree kernel"), nothingHeld());

const PACKS = nothingHeld(), areas = new Map<string, KernelModule>();
/** `areaBytes`, with a module that can't be had (no connection, a file missing) as an error of the program's. */
function fetched(area: string): Uint8Array {
  try {
    return areaBytes(area);
  } catch (e) {
    return Obj.raise(Obj.T.RuntimeError, String((e as Error)?.message ?? e));
  }
}
/** The module of an area of the packs' kernels (engine/algos-<area>). */
export function algoModule(area: string): KernelModule {
  let m = areas.get(area);
  if (m === undefined) areas.set(area, (m = kernelModule(`engine/algos-${area}`, () => fetched(area), PACKS)));
  return m;
}
/** What the areas hold: the memory of their instances, that of those given up which is still charged, and the number of these. */
export const algosHeld = (): [number, number, number] => [PACKS.bytes, PACKS.debt.bytes(), PACKS.debt.count];

let K: Kernel | null = null;
// (the live instance's generation: a token names its instance's; a new instance, never an old one, gets a new one)
let gen = 0;
// the live instance's datasets: handle -> bytes
const live = new Map<number, number>();
const debt = SKLTREE.held.debt;
// the JS bytes this module holds (staging, a copy out in flight): none in this part
const held = 0;

interface Key {
  gen: number;
  h: number;
}
// the tokens dataset() returned (an object() each: unforgeable), and their datasets
const tokens = new WeakMap<object, Key>();
const FR = (globalThis as any).FinalizationRegistry;
// (a token collected without release(): its dataset released then, silently; never during a call, since a
// finalizer runs only between tasks)
const finalizer = typeof FR === "function" ? new FR((k: Key) => releaseKey(k)) : null;

function wasmOff(): boolean {
  const g = globalThis as any;
  return !!(g.__SAGEBRUSH_NO_WASM__ || g.process?.env?.SAGEBRUSH_NO_WASM || typeof WebAssembly !== "object");
}

// (exported for the tests)
export const skltreeBytes = (): Uint8Array => SKLTREE.bytes();

// (the tests' lower bound, _skltree._test_bound: it can only lower B, never raise it)
let testBound: bigint | null = null;

const least = (x: bigint, ...xs: (bigint | null)[]): bigint => xs.reduce<bigint>((a, b) => (b !== null && b < a ? b : a), x);

/** The two bounds.  space: one instance's memory, by WebAssembly's address space, the same whatever memory there is.
 * memory: everything the module makes the session hold, by the machine's memory. */
function bounds(): { space: bigint; memory: bigint } {
  const e = moduleAllowance();
  return { space: least(ADDRESS_SPACE, e.space, testBound), memory: least(BigInt(ARRAY_LIMITS.bytes), e.memory, testBound) };
}

/** The least of the two, B. */
export function skltreeBound(): bigint {
  const b = bounds();
  return least(b.space, b.memory);
}

/** A growth of an instance's memory that was refused in the call (its heap asked for `more` bytes; it had `have`, and was
 * let grow to `granted`), as a MemoryError: the bound's, or, within the bound, the browser's or the system's. */
export function growthRefused(what: string, have: number, more: number, granted: number, who = WHO): never {
  if (have + more > granted) {
    const b = bounds(), fixed = b.space <= b.memory;
    return memoryGuard(what, BigInt(have) + BigInt(more), BigInt(granted), who, fixed);
  }
  return noMemory(what, have + more);
}

function noMemory(what: string, bytes: number): never {
  return Obj.raise(Obj.T.MemoryError, `${what}: WebAssembly needs ${(bytes / 1e9).toFixed(1)} GB of memory for it and the system didn't give it that much`);
}

/** The invariant: refuse (the memory guard's explained MemoryError) unless `committed` + the retired debt + the
 * held JS bytes + `grow` fit B.  `grow` is page-rounded already. */
function check(what: string, committed: number, grow: bigint) {
  room(SKLTREE, what, committed, grow, BigInt(held), WHO);
}

/** The same for an instance of a module that has `committed` bytes: they and `grow` fit the instance's address space, and
 * everything the module holds, with `beside` (arrays of the call in JavaScript's memory), fits the machine's share. */
function room(m: KernelModule, what: string, committed: number, grow: bigint, beside: bigint, who: string) {
  const r = over(m, committed, grow, beside);
  if (r !== null) memoryGuard(what, r.need, r.limit, who, r.fixed);
}

/** What everything the module holds comes to: its instances, and the debt of those given up (null: not exact). */
function holds(m: KernelModule): bigint | null {
  const d = m.held.debt.bytes();
  return Number.isFinite(d) ? BigInt(m.held.bytes) + BigInt(m === SKLTREE && K ? K.memory.buffer.byteLength : 0) + BigInt(d) : null;
}

/** What `room` refuses, or null. */
function over(m: KernelModule, committed: number, grow: bigint, beside: bigint): { need: bigint; limit: bigint; fixed: boolean } | null {
  const b = bounds(), own = BigInt(committed) + grow, held = holds(m);
  if (own > b.space) return { need: own, limit: b.space, fixed: true };
  if (held === null) return { need: b.memory + 1n, limit: b.memory, fixed: false };
  const need = held + grow + beside;
  return need > b.memory ? { need, limit: b.memory, fixed: false } : null;
}

/** The pages a growth of `bytes` is charged: rounded up, plus the allocator's own rounding. */
export const pagesFor = (bytes: bigint): bigint => (bytes + BigInt(PAGE - 1)) / BigInt(PAGE) + BigInt(SLACK_PAGES);

/** A module, compiled at its first use, for `who` (named where WebAssembly is off). */
function compiled(m: KernelModule, who: string): WebAssembly.Module {
  if (wasmOff()) Obj.raise(Obj.T.RuntimeError, `${who} WebAssembly, which is turned off here`);
  if (m.mod === null) {
    const bytes = m.bytes();
    const m0 = initialMemory(bytes);
    if (m0 === null) Obj.raise(Obj.T.SystemError, `${m.file} has no plain memory of its own`);
    m.start = m0;
    m.mod = new WebAssembly.Module(bytes as any);
  }
  return m.mod;
}

/** For src/runtime/algos.ts: a new instance of a module, admitted beside `beside` bytes of arrays, with `host` as its
 * callback. */
export function algoInstance(m: KernelModule, host: (...args: number[]) => number, beside: bigint): WebAssembly.Instance {
  compiled(m, "This function needs");
  const what = "A new instance of a WebAssembly module";
  algoRoom(m, what, 0, BigInt(m.start + TABLE_PAGES * PAGE), beside);
  const made = instance(what, m, { interrupted: () => 0, algo_host: host });
  m.held.bytes += m.start;
  return made;
}

/** A module's instance, or a MemoryError where the browser or the system has no room for one. */
function instance(what: string, m: KernelModule, sagebrush: Record<string, any>): WebAssembly.Instance {
  try {
    return new WebAssembly.Instance(m.mod!, { sagebrush });
  } catch (e) {
    if (e instanceof RangeError) noMemory(what, m.start);
    throw e;
  }
}

/** The pages an instance may take to answer what its table has (algos.ts), beside any call. */
export const TABLE_PAGES = 4;
export const WHO_ALGOS = "Sagebrush's WebAssembly modules";

/** For src/runtime/algos.ts: refuse (the explained MemoryError) unless its instance of a module that has
 * `committed` bytes may take `grow` more, for a call with `beside` bytes of arrays outside it. */
export function algoRoom(m: KernelModule, what: string, committed: number, grow: bigint, beside: bigint) {
  room(m, what, committed, grow, beside, WHO_ALGOS);
}

/** The most bytes one allocation in a wasm32 module can have (Rust's isize::MAX). */
const ONE_ARRAY = 2n ** 31n - 1n;

/** For src/runtime/algos.ts: refuse a call one of whose arrays in the module has `bytes` and can't exist there. */
export function algoArray(what: string, bytes: bigint) {
  if (bytes > ONE_ARRAY) memoryGuard(what, bytes, ONE_ARRAY, "one array in a WebAssembly module", true);
}

/** The most bytes `grow` can be for algoRoom to admit it (negative: not even none). */
export function algoLeft(m: KernelModule, committed: number, beside: bigint): bigint {
  const b = bounds(), held = holds(m);
  return held === null ? -1n : least(b.space - BigInt(committed), b.memory - held - beside);
}

/** An instance of algos.ts has grown from `before` bytes to `after`. */
export function algoGrown(m: KernelModule, before: number, after: number) {
  m.held.bytes += after - before;
}

/** An instance of algos.ts is given up: its memory is charged until it is collected. */
export function algoRetired(m: KernelModule, memory: WebAssembly.Memory) {
  m.held.bytes -= memory.buffer.byteLength;
  m.held.debt.retire(memory);
}

function kernel(): Kernel {
  if (K) return K;
  compiled(SKLTREE, "Sagebrush's decision trees need");
  const what = "A new decision-tree kernel instance";
  check(what, 0, BigInt(SKLTREE.start));
  K = instance(what, SKLTREE, { interrupted: () => INTR[0] & INTR_CTRL_C }).exports as unknown as Kernel;
  gen++;
  live.clear();
  return K;
}

/** Retire the live instance after its last read: its memory charged until collected, every dataset in it stale. */
function retire() {
  if (K === null) return;
  const memory = K.memory;
  K = null;
  live.clear();
  debt.retire(memory);
}

// (the bytes the live instance's memory was last let grow to)
let granted = 0;

/** Grow the free piece of an instance with no dataset in it (its memory but for the `start` bytes it began with) by
 * `pages`: datasets that fill it, others behind them, and all given back.  The heap itself grows by a whole buffer when
 * that doesn't fit into what is left of the piece; near the bounds that is too much. */
function widen(k: Kernel, pages: number) {
  const most = 2 ** 30, made: number[] = [];
  // (one row, one output, and as many columns, 4 bytes each, as fill it)
  const fill = (bytes: number): boolean => {
    if (bytes < 4) return true;
    const h = k.skt_dataset_new(1, Math.floor(bytes / 4), 1, 0);
    if (h >= 0) made.push(h);
    return h >= 0;
  };
  k.skt_begin(pages);
  let whole = true;
  for (let free = k.memory.buffer.byteLength - SKLTREE.start - 256; whole && free > 0; free -= most) whole = fill(Math.min(free, most) - 64);
  for (let more = pages * PAGE; whole && more > 0; more -= most) whole = fill(Math.min(more, most) - PAGE);
  for (const h of made) k.skt_dataset_release(h);
}

/** Admit a dataset of `bytes` in the live instance and bound its heap to what may be charged: all the dataset needs, or,
 * near the bounds, what they leave, if that is at least what the instance's free memory lacks (with other datasets live
 * the free memory can be in pieces too small for it: then the heap refuses it). */
function admit(k: Kernel, what: string, bytes: bigint) {
  const size = () => k.memory.buffer.byteLength, whole = pagesFor(bytes) * BigInt(PAGE);
  let left = algoLeft(SKLTREE, size(), BigInt(held));
  if (left < whole) {
    const free = BigInt(size() - SKLTREE.start) - BigInt(k.skt_live_bytes()), missing = bytes > free ? pagesFor(bytes - free) : 0n;
    check(what, size(), missing * BigInt(PAGE));
    if (live.size === 0 && missing > 0n) {
      guarded(k, what, () => widen(k, Number(missing)));
      left = algoLeft(SKLTREE, size(), BigInt(held));
    }
  }
  const pages = Number((left < whole ? left : whole) / BigInt(PAGE));
  k.skt_begin(pages);
  granted = size() + pages * PAGE;
}

/** A wasm32 address as JS gets it (an i32 result, so SIGNED: from 2 GiB on it is negative), unsigned. */
export const at = (p: number): number => p >>> 0;

/** The pages the heap's bound last refused (wasmheap::Refusal's first u32), or 0.  (Exported for the tests.) */
export function refusedPages(k: Pick<Kernel, "memory" | "skt_last_refusal">): number {
  try {
    return new Uint32Array(k.memory.buffer, at(k.skt_last_refusal()), 1)[0];
  } catch {
    return 0;
  }
}

/** An open dataset's buffers in the module's memory: X, y and the mask (or null).  (Exported for the tests.) */
export function datasetViews(k: Pick<Kernel, "memory" | "skt_dataset_x" | "skt_dataset_y" | "skt_dataset_mask">, h: number, n: number, f: number, o: number, masked: boolean) {
  const b = k.memory.buffer;
  return {
    x: new Float32Array(b, at(k.skt_dataset_x(h)), n * f),
    y: new Float64Array(b, at(k.skt_dataset_y(h)), n * o),
    mask: masked ? new Uint8Array(b, at(k.skt_dataset_mask(h)), f) : null,
  };
}

/** A refused growth (the heap's page bound), as the memory guard's MemoryError. */
function refused(k: Kernel, what: string): never {
  const need = refusedPages(k);
  return growthRefused(what, k.memory.buffer.byteLength, need * PAGE, granted);
}

/** Run `f` on the instance; a trap (Stop, a growth refused where it couldn't fail cleanly, or a bug) retires it,
 * after its last read, and is the call's KeyboardInterrupt, MemoryError or SystemError. */
function guarded<T>(k: Kernel, what: string, f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    // (between a trap and retire() nothing may call an export that touches the dataset table: a trap skips Drop,
    // so its RefCell may still be borrowed and any such call would trap again; skt_last_refusal reads only the
    // heap's own state)
    const need = refusedPages(k), have = k.memory.buffer.byteLength;
    retire();
    O.pollInterrupt();
    if (need > 0) growthRefused(what, have, need * PAGE, granted);
    return Obj.raise(Obj.T.SystemError, `the decision-tree kernel failed: ${e.message}`);
  }
}

function releaseKey(key: Key) {
  if (K === null || key.gen !== gen || !live.has(key.h)) return;
  live.delete(key.h);
  K.skt_dataset_release(key.h);
}

/** `a`'s elements from its storage (C-contiguous), as a typed array view */
export const storage = (a: NDArray): any => a.data.subarray(a.offset, a.offset + a.size);

/** Copy `src` into the module's memory at `at` (a typed array of the same kind over the module's buffer, made
 * once: nothing grows the memory while it is copied), polling Stop every STRIDE elements. */
export function copyIn(dst: any, src: any) {
  for (let lo = 0; lo < src.length; lo += STRIDE) {
    dst.set(src.subarray(lo, Math.min(src.length, lo + STRIDE)), lo);
    O.pollInterrupt();
  }
}

function arrayArg(name: string, a: any, dtypes: string[], ndim: number, shape: string): NDArray {
  if (!(a instanceof NDArray) || !dtypes.includes(a.dt.name) || a.shape.length !== ndim || !a.isC())
    Obj.raise(Obj.T.TypeError, `${name} must be a C-contiguous ${dtypes.join(" or ")} array of shape ${shape}`);
  return a;
}

const U32 = 2 ** 32 - 1;

function dataset(X: any, y: any, mask: any = null): any {
  const x = arrayArg("X", X, ["float32"], 2, "(n_samples, n_features)");
  const yy = arrayArg("y", y, ["float64"], 2, "(n_samples, n_outputs)");
  const [n, f] = x.shape, o = yy.shape[1];
  if (yy.shape[0] !== n) Obj.raise(Obj.T.ValueError, `y has ${yy.shape[0]} rows, but X has ${n}`);
  if (n === 0 || f === 0 || o === 0) Obj.raise(Obj.T.ValueError, `a dataset needs at least one sample, one feature and one output (X is ${n} by ${f}, y has ${o} outputs)`);
  if (n > U32 || f > U32 || o > U32) Obj.raise(Obj.T.ValueError, "a dataset's dimensions must each be below 2**32");
  const m = mask === null || mask === undefined ? null : arrayArg("missing_mask", mask, ["bool", "uint8"], 1, "(n_features,)");
  if (m !== null && m.shape[0] !== f) Obj.raise(Obj.T.ValueError, `missing_mask has ${m.shape[0]} entries, but X has ${f} features`);
  const what = `A dataset of ${n} samples by ${f} features and ${o} outputs`;
  const bytes = 4n * BigInt(n) * BigInt(f) + 8n * BigInt(n) * BigInt(o) + (m ? BigInt(f) : 0n);
  // (E4: a memory more than FRESH_RATIO times what a fresh instance would hold for this dataset (its M0 and the
  // charged growth), with nothing live in it, is retired for a fresh instance, if the bounds allow charging the
  // old memory as debt meanwhile and also a dataset like the last large one after it)
  const freshSize = BigInt(SKLTREE.start) + pagesFor(bytes) * BigInt(PAGE);
  if (K !== null && live.size === 0 && BigInt(K.memory.buffer.byteLength) > BigInt(FRESH_RATIO) * freshSize) {
    // (algoLeft counts the old memory; what a large dataset would take after it is its size again)
    if (algoLeft(SKLTREE, 0, BigInt(held)) >= freshSize + BigInt(K.memory.buffer.byteLength)) retire();
  }
  const k = kernel();
  admit(k, what, bytes);
  const h = guarded(k, what, () => k.skt_dataset_new(n, f, o, m ? 1 : 0));
  if (h < 0) {
    if (h === -2) refused(k, what);
    Obj.raise(Obj.T.SystemError, `the decision-tree kernel refused a dataset (${h})`);
  }
  try {
    const v = datasetViews(k, h, n, f, o, m !== null);
    copyIn(v.x, storage(x));
    copyIn(v.y, storage(yy));
    if (v.mask) copyIn(v.mask, storage(m!));
    const r = guarded(k, what, () => k.skt_dataset_seal(h));
    if (r < 0) {
      const row = k.skt_detail_row(), col = k.skt_detail_col();
      if (r === -3) Obj.raise(Obj.T.ValueError, `Input X contains NaN in row ${row}, column ${col}, a column the missing-value mask says has none.`);
      if (r === -4) Obj.raise(Obj.T.ValueError, `Input X contains infinity in row ${row}, column ${col}.`);
      if (r === -5) Obj.raise(Obj.T.ValueError, `Input y contains NaN or infinity in row ${row}, output ${col}.`);
      if (r === -8) Obj.raise(Obj.T.ValueError, `missing_mask must hold only 0 and 1 (feature ${col} holds another value).`);
      Obj.raise(Obj.T.SystemError, `the decision-tree kernel refused a dataset (${r})`);
    }
  } catch (e) {
    // (a Stop between chunks, or a refusal: the open dataset goes, unless the instance went with a trap)
    if (K === k) k.skt_dataset_release(h);
    throw e;
  }
  live.set(h, Number(bytes));
  const token = Obj.callObj(Obj.T.object, []);
  const key = { gen, h };
  tokens.set(token, key);
  finalizer?.register(token, key, token);
  return token;
}

/** Release a dataset; a released or stale token, or an object that isn't a token, is silently nothing. */
function release(token: any): null {
  if (token === null || typeof token !== "object") return null;
  const key = tokens.get(token);
  if (key === undefined) return null;
  tokens.delete(token);
  finalizer?.unregister(token);
  releaseKey(key);
  return null;
}

/** Whether a token's dataset is usable (live, in the live instance). */
function usable(token: any): boolean {
  const key = token !== null && typeof token === "object" ? tokens.get(token) : undefined;
  return key !== undefined && K !== null && key.gen === gen && live.has(key.h);
}

/** The module's state, for the tests: the instance's generation and memory, the live datasets and their bytes
 * as the module counts them, the retired debt, and B. */
function state(): any {
  return Obj.tuple([gen, K ? K.memory.buffer.byteLength : 0, live.size, K ? K.skt_live_bytes() : 0, debt.bytes(), debt.count, Number(skltreeBound())]);
}

/** The module `_skltree`. */
export function fill(m: any) {
  m.dataset = Obj.builtin(dataset, "dataset", Obj.sig(["X", "y", "missing_mask"]));
  m.release = Obj.builtin(release, "release");
  m.usable = Obj.builtin(usable, "usable");
  m._state = Obj.builtin(state, "_state");
  m._test_bound = Obj.builtin((bytes: any) => ((testBound = bytes === null ? null : BigInt(bytes)), null), "_test_bound");
}
