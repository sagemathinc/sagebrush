import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { startInterpreter, runCells, type Interpreter, type Sent } from "../src/reactive-session";

// src/reactive-session.ts (plan L1b r4b, step 2a): a document's code run as the reactive notebook runs it, in one
// interpreter. Until `sagebrush board run` adopts it (step 2c), the shared semantics fixtures run through BOTH hosts,
// this one and board run's, and must give the same output in every cell (@sagebrush's condition): redefinition in
// page order, the frozen constructs (daybreak3's #3 case, decorators, defaults, class bodies, comprehensions, a stored
// nested function, an immediately called lambda), and a failure cancelling only what reads it.
const CLI = __dirname + "/../src/cli.js";
// (the interpreter's worker runs the CLI's own entry, require.main's file: here that is this test file, so it is
//  pointed at the CLI, as when the CLI itself starts an interpreter; production code takes no other entry)
require.main!.filename = CLI;
const FIXTURES: { name: string; cells: string[]; want?: string[] }[] = [
  { name: "redefinition, each reader the nearest earlier", cells: ["x = 1", "print(x)", "x = 2", "print(x)"], want: ["", "1\n", "", "2\n"] },
  // (notebook semantics, not linear: f reads the x defined above it, page-order scoping; a linear run would print 2)
  { name: "daybreak3's #3: a function reading a name redefined later", cells: ["x = 1", "def f():\n    return x", "x = 2", "print(f())"], want: ["", "", "", "1\n"] },
  { name: "a decorator", cells: ["def deco(g):\n    return lambda: g() + 1", "@deco\ndef h():\n    return 1", "print(h())"], want: ["", "", "2\n"] },
  { name: "a default argument, redefined after", cells: ["k = 3", "def g(a=k):\n    return a", "k = 4", "print(g())"] },
  { name: "a class body", cells: ["n = 5", "class C:\n    v = n", "print(C.v)"], want: ["", "", "5\n"] },
  { name: "a comprehension", cells: ["m = 2", "print([m * i for i in range(3)])"], want: ["", "[0, 2, 4]\n"] },
  { name: "a stored nested function, its name redefined after", cells: ["y = 1", "def outer():\n    def inner():\n        return y\n    return inner", "keep = outer()", "y = 9", "print(keep())"] },
  { name: "an immediately called lambda", cells: ["z = 7", "print((lambda: z)())"], want: ["", "7\n"] },
  { name: "a failure: what reads it isn't run, the rest is", cells: ["a = 1 / 0", "print(a)", "print('independent')"], want: ["", "", "independent\n"] },
  // (B1299's final round: what CPython prints with the providers run before their readers, each a regression or a wrong
  //  value before; a cell that may define a name and reads it, above the cell that surely defines it, reads it from
  //  there)
  { name: "final round 1: an empty comprehension's walrus in a default", cells: ["items = []", "def f(a=[(x := i) for i in items]): pass\nprint(x)", "x = 7"], want: ["", "7\n", ""] },
  // (below the first sure definition it stays a definition to scope)
  { name: "final round 1: a comprehension's walrus that binds, below the definition", cells: ["items = [1]\nx = 5", "def f(a=[(x := 6) for i in items]): pass\nprint(x)", "print(x)"], want: ["", "6\n", "6\n"] },
  { name: "final round 2: a private name bound in an augmented target's index", cells: ["_i = 0\na = [10, 20]\na[(_i := 1)] += 2\nprint(_i, a)"], want: ["1 [10, 22]\n"] },
  { name: "final round 3: a method annotation's global, the class binding it only in a branch", cells: ["flag = False", "class C:\n    def f(self, v: x): pass\n    if flag: x = str\nprint(C.f.__annotations__['v'] is int)", "x = int"], want: ["", "True\n", ""] },
  { name: "final round 4: a cleanup call that doesn't run", cells: ["x = 7", "def cleanup():\n    global x\n    try: raise ValueError\n    except ValueError as x: pass\nif False: cleanup()", "def tag(a: 'x'): pass\nprint(x)"], want: ["", "", "7\n"] },
  { name: "final round 5: a short-circuited walrus", cells: ["ready = True\nshortcut = True", "class C:\n    if ready and (shortcut or (len := lambda _: 9)):\n        result = len([0])\nprint(C.result)", "len = lambda _: 7"], want: ["", "7\n", ""] },
  { name: "final round 6: a later case's capture, an earlier case matching", cells: ["class C:\n    match 0:\n        case 0: pass\n        case len: pass\n    result = len([0])\nprint(C.result)", "len = lambda _: 7"], want: ["7\n", ""] },
  { name: "final round 7: a re-raising handler's name, gone in the finally clause", cells: ["try:\n    class C:\n        len = lambda _: 9\n        try: raise ValueError\n        except ValueError as len: raise\n        finally: print(len([0]))\nexcept ValueError: pass", "len = lambda _: 7"], want: ["7\n", ""] },
  { name: "final round 8: a handler's cleanup in a branch", cells: ["flag = True", "class C:\n    if flag:\n        len = lambda _: 9\n        try: raise ValueError\n        except ValueError as len: pass\n    else: len = lambda _: 2\n    result = len([0])\nprint(C.result)", "len = lambda _: 7"], want: ["", "7\n", ""] },
  // (the second cycle's round 1, each as CPython prints it with the providers run first)
  { name: "round 1 item 1: a maybe-definer's reads order it, not its write", cells: ["items = []", "def f(a=[(x := i) for i in items]): pass\nprint(x, y)", "y = x + 1", "x = 7"], want: ["", "7 8\n", "", ""] },
  { name: "round 1 item 2: a maybe-definer above the definition, another below it", cells: ["items = []", "def f(a=[(x := i) for i in items]): pass\nprint(x)", "x = 7", "if False: x = 9\nprint(x)"], want: ["", "7\n", "", "7\n"] },
  { name: "round 1 item 3: two maybe-definers above the definition, in page order", cells: ["if flag: x = 9\nprint('first', x)", "if False: x = 2\nprint('second', x)", "x = 7", "flag = True"], want: ["first 9\n", "second 9\n", "", ""] },
  { name: "round 1 item 5: a method annotation's name the class binds in both arms", cells: ["flag = True", "class C:\n    def f(self, x: x): pass\n    if flag: x = int\n    else: x = str\nprint(C.f.__annotations__['x'] is int)\ny = 1", "x = y"], want: ["", "True\n", ""] },
  { name: "round 1 item 6: a handler's cleanup, a sibling arm still bound", cells: ["flag = True\ncleanup = False", "class C:\n    if flag:\n        x = 1\n        if cleanup:\n            try: raise ValueError\n            except ValueError as x: pass\n        else: result = x\ny = C.result\nprint(y)", "x = y"], want: ["", "1\n", ""] },
  { name: "round 1 item 7: a failed guard's capture, bound for the next case", cells: ["class C:\n    match 1:\n        case 0: raise ValueError\n        case x if False: pass\n        case _: result = x\ny = C.result\nprint(y)", "x = y"], want: ["1\n", ""] },
  { name: "round 1 item 8: a short-circuited cleanup call", cells: ["x = 7", "def cleanup():\n    global x\n    try: raise ValueError\n    except ValueError as x: pass\nignored = False and cleanup()", "def tag(a: 'x'): pass\nprint(x)"], want: ["", "", "7\n"] },
  { name: "round 1: a loop's binding above a definition stays a definition, in page order", cells: ["for y in range(1):\n    pass\nx = y", "y = 9", "print(y, x)"], want: ["", "", "9 0\n"] },
  { name: "round 1: a reader below a comprehension's walrus reads its binding, when made", cells: ["items = [1]", "def f(a=[(x := 6) for i in items]): pass\nprint(x, w)", "print(x)", "x = 7", "w = 1"], want: ["", "6 1\n", "6\n", "", ""] },
  { name: "round 1: two comprehensions' walruses above the definition, in page order", cells: ["items = [1]", "def f(a=[(x := 9) for i in items if flag]): pass\nprint('first', x)", "def g(a=[(x := 2) for i in items if False]): pass\nprint('second', x)", "x = 7", "flag = True"], want: ["", "first 9\n", "second 9\n", "", ""] },
  { name: "round 1: a definition that reads the name keeps the walrus above it a definition", cells: ["items = [1]", "def f(a=[(z := 3) for i in items]): pass\nprint(z)", "z += 1\nprint(z)"], want: ["", "3\n", "4\n"] },
];

