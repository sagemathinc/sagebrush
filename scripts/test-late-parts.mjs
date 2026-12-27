// ci: checks.6 order=61 test
// The parts of the program loaded at their first use (src/late.ts), in the compiled files (dist) and in the CLI's one
// file (build/cli/pyjs.cjs): a plain start loads none of them, and a first use gives the answer it always gave, wherever
// it is, also near the end of the stack, where a load that stopped half way would leave a broken part behind.
// Build first: pnpm run build:cli
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadedFiles } from "./heap-budget.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const LATE = ["src/kernel.js", "src/notebook.js", "src/notebook-session.js", "src/gateway-fd.js", "src/local-gateway.js", "src/live-data-node.js", "src/repl-step.js", "src/interactive.js",
  "src/magma.js", "src/matlab.js", "src/rename.js", "src/jit/compiler.js", "src/jit/emit-js.js", "src/jit/python.js", "src/runtime/special-chunk.js", "src/runtime/hyp2f1.js", "src/runtime/hyp1f1.js",
  "src/runtime/scipy_qz.js", "src/runtime/geev.js", "src/runtime/odeint.js", "src/runtime/rkode.js", "src/runtime/unicodedata-tables.js"];

test("a plain program's start loads no late part", () => {
  const files = loadedFiles("1").map(([f]) => f);
  assert.ok(files.includes("src/runtime/numpy.js"), "the list is of the compiled files");
  assert.deepEqual(LATE.filter((f) => files.includes(f)), []);
});

// (each a first use in a process of its own: what it imports, the call, what it prints)
const USES = {
  "hyp2f1": ["from scipy.special import hyp2f1", "hyp2f1(.5, 1.5, 2.5, .25)", "1.087032884472954"],
  "hyp1f1": ["from scipy.special import hyp1f1", "hyp1f1(.5, 1.5, .25)", null],
  "hyperu": ["from scipy.special import hyperu", "hyperu(.5, 1.5, .25)", "2.0"],
  "qz": ["import numpy as np\nfrom scipy.linalg import qz\nA = np.array([[1., 2.], [3., 4.]]); B = np.array([[2., 1.], [1., 3.]])", "[round(abs(float(v)), 12) + 0 for v in np.diag(qz(A, B, output='complex')[0])]", null],
  "eig": ["import numpy as np\nA = np.array([[1., 2.], [3., 4.]])", "np.linalg.eigvals(A).tolist()", "[(-0.3722813232690143+0j), (5.372281323269014+0j)]"],
  "odeint": ["import numpy as np\nfrom scipy.integrate import odeint\ndef rhs(y, t): return -y", "round(float(odeint(rhs, 1.0, [0, 1])[-1, 0]), 6)", "0.367879"],
  "ode": ["from scipy.integrate import ode\ndef rhs(t, y): return -y\ndef run():\n    s = ode(rhs).set_integrator('dopri5'); s.set_initial_value(1.0, 0); return round(float(s.integrate(1.0)[0]), 5)", "run()", "0.36788"],
  "unicodedata": ["import unicodedata", "(ascii(unicodedata.normalize('NFD', '\\xe9')), unicodedata.category('a'), unicodedata.east_asian_width('a'))", "(\"'e\\\\u0301'\", 'Ll', 'Na')"],
  "njit": ["from _njit import dispatcher\n@dispatcher\ndef f(n):\n    s = 0\n    for i in range(n): s += i\n    return s", "f(1000)", "499500"],
  "Magma": ["import builtins, io, contextlib\ndef run():\n    return type(builtins.__pyjs_compile_magma__('x := 1;', 'a.m', 'exec')).__name__", "run()", "code"],
};
const cli = { "the compiled files": "dist/src/cli.js", "the one-file CLI": "build/cli/pyjs.cjs" };
const run = (file, program) =>
  new Promise((done, fail) =>
    execFile(process.execPath, [join(root, file), "-c", program], { encoding: "utf8", timeout: 120000 }, (e, out, err) =>
      e ? fail(new Error(`${e.message.slice(0, 200)}\n${err.slice(-1500)}`)) : done(out.trim())));
// The first use at the bottom of a recursion that has used up the stack, then one call further up, and so on, until it
// has room; every try before that is a RecursionError.  Then once more, with all the stack.
const deep = (setup, call) => `${setup}
import sys
sys.setrecursionlimit(10**8)
tries = []
def down():
    try:
        down()
    except RecursionError:
        pass
    if not tries or tries[-1] == 'RecursionError':
        try:
            tries.append(str(${call}))
        except RecursionError:
            tries.append('RecursionError')
            raise
try: down()
except RecursionError: pass
print(len(tries) > 1, tries[-1])
print(${call})`;
describe("the first use of each late part, with all the stack and at its end", { concurrency: 4 }, () => {
  for (const [where, file] of Object.entries(cli))
    for (const [name, [setup, call, want]] of Object.entries(USES))
      test(`${name} in ${where}`, async () => {
        const plain = await run(file, `${setup}\nprint(${call})`);
        if (want !== null) assert.equal(plain, want);
        assert.equal(await run(file, deep(setup, call)), `True ${plain}\n${plain}`);
      });
});
