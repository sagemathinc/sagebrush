import test from "node:test";
import assert from "node:assert/strict";
import { Builder, arr, print, scalar, tuple, tyKey, union, verify } from "../src/jit/ir";
import { MAX_ROUNDS, Refusal, infer, widen } from "../src/jit/infer";
import { MAX_TUPLE_DEPTH } from "../src/jit/types";
import { NP_BOOL, NP_FLOAT, NP_INT, PYTHON, PY_BOOL, PY_FLOAT, PY_INT } from "../src/jit/contract-python";

// The JIT's IR, its verifier and the shared inference with the Python contract (design/jit.md §2-§3.1).

const A1F = arr(NP_FLOAT, 1);

// def total(a): s = 0; for i in range(len(a)): s += a[i]; return s     (a: float64 1-d)
function sumLoop() {
  const b = new Builder("total", "python", [{ name: "a", ty: A1F }]);
  const [a] = b.fn.params;
  const zero = b.const(0, PY_INT), one = b.const(1, PY_INT), dim = b.const(0, PY_INT);
  const n = b.emit("len", [a, dim]);
  const head = b.newBlock(["i", "s"], true), body = b.newBlock(), exit = b.newBlock(), ovf = b.newBlock();
  b.br(head, [zero, zero]);
  b.at(head);
  const [i, s] = head.params;
  const lt = b.emit("cmp", [i, n], { imm: "lt" });
  b.cbr(lt, body, exit);
  b.at(body);
  const x = b.emit("load", [a, i]);
  const s2 = b.emit("add", [s, x], { flavor: "py" });
  const i2 = b.emit("addc", [i, one], { overflow: ovf });
  b.br(head, [i2, s2]);
  b.at(exit);
  b.ret(s);
  // (an overflow block has one way in, its checked op)
  b.at(ovf);
  b.deopt("index overflow");
  return b.fn;
}

test("a counted loop verifies, and inference types it as NumPy's promotion does (the accumulator: int | np.float64)", () => {
  const fn = sumLoop();
  assert.deepEqual(verify(fn), []);
  infer(fn, PYTHON);
  const head = fn.blocks[1];
  assert.equal(tyKey(head.params[0].ty!), tyKey(PY_INT));
  // (s starts as the int 0 and becomes s + a[i], an np.float64: a tagged union, as in the prototype)
  assert.equal(tyKey(head.params[1].ty!), "U<f64:np|int:py>");
  assert.equal(tyKey(fn.ret!), "U<f64:np|int:py>");
  assert.match(print(fn), /fn total\(%0 a: arr<f64:np,1,C>\) -> U<f64:np\|int:py> \[python\]/);
  assert.match(print(fn), /b1\(%\d+ i: int:py, %\d+ s: U<f64:np\|int:py>\): poll/);
});

test("the verifier finds use before definition, a branch's wrong arity, a missing terminator, an overflow edge on an unchecked op", () => {
  {
    const b = new Builder("f", "python", []);
    const later = b.newBlock();
    const k = b.const(1, PY_INT);
    b.br(later);
    b.at(later);
    b.ret(k);
    assert.deepEqual(verify(b.fn), []);
  }
  {
    // (a value used in a block its definition does not dominate)
    const b = new Builder("f", "python", [{ name: "c", ty: PY_BOOL }]);
    const t = b.newBlock(), e = b.newBlock(), join = b.newBlock();
    b.cbr(b.fn.params[0], t, e);
    b.at(t);
    const k = b.const(1, PY_INT);
    b.br(join);
    b.at(e);
    b.br(join);
    b.at(join);
    b.ret(k);
    assert.ok(verify(b.fn).some((m) => /not available here/.test(m)), verify(b.fn).join("; "));
  }
  {
    const b = new Builder("f", "python", []);
    const target = b.newBlock(["x"]);
    b.br(target, []);
    b.at(target);
    b.ret(null);
    assert.ok(verify(b.fn).some((m) => /0 arguments for 1 parameters/.test(m)));
  }
  {
    const b = new Builder("f", "python", []);
    b.const(1, PY_INT);
    assert.ok(verify(b.fn).some((m) => /not terminated/.test(m)));
  }
  {
    const b = new Builder("f", "python", [{ name: "x", ty: PY_INT }]);
    const ov = b.newBlock();
    b.emit("add", [b.fn.params[0], b.fn.params[0]], { overflow: ov });
    b.ret(null);
    b.at(ov);
    b.deopt("overflow");
    assert.ok(verify(b.fn).some((m) => /add takes no overflow edge/.test(m)));
  }
});