// (through board run: one board, its items in one column, in order)
function viaBoard(cells: string[]): string[] {
  const doc = { format: "sagebrush-board", version: 1, title: "T", nodes: cells.map((code, i) => ({ id: "c" + i, x: 0, y: i * 300, w: 300, text: "", code })) };
  const r = spawnSync(process.execPath, [CLI, "board", "run", "-", "--json", "--timeout", "20"], { encoding: "utf8", input: JSON.stringify(doc), timeout: 180_000 });
  const rep = JSON.parse(r.stdout);
  return cells.map((_, i) => rep.items.find((it: any) => it.id === "c" + i)?.stdout ?? "");
}

// (through this module)
async function viaSession(interp: Interpreter, cells: string[]): Promise<{ out: string[]; failed: string[]; cancelled: string[] }> {
  const out = new Map<string, string>();
  const keys = cells.map((_, i) => "c" + i);
  // (each fixture in its own names: the interpreter is shared, the cells' keys are not)
  const tag = "f" + Math.random().toString(36).slice(2, 8);
  const r = await runCells(interp, cells.map((code, i) => ({ key: tag + keys[i], code })), {
    mode: "python", seedOf: (k) => "0".repeat(64) + k, timeoutMs: 20_000,
    onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + String(m.text ?? "")); },
  });
  return { out: keys.map((k) => out.get(tag + k) ?? ""), failed: [...r.failed], cancelled: [...r.cancelled] };
}

