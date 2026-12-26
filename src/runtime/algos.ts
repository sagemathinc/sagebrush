// Hierarchical clustering, k-means and differential evolution (engine/algo-linkage, algo-kmeans and algo-diffevol),
// as the private builtin module `_algos`; lib/scipy/cluster, lib/sagebrush/kmeans.py and lib/scipy/_differentialevolution.py call it.  The kernels
// are in a module of their own (engine/algos, wasm/sagebrush-algos.wasm), compiled at its first call; what it has in
// common with the decision trees' module is in src/runtime/skltree.ts.
//
// Instances: a call runs in an instance no other call is using, since the function differential evolution
// minimizes may itself call a kernel.  One idle instance of each module is kept for the next call.
//
// Memory: each module's one bound (skltree.ts).  Each call states what it needs at most (SPEC.md of the kernels); it
// is admitted before the arrays go in, and the heap's page bound is set to it.
//
// Stop and errors: the kernels poll through `algo_host` and return a code when asked to stop; so does an exception
// in the minimized function, kept here and raised after the kernel has returned.  No exception crosses the module.
// A call returns its results, or the kernel's negative error code, which the Python side words.

import * as Obj from "./object";
import * as O from "./ops";
import { newBuiltinModule } from "./modules";
import { INTR, INTR_CTRL_C } from "./interrupt";
import { NDArray, empty, toDtype } from "./numpy";
import { draws } from "./numpy_random";
import { algoArray, algoGrown, algoInstance, algoLeft, algoRetired, algoRoom, algoStart, at, copyIn, growthRefused, pagesFor, refusedPages, storage, ALGOS, WHO_ALGOS, type KernelModule } from "./skltree";

interface Exports {
  memory: WebAssembly.Memory;
  alg_slot(i: number, kind: number, len: number): number;
  alg_ptr(i: number): number;
  alg_len(i: number): number;
  alg_clear(): void;
  alg_begin(pages: number): void;
  alg_last_refusal(): number;
  // (those of the module's own kernels)
  alg_linkage(n: number, dim: number, method: number): number;
  alg_tree(op: number, t: number): number;
  alg_kmeans(rows: number, columns: number, k: number, elkan: number, maxIter: number, tol: number): number;
  alg_seeds(rows: number, columns: number, k: number, trials: number): number;
  alg_diffevol(): number;
}

type Host = (op: number, input: number, output: number, points: number, extra: number) => number;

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
// The codes and callbacks of engine/algo-host.
const STOPPED = -1, MEMORY = -2, HOST = -3;
const UNIFORM = 0, BELOW = 1, EXCHANGE = 2, VALUES = 3, VIOLATIONS = 4, GENERATION = 5;
const F64 = 0, F32 = 1, U32 = 2, USIZE = 3;
// An idle instance this many times larger than the next call needs is given up for a new one.
const FRESH_RATIO = 4;

const NEEDS = "Sagebrush's clustering and minimization need";

// The instances no call runs in, the last used last: as many as there were calls open at once.  (A function that a kernel
// calls may call one too, each time: its instance has to be there again, not to be made anew.)
const idle = new Map<KernelModule, Instance[]>();
// the calls that run now
let open = 0;
const idleOf = (of: KernelModule): Instance[] => idle.get(of) ?? (idle.set(of, []), idle.get(of)!);

const asked = (): number => (INTR[0] & INTR_CTRL_C ? 1 : 0);
const pollOnly: Host = () => asked();

function make(of: KernelModule): Instance {
  const inst = { of, host: pollOnly } as Instance;
  inst.x = algoInstance(of, NEEDS, (op, i, o, n, e) => inst.host(op, i, o, n, e)).exports as unknown as Exports;
  inst.bytes = inst.x.memory.buffer.byteLength;
  return inst;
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
 * memory at the same time (its arguments and results). */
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

/** An instance of a module with room for a call.  One whose kernel calls a function of the caller's gets it all now: that
 * function may call kernels too, and must neither take what this call was admitted for nor leave it to be refused halfway. */
function acquire(of: KernelModule, what: string, need: Need, calls: boolean): Instance {
  algoArray(what, need.largest);
  const { inst: kept, pages, missing, drop } = plan(of, need), rest = idleOf(of);
  if (pages === null) {
    // (refused: what the others hold is given back for a next call, unless this one is in the middle of another, which
    // may be repeated many times)
    if (open === 0) {
      for (const old of rest) if (old !== kept) retire(old);
      idle.set(of, [kept!]);
    }
    algoRoom(of, what, kept!.bytes, missing * BigInt(PAGE), need.beside);
  }
  for (const old of drop) retire(old);
  idle.set(of, rest.filter((i) => i !== kept && !drop.includes(i)));
  const inst = kept ?? make(of);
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
    throw e;
  }
  return inst;
}

