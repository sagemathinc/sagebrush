import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/compile";
import * as Obj from "../src/runtime/object";
import { repr } from "../src/runtime/format";
import { INTR } from "../src/runtime/interrupt";
import { Builder, type Fn, type Ty, arr } from "../src/jit/ir";
import { Refusal, infer } from "../src/jit/infer";
import { NP_BOOL, NP_FLOAT, PYTHON, PY_INT } from "../src/jit/contract-python";
import { emitJs, invoke } from "../src/jit/emit-js";
import { typeOf } from "../src/jit/rt";

// The JIT's JS backend (src/jit/emit-js.ts) and runtime (src/jit/rt.ts): IR functions compiled and run on the
// interpreter's own values, their results against the interpreter's for the same Python (type and repr, so a float's
// bits), and their deopts: the call undone, the interpreter's answer the only one.

let booted: Promise<void> | null = null;
const boot = () => (booted ??= (async () => {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
})());
let nmod = 0;
/** Runs Python source as a module; its globals by name. */
async function py(src: string): Promise<(name: string) => any> {
  await boot();
  const m = C.execModule(src, `<jit-emit-${++nmod}>`, `jit_emit_${nmod}`);
  return (name: string) => Obj.getattr(m, name);
}
const show = (x: any) => `${Obj.typeName(x)} ${repr(x)}`;
const run = (fn: Fn, args: any[]) => {
  infer(fn, PYTHON);
  return invoke(emitJs(fn, PYTHON), args);
};

// def total(a): s = 0; for i in range(len(a)): s += a[i]; return s       (the prototype's accumulator: int | np.float64)
function total(a: Ty): Fn {
  const b = new Builder("total", "python", [{ name: "a", ty: a }]);
  const [av] = b.fn.params;
  const zero = b.const(0, PY_INT), one = b.const(1, PY_INT), dim = b.const(0, PY_INT);
  const n = b.emit("len", [av, dim]);
  const head = b.newBlock(["i", "s"], true), body = b.newBlock(), exit = b.newBlock(), ovf = b.newBlock();
  b.br(head, [zero, zero]);
  b.at(head);
  const [i, s] = head.params;
  b.cbr(b.emit("cmp", [i, n], { imm: "lt" }), body, exit);
  b.at(body);
  const x = b.emit("load", [av, i]);
  const s2 = b.emit("add", [s, x], { flavor: "py" });
  const i2 = b.emit("addc", [i, one], { overflow: ovf });
  b.br(head, [i2, s2]);
  b.at(exit);
  b.ret(s);
  b.at(ovf);
  b.deopt("index overflow");
  return b.fn;
}

const TOTAL_PY = `
import numpy as np
def total(a):
    s = 0
    for i in range(len(a)):
        s += a[i]
    return s
`;

test("a union-typed loop: results, types and reprs as the interpreter's (float64, int64, empty)", async () => {
  const g = await py(TOTAL_PY + `
A = np.array([1.5, 2.0, 3.25, -0.125])
I = np.array([3, -4, 10], dtype=np.int64)
E = np.array([], dtype=np.float64)
R = [total(A), total(I), total(E)]
`);
  const [A, I, E] = [g("A"), g("I"), g("E")], R = g("R");
  [A, I, E].forEach((a, k) => {
    const out = run(total(typeOf(a)!), [a]);
    assert.ok(out.ok, (out as any).why);
    assert.equal(show((out as any).value), show(R[k]));
  });
});

