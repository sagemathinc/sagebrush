import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// a @ b, a @= b and b @ a convert b in one pass (numpy.ts matmulOperand), which sizes b's shape once it is complete:
// at b's first element, a scalar or an array (an ndarray b holds, or one a provider gives). A shape past the element
// limit is refused there, before any other element is walked or provider called, as an array of it would be; one
// with a zero dimension is empty and passes. Each case runs in its own process, ARRAY_LIMITS.elements lowered to 64
// for the shared-provider cases (a list shared 7 times over holds 128 elements, 6 times over 64). The "at" and "empty"
// rows are NumPy 2.5.1's (the same program, its reads and results); NumPy's "over" rows, with no such limit, read all
// 128 and go on to matmul's ValueError
function run(prog: string, elements: number | null): string {
  const code = [
    `const C = require(${JSON.stringify(__dirname + "/../src/compile.js")});`,
    `const np = require(${JSON.stringify(__dirname + "/../src/runtime/numpy.js")});`,
    elements === null ? "" : `np.ARRAY_LIMITS.elements = ${elements};`,
    "Promise.resolve(C.initParser && C.initParser()).then(() => {",
    "  C.R.importModule('sys').path.push(C.libDir());",
    "  const B = C.R.importModule('builtins');",
    `  C.execModule(${JSON.stringify(prog + "\n")}, '<admission>', '__main__');`,
    "  console.log(B._result);",
    "});",
  ].join("\n");
  return execFileSync(process.execPath, ["-e", code], { encoding: "utf8" }).trim();
}

const SHARED = [
  "import numpy as np, builtins",
  "calls = []",
  "class P:",
  "    def __init__(self, arr): self.arr = arr",
  "    def __array__(self, dtype=None, copy=None):",
  "        calls.append(1)",
  "        return self.arr",
  "out = []",
  "for name, arr, levels in (('over', np.arange(1), 7), ('at', np.arange(1), 6), ('empty', np.empty((0, 1)), 7)):",
  "    for op in ('@', '@=', 'b @ a'):",
  "        b = P(arr)",
  "        for _ in range(levels):",
  "            b = [b, b]",
  "        del calls[:]",
  "        a = np.array([[2.]])",
  "        alias = a",
  "        try:",
  "            if op == '@':",
  "                r = a @ b",
  "            elif op == '@=':",
  "                a @= b",
  "                r = a",
  "            else:",
  "                r = b @ a",
  "            res = str(r.shape)",
  "        except Exception as e:",
  "            res = type(e).__name__",
  "        out.append('%s %s %s %d %s' % (name, op, res, len(calls), alias.tolist()))",
  "builtins._result = '|'.join(out)",
].join("\n");

test("matmul's pass over b refuses a shape past the element limit at its first element: one provider call, not one per element", () => {
  assert.equal(run(SHARED, 64), [
    // (past the limit: refused once the first provider's array completes the shape, its one call, a untouched)
    "over @ MemoryError 1 [[2.0]]", "over @= MemoryError 1 [[2.0]]", "over b @ a MemoryError 1 [[2.0]]",
    // (at the limit: every occurrence read, once each, as NumPy reads them; then matmul's own checks)
    "at @ ValueError 64 [[2.0]]", "at @= ValueError 64 [[2.0]]", "at b @ a (2, 2, 2, 2, 2, 2, 1) 64 [[2.0]]",
    // (a zero dimension: empty, never refused, however many wrappers)
    "empty @ ValueError 128 [[2.0]]", "empty @= ValueError 128 [[2.0]]", "empty b @ a (2, 2, 2, 2, 2, 2, 2, 0, 1) 128 [[2.0]]",
  ].join("|"));
});

