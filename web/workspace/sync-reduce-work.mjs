// The largest workspace of test-sync-reduce.mjs and its work, counted (#8336: a wall-clock bound per op
// failed on a loaded runner, and a test never depends on the host's speed).  Imported, it gives the ops
// that build ~100,000 entries in one folder and the four ops on that folder; run on its own, it counts
// the work of building the index and of each of the four, and prints one JSON line:
//   bun web/workspace/sync-reduce-work.mjs
// A step: a call of a Map's or a Set's own methods, or an element an iteration of a Map, a Set or an
// array yields (an array search: its length).  The same count on every machine.  Past its bound the run
// stops at once and says where, so a superlinear regression fails in a moment instead of hours.  (A
// process of its own: the counting replaces the Map, Set and Array methods, which the test's memory
// measurements must not run under.)
import { reduce, reduceAll } from "./sync-reduce.ts";

// The bounds, in steps: per op of the build, and per entry for each of the four.  Measured: 40.0 per op
// built; 17.0 per entry for a rename and for Trash, 11.0 for forget, 3.0 for the move skipped.  Twice
// that: a refactor's room, while an op doing work per entry for each entry takes ~50,000 per entry here.
export const BUILD_PER_OP = 80, OP_PER_ENTRY = 34;

/** All of an index, as test-sync-reduce.mjs's state: every field of every entry, its maps, what it forgot. */
export const indexState = (ix) => JSON.stringify([ix.entries(), [...ix.byKey].sort(), [...ix.children].map(([k, v]) => [k, [...v].sort()]).sort(), [...ix.gone].sort()]);
export const digest = (s) => Bun.hash(s).toString(16);

/** ~100,000 entries under /big, the last (by the order a move takes them) with a long name; then a move
 * that would put only that one past the bounds, a rename, Trash and forget of /big. */
export function largest() {
  const DEV = ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"], SHAS = "0123456789abcdef".split("").map((c) => c.repeat(64));
  const ops = [];
  let seq = 0, n = 0;
  const op = (o) => ops.push({ seq: ++seq, device: DEV[0], dseq: seq, t: seq, by: "person", ...o });
  const fid = () => (++n).toString(16).padStart(16, "0");
  const big = fid();
  op({ op: "mkdir", path: "/big", kind: "folder", fid: big });
  for (let d = 0; d < 10; d++) {
    op({ op: "mkdir", path: `/big/s${d}`, kind: "folder", fid: fid() });
    for (let i = 0; i < 9998; i++) op({ op: "create", path: `/big/s${d}/` + (d === 9 && i === 9997 ? "w".repeat(200) : `f${i}.txt`), kind: "file", fid: fid(), sha256: SHAS[i % 16], size: 1 });
  }
  // (854 characters: every path under /big fits there but the long one, which a move takes last)
  const far = "/" + ["a", "b", "c"].map((c) => c.repeat(200)).join("/") + "/" + "d".repeat(250);
  const four = [
    { op: "rename", path: "/big", to: far, kind: "folder", fid: big },
    { op: "rename", path: "/big", to: "/big2", kind: "folder", fid: big },
    { op: "remove", path: "/big2", to: "/Trash/big2", kind: "folder", fid: big },
    { op: "forget", path: "/Trash/big2", kind: "folder", fid: big },
  ].map((o) => ({ seq: ++seq, device: DEV[1], dseq: seq, t: seq, by: "person", ...o }));
  return { ops, four, big, far };
}

if (import.meta.main) {
  const { ops, four } = largest();
  const out = { steps: [] };
  let n = 0, limit = Infinity, where = "";
  const tick = (k) => {
    if ((n += k) > limit) {
      console.log(JSON.stringify({ ...out, over: where, limit }));
      process.exit(0);
    }
  };
  const swap = (proto, name, f) => Object.defineProperty(proto, name, { value: f(proto[name]), writable: true, configurable: true });
  const yields = (it) => ({ next() { const r = it.next(); if (!r.done) tick(1); return r; }, [Symbol.iterator]() { return this; } });
  const counted = (what, most, f) => {
    n = 0;
    limit = most;
    where = what;
    const r = f();
    limit = Infinity;
    return [r, n];
  };
  for (const C of [Map, Set]) {
    for (const m of C === Map ? ["get", "set", "has", "delete", "clear"] : ["add", "has", "delete", "clear"]) swap(C.prototype, m, (f) => function (...a) { tick(1); return f.apply(this, a); });
    for (const m of [Symbol.iterator, "entries", "keys", "values"]) swap(C.prototype, m, (f) => function () { return yields(f.call(this)); });
    swap(C.prototype, "forEach", (f) => function (...a) { tick(this.size); return f.apply(this, a); });
  }
  for (const m of [Symbol.iterator, "entries", "keys", "values"]) swap(Array.prototype, m, (f) => function () { return yields(f.call(this)); });
  // (every other array method costs up to its length: each counted so, whatever its name, so a search or copy added
  //  later (findLastIndex, toSorted, flat, ...) is counted too; only the O(1) ones are not)
  const O1 = new Set(["constructor", "push", "pop", "at", Symbol.iterator, "entries", "keys", "values"]);
  for (const m of Reflect.ownKeys(Array.prototype)) {
    if (O1.has(m) || typeof Object.getOwnPropertyDescriptor(Array.prototype, m)?.value !== "function") continue;
    swap(Array.prototype, m, (f) => function (...a) { tick(this.length); return f.apply(this, a); });
  }
  // (the counter itself checked: each metered array method on 1,000 elements counts at least 1,000)
  for (const m of Reflect.ownKeys(Array.prototype)) {
    if (O1.has(m) || typeof Array.prototype[m] !== "function") continue;
    const table = { join: [","], indexOf: [1], lastIndexOf: [1], includes: [1], fill: [0], copyWithin: [0, 1], with: [0, 0], concat: [[]], slice: [], splice: [0, 0], toSpliced: [0, 0], flat: [], toString: [], toLocaleString: [] };
    const xs = new Array(1000).fill(0), args = Object.hasOwn(table, m) ? table[m] : [() => false];
    n = 0; limit = Infinity; where = "";
    try { xs[m](...args); } catch { /* (a method refusing these arguments still ticked first) */ }
    if (n < 1000) (out.uncounted ??= []).push(String(m));
  }
  const [ix, built] = counted("the build", BUILD_PER_OP * ops.length, () => reduceAll(ops));
  Object.assign(out, { ops: ops.length, built, entries: ix.byId.size });
  for (const [k, o] of four.entries()) {
    const [r, steps] = counted(`${o.op} ${o.path.slice(0, 40)}`, OP_PER_ENTRY * out.entries, () => reduce(ix, o));
    out.steps.push(steps);
    (out.outcomes ??= []).push(digest(JSON.stringify(r)));
  }
  out.end = digest(indexState(ix));
  console.log(JSON.stringify(out));
}