/** Runs a function of the caller's in the middle of a call: what the instance has grown to is charged before, since that
 * function may call kernels too, and afterwards the instance may grow by no more than what they left. */
function outside<T>(inst: Instance, beside: bigint, f: () => T): T {
  recount(inst);
  const { of } = inst, held = of.algos, given = of.debt.count;
  try {
    return f();
  } finally {
    if (of.algos !== held || of.debt.count !== given) {
      const left = algoLeft(of, inst.bytes, beside), pages = Math.min((inst.granted - inst.bytes) / PAGE, left > 0n ? Number(left / BigInt(PAGE)) : 0);
      inst.x.alg_begin(pages);
      inst.granted = inst.bytes + pages * PAGE;
    }
  }
}

/** Run a kernel of a module in an instance of its own: the arrays in, the call, what `out` reads of the results.  A negative
 * code of the kernel's own is returned as it is. */
function run(of: KernelModule, what: string, need: Need, arrays: [number, NDArray | null][], call: (x: Exports) => number, out: (inst: Instance) => any, host?: (inst: Instance) => Host, failure?: () => unknown): any {
  const inst = acquire(of, what, need, host !== undefined);
  let whole = false;
  open++;
  try {
    if (host) inst.host = host(inst);
    for (const [i, a] of arrays) if (a !== null) put(inst, what, i, a);
    const code = call(inst.x);
    if (code === MEMORY) refused(inst, what);
    if (code === HOST) Obj.raise(Obj.T.SystemError, `${what}: the kernel refused its arguments`);
    whole = true;
    if (code === STOPPED) {
      const e = failure?.();
      if (e !== undefined) throw e;
      O.pollInterrupt();
      Obj.raise(Obj.T.KeyboardInterrupt);
    }
    return code < 0 ? code : out(inst);
  } catch (e) {
    if (!whole && e instanceof WebAssembly.RuntimeError) {
      if (refusedIn(inst.x) > 0) refused(inst, what);
      Obj.raise(Obj.T.SystemError, `${what}: the kernel failed: ${e.message}`);
    }
    throw e;
  } finally {
    open--;
    inst.host = pollOnly;
    if (whole) {
      inst.x.alg_clear();
      recount(inst);
      idleOf(of).push(inst);
    } else retire(inst);
  }
}

function refused(inst: Instance, what: string): never {
  return growthRefused(what, inst.x.memory.buffer.byteLength, refusedIn(inst.x) * PAGE, inst.granted, WHO_ALGOS);
}

const KINDS: Record<string, [number, any]> = { float64: [F64, Float64Array], float32: [F32, Float32Array], uint32: [U32, Uint32Array] };

/** Copy an array into slot i (uint32 for the row starts of a sparse matrix, slot 1, as the module's usize). */
function put(inst: Instance, what: string, i: number, a: NDArray) {
  const [kind, Type] = KINDS[a.dt.name];
  const p = at(inst.x.alg_slot(i, kind === U32 && i === 1 ? USIZE : kind, a.size));
  if (p === 0) refused(inst, what);
  copyIn(new Type(inst.x.memory.buffer, p, a.size), storage(a));
}

/** The numbers of slot i as a new array of a shape. */
function take(inst: Instance, i: number, dtype: "float64" | "uint32", shape: number[]): NDArray {
  const n = inst.x.alg_len(i) >>> 0;
  if (shape.reduce((a, b) => a * b, 1) !== n) Obj.raise(Obj.T.SystemError, `${WHO_ALGOS}: a result of ${n} numbers`);
  const a = empty(shape, toDtype(dtype));
  copyIn(a.data, new KINDS[dtype][1](inst.x.memory.buffer, at(inst.x.alg_ptr(i)), n));
  return a;
}