test("the Python contract's promotion: Python scalars weak, NumPy's strong, / always float, np with bool refused", () => {
  const typeOf = (op: string, a: typeof PY_INT, c: typeof PY_INT) => {
    const b = new Builder("f", "python", [{ name: "a", ty: a }, { name: "c", ty: c }]);
    const r = b.emit(op as any, b.fn.params, { flavor: "py", deopt: "raises" });
    b.ret(r);
    infer(b.fn, PYTHON);
    return tyKey(r.ty!);
  };
  assert.equal(typeOf("add", PY_INT, PY_INT), "int:py");
  assert.equal(typeOf("add", PY_INT, PY_FLOAT), "f64:py");
  assert.equal(typeOf("mul", NP_INT, PY_FLOAT), "f64:np");
  assert.equal(typeOf("add", NP_INT, PY_INT), "i64:np");
  assert.equal(typeOf("div", PY_INT, PY_INT), "f64:py");
  assert.equal(typeOf("add", PY_BOOL, PY_BOOL), "int:py");
  assert.throws(() => typeOf("add", NP_INT, PY_BOOL), Refusal);
  assert.throws(() => typeOf("band", PY_FLOAT, PY_INT), Refusal);
});

test("joins: numbers with numbers, bools with bools; a number with a bool is refused", () => {
  const joined = (x: typeof PY_INT, y: typeof PY_INT) => {
    const b = new Builder("f", "python", [{ name: "c", ty: PY_BOOL }, { name: "x", ty: x }, { name: "y", ty: y }]);
    const [c, px, py] = b.fn.params;
    const t = b.newBlock(), e = b.newBlock(), join = b.newBlock(["v"]);
    b.cbr(c, t, e);
    b.at(t); b.br(join, [px]);
    b.at(e); b.br(join, [py]);
    b.at(join); b.ret(join.params[0]);
    infer(b.fn, PYTHON);
    return tyKey(b.fn.ret!);
  };
  assert.equal(joined(PY_INT, PY_FLOAT), "U<f64:py|int:py>");
  assert.equal(joined(PY_INT, PY_INT), "int:py");
  assert.throws(() => joined(PY_INT, PY_BOOL), Refusal);
});

test("widening: a tuple grown in a loop becomes opaque, so inference settles (design/jit.md §3.1)", () => {
  // t = (); for ...: t = (t, x)      a tuple that grows one level per iteration
  const b = new Builder("grow", "python", [{ name: "c", ty: PY_BOOL }, { name: "x", ty: PY_INT }]);
  const [c, x] = b.fn.params;
  const empty = b.emit("tuple", []);
  const head = b.newBlock(["t"]), body = b.newBlock(), exit = b.newBlock();
  b.br(head, [empty]);
  b.at(head);
  b.cbr(c, body, exit);
  b.at(body);
  const t2 = b.emit("tuple", [head.params[0], x]);
  b.br(head, [t2]);
  b.at(exit);
  b.ret(head.params[0]);
  // (the tuple types differ each round: tuples of different widths meet as opaque, so inference settles, not
  //  refuses: Codex review of #6544)
  infer(b.fn, PYTHON);
  assert.equal(tyKey(b.fn.ret!), "opaque");
  let t: any = PY_INT;
  for (let k = 0; k <= MAX_TUPLE_DEPTH + 1; k++) t = tuple([t]);
  // (nesting past the depth bound is cut to opaque: the widened type has bounded depth)
  const depth = (u: any): number => (u.k === "tuple" ? 1 + Math.max(0, ...u.els.map(depth)) : 0);
  assert.equal(depth(widen(t)), MAX_TUPLE_DEPTH);
  assert.match(tyKey(widen(t)), /opaque/);
  assert.equal(widen(tuple(Array(17).fill(PY_INT))).k, "opaque");
  assert.equal(widen(tuple([PY_INT, PY_FLOAT])).k, "tuple");
});

