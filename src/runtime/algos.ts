// The kernels of the packs (engine/algos-<area>, one WebAssembly module an area, fetched and compiled at the first call
// of one of its kernels), as the private builtin module `_algos`:
//
//   _algos.call(area, kernel, arrays, numbers, functions=(), rng=None)
//
// arrays: C-contiguous float64, float32, uint32 or uint8 arrays, or None; numbers: ints and floats; functions: Python
// functions the kernel may call, each with a 2-D float64 array, for a float64 array; rng: a NumPy bit generator.  It
// returns a tuple of arrays, or a negative int, the kernel's own error, which the Python file puts in words.  What a
// kernel takes and gives back is said where it is called, a Python file fetched at its first import, and in its row of the
// table in engine/algos-<area>/src/lib.rs, which also says how much memory a call needs.  So a further kernel changes
// nothing here, and this file isn't in what a page starts with (src/runtime/algos-load.ts, web/algos-load.ts).
//
// Instances: a call runs in an instance no other call is using, since a function that a kernel calls may itself call
// one.  The idle ones are kept for the next calls, as many of a module as were in use at once.
//
// Memory: one bound for all instances together (skltree.ts).  A call is admitted, by what its kernel says it needs
// at most, before its arrays go in, and the heap's page bound is set to that.
//
// Stop and errors: the kernels poll through `algo_host` and return a code when asked to stop; so does an exception
// in a function they call, kept here and raised after the kernel has returned.  No exception crosses the module.

import * as Obj from "./object";
import * as O from "./ops";
import { readIntr, INTR_CTRL_C } from "./interrupt";
import { NDArray, empty, toDtype } from "./numpy";
import { draws } from "./numpy_random";
import { algoArray, algoGrown, algoInstance, algoLeft, algoModule, algoRetired, algoRoom, algosHeld, at, copyIn, growthRefused, pagesFor, refusedPages, storage, TABLE_PAGES, WHO_ALGOS, type KernelModule } from "./skltree";

interface Exports {
  memory: WebAssembly.Memory;
  alg_slot(i: number, kind: number, len: number): number;
  alg_ptr(i: number): number;
  alg_len(i: number): number;
  alg_kind(i: number): number;
  alg_clear(): void;
  alg_begin(pages: number): void;
  alg_last_refusal(): number;
  // (the area's table: 0 find a kernel, 1 what a call needs, 2 run it)
  alg_entry(op: number, kernel: number): number;
}

type Host = (op: number, input: number, length: number, rows: number, output: number, count: number, extra: number) => number;

interface Instance {
  readonly of: KernelModule;
  x: Exports;
  // what the running call answers (a poll only, unless it is a minimization)
  host: Host;
  // its memory as last charged
  bytes: number;
  // what its memory was last let grow to
  granted: number;
}

const PAGE = 65536;
// The codes, callbacks, kinds and slots of engine/algo-host.
const STOPPED = -1, MEMORY = -2, HOST = -3;
const POLL = 0, UNIFORM = 1, BELOW = 2, EXCHANGE = 3, CALLBACK = 4, ROOM = 2 ** 32 - 1;
const TYPES = ["float64", "float32", "uint32", "uint8"], VIEWS: any[] = [Float64Array, Float32Array, Uint32Array, Uint8Array];
const F64 = 0, U8 = 3;
const INPUTS = 24, NUMBERS = INPUTS, SHAPES = INPUTS + 1, RESULTS = INPUTS + 2;
const FIND = 0, NEED = 1, RUN = 2;
// An idle instance this many times larger than the next call needs is given up for a new one.
const FRESH_RATIO = 4;
// Room for the small arrays of a call.
const SMALL = 1n << 16n;

// The instances no call runs in, the last used last: as many as there were calls open at once.  (A function that a kernel
// calls may call one too, each time: its instance has to be there again, not to be made anew.)
const idle = new Map<KernelModule, Instance[]>();
// the calls that run now, and the bytes of arrays that those hold outside their modules which are waiting for a function of
// the caller's: a call that function makes has to fit in beside them
let open = 0, waiting = 0n;
const idleOf = (of: KernelModule): Instance[] => idle.get(of) ?? (idle.set(of, []), idle.get(of)!);

const asked = (): number => (readIntr() & INTR_CTRL_C ? 1 : 0);
const pollOnly: Host = () => asked();