function numbers(name: string, a: any, dtypes: string[]): NDArray {
  if (!(a instanceof NDArray) || !dtypes.includes(a.dt.name) || !a.isC()) Obj.raise(Obj.T.TypeError, `${name} must be a C-contiguous ${dtypes.join(" or ")} array`);
  return a;
}
const f64 = (name: string, a: any): NDArray => numbers(name, a, ["float64"]);
const optional = (name: string, a: any, dtypes: string[]): NDArray | null => (a === null || a === undefined ? null : numbers(name, a, dtypes));
const big = (n: any): bigint => BigInt(Number(n));
/** Room for the fixed small arrays of a call. */
const SMALL = 1n << 16n;
const most = (...xs: bigint[]): bigint => xs.reduce((a, b) => (b > a ? b : a));

/** The Euclidean distances (root) or their squares between the rows of a, condensed, or from each row of a to each of b:
 * SciPy's sum, in coordinate order. */
function distances(a: any, b: any, root: any): any {
  const p = f64("a", a), q = optional("b", b, ["float64"]), d = p.shape[1], n = p.shape[0], m = q === null ? n : q.shape[0];
  const x = storage(p) as Float64Array, y = q === null ? x : (storage(q) as Float64Array), r = !!O.truth(root);
  const out = empty(q === null ? [(n * (n - 1)) / 2] : [n, m], toDtype("float64")), to = out.data as Float64Array;
  for (let i = 0, k = 0, work = 0; i < n; i++)
    for (let j = q === null ? i + 1 : 0; j < m; j++) {
      let s = 0;
      for (let u = i * d, v = j * d, end = u + d; u < end; u++, v++) {
        const e = x[u] - y[v];
        s += e * e;
      }
      to[k++] = r ? Math.sqrt(s) : s;
      if ((work += d + 4) > 1 << 20) {
        O.pollInterrupt();
        work = 0;
      }
    }
  return out;
}

/** What clustering takes: its input, the condensed distances if it makes them, and some lists of a number a point. */
const clusterNeed = (points: bigint, given: bigint, pairs: bigint): Need => ({ all: given + pairs + 512n * points + SMALL, largest: most(given, pairs), beside: given + 32n * points });

/** What work on the tree of n points takes: `given`, the bytes of its arrays.  (5: the distances; 7: two tables of n by n) */
const treeNeed = (op: number, points: bigint, given: bigint): Need => ({
  all: given + 512n * points + SMALL + (op === 5 ? 4n * points * points : op === 7 ? 17n * points * points : 0n),
  largest: op === 5 ? 4n * points * (points - 1n) : op === 7 ? 8n * points * points : given,
  beside: given + (op === 5 ? 4n * points * points : 32n * points),
});

/** Refuse a clustering of n points, the ordering of its leaves or both (the explained MemoryError) before its distances
 * are computed. */
function admit(n: any, merges: any, order: any): null {
  const points = big(n), pairs = 4n * points * (points - 1n), asked: [string, Need][] = [];
  if (O.truth(merges)) asked.push(["Hierarchical clustering", clusterNeed(points, pairs, 0n)]);
  if (O.truth(order)) asked.push(["Work on a cluster tree", treeNeed(7, points, pairs + 32n * points)]);
  const start = algoStart(ALGOS, NEEDS);
  for (const [what, need] of asked) {
    algoArray(what, need.largest);
    const { inst, pages, missing } = plan(ALGOS, need), grow = missing * BigInt(PAGE);
    if (inst === undefined) algoRoom(ALGOS, what, 0, BigInt(start) + grow, need.beside);
    else if (pages === null) algoRoom(ALGOS, what, inst.bytes, grow, need.beside);
  }
  return null;
}