test("a deopt undoes the call: stores into the caller's array put back, the reason reported", async () => {
  // def fill(a, d): for i in range(len(a)): a[i] = 7.0;  return 1.0 / d      (d = 0: ZeroDivisionError in Python)
  const g = await py("import numpy as np\nA = np.array([1.0, 2.0, 3.0])\nB = np.array([1.0, 2.0, 3.0])\n");
  const A = g("A");
  const mk = () => {
    const b = new Builder("fill", "python", [{ name: "a", ty: arr(NP_FLOAT, 1) }, { name: "d", ty: PY_INT }]);
    const [av, d] = b.fn.params;
    const zero = b.const(0, PY_INT), one = b.const(1, PY_INT), seven = b.const(7, { k: "scalar", rep: "f64", box: "py" });
    const n = b.emit("len", [av, zero]);
    const head = b.newBlock(["i"], true), body = b.newBlock(), exit = b.newBlock(), ovf = b.newBlock();
    b.br(head, [zero]);
    b.at(head);
    b.cbr(b.emit("cmp", [head.params[0], n], { imm: "lt" }), body, exit);
    b.at(body);
    b.emit("store", [av, head.params[0], seven]);
    b.br(head, [b.emit("addc", [head.params[0], one], { overflow: ovf })]);
    b.at(exit);
    const fone = b.const(1, { k: "scalar", rep: "f64", box: "py" });
    b.ret(b.emit("div", [fone, d], { flavor: "py", deopt: "ZeroDivisionError" }));
    b.at(ovf);
    b.deopt("index overflow");
    return b.fn;
  };
  const bad = run(mk(), [A, 0]);
  assert.equal(bad.ok, false);
  assert.match((bad as any).why, /division by zero/);
  assert.equal(repr(A), repr(g("B")));
  const good = run(mk(), [A, 4]);
  assert.ok(good.ok);
  assert.equal(show((good as any).value), "float 0.25");
  assert.equal(repr(A), "array([7., 7., 7.])");
});

test("a checked op's overflow edge is taken past 2**53, with no silent wrap", async () => {
  // r = x * x, overflow -> deopt
  const b = new Builder("sq", "python", [{ name: "x", ty: PY_INT }]);
  const x = b.fn.params[0], ovf = b.newBlock();
  const r = b.emit("mulc", [x, x], { overflow: ovf });
  b.ret(r);
  b.at(ovf);
  b.deopt("int past 2**53");
  const fn = b.fn;
  infer(fn, PYTHON);
  const comp = emitJs(fn, PYTHON);
  assert.deepEqual(invoke(comp, [94906265]), { ok: true, value: 94906265 ** 2 });
  assert.deepEqual(invoke(comp, [94906267]), { ok: false, why: "int past 2**53" });
  // (an int is never -0 at the boundary: 0 * -3)
  const z = new Builder("z", "python", [{ name: "x", ty: PY_INT }, { name: "y", ty: PY_INT }]);
  const o2 = z.newBlock();
  z.ret(z.emit("mulc", z.fn.params, { overflow: o2 }));
  z.at(o2);
  z.deopt("overflow");
  infer(z.fn, PYTHON);
  const out = invoke(emitJs(z.fn, PYTHON), [0, -3]);
  assert.ok(out.ok && Object.is((out as any).value, 0));
});

test("scalar operations against the interpreter: Python's ints, floats and bools, NumPy's scalars; what raises or warns deopts", async () => {
  const g = await py(`
import numpy as np, operator as o
OPS = {"add": o.add, "sub": o.sub, "mul": o.mul, "div": o.truediv, "fdiv": o.floordiv, "mod": o.mod, "pow": o.pow,
       "band": o.and_, "bor": o.or_, "bxor": o.xor, "shl": o.lshift, "shr": o.rshift}
CASES = [
  ("add", 7, -9), ("sub", -0.0, 0.0), ("mul", 3, True), ("mul", 0, -5), ("mul", -0.0, 3), ("div", 7, 2), ("div", 1, 3),
  ("fdiv", -7, 2), ("fdiv", 7, -2), ("mod", -7, 3), ("mod", 7, -3), ("fdiv", -7.5, 2.0), ("mod", -7.5, 2.0),
  ("mod", 7.5, -2.0), ("fdiv", 1e300, 1e-300), ("mod", 0.0, -3.0),
  ("pow", 2.0, 0.5), ("pow", 1.1, 300.0), ("pow", -2.0, 3.0),
  ("band", 12, 10), ("bor", True, False), ("bxor", True, True), ("band", 3, True), ("shl", 3, 4), ("shr", -5, 1), ("shr", -5, 70),
  ("add", np.float64(1.5), 2), ("mul", np.int64(7), 3), ("sub", np.int64(2), 0.5), ("div", np.int64(7), np.int64(2)),
  ("fdiv", np.float64(-7.5), 2.0), ("mod", np.int64(-7), 3), ("pow", np.float64(2.0), np.float64(10.0)),
  ("div", 1, 0), ("fdiv", 1, 0), ("mod", 1.0, 0.0), ("div", np.float64(1.0), 0.0), ("pow", 0.0, -1.0), ("pow", -1.0, 0.5),
  ("mul", 2**40, 2**40), ("mul", np.float64(1e300), 1e300), ("shl", 1, 60), ("band", 2**40, 1),
]
EXPECT = []
for op, a, b in CASES:
    try:
        EXPECT.append(OPS[op](a, b))
    except Exception as e:
        EXPECT.append(e)
`);
  const cases: any[] = g("CASES"), expect: any[] = g("EXPECT");
  let compiled = 0, deopted = 0;
  cases.forEach(([op, a, bv]: [string, any, any], k: number) => {
    const ta = typeOf(a)!, tb = typeOf(bv)!;
    const b = new Builder("f", "python", [{ name: "a", ty: ta }, { name: "b", ty: tb }]);
    // (pow with a constant exponent where both are ints, as the contract asks; every op guarded)
    b.ret(b.emit(op as any, b.fn.params, { flavor: "py", deopt: "raises or warns" }));
    const what = `${op}(${repr(a)}, ${repr(bv)})`;
    const out = run(b.fn, [a, bv]);
    const want = expect[k];
    if (out.ok) {
      compiled++;
      assert.ok(!Obj.isinstance(want, Obj.T.BaseException), `${what}: compiled gave ${show(out.value)}, the interpreter raised ${show(want)}`);
      assert.equal(show(out.value), show(want), what);
    } else deopted++;
  });
  // (most compile; the raising, warning and out-of-range ones deopt)
  assert.ok(compiled >= 30 && deopted >= 8, `${compiled} compiled, ${deopted} deopted`);
});