/** A new instance, admitted beside `beside` bytes of arrays. */
function make(of: KernelModule, beside: bigint): Instance {
  const inst = { of, host: pollOnly } as Instance;
  inst.x = algoInstance(of, (...a) => inst.host(...(a as Parameters<Host>)), beside).exports as unknown as Exports;
  inst.bytes = inst.x.memory.buffer.byteLength;
  return inst;
}

/** `make`, or a refusal. */
function fresh(of: KernelModule, beside: bigint): Instance {
  try {
    return make(of, beside);
  } catch (e) {
    giveBack();
    throw e;
  }
}

function retire(inst: Instance) {
  recount(inst);
  algoRetired(inst.of, inst.x.memory);
}

function recount(inst: Instance) {
  const now = inst.x.memory.buffer.byteLength;
  algoGrown(inst.of, inst.bytes, now);
  inst.bytes = now;
}

/** The pages the heap's bound last refused in an instance, or 0. */
const refusedIn = (x: Exports): number => refusedPages({ memory: x.memory, skt_last_refusal: x.alg_last_refusal });

/** What a call needs, in bytes: all its arrays in the module, the largest of them, and those it has in JavaScript's
 * memory at the same time (its arguments and results, and those of the calls around it). */
interface Need {
  all: bigint;
  largest: bigint;
  beside: bigint;
}

/** Where a call runs: in a new instance or one of the module's idle ones, and the pages that may grow by.  `missing`: the
 * pages an idle instance has to grow by when the bounds don't allow it more; null pages: they don't allow even these.
 * `drop`: the idle ones to give up.
 *
 * An idle instance's memory is free, in one piece but for what it started with.  Its heap grows by a whole array when
 * that doesn't fit into what is left of the piece, so a call may grow by all it needs.  Near the bounds, where that is
 * too much, the piece is made larger by the difference before the call (`widen`). */
function plan(of: KernelModule, { all, beside }: Need): { inst?: Instance; pages: bigint | null; missing: bigint; drop: Instance[] } {
  const pages = pagesFor(all), kept = idleOf(of), start = BigInt(of.start), grow = pages * BigInt(PAGE);
  const fresh = algoLeft(of, 0, beside) - start - grow, drop: Instance[] = [];
  let tight: { inst: Instance; missing: bigint } | null = null;
  for (let i = kept.length - 1; i >= 0; i--) {
    const inst = kept[i], bytes = BigInt(inst.bytes);
    // (it is given up when it is much larger than the call needs, unless a call like its last large one then has no room:
    // its memory stays charged until it is collected, which is not before the running program ends)
    if (bytes > BigInt(FRESH_RATIO) * (start + grow) && fresh >= bytes) {
      drop.push(inst);
      continue;
    }
    if (algoLeft(of, inst.bytes, beside) >= grow) return { inst, pages, missing: 0n, drop };
    const free = bytes - start, missing = all > free ? pagesFor(all - free) : 0n;
    if (tight === null || missing < tight.missing) tight = { inst, missing };
  }
  // (an address space that has no room for the call beside what it holds, where the machine has room for both)
  if (tight !== null && fresh >= 0n) return { pages, missing: pages, drop: [...drop, tight.inst] };
  if (tight === null) return { pages, missing: pages, drop };
  const left = algoLeft(of, tight.inst.bytes, beside);
  return { ...tight, pages: left >= tight.missing * BigInt(PAGE) ? left / BigInt(PAGE) : null, drop };
}

/** Grow an idle instance's free piece by `pages`: arrays that fill it, others behind them, and all given back. */
function widen(inst: Instance, pages: number) {
  const { x, of } = inst, most = 2 ** 30;
  let i = 0;
  const fill = (bytes: number) => x.alg_slot(i++, F64, Math.floor(bytes / 8)) !== 0;
  x.alg_begin(pages);
  let whole = true;
  for (let free = inst.bytes - of.start - 128; whole && free > 0; free -= most) whole = fill(Math.min(free, most) - 16);
  for (let more = pages * PAGE; whole && more > 0; more -= most) whole = fill(Math.min(more, most) - PAGE);
  x.alg_clear();
  recount(inst);
}

/** A call is refused: what the idle instances but `kept` have grown to is given back for a later one, unless this call is
 * in the middle of another, which may be repeated many times. */
function giveBack(kept?: Instance) {
  if (open > 0) return;
  const stays = (inst: Instance) => inst === kept || inst.bytes <= inst.of.start + TABLE_PAGES * PAGE;
  for (const [of, all] of idle) {
    for (const inst of all) if (!stays(inst)) retire(inst);
    idle.set(of, all.filter(stays));
  }
}

