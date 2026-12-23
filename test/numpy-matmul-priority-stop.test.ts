import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// ndarray @ x and @= read x.__array_priority__ as NumPy's PyArray_GetPriority does, clearing any exception from the
// read (SystemExit and a KeyboardInterrupt the code raised itself included: numpy-tests/test_matmul_audit_b2084.py).
// Sagebrush's one difference: a real Stop still stops. A property that asks for Stop and then runs a loop (whose poll
// takes it, raising KeyboardInterrupt), or asks for it and raises something else (the Stop still pending), ends the
// operation with KeyboardInterrupt; a property that raises KeyboardInterrupt itself, with no Stop, is cleared and
// the product computed. The Stop is asked for deterministically, from inside the property, never by a timer
test("matmul's __array_priority__ read clears the code's exceptions, but a real Stop propagates", () => {
  const prog = [
    "import numpy as np, builtins",
    "class P:",
    "    def __init__(self, how): self.how = how",
    "    def __array__(self, dtype=None, copy=None): return np.array([[1, 0], [0, 2]])",
    "    def __rmatmul__(self, other): return 'deferred'",
    "    @property",
    "    def __array_priority__(self):",
    "        if self.how == 'own':",
    "            raise KeyboardInterrupt",
    "        builtins._stop()",
    "        if self.how == 'loop':",
    "            for _ in range(10 ** 9):",
    "                pass",
    "        raise ValueError('after Stop')",
    "out = []",
    "for how in ('own', 'loop', 'pending'):",
    "    for op in ('@', '@='):",
    "        a = np.arange(4).reshape(2, 2)",
    "        alias = a",
    "        r = None",
    "        try:",
    "            if op == '@':",
    "                r = a @ P(how)",
    "            else:",
    "                a @= P(how)",
    "                r = a",
    "            out.append('%s %s %s' % (how, op, r.tolist()))",
    "        except KeyboardInterrupt:",
    "            out.append('%s %s KeyboardInterrupt %s %s %s' % (how, op, r, a is alias, alias.tolist()))",
    "builtins._result = '|'.join(out)",
  ].join("\\n");
  const code = [
    `const C = require(${JSON.stringify(__dirname + "/../src/compile.js")});`,
    `const I = require(${JSON.stringify(__dirname + "/../src/runtime/interrupt.js")});`,
    "Promise.resolve(C.initParser && C.initParser()).then(() => {",
    "  C.R.importModule('sys').path.push(C.libDir());",
    "  const B = C.R.importModule('builtins');",
    "  B._stop = () => { I.requestCtrlC(); return null; };",
    `  C.execModule("${prog}\\n", '<prio>', '__main__');`,
    "  console.log(B._result);",
    "});",
  ].join("\n");
  const out = execFileSync(process.execPath, ["-e", code], { encoding: "utf8" }).trim();
  assert.equal(out, [
    "own @ [[0, 2], [2, 6]]", "own @= [[0, 2], [2, 6]]",
    // (the Stop path: the operation never completes, nothing assigned, a and its alias as they were)
    "loop @ KeyboardInterrupt None True [[0, 1], [2, 3]]", "loop @= KeyboardInterrupt None True [[0, 1], [2, 3]]",
    "pending @ KeyboardInterrupt None True [[0, 1], [2, 3]]", "pending @= KeyboardInterrupt None True [[0, 1], [2, 3]]",
  ].join("|"));
});