test("reactive-session: the shared semantics fixtures give the same output through board run and this module", async () => {
  // (a fresh interpreter for each fixture, as board run has: names don't carry from one fixture to the next)
  for (const f of FIXTURES) {
    const interp = await startInterpreter({ mode: "python" });
    try {
      assert.equal(interp.dead(), null, "the interpreter started: " + interp.err.join(""));
      const mine = await viaSession(interp, f.cells), theirs = viaBoard(f.cells);
      assert.deepEqual(mine.out, theirs, `${f.name}: the same output in each cell as board run's`);
      if (f.want) assert.deepEqual(mine.out, f.want, `${f.name}: the expected output`);
    } finally { await interp.close(); }
  }
});

test("reactive-session: a deleted cell's maybe-binding is undone: the definition reruns, then its readers (round 1 item 4)", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const out: string[] = [];
    const cells = ["items = [1]", "def f(a=[(x := i) for i in items]): pass\nprint(x)", "x = 7", "print(x)"].map((code, i) => ({ key: "c" + i, code }));
    const r = await runCells(interp, cells, { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 20_000, onMessage: (k, m) => { if (m.stream === "stdout") out.push(`${k}:${m.text}`); } });
    assert.deepEqual(out, ["c1:1\n", "c3:1\n"]);
    out.length = 0;
    const rep = await r.reactive.remove(["c1"]);
    assert.deepEqual(rep.ran, ["c2", "c3"]);
    assert.deepEqual(out, ["c3:7\n"]);
  } finally { await interp.close(); }
});

test("reactive-session: only a cell asked for runs, with its stale ancestors; not unrelated cells, not its descendants", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const out = new Map<string, string>();
    const cells = [{ key: "a", code: "base = 40" }, { key: "b", code: "print('unrelated')" }, { key: "c", code: "total = base + 2\nprint(total)" }, { key: "d", code: "print('descendant', total)" }];
    const r = await runCells(interp, cells, { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 20_000, only: ["c"], onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + m.text); } });
    assert.equal(out.get("c"), "42\n");
    assert.equal(out.get("b"), undefined, "the unrelated cell wasn't run");
    assert.equal(r.reactive.outcome.get("a"), "ok", "its ancestor ran first");
    assert.equal(out.get("d"), undefined, "its descendant wasn't run (the default budget is 0)");
    assert.equal(r.reactive.outcome.has("d"), false);
  } finally { await interp.close(); }
});