test("a block reached only through a refused path leaves values untyped: refused, never guessed", () => {
  const b = new Builder("f", "python", [{ name: "a", ty: arr(NP_FLOAT, 2) }]);
  const i = b.const(0, PY_INT);
  // (one index into a 2-d array: the contract refuses)
  const x = b.emit("load", [b.fn.params[0], i]);
  b.ret(x);
  assert.throws(() => infer(b.fn, PYTHON), /one index into a 2-D array/);
});

test("an overflow edge is a CFG edge: its block is verified and typed, values after the checked op are not available there, its return is joined (engine review of #6544)", () => {
  const b = new Builder("f", "python", [{ name: "x", ty: PY_INT }]);
  const x = b.fn.params[0];
  const ov = b.newBlock();
  const r = b.emit("addc", [x, x], { overflow: ov });
  const later = b.emit("mul", [r, x], { flavor: "py" });
  b.ret(later);
  b.at(ov);
  const y = b.emit("add", [later, x], { flavor: "py" });
  b.ret(y);
  assert.ok(verify(b.fn).some((m) => /not available here/.test(m)), verify(b.fn).join("; "));
  // (well formed: the overflow block uses only what is defined before the checked op, and returns a float)
  const c = new Builder("g", "python", [{ name: "x", ty: PY_INT }, { name: "f", ty: PY_FLOAT }]);
  const [cx, cf] = c.fn.params;
  const ov2 = c.newBlock();
  const k = c.const(2, PY_INT);
  const r2 = c.emit("mulc", [cx, k], { overflow: ov2 });
  c.ret(r2);
  c.at(ov2);
  c.ret(c.emit("add", [cx, cf], { flavor: "py" }));
  assert.deepEqual(verify(c.fn), []);
  infer(c.fn, PYTHON);
  assert.equal(tyKey(c.fn.ret!), "U<f64:py|int:py>");
});

test("pow keeps the prototype's refusals: int ** int only with a constant non-negative exponent; np.int64 ** refused (engine review of #6544)", () => {
  const powOf = (a: any, e: any, constExp?: number) => {
    const b = new Builder("f", "python", constExp === undefined ? [{ name: "a", ty: a }, { name: "e", ty: e }] : [{ name: "a", ty: a }]);
    const ex = constExp === undefined ? b.fn.params[1] : b.const(constExp, PY_INT);
    const r = b.emit("pow", [b.fn.params[0], ex], { flavor: "py", deopt: "complex or raises" });
    b.ret(r);
    infer(b.fn, PYTHON);
    return tyKey(r.ty!);
  };
  assert.equal(powOf(PY_INT, null, 3), "int:py");
  assert.throws(() => powOf(PY_INT, null, -1), Refusal);
  assert.throws(() => powOf(PY_INT, PY_INT), Refusal);
  assert.throws(() => powOf(NP_INT, null, 2), Refusal);
  assert.equal(powOf(PY_FLOAT, PY_INT), "f64:py");
});

test("math on an array is refused (no array ufuncs yet); sum and prod of a bool array are np.int64 (engine review of #6544)", () => {
  {
    const b = new Builder("f", "python", [{ name: "a", ty: A1F }]);
    b.ret(b.emit("math", [b.fn.params[0]], { flavor: "np", imm: "sqrt" }));
    assert.throws(() => infer(b.fn, PYTHON), Refusal);
  }
  const red = (el: any, how: string) => {
    const b = new Builder("f", "python", [{ name: "a", ty: arr(el, 1) }]);
    const r = b.emit("reduce", [b.fn.params[0]], { imm: how });
    b.ret(r);
    infer(b.fn, PYTHON);
    return tyKey(r.ty!);
  };
  assert.equal(red(NP_BOOL, "sum"), "i64:np");
  assert.equal(red(NP_BOOL, "prod"), "i64:np");
  assert.equal(red(NP_INT, "sum"), "i64:np");
  assert.equal(red(NP_FLOAT, "mean"), "f64:np");
  assert.equal(red(NP_BOOL, "max"), "bool:np");
});