/** An instance of a module with room for a call.  One whose kernel calls a function of the caller's gets it all now: that
 * function may call kernels too, and must neither take what this call was admitted for nor leave it to be refused halfway. */
function acquire(of: KernelModule, what: string, need: Need, calls: boolean): Instance {
  algoArray(what, need.largest);
  const { inst: kept, pages, missing, drop } = plan(of, need), rest = idleOf(of);
  if (pages === null) {
    giveBack(kept);
    algoRoom(of, what, kept!.bytes, missing * BigInt(PAGE), need.beside);
  }
  for (const old of drop) retire(old);
  idle.set(of, rest.filter((i) => i !== kept && !drop.includes(i)));
  const inst = kept ?? fresh(of, need.beside);
  try {
    if (kept === undefined) algoRoom(of, what, inst.bytes, pages! * BigInt(PAGE), need.beside);
    const before = inst.bytes;
    const free = BigInt(before - of.start), short = need.all > free ? pagesFor(need.all - free) : 0n;
    if (short > 0n && (calls || (kept !== undefined && missing > 0n))) widen(inst, Number(short));
    const more = Number(pages) - (inst.bytes - before) / PAGE;
    inst.x.alg_begin(more);
    inst.granted = inst.bytes + more * PAGE;
  } catch (e) {
    idleOf(of).push(inst);
    giveBack(inst);
    throw e;
  }
  return inst;
}

/** Runs a function of the caller's in the middle of a call: what the instance has grown to and the call's arrays are
 * charged before, since that function may call kernels too, and afterwards the instance may grow by no more than what they
 * left. */
function outside<T>(inst: Instance, beside: bigint, f: () => T): T {
  recount(inst);
  const before = algosHeld(), around = waiting;
  waiting = beside; // (with those around this call: `needs`)
  try {
    return f();
  } finally {
    waiting = around;
    if (algosHeld().some((x, i) => x !== before[i])) {
      const { of } = inst, left = algoLeft(of, inst.bytes, beside), pages = Math.min((inst.granted - inst.bytes) / PAGE, left > 0n ? Number(left / BigInt(PAGE)) : 0);
      inst.x.alg_begin(pages);
      inst.granted = inst.bytes + pages * PAGE;
    }
  }
}

/** A phase that not every call has: the running call may from now on take what it needs then (`need`), or it is refused. */
function enlarge(inst: Instance, what: string, need: Need, admitted: bigint) {
  if (need.all <= admitted) return;
  algoArray(what, need.largest);
  recount(inst);
  const { of, bytes } = inst, free = BigInt(bytes - of.start), page = BigInt(PAGE);
  // (as much more as the phase needs more, or, near the bounds, what the instance's memory lacks for all of it)
  const wanted = BigInt(inst.granted - bytes) + (pagesFor(need.all) - pagesFor(admitted)) * page, left = algoLeft(of, bytes, need.beside);
  if (left < wanted) algoRoom(of, what, bytes, need.all > free ? pagesFor(need.all - free) * page : 0n, need.beside);
  const pages = Number((left < wanted ? left : wanted) / page);
  inst.x.alg_begin(pages);
  inst.granted = bytes + pages * PAGE;
}

/** Slot i of an instance as a view, made first when it gets `length` numbers of a kind. */
function slot(x: Exports, i: number, kind: number, length: number): any {
  const p = at(x.alg_slot(i, kind, length));
  return p === 0 ? null : new VIEWS[kind](x.memory.buffer, p, length);
}
const seen = (x: Exports, i: number): any => new VIEWS[x.alg_kind(i)](x.memory.buffer, at(x.alg_ptr(i)), x.alg_len(i) >>> 0);

/** A kernel: its module, and its number in the module's table. */
interface Kernel {
  of: KernelModule;
  number: number;
}
const kernels = new Map<string, Kernel>();

/** An instance to ask the module's table: an idle one, or a new one, which is admitted beside the arrays that wait like any
 * other.  So a call within a call, refused or not, leaves nothing that the outer one, made again, has no room for. */
function table(of: KernelModule): Exports {
  const kept = idleOf(of);
  if (kept.length === 0) kept.push(make(of, waiting));
  const inst = kept[kept.length - 1];
  // (whatever the last call's bound was)
  inst.x.alg_begin(Math.max(0, TABLE_PAGES - (inst.bytes - of.start) / PAGE));
  return inst.x;
}