test("reactive-session: the editor's Run: N, its ancestors, then its descendants within the budget; a slower one left stale", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const out = new Map<string, string>();
    const cells = [{ key: "a", code: "base = 40" }, { key: "c", code: "total = base + 2" }, { key: "fast", code: "print('fast', total)" }, { key: "slow", code: "print('slow', total)" }];
    // (their last measured times: fast 10 ms, slow 5 s, over a 2 s budget)
    const r = await runCells(interp, cells, { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 20_000, only: ["c"], descendantsWithinMs: 2000, lastMs: new Map([["fast", 10], ["slow", 5000]]), onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + m.text); } });
    assert.equal(r.reactive.outcome.get("a"), "ok", "its ancestor ran");
    assert.equal(out.get("fast"), "fast 42\n", "a descendant within the budget ran");
    assert.equal(out.get("slow"), undefined, "a descendant over the budget didn't run");
    assert.equal(r.states.get("slow")?.state, "stale", "…and is stale");
  } finally { await interp.close(); }
});

test("reactive-session: the editor's Run: an optional descendant out of time stays stale; independent ones after it still run (daybreak3's DB3-RS-3)", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const out = new Map<string, string>();
    const cells = [{ key: "root", code: "r = 1" }, { key: "slow", code: "import time\nwhile True:\n    time.sleep(0.05)\ns = r" }, { key: "afterslow", code: "print('reads slow', s)" }, { key: "fast", code: "print('fast', r)" }];
    const r = await runCells(interp, cells, { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 1000, only: ["root"], descendantsWithinMs: 5000, lastMs: new Map([["slow", 1], ["afterslow", 1], ["fast", 1]]), onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + m.text); } });
    assert.ok(r.timedOut.has("slow"), "the slow descendant ran out of time");
    assert.equal(out.get("fast"), "fast 1\n", "the independent descendant after it still ran");
    assert.equal(out.get("afterslow"), undefined, "what reads the slow one didn't");
    assert.equal(interp.dead(), null);
  } finally { await interp.close(); }
});

test("reactive-session: the editor's Run: one budget for the whole Run, retries included (daybreak3's DB3-RS-3)", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const out = new Map<string, string>();
    // (before 3000 ms and after 3000 ms can't both fit 5000 ms: before runs, slow (1 ms) runs out of time, after is left)
    const cells = [{ key: "root", code: "r = 1" }, { key: "before", code: "print('before', r)" }, { key: "slow", code: "import time\nwhile True:\n    time.sleep(0.05)\ns = r" }, { key: "after", code: "print('after', r)" }];
    const r = await runCells(interp, cells, { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 1000, only: ["root"], descendantsWithinMs: 5000, lastMs: new Map([["before", 3000], ["slow", 1], ["after", 3000]]), onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + m.text); } });
    assert.equal(out.get("before"), "before 1\n");
    assert.ok(r.timedOut.has("slow"));
    assert.equal(out.get("after"), undefined, "after didn't run: the budget was spent");
  } finally { await interp.close(); }
});

test("reactive-session: the editor's Run: a cancelled descendant spends none of the budget (daybreak3's DB3-RS-3)", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const out = new Map<string, string>();
    // (bad raises; reader (3000 ms) is cancelled, never run; slow runs out of time; after (3000 ms) fits: only bad and
    //  slow, 2 ms, were spent of 5000 ms)
    const cells = [{ key: "root", code: "r = 1" }, { key: "bad", code: "b = r / 0" }, { key: "reader", code: "print('reader', b)" }, { key: "slow", code: "import time\nwhile True:\n    time.sleep(0.05)\ns = r" }, { key: "after", code: "print('after', r)" }];
    const r = await runCells(interp, cells, { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 1000, only: ["root"], descendantsWithinMs: 5000, lastMs: new Map([["bad", 1], ["reader", 3000], ["slow", 1], ["after", 3000]]), onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + m.text); } });
    assert.ok(r.failed.has("bad"));
    assert.equal(out.get("reader"), undefined);
    assert.ok(r.timedOut.has("slow"));
    assert.equal(out.get("after"), "after 1\n", "after fit: the cancelled reader spent nothing");
  } finally { await interp.close(); }
});