function linkage(x: any, n: any, dim: any, method: any): any {
  const a = f64("x", x), points = big(n);
  const need = clusterNeed(points, 8n * big(a.size), big(dim) > 0n ? 4n * points * (points - 1n) : 0n);
  return run(ALGOS, "Hierarchical clustering", need, [[0, a]], (k) => k.alg_linkage(Number(n), Number(dim), Number(method)), (i) => take(i, 8, "float64", [Number(n) - 1, 4]));
}

function tree(op: any, z: any, t: any, extra: any): any {
  const a = f64("Z", z), b = optional("extra", extra, ["float64"]), n = a.size / 4 + 1;
  const N = big(n), o = Number(op);
  const need = treeNeed(o, N, 8n * big(a.size) + (b ? 8n * big(b.size) : 0n));
  return run(ALGOS, "Work on a cluster tree", need, [[0, a], [1, b]], (k) => k.alg_tree(o, O.fv(t) ?? Number(t)), (i) =>
    o === 4 ? take(i, 8, "float64", [n - 1, 4])
      : o === 5 ? take(i, 8, "float64", [(n * (n - 1)) / 2])
      : o === 7 ? Obj.tuple([take(i, 8, "float64", [n - 1, 4]), take(i, 9, "float64", [1])])
      : take(i, 8, "uint32", [n]));
}

/** The points of k-means: slots 0 to 2, and their bytes (a copy of the values as float64 besides). */
function points(values: any, starts: any, indices: any, weights: any): [[number, NDArray | null][], bigint] {
  const v = numbers("X", values, ["float64", "float32"]), s = optional("indptr", starts, ["uint32"]), j = optional("indices", indices, ["uint32"]);
  const w = optional("weights", weights, ["float64"]);
  const bytes = 16n * big(v.size) + 4n * big((s?.size ?? 0) + (j?.size ?? 0)) + 16n * big(w?.size ?? 0);
  return [[[0, v], [1, s], [2, j], [3, w]], bytes];
}

function kmeans(values: any, rows: any, columns: any, starts: any, indices: any, weights: any, init: any, elkan: any, maxIter: any, tol: any): any {
  const [arrays, bytes] = points(values, starts, indices, weights), c = f64("init", init);
  const n = Number(rows), d = Number(columns), k = c.size / d, N = big(n), D = big(d), K = big(k);
  // (engine/algo-kmeans/SPEC.md, section 11)
  const bounds = Number(elkan) ? 8n * most(N * K, K * K) : 0n;
  const need = {
    all: bytes + 40n * N + 56n * K * D + 64n * K + 32n * D + 36n * K + (Number(elkan) ? 8n * (N * K + N + K * K) : 0n) + SMALL,
    largest: most(8n * big(arrays[0][1]!.size), 8n * K * D, bounds, 8n * N),
    beside: bytes + 16n * K * D + 4n * N,
  };
  arrays.push([4, c]);
  return run(ALGOS, "k-means", need, arrays, (x) => x.alg_kmeans(n, d, k, Number(elkan), Number(maxIter), O.fv(tol) ?? Number(tol)), (i) => {
    const more = take(i, 10, "float64", [2]).data;
    return Obj.tuple([take(i, 8, "uint32", [n]), take(i, 9, "float64", [k, d]), O.mkfloat(more[0]), more[1]]);
  });
}

function seeds(values: any, rows: any, columns: any, starts: any, indices: any, weights: any, k: any, trials: any, drawn: any): any {
  const [arrays, bytes] = points(values, starts, indices, weights), u = f64("draws", drawn), n = Number(rows);
  const need = {
    all: bytes + 8n * big(u.size) + 32n * big(n) + 32n * big(columns) + 16n * big(k) + 56n * big(trials) + SMALL,
    largest: most(8n * big(arrays[0][1]!.size), 8n * big(u.size), 24n * big(trials), 8n * big(n)),
    beside: bytes + 8n * big(u.size) + 4n * big(k),
  };
  arrays.push([5, u]);
  return run(ALGOS, "k-means++ seeding", need, arrays, (x) => x.alg_seeds(n, Number(columns), Number(k), Number(trials)), (i) => take(i, 8, "uint32", [Number(k)]));
}

/** differential evolution: `values(X)` gives f at each row of X as a float64 array, `violations(x)` those of the
 * constraints, `generation(x, fun, nit, nfev, convergence, population, energies)` is true to stop. */
