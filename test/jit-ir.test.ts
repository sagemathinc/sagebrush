import test from "node:test";
import assert from "node:assert/strict";
import { Builder, arr, print, tuple, tyKey, verify } from "../src/jit/ir";
import { MAX_TUPLE_DEPTH, Refusal, infer, widen } from "../src/jit/infer";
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
    const r = b.emit(op as any, b.fn.params, { flavor: "py" });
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
  // (the tuple types differ each round until widened; joinStructural refuses unequal tuples rather than
  //  growing them, so this is refused or widened: either way inference ends)
  let settled = true;
  try { infer(b.fn, PYTHON); } catch (e) { settled = e instanceof Refusal; }
  assert.ok(settled);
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
  assert.throws(() => infer(b.fn, PYTHON), /1 indices into a 2-d array/);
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
    const r = b.emit("pow", [b.fn.params[0], ex], { flavor: "py" });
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