test("an overflow path that rejoins: a value defined after the checked op is not available after the join (engine review of #6544, round 2)", () => {
  const b = new Builder("f", "python", [{ name: "x", ty: PY_INT }]);
  const x = b.fn.params[0];
  const ov = b.newBlock(), join = b.newBlock();
  const r = b.emit("addc", [x, x], { overflow: ov });
  const later = b.emit("mul", [r, x], { flavor: "py" });
  b.br(join);
  b.at(ov);
  b.br(join);
  b.at(join);
  b.ret(later);
  assert.ok(verify(b.fn).some((m) => /not available here/.test(m)), verify(b.fn).join("; "));
  // (a value defined before the checked op is available after the join)
  const c = new Builder("g", "python", [{ name: "x", ty: PY_INT }]);
  const cx = c.fn.params[0];
  const ov2 = c.newBlock(), join2 = c.newBlock();
  const before = c.emit("mul", [cx, cx], { flavor: "py" });
  c.emit("addc", [cx, cx], { overflow: ov2 });
  c.br(join2);
  c.at(ov2);
  c.br(join2);
  c.at(join2);
  c.ret(before);
  assert.deepEqual(verify(c.fn), []);
});

test("a checked op's own result is not available in its overflow block, nor after it there", () => {
  const b = new Builder("f", "python", [{ name: "x", ty: PY_INT }]);
  const x = b.fn.params[0];
  const ov = b.newBlock();
  const r = b.emit("addc", [x, x], { overflow: ov });
  b.ret(r);
  b.at(ov); b.ret(r);
  assert.ok(verify(b.fn).some((m) => /not available here/.test(m)), verify(b.fn).join("; "));
});

// ---- Codex review of #6544, round 1

test("verify: a branch into another function's block, an unreachable unterminated block, a value that is not its definition", () => {
  const other = new Builder("g", "python", []);
  const foreign = other.newBlock();
  const b = new Builder("f", "python", []);
  b.br(foreign);
  assert.ok(verify(b.fn).some((m) => /not a block of this function/.test(m)), verify(b.fn).join("; "));
  const c = new Builder("f", "python", []);
  const k = c.const(1, PY_INT);
  c.ret(k);
  c.newBlock();
  assert.ok(verify(c.fn).some((m) => /not terminated/.test(m)), verify(c.fn).join("; "));
  const d = new Builder("f", "python", []);
  const k2 = d.const(1, PY_INT);
  d.ret({ id: k2.id, ty: null });
  assert.ok(verify(d.fn).some((m) => /not the value defined/.test(m)), verify(d.fn).join("; "));
});

test("verify: load and store without operands; inference: a tuple item at 0.5, an unknown intrinsic, a bool index are refused", () => {
  for (const op of ["load", "store"] as const) {
    const b = new Builder("f", "python", []);
    b.ret(b.emit(op, []));
    assert.ok(verify(b.fn).some((m) => /at least/.test(m)), verify(b.fn).join("; "));
  }
  const one = (build: (b: Builder) => any) => {
    const b = new Builder("f", "python", [{ name: "a", ty: A1F }, { name: "x", ty: PY_FLOAT }]);
    b.ret(build(b));
    return () => infer(b.fn, PYTHON);
  };
  assert.throws(one((b) => b.emit("item", [b.emit("tuple", [b.fn.params[1]])], { imm: 0.5 })), Refusal);
  assert.throws(one((b) => b.emit("math", [b.fn.params[1]], { flavor: "py", imm: "gamma", deopt: "raises" })), Refusal);
  assert.throws(one((b) => b.emit("load", [b.fn.params[0], b.const(true, PY_BOOL)])), Refusal);
});