test("a float NaN with a payload, or an int past 2**53, is not unboxed: the call deopts", async () => {
  const b = new Builder("id", "python", [{ name: "x", ty: { k: "scalar", rep: "f64", box: "py" } }]);
  b.ret(b.fn.params[0]);
  infer(b.fn, PYTHON);
  const comp = emitJs(b.fn, PYTHON);
  const nan = new Obj.FloatBox(NaN, 0x7ff8000000000001n);
  assert.deepEqual(invoke(comp, [nan]), { ok: false, why: "a float NaN with a payload" });
  const c = new Builder("id", "python", [{ name: "x", ty: PY_INT }]);
  c.ret(c.fn.params[0]);
  infer(c.fn, PYTHON);
  assert.equal(invoke(emitJs(c.fn, PYTHON), [2n ** 60n]).ok, false);
});

test("the poll: a pending interrupt raises KeyboardInterrupt from a loop, passed on, not rolled back into a deopt", async () => {
  const g = await py("import numpy as np\nA = np.arange(10.0)\n");
  const fn = total(arr(NP_FLOAT, 1));
  infer(fn, PYTHON);
  const comp = emitJs(fn, PYTHON);
  INTR[0] |= 1;
  try {
    assert.throws(() => invoke(comp, [g("A")]), (e: any) => Obj.isinstance(e, Obj.T.KeyboardInterrupt));
  } finally {
    INTR[0] = 0;
  }
});

test("np.sum and np.mean of a float64 array as the interpreter's: an empty array and all -0.0 give 0.0, not -0.0 (engine review of #6651)", async () => {
  const g = await py(`
import numpy as np
XS = [np.array([], dtype=float), np.array([-0.0]), np.array([-0.0] * 9), np.array([1.5, -2.25, 3.0])]
SUMS = [np.sum(x) for x in XS]
MEANS = [np.mean(x) if len(x) else None for x in XS]
`);
  const xs: any[] = g("XS"), sums: any[] = g("SUMS"), means: any[] = g("MEANS");
  const red = (how: string, x: any) => {
    const b = new Builder("r", "python", [{ name: "a", ty: arr(NP_FLOAT, 1) }]);
    b.ret(b.emit("reduce", [b.fn.params[0]], { imm: how }));
    return run(b.fn, [x]);
  };
  xs.forEach((x, k) => {
    const s = red("sum", x);
    assert.ok(s.ok, (s as any).why);
    assert.equal(show((s as any).value), show(sums[k]), `sum of ${repr(x)}`);
    if (means[k] !== null) {
      const m = red("mean", x);
      assert.ok(m.ok, (m as any).why);
      assert.equal(show((m as any).value), show(means[k]), `mean of ${repr(x)}`);
    }
  });
});