test("reactive-session: the editor's Run: a retry's reservation for a cell it then cancels isn't charged (daybreak3's DB3-RS-3)", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const out = new Map<string, string>();
    // (slow0 times out; the retry admits bad, reader (3000 ms) and slow1: bad raises, reader is cancelled, slow1 times
    //  out; the next retry has after (3000 ms): only 3 ms were run of 5000 ms, so it runs)
    const loop = "import time\nwhile True:\n    time.sleep(0.05)\n";
    const cells = [{ key: "root", code: "r = 1" }, { key: "slow0", code: loop + "s0 = r" }, { key: "bad", code: "b = r / 0" }, { key: "reader", code: "print('reader', b)" }, { key: "slow1", code: loop + "s1 = r" }, { key: "after", code: "print('after', r)" }];
    const r = await runCells(interp, cells, { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 1000, only: ["root"], descendantsWithinMs: 5000, lastMs: new Map([["slow0", 1], ["bad", 1], ["reader", 3000], ["slow1", 1], ["after", 3000]]), onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + m.text); } });
    assert.ok(r.timedOut.has("slow0") && r.timedOut.has("slow1"));
    assert.equal(out.get("reader"), undefined);
    assert.equal(out.get("after"), "after 1\n", "after ran: the cancelled reader's reservation wasn't kept");
  } finally { await interp.close(); }
});

test("reactive-session: a cell over its time is interrupted; what reads it isn't run; others are", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const out = new Map<string, string>();
    const cells = [{ key: "slow", code: "import time\nwhile True:\n    time.sleep(0.05)\nv = 1" }, { key: "reads", code: "print(v)" }, { key: "other", code: "print('ran')" }];
    const r = await runCells(interp, cells, { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 1000, onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + m.text); } });
    assert.ok(r.timedOut.has("slow"));
    assert.equal(out.get("reads"), undefined);
    assert.equal(out.get("other"), "ran\n");
    assert.equal(interp.dead(), null, "interrupted, not killed");
  } finally { await interp.close(); }
});

test("reactive-session: a cycle is the notebook's error, in the document's word for its cells", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const r = await runCells(interp, [{ key: "p", code: "a = b + 1" }, { key: "q", code: "b = a + 1" }], { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 5000, noun: "block", label: (k) => "block " + k, onMessage: () => {} });
    assert.match(r.errors.get("p") ?? "", /block p and block q depend on each other in a cycle/);
  } finally { await interp.close(); }
});

// ---- the editor's Run against a reference model (@sagebrush, after daybreak3's DB3-RS-3): a plain loop over a scripted
// outcome for each cell (ok, fail, timeout). A budget of 0: nothing after the root. Else remaining = budget - the
// predicted times of the cells sent (a cell never timed predicts 0); in page order
// (here the graph's order: every edge goes from an earlier cell to a later one), a descendant of the root is sent iff
// every cell it reads ran ok in this Run and its predicted time fits what remains. A fake interpreter plays the
// script; 1000 seeds of random graphs, times and outcomes; the cells sent compared, in order.
type Outcome = "ok" | "fail" | "timeout";
function model(parents: number[][], root: number, pred: number[], script: Outcome[], budget: number): number[] {
  const sent: number[] = [], ok = new Set<number>();
  // (no budget: only the root, nothing after it, `latex run --item N`)
  if (script[root] !== "ok" || budget <= 0) return sent;
  ok.add(root);
  const desc = new Set<number>([root]);
  for (let i = root + 1; i < parents.length; i++) if (parents[i].some((p) => desc.has(p))) desc.add(i);
  let remaining = budget;
  for (let i = root + 1; i < parents.length; i++) {
    if (!desc.has(i) || !parents[i].every((p) => ok.has(p)) || pred[i] > remaining) continue;
    remaining -= pred[i]; sent.push(i);
    if (script[i] === "ok") ok.add(i);
  }
  return sent;
}
function fakeInterpreter(script: Map<string, Outcome>, log: string[]): Interpreter {
  return {
    async send(msg): Promise<Sent> {
      if (msg.cell === "forget" || msg.cell === "warm-up") return { ms: 0, error: false, timedOut: false, dead: false };
      log.push(msg.cell);
      const o = script.get(msg.cell) ?? "ok";
      return { ms: 1, error: o !== "ok", timedOut: o === "timeout", dead: false };
    },
    dead: () => null, err: [], close: async () => {},
  };
}
test("reactive-session: a fresh session: every cell starts stale, so no parent is up to date before the Run (the guard of the editor's rule; persistent sessions: DB3-RS-4, L1b step 3)", async () => {
  const log: string[] = [];
  const interp = fakeInterpreter(new Map(), log);
  const r = await runCells(interp, [{ key: "x", code: "x = 1" }, { key: "y", code: "y = 2" }, { key: "z", code: "print(x + y)" }], { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 1000, only: ["y"], descendantsWithinMs: 5000, onMessage: () => {} });
  // (x was never run in this session: z reads it, so z isn't sent; x isn't either: nothing up to date was assumed)
  assert.deepEqual(log, ["y"]);
  assert.ok(r.reactive.stale.has("x") && r.reactive.stale.has("z"));
});