test("a nine-member union widens to opaque and stays there", () => {
  const tys = [PY_INT, PY_FLOAT, NP_INT, NP_FLOAT, scalar("i32", "np"), scalar("u8", "np"), scalar("i16", "np"), scalar("f32", "np"), scalar("u16", "np")];
  const b = new Builder("f", "python", [{ name: "c", ty: PY_BOOL }, ...tys.map((ty, i) => ({ name: `x${i}`, ty }))]);
  const [c, ...xs] = b.fn.params;
  const join = b.newBlock(["v"]);
  let cur = b.block;
  xs.forEach((x, i) => {
    const next = i < xs.length - 1 ? b.newBlock() : null;
    b.at(cur);
    if (next) b.cbr(c, join, next, [x], []); else b.br(join, [x]);
    if (next) cur = next;
  });
  b.at(join); b.ret(join.params[0]);
  assert.deepEqual(verify(b.fn), []);
  infer(b.fn, PYTHON);
  assert.equal(tyKey(b.fn.ret!), "opaque");
});

test("Python contract: guards for what can raise or warn; NumPy's floor of an int; scalars not modelled refused; np.add of Python ints", () => {
  const ty = (op: string, args: any[], extra: any = {}) => {
    const b = new Builder("f", "python", args.map((t, i) => ({ name: `a${i}`, ty: t })));
    const r = b.emit(op as any, b.fn.params, extra);
    b.ret(r);
    infer(b.fn, PYTHON);
    return tyKey(r.ty!);
  };
  // ((-1.0) ** 0.5 is complex, 0.0 ** -1 raises: a float ** needs its guard)
  assert.throws(() => ty("pow", [PY_FLOAT, PY_FLOAT], { flavor: "py" }), /deopt guard/);
  assert.equal(ty("pow", [PY_FLOAT, PY_FLOAT], { flavor: "py", deopt: "complex" }), "f64:py");
  assert.throws(() => ty("div", [PY_INT, PY_INT], { flavor: "py" }), /deopt guard/);
  assert.throws(() => ty("math", [PY_FLOAT], { flavor: "py", imm: "sqrt" }), /deopt guard/);
  assert.equal(ty("math", [PY_FLOAT], { flavor: "py", imm: "isnan" }), "bool:py");
  // (np.floor(3), np.ceil(np.int64(3)), np.trunc(np.int64(3)) are np.int64 in NumPy 2.5)
  assert.equal(ty("math", [PY_INT], { flavor: "np", imm: "floor" }), "i64:np");
  assert.equal(ty("math", [NP_INT], { flavor: "np", imm: "ceil" }), "i64:np");
  assert.equal(ty("math", [NP_INT], { flavor: "np", imm: "trunc" }), "i64:np");
  assert.equal(ty("math", [NP_FLOAT], { flavor: "np", imm: "floor" }), "f64:np");
  assert.equal(ty("math", [PY_FLOAT], { flavor: "py", imm: "floor", deopt: "inf or nan" }), "int:py");
  assert.equal(ty("add", [scalar("f32", "np"), PY_FLOAT], { flavor: "py" }), "f32:np");
  assert.equal(ty("add", [scalar("f32", "np"), scalar("i32", "np")], { flavor: "py" }), "f64:np");
  assert.equal(ty("mul", [scalar("i32", "np"), PY_INT], { flavor: "py" }), "i32:np");
  // (np.int64(3) + np.uint64(1) is np.float64: not modelled, refused)
  assert.throws(() => ty("add", [NP_INT, scalar("u64", "np")], { flavor: "py" }), Refusal);
  // (np.add(1, 2) is np.int64)
  assert.equal(ty("add", [PY_INT, PY_INT], { flavor: "np" }), "i64:np");
  assert.equal(ty("add", [PY_INT, PY_FLOAT], { flavor: "np" }), "f64:np");
  // (neg and abs keep each member's class)
  const u = union([PY_INT, NP_FLOAT]);
  assert.equal(ty("neg", [u]), "U<f64:np|int:py>");
  assert.equal(ty("abs", [u]), "U<f64:np|int:py>");
  // (Python's bools are ints: True & False is a bool, 3 & True an int)
  assert.equal(ty("band", [PY_BOOL, PY_BOOL], { flavor: "py" }), "bool:py");
  assert.equal(ty("band", [PY_INT, PY_BOOL], { flavor: "py" }), "int:py");
  assert.equal(ty("shl", [PY_BOOL, PY_BOOL], { flavor: "py" }), "int:py");
  // (shape and bshape: tuples of ints)
  assert.equal(ty("shape", [arr(NP_FLOAT, 2)]), "(int:py,int:py)");
  assert.equal(ty("bshape", [arr(NP_FLOAT, 2), NP_FLOAT]), "(int:py,int:py)");
});