test("len's dimension is a constant within the array's rank, or the function is refused (engine review of #6651)", () => {
  const mk = (dim: (b: Builder) => any) => {
    const b = new Builder("n", "python", [{ name: "a", ty: arr(NP_FLOAT, 1) }, { name: "d", ty: PY_INT }]);
    b.ret(b.emit("len", [b.fn.params[0], dim(b)]));
    return b.fn;
  };
  assert.throws(() => infer(mk((b) => b.const(3, PY_INT)), PYTHON), /len/);
  assert.throws(() => infer(mk((b) => b.const(-1, PY_INT)), PYTHON), /len/);
  assert.throws(() => infer(mk((b) => b.fn.params[1]), PYTHON), /len/);
  const ok = mk((b) => b.const(0, PY_INT));
  infer(ok, PYTHON);
  assert.ok(emitJs(ok, PYTHON).src.includes(".shape[0]"));
});

// ---- Codex review of #6651 (rounds 1 and 2)

const NP_I64 = { k: "scalar", rep: "i64", box: "np" } as const;
const PY_F = { k: "scalar", rep: "f64", box: "py" } as const;
const PY_B = { k: "scalar", rep: "bool", box: "py" } as const;

test("an int64 element or a dimension past 2**53 deopts at the load (wide negation, abs and shifts were wrong)", async () => {
  const g = await py("import numpy as np\nW = np.array([-2**63, 2**62], dtype=np.int64)\nE = np.empty((2**60, 0), dtype=bool)\n");
  for (const op of ["neg", "abs"] as const) {
    const b = new Builder("f", "python", [{ name: "a", ty: arr(NP_I64, 1) }]);
    b.ret(b.emit(op, [b.emit("load", [b.fn.params[0], b.const(0, PY_INT)])]));
    assert.equal(run(b.fn, [g("W")]).ok, false, op);
  }
  {
    const b = new Builder("f", "python", [{ name: "a", ty: arr(NP_I64, 1) }]);
    const x = b.emit("cast", [b.emit("load", [b.fn.params[0], b.const(1, PY_INT)])], { ty: PY_INT });
    b.ret(b.emit("shr", [x, b.const(54, PY_INT)], { flavor: "py" }));
    assert.equal(run(b.fn, [g("W")]).ok, false, "int(a[1]) >> 54");
  }
  {
    const b = new Builder("f", "python", [{ name: "a", ty: arr(NP_BOOL, 2) }]);
    b.ret(b.emit("shr", [b.emit("len", [b.fn.params[0], b.const(0, PY_INT)]), b.const(54, PY_INT)], { flavor: "py" }));
    assert.equal(run(b.fn, [g("E")]).ok, false, "len(a) >> 54");
  }
});

test("a tuple holding a union (a join of (1,) and (2.5,)) is refused: its elements' tags would be lost", () => {
  const b = new Builder("f", "python", [{ name: "flag", ty: PY_B }]);
  const t1 = b.newBlock(), t2 = b.newBlock(), j = b.newBlock(["t"]);
  b.cbr(b.fn.params[0], t1, t2);
  b.at(t1); b.br(j, [b.emit("tuple", [b.const(1, PY_INT)])]);
  b.at(t2); b.br(j, [b.emit("tuple", [b.const(2.5, PY_F)])]);
  b.at(j);
  b.ret(b.emit("add", [b.emit("item", [j.params[0]], { imm: 0 }), b.const(1, PY_INT)], { flavor: "py" }));
  infer(b.fn, PYTHON);
  assert.throws(() => emitJs(b.fn, PYTHON), Refusal);
});

test("~ of a bool (a DeprecationWarning) and NumPy intrinsics of bools (float16) are refused", () => {
  const inv = new Builder("f", "python", [{ name: "x", ty: PY_B }]);
  inv.ret(inv.emit("inv", [inv.fn.params[0]]));
  infer(inv.fn, PYTHON);
  assert.throws(() => emitJs(inv.fn, PYTHON), Refusal);
  for (const [fn, t] of [["sqrt", PY_B], ["fabs", NP_BOOL]] as const) {
    const b = new Builder("f", "python", [{ name: "x", ty: t }]);
    b.ret(b.emit("math", [b.fn.params[0]], { flavor: "np", imm: fn, deopt: "warns" }));
    assert.throws(() => { infer(b.fn, PYTHON); emitJs(b.fn, PYTHON); }, Refusal, fn);
  }
});