function find(area: any, name: any): Kernel {
  const key = `${area}/${name}`;
  let k = kernels.get(key);
  if (k === undefined) {
    const of = algoModule(String(area)), x = table(of), bytes = new TextEncoder().encode(String(name));
    slot(x, 0, U8, bytes.length).set(bytes);
    const number = x.alg_entry(FIND, 0);
    recount(idleOf(of).at(-1)!);
    if (number < 0) Obj.raise(Obj.T.SystemError, `${of.file} has no kernel ${name}`);
    kernels.set(key, (k = { of, number }));
  }
  return k;
}

const whole = (x: number): bigint => (x >= 0 && x < 2 ** 53 ? BigInt(Math.ceil(x)) : x > 0 ? 2n ** 53n : 0n);
const most = (...xs: bigint[]): bigint => xs.reduce((a, b) => (b > a ? b : a), 0n);

/** What a call of a kernel needs, by its numbers and its arrays' lengths and sizes; `base`: the part of `all` that isn't its row's. */
function needs(k: Kernel, numbers: number[], lengths: number[], sizes: number[]): { what: string; need: Need; base: bigint } {
  const x = table(k.of);
  slot(x, NUMBERS, F64, numbers.length).set(numbers);
  slot(x, 0, F64, lengths.length).set(lengths);
  if (x.alg_entry(NEED, k.number) !== 0) Obj.raise(Obj.T.SystemError, `${k.of.file}: its table`);
  const [work, largest, results] = seen(x, NUMBERS), what = new TextDecoder().decode(seen(x, 0).slice());
  x.alg_clear();
  recount(idleOf(k.of).at(-1)!);
  const given = sizes.reduce((a, b) => a + whole(b), 0n);
  return { what, base: given + SMALL, need: { all: given + whole(work) + SMALL, largest: most(whole(largest), ...sizes.map(whole)), beside: waiting + given + whole(results) } };
}

function refused(inst: Instance, what: string): never {
  return growthRefused(what, inst.x.memory.buffer.byteLength, refusedIn(inst.x) * PAGE, inst.granted, WHO_ALGOS);
}

const items = (x: any): any[] => (x === null || x === undefined ? [] : O.toArray(x));
/** A number of a call's.  Text isn't one, nor is None: a TypeError, as where Python computes with it. */
function number(x: any): number {
  if (x === null || typeof x === "string") Obj.raise(Obj.T.TypeError, `must be a real number, not ${Obj.typeName(x)}`);
  return O.fv(x) ?? (typeof x === "object" ? O.fv(Obj.callObj(Obj.T.float, [x]))! : Number(x));
}

function given(a: any, i: number): NDArray | null {
  if (a === null) return null;
  if (!(a instanceof NDArray) || !TYPES.includes(a.dt.name) || !a.isC()) Obj.raise(Obj.T.TypeError, `array ${i} must be C-contiguous, of ${TYPES.join(", ")}`);
  return a;
}