test("types: a box is an identifier, so distinct scalar types have distinct keys", () => {
  assert.throws(() => scalar("i32", "r?"));
  assert.notEqual(tyKey(scalar("i32", "r")), tyKey(scalar("i32", "r", true)));
});

test("the dump tells NaN, the infinities and -0 apart", () => {
  const b = new Builder("f", "python", []);
  const vals = [NaN, Infinity, -Infinity, -0, 0].map((v) => b.const(v, PY_FLOAT));
  b.ret(b.emit("tuple", vals));
  const out = print(b.fn);
  for (const s of ["const NaN", "const Infinity", "const -Infinity", "const -0(", "const 0("]) assert.ok(out.includes(s), out);
});

test("pow: np.power of Python floats is np.float64, np.float64 ** np.int64 is np.float64, int ** a non-negative BigInt constant is an int (Codex review of #6544, round 2)", () => {
  const powOf = (a: any, e: any, flavor: string, constExp?: unknown) => {
    const b = new Builder("f", "python", constExp === undefined ? [{ name: "a", ty: a }, { name: "e", ty: e }] : [{ name: "a", ty: a }]);
    const ex = constExp === undefined ? b.fn.params[1] : b.const(constExp, PY_INT);
    const r = b.emit("pow", [b.fn.params[0], ex], { flavor, deopt: "complex or raises" });
    b.ret(r);
    infer(b.fn, PYTHON);
    return tyKey(r.ty!);
  };
  assert.equal(powOf(PY_FLOAT, PY_FLOAT, "np"), "f64:np");
  assert.equal(powOf(NP_FLOAT, NP_INT, "py"), "f64:np");
  assert.equal(powOf(PY_INT, null, "py", 10n ** 20n), "int:py");
  // (np.power(2, -1) raises: Python ints under NumPy's flavour are np.int64, refused as np.int64 ** is)
  assert.throws(() => powOf(PY_INT, null, "np", 2), Refusal);
});