test("reactive-session: the editor's Run matches the reference model on 1000 random graphs and outcomes", async () => {
  let seed = 20261103;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const int = (n: number) => Math.floor(rnd() * n);
  for (let run = 0; run < 1000; run++) {
    const n = 2 + int(9), root = 0, budget = [0, 1, 3000, 5000, 10000][int(5)];
    // (the root reads nothing; cell i reads some earlier cells, the root often)
    const parents: number[][] = [[]];
    for (let i = 1; i < n; i++) { const ps = new Set<number>(); for (let j = 0; j < i; j++) if (rnd() < (j === 0 ? 0.6 : 0.25)) ps.add(j); parents.push([...ps]); }
    const pred = Array.from({ length: n }, () => [0, 1, 1000, 3000][int(4)]);
    const script: Outcome[] = Array.from({ length: n }, (_, i) => (i === 0 ? (rnd() < 0.9 ? "ok" : "fail") : (["ok", "ok", "ok", "fail", "timeout"] as Outcome[])[int(5)]));
    const cells = parents.map((ps, i) => ({ key: "k" + i, code: `v${i} = 0` + ps.map((p) => ` + v${p}`).join("") }));
    const log: string[] = [];
    const interp = fakeInterpreter(new Map(script.map((o, i) => ["k" + i, o])), log);
    await runCells(interp, cells, { mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 1000, only: ["k0"], descendantsWithinMs: budget, lastMs: new Map(pred.map((t, i) => ["k" + i, t])), onMessage: () => {} });
    const got = log.filter((k) => k !== "k0").map((k) => Number(k.slice(1))), want = model(parents, root, pred, script, budget);
    assert.deepEqual(got, want, JSON.stringify({ run, parents, pred, script, budget, log }));
  }
});

// The output names in a reactive notebook: _, __ and ___ are the values shown by the 1st, 2nd and 3rd nearest cells
// above that showed one, in page order, whatever ran in between (@sagebrush's ruling B).
test("output names: _, __, ___ follow the cells above, not the run order", async () => {
  const interp = await startInterpreter({ mode: "python" });
  try {
    const run = async (cells: string[]) => {
      const out = new Map<string, string>();
      await runCells(interp, cells.map((code, i) => ({ key: "u" + i, code })), {
        mode: "python", seedOf: () => "0".repeat(64), timeoutMs: 20_000,
        onMessage: (k, m) => { if (m.stream === "stdout") out.set(k, (out.get(k) ?? "") + m.text); },
      });
      return cells.map((_, i) => (out.get("u" + i) ?? "").trim());
    };
    // A, B, D: B reads D's z, so D runs before B and shows 3; B's _ is still A's 1 (run order would give 3 + 3)
    assert.deepEqual(await run(["1", "_ + z", "z = 3\nz"]), ["1", "4", "3"]);
    // a cell showing nothing is skipped; ___ with only two above that showed one: ''
    assert.deepEqual(await run(["10", "20", "x = 1", "(_, __, ___)"]), ["10", "20", "", "(20, 10, '')"]);
    // a value shown by a cell's own last line isn't seen inside it: the cells above are
    assert.deepEqual(await run(["7", "y = _ * 2\ny"]), ["7", "14"]);
  } finally {
    await interp.close();
  }
});