function call(area: any, name: any, arrays: any, numbers: any, functions: any = null, rng: any = null): any {
  const xs = items(arrays).map(given), ns = items(numbers).map(number), fs = items(functions);
  if (xs.length > INPUTS) Obj.raise(Obj.T.TypeError, `a kernel takes at most ${INPUTS} arrays`);
  const random = rng === null ? null : draws(rng);
  if (rng !== null && random === null) Obj.raise(Obj.T.TypeError, "rng must be a NumPy generator");
  const k = find(area, name), { of } = k;
  const { what, need, base } = needs(k, ns, xs.map((a) => a?.size ?? 0), xs.map((a) => (a === null ? 0 : a.size * a.dt.itemsize)));
  const inst = acquire(of, what, need, fs.length > 0), { x } = inst;
  // (stopping: an engine crate below the kernel said that it stops, which it does by a trap; engine/interrupt)
  let failed: { e: unknown } | null = null, done = false, stopping = false, admitted = need.all;
  open++;
  inst.host = (op, input, length, rows, output, count, extra) => {
    if (op === UNIFORM) return random!.uniform();
    if (op === BELOW) return random!.below(extra);
    if (op === EXCHANGE) return random!.exchange(extra);
    if (op !== POLL) {
      try {
        if (op >>> 0 === ROOM) {
          const [work, largest] = new Float64Array(x.memory.buffer, at(input), 2);
          const phase = { all: base + whole(work), largest: whole(largest), beside: need.beside };
          enlarge(inst, what, phase, admitted);
          admitted = most(admitted, phase.all);
          return asked();
        }
        const a = empty([rows, rows ? length / rows : 0], toDtype("float64"));
        a.data.set(new Float64Array(x.memory.buffer, at(input), length));
        const r = outside(inst, need.beside, () => Obj.callObj(fs[op - CALLBACK], [a]));
        if (!(r instanceof NDArray) || r.dt.name !== "float64" || !r.isC() || r.size !== count) Obj.raise(Obj.T.SystemError, `${what}: its function must return ${count} numbers`);
        new Float64Array(x.memory.buffer, at(output), count).set(storage(r));
      } catch (e) {
        failed = { e };
        return 1;
      }
    } else if (extra === 1) stopping = true;
    else if (extra === 2) return asked() !== 0 ? -1 : ((performance.now() * 1000) >>> 0) & 0x3fffffff;
    return asked();
  };
  try {
    const put = (i: number, kind: number, from: any) => copyIn(slot(x, i, kind, from.length) ?? refused(inst, what), from);
    put(NUMBERS, F64, Float64Array.from(ns));
    xs.forEach((a, i) => a === null || put(i, TYPES.indexOf(a.dt.name), storage(a)));
    const code = x.alg_entry(RUN, k.number);
    if (code === MEMORY) {
      if (failed !== null) throw (failed as { e: unknown }).e;
      O.pollInterrupt();
      refused(inst, what);
    }
    if (code === HOST) Obj.raise(Obj.T.SystemError, `${what}: the kernel refused its arguments`);
    done = true;
    if (failed !== null) throw (failed as { e: unknown }).e;
    if (code === STOPPED) {
      O.pollInterrupt();
      Obj.raise(Obj.T.KeyboardInterrupt);
    }
    if (code < 0) return code;
    const out: NDArray[] = [], shapes = seen(x, SHAPES).slice();
    for (let i = 0, j = 0; i < code; i++) {
      const shape = [...shapes.subarray(j + 1, j + 1 + shapes[j])], from = seen(x, RESULTS + i);
      j += 1 + shapes[j];
      const a = empty(shape, toDtype(TYPES[x.alg_kind(RESULTS + i)] as any));
      copyIn(a.data, from);
      out.push(a);
    }
    return Obj.tuple(out);
  } catch (e) {
    if (!done && e instanceof WebAssembly.RuntimeError) {
      // (more memory was refused in the middle of an engine crate's work: that is why it stopped)
      if (failed !== null) throw (failed as { e: unknown }).e;
      if (stopping) {
        O.pollInterrupt();
        Obj.raise(Obj.T.KeyboardInterrupt);
      }
      if (refusedIn(x) > 0) {
        // (Stop, while the module asked for more memory, is no refusal)
        O.pollInterrupt();
        refused(inst, what);
      }
      Obj.raise(Obj.T.SystemError, `${what}: the kernel failed: ${e.message}`);
    }
    throw e;
  } finally {
    open--;
    inst.host = pollOnly;
    if (done) {
      x.alg_clear();
      recount(inst);
      idleOf(of).push(inst);
    } else retire(inst);
  }
}

/** Refuse a call (the explained MemoryError) before its arrays are made: of `lengths` numbers, float64. */
function room(area: any, name: any, lengths: any, numbers: any): null {
  const ls = items(lengths).map(number), k = find(area, name), { of } = k;
  const { what, need } = needs(k, items(numbers).map(number), ls, ls.map((n) => 8 * n));
  algoArray(what, need.largest);
  const { inst, pages, missing } = plan(of, need), grow = missing * BigInt(PAGE);
  try {
    if (inst === undefined) algoRoom(of, what, 0, BigInt(of.start) + grow, need.beside);
    else if (pages === null) algoRoom(of, what, inst.bytes, grow, need.beside);
  } catch (e) {
    giveBack(inst);
    throw e;
  }
  return null;
}

/** The module `_algos`. */
export function fill(m: any) {
  m.call = Obj.builtin(call, "call", Obj.sig(["area", "kernel", "arrays", "numbers", "functions", "rng"]));
  m.room = Obj.builtin(room, "room");
  // (for the tests: the memory of the instances given up that is still charged, and their number)
  m._state = Obj.builtin(() => Obj.tuple(algosHeld().slice(1)), "_state");
}