test("a loop rotating a type through more than MAX_ROUNDS slots settles; a contract that never settles is still refused (#6557)", () => {
  // v = [np.float64(2)] + [1] * (n - 1); while c: v = v[1:] + v[:1]; return v[1]
  const rotate = (n: number) => {
    const b = new Builder("rot", "python", [{ name: "c", ty: PY_BOOL }]);
    const [c] = b.fn.params;
    const two = b.const(2, NP_FLOAT), one = b.const(1, PY_INT);
    const head = b.newBlock(Array.from({ length: n }, (_, k) => `v${k}`)), body = b.newBlock(), exit = b.newBlock();
    b.br(head, [two, ...Array(n - 1).fill(one)]);
    b.at(head);
    b.cbr(c, body, exit);
    b.at(body);
    b.br(head, [...head.params.slice(1), head.params[0]]);
    b.at(exit);
    b.ret(head.params[1]);
    assert.deepEqual(verify(b.fn), []);
    infer(b.fn, PYTHON);
    return tyKey(b.fn.ret!);
  };
  assert.equal(rotate(10), "U<f64:np|int:py>");
  assert.equal(rotate(MAX_ROUNDS + 2), "U<f64:np|int:py>");
  // (a contract whose rules are not monotone: x flips between int and float forever)
  const flip = { name: "flip", result: (_: unknown, [t]: any[]) => (tyKey(t) === tyKey(PY_INT) ? PY_FLOAT : PY_INT), join: (_: unknown, t: any) => t };
  const b = new Builder("f", "python", [{ name: "c", ty: PY_BOOL }, { name: "x", ty: PY_INT }]);
  const head = b.newBlock(["x"]), body = b.newBlock(), exit = b.newBlock();
  b.br(head, [b.fn.params[1]]);
  b.at(head);
  b.cbr(b.fn.params[0], body, exit);
  b.at(body);
  b.br(head, [b.emit("neg", [head.params[0]])]);
  b.at(exit);
  b.ret(head.params[0]);
  assert.throws(() => infer(b.fn, flip), /types of its variables keep changing/);

test("inference: a type refined more than MAX_ROUNDS times in one round settles; a fault circulating through a loop is refused within MAX_ROUNDS plus its slots (Codex review of #7685)", () => {
  // t = ((0,) * 10,) * 10,) * 10, and 1,000 variants, each with a different leaf a float; return one of them
  const b = new Builder("f", "python", [{ name: "c", ty: PY_BOOL }]);
  const [c] = b.fn.params;
  const zero = b.const(0, PY_INT), half = b.const(0.5, PY_FLOAT);
  const leaf = b.emit("tuple", Array(10).fill(zero)), mid = b.emit("tuple", Array(10).fill(leaf));
  const top = b.emit("tuple", Array(10).fill(mid));
  const join = b.newBlock(["t"]);
  b.at(join);
  b.ret(join.params[0]);
  b.at(b.fn.entry);
  for (let k = 0; k < 1000; k++) {
    const [i, j, l] = [Math.floor(k / 100), Math.floor(k / 10) % 10, k % 10];
    const take = b.newBlock(), next = b.newBlock();
    b.cbr(c, take, next);
    b.at(take);
    const leaf2 = b.emit("tuple", Array.from({ length: 10 }, (_, m) => (m === l ? half : zero)));
    const mid2 = b.emit("tuple", Array.from({ length: 10 }, (_, m) => (m === j ? leaf2 : leaf)));
    b.br(join, [b.emit("tuple", Array.from({ length: 10 }, (_, m) => (m === i ? mid2 : mid)))]);
    b.at(next);
  }
  b.br(join, [top]);
  assert.deepEqual(verify(b.fn), []);
  infer(b.fn, PYTHON);
  const leafTy = "U<f64:py|int:py>", l10 = `(${Array(10).fill(leafTy).join(",")})`, m10 = `(${Array(10).fill(l10).join(",")})`;
  assert.equal(tyKey(b.fn.ret!), `(${Array(10).fill(m10).join(",")})`);
  // (a contract whose join overwrites: one float circulates among 32 int slots forever; refused within the cap)
  let rounds = 0;
  const overwrite = { name: "overwrite", result: () => (rounds++, PY_BOOL), join: (_: unknown, t: any) => t };
  const r = new Builder("rot", "python", [{ name: "c", ty: PY_BOOL }]);
  const f = r.const(0.5, PY_FLOAT), one = r.const(1, PY_INT);
  const head = r.newBlock(Array.from({ length: 32 }, (_, k) => `v${k}`)), body = r.newBlock(), exit = r.newBlock();
  r.br(head, [f, ...Array(31).fill(one)]);
  r.at(head);
  r.emit("not", [r.fn.params[0]]);
  r.cbr(r.fn.params[0], body, exit);
  r.at(body);
  r.br(head, [...head.params.slice(1), head.params[0]]);
  r.at(exit);
  r.ret(head.params[0]);
  // (an unreachable block's parameters do not raise the cap: Codex review of #7685, round 2)
  const dead = r.newBlock(Array.from({ length: 4096 }, (_, k) => `d${k}`));
  r.at(dead);
  r.ret(dead.params[0]);
  assert.deepEqual(verify(r.fn), []);
  assert.throws(() => infer(r.fn, overwrite), /types of its variables keep changing/);
  assert.ok(rounds > MAX_ROUNDS && rounds <= MAX_ROUNDS + 32, `refused after ${rounds} rounds`);
});
});