function diffevol(lo: any, hi: any, options: any, members: any, size: any, x0: any, whole: any, generator: any, values: any, violations: any, generation: any): any {
  const low = f64("lo", lo), o = f64("options", options), n = low.size, S = Number(size);
  const constraints = Number(storage(o)[12]);
  const random = draws(generator);
  if (random === null) Obj.raise(Obj.T.TypeError, "rng must be a NumPy generator");
  const arrays: [number, NDArray | null][] = [[0, low], [1, f64("hi", hi)], [2, o], [3, optional("members", members, ["float64"])], [4, optional("x0", x0, ["float64"])], [5, optional("whole", whole, ["uint32"])]];
  // (engine/algo-diffevol/SPEC.md: up to 4 n + 11 numbers a member, twice for the results, and those of the constraints)
  const row = 8n * big(S) * most(big(n), big(constraints), 1n);
  const need = { all: 8n * big(S) * (6n * big(n) + 6n * big(constraints) + 24n) + 64n * big(n) + SMALL, largest: row, beside: 2n * 8n * big(S) * (big(n) + 1n) };
  let failed: unknown;
  let energies: any = null, population: any = null;
  const host = (inst: Instance): Host => {
    const read = (p: number, shape: number[]): NDArray => {
      const a = empty(shape, toDtype("float64"));
      a.data.set(new Float64Array(inst.x.memory.buffer, at(p), a.data.length));
      return a;
    };
    const ask = (f: any, args: any[]): any => outside(inst, need.beside, () => Obj.callObj(f, args));
    const answer = (r: any, p: number, count: number) => {
      const a = f64("the values", r);
      if (a.size !== count) Obj.raise(Obj.T.SystemError, `${a.size} values for ${count}`);
      new Float64Array(inst.x.memory.buffer, at(p), count).set(storage(a));
    };
    return (op, input, output, count, extra) => {
      if (op === UNIFORM) return random!.uniform();
      if (op === BELOW) return random!.below(extra);
      if (op === EXCHANGE) return random!.exchange(extra);
      try {
        if (op === VALUES) answer(ask(values, [read(input, [count, n])]), output, count);
        else if (op === VIOLATIONS) answer(ask(violations, [read(input, [n])]), output, constraints);
        else if (op === GENERATION) {
          if (generation === null || generation === undefined) return 0;
          if (extra === 1) energies = read(input, [count]);
          else if (extra === 2) population = read(input, [count, n]);
          else {
            const [fun, nit, nfev, convergence] = new Float64Array(inst.x.memory.buffer, at(output), 4).slice();
            return O.truth(ask(generation, [read(input, [n]), O.mkfloat(fun), nit, nfev, O.mkfloat(convergence), population, energies])) ? 1 : 0;
          }
        } else return asked();
      } catch (e) {
        failed = e;
        return 1;
      }
      return asked();
    };
  };
  return run(ALGOS, "Differential evolution", need, arrays, (x) => x.alg_diffevol(), (i) => {
    if (failed !== undefined) throw failed; // (raised by `generation`: the kernel then stops as asked)
    const r = take(i, 9, "float64", [5]).data, count = i.x.alg_len(11) >>> 0;
    return Obj.tuple([take(i, 8, "float64", [n]), O.mkfloat(r[0]), r[1], r[2], r[3], r[4], take(i, 10, "float64", [count, n]), take(i, 11, "float64", [count])]);
  }, host, () => failed);
}

newBuiltinModule("_algos", (m) => {
  m.distances = Obj.builtin(distances, "distances");
  m.admit = Obj.builtin(admit, "admit");
  m.linkage = Obj.builtin(linkage, "linkage");
  m.tree = Obj.builtin(tree, "tree");
  m.kmeans = Obj.builtin(kmeans, "kmeans");
  m.seeds = Obj.builtin(seeds, "seeds");
  m.diffevol = Obj.builtin(diffevol, "diffevol");
  // (for the tests: the memory of the instances given up that is still charged, and their number)
  m._state = Obj.builtin(() => Obj.tuple([ALGOS.debt.bytes(), ALGOS.debt.count]), "_state");
});