test("a NumPy-flavoured comparison of Python ints is np.bool_, as np.less(1, 2)", async () => {
  const g = await py("import numpy as np\nR = np.less(1, 2)\n");
  const b = new Builder("f", "python", [{ name: "a", ty: PY_INT }, { name: "b", ty: PY_INT }]);
  b.ret(b.emit("cmp", b.fn.params, { imm: "lt", flavor: "np" }));
  const out = run(b.fn, [1, 2]);
  assert.ok(out.ok);
  assert.equal(show((out as any).value), show(g("R")));
});

test("a pending Stop raises KeyboardInterrupt from an int64 or bool sum", async () => {
  const g = await py("import numpy as np\nI = np.arange(1024, dtype=np.int64)\nB = np.ones(1024, dtype=bool)\n");
  for (const [name, el] of [["I", NP_I64], ["B", NP_BOOL]] as const) {
    const b = new Builder("s", "python", [{ name: "a", ty: arr(el as any, 1) }]);
    b.ret(b.emit("reduce", [b.fn.params[0]], { imm: "sum" }));
    infer(b.fn, PYTHON);
    const comp = emitJs(b.fn, PYTHON);
    INTR[0] |= 1;
    try {
      assert.throws(() => invoke(comp, [g(name)]), (e: any) => Obj.isinstance(e, Obj.T.KeyboardInterrupt), name);
    } finally {
      INTR[0] = 0;
    }
  }
});

test("rollback snapshots are admitted against the work limit: past it the call deopts", async () => {
  const g = await py("import numpy as np\nA = np.zeros(64)\nB = np.zeros(64)\n");
  // (65 536 stores alternating between two 512-byte arrays: the log's bound, then a snapshot of each)
  const b = new Builder("st", "python", [{ name: "a", ty: arr(NP_FLOAT, 1) }, { name: "c", ty: arr(NP_FLOAT, 1) }]);
  const [a, c] = b.fn.params;
  const zero = b.const(0, PY_INT), one = b.const(1, PY_INT), lim = b.const(70000, PY_INT), v = b.const(1.5, PY_F);
  const head = b.newBlock(["i"], true), body = b.newBlock(), exit = b.newBlock(), ovf = b.newBlock();
  b.br(head, [zero]);
  b.at(head);
  b.cbr(b.emit("cmp", [head.params[0], lim], { imm: "lt" }), body, exit);
  b.at(body);
  b.emit("store", [a, zero, v]);
  b.emit("store", [c, zero, v]);
  b.br(head, [b.emit("addc", [head.params[0], one], { overflow: ovf })]);
  b.at(exit); b.ret(null);
  b.at(ovf); b.deopt("overflow");
  infer(b.fn, PYTHON);
  const comp = emitJs(b.fn, PYTHON);
  const { ARRAY_LIMITS } = await import("../src/runtime/numpy");
  const was = ARRAY_LIMITS.bytes;
  ARRAY_LIMITS.bytes = 768;
  try {
    assert.equal(invoke(comp, [g("A"), g("B")]).ok, false);
  } finally {
    ARRAY_LIMITS.bytes = was;
  }
  assert.ok(!repr(g("A")).includes("1.5") && !repr(g("B")).includes("1.5"), "rolled back");
  assert.ok(invoke(comp, [g("A"), g("B")]).ok, "within the limit it compiles and runs");
});

test("a tuple-of-union function parameter or return type is refused too (Codex review of #6651, final round)", () => {
  const TU = { k: "tuple", els: [{ k: "union", members: [PY_INT, PY_F] }] } as const;
  const b = new Builder("f", "python", [{ name: "t", ty: TU as any }]);
  const x = b.emit("item", [b.fn.params[0]], { imm: 0 });
  b.ret(b.emit("add", [x, b.const(1, PY_INT)], { flavor: "py" }));
  infer(b.fn, PYTHON);
  assert.throws(() => emitJs(b.fn, PYTHON), Refusal);
  // (separate branches returning (1,) and (2.5,): a return type tuple(int | float))
  const r = new Builder("g", "python", [{ name: "flag", ty: PY_B }]);
  const t1 = r.newBlock(), t2 = r.newBlock();
  r.cbr(r.fn.params[0], t1, t2);
  r.at(t1); r.ret(r.emit("tuple", [r.const(1, PY_INT)]));
  r.at(t2); r.ret(r.emit("tuple", [r.const(2.5, PY_F)]));
  infer(r.fn, PYTHON);
  assert.throws(() => emitJs(r.fn, PYTHON), Refusal);
});