// (the test review's witness, at the default limits: a list shared 45 times over whose elements are int8 arrays, refused at
// its first element. NumPy 2.5.1 walks all 2**45 of them: it runs past a 30 s limit, so this is not compared with it)
test("a @= b with b a list shared 45 times over around an int8 array is refused at once, a untouched", () => {
  const prog = [
    "import numpy as np, builtins",
    "x = np.array([1], dtype=np.int8)",
    "for _ in range(45):",
    "    x = [x, x]",
    "out = []",
    "for op in ('@', '@=', 'b @ a'):",
    "    a = np.array([[2]])",
    "    alias = a",
    "    try:",
    "        if op == '@':",
    "            a @ x",
    "        elif op == '@=':",
    "            a @= x",
    "        else:",
    "            x @ a",
    "        out.append(op + ' no error')",
    "    except MemoryError as e:",
    "        out.append('%s MemoryError %s %s %s' % (op, str(e).split(' for ')[0], a is alias, alias.tolist()))",
    "builtins._result = '|'.join(out)",
  ].join("\n");
  assert.equal(run(prog, null), [
    "@ MemoryError Unable to allocate 32.0 TiB True [[2]]",
    "@= MemoryError Unable to allocate 32.0 TiB True [[2]]",
    "b @ a MemoryError Unable to allocate 32.0 TiB True [[2]]",
  ].join("|"));
});

// (CORE's witness: a list shared 45 times over around np.zeros(2), so no scalar is ever met; its first element, an
// array, completes the shape and it is refused there. NumPy 2.5.1 runs past 25 s on it: not compared with it)
test("a @ b with b a list shared 45 times over around np.zeros(2) is refused at once, a untouched", () => {
  const prog = [
    "import numpy as np, builtins",
    "x = np.zeros(2)",
    "for _ in range(45):",
    "    x = [x, x]",
    "out = []",
    "for rows in (1, 2):",
    "    for op in ('@', '@=', 'b @ a'):",
    "        a = np.ones((rows, 2))",
    "        alias = a",
    "        try:",
    "            if op == '@':",
    "                a @ x",
    "            elif op == '@=':",
    "                a @= x",
    "            else:",
    "                x @ a",
    "            out.append('%d %s no error' % (rows, op))",
    "        except MemoryError as e:",
    "            out.append('%d %s MemoryError %s %s %s' % (rows, op, str(e).split(' for ')[0], a is alias, alias.tolist()))",
    "builtins._result = '|'.join(out)",
  ].join("\n");
  assert.equal(run(prog, null), [
    "1 @ MemoryError Unable to allocate 512. TiB True [[1.0, 1.0]]",
    "1 @= MemoryError Unable to allocate 512. TiB True [[1.0, 1.0]]",
    "1 b @ a MemoryError Unable to allocate 512. TiB True [[1.0, 1.0]]",
    "2 @ MemoryError Unable to allocate 512. TiB True [[1.0, 1.0], [1.0, 1.0]]",
    "2 @= MemoryError Unable to allocate 512. TiB True [[1.0, 1.0], [1.0, 1.0]]",
    "2 b @ a MemoryError Unable to allocate 512. TiB True [[1.0, 1.0], [1.0, 1.0]]",
  ].join("|"));
});

// (the narrow check's witness, its ragged part removed: a list of 0-d arrays shared 45 times over, refused at its first
// element, as a scalar would be. NumPy 2.5.1 runs past 25 s on it: not compared with it)
test("a @ b with b a list shared 45 times over around a 0-d array is refused at once, a untouched", () => {
  const prog = [
    "import numpy as np, builtins",
    "x = np.array(1)",
    "for _ in range(45):",
    "    x = [x, x]",
    "out = []",
    "for op in ('@', '@=', 'b @ a'):",
    "    a = np.array([[2]])",
    "    alias = a",
    "    try:",
    "        if op == '@':",
    "            a @ x",
    "        elif op == '@=':",
    "            a @= x",
    "        else:",
    "            x @ a",
    "        out.append(op + ' no error')",
    "    except MemoryError as e:",
    "        out.append('%s MemoryError %s %s %s' % (op, str(e).split(' for ')[0], a is alias, alias.tolist()))",
    "builtins._result = '|'.join(out)",
  ].join("\n");
  assert.equal(run(prog, null), [
    "@ MemoryError Unable to allocate 256. TiB True [[2]]",
    "@= MemoryError Unable to allocate 256. TiB True [[2]]",
    "b @ a MemoryError Unable to allocate 256. TiB True [[2]]",
  ].join("|"));
});
