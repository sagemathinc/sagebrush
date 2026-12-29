import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// `import sage` in a Python program (src/runtime/modules.ts importModule, lib/_sage_python.py, lib/_sage_integers.py): Sage's
// names, Python's numbers for the person's own literals, and Sage's Integers from Sage's functions and methods
const cli = join(__dirname, "../src/cli.js");
const run = (args: string[], cwd?: string) => {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", input: "", cwd });
  return { status: r.status, out: r.stdout, err: r.stderr };
};
const inFolder = (f: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), "py-sage-"));
  try {
    f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("a Python program that imports sage: exact quotients of what Sage gives, Python's own numbers as they were", () => inFolder((dir) => {
  writeFileSync(join(dir, "a.py"), `import json, struct
def own(): return (1/2, 7//2, 2**3, 2**-1, type(5).__name__, hasattr(5, "factor"))
before = own()
from sage.all import *
print(own() == before, before)
Z = matrix(ZZ, 2, 2, [2, 4, 6, 9]); d = Z.det(); e = Z[0, 1]
print(d/4, d//4, d**-1, e/3, Z.trace()/4, Z[0][1]/3, ~e, 1/e)
print(factor(2**67 - 1), Integer(12)/5, gcd(4, 6)/lcm(4, 6), sum(QQ(1)/n for n in range(1, 5)))
print(EllipticCurve([0, 0, 1, -1, 0]).conductor()/2, [n/2 for n in divisors(3)], factor(12)[0][0]/3)
print(json.dumps({"a": e, "b": [d]}), list(range(e)), [0]*e, "abcde"[e], {4: "x"}[e], struct.pack("<q", d), "%d %5d" % (e, e), f"{e:03d}")
print(int(e) == e, isinstance(e, int), hash(e) == hash(4), len([1, 2])/4)
`);
  assert.deepEqual(run(["a.py"], dir), { status: 0, err: "", out: `True (0.5, 3, 8, 0.5, 'int', False)
-3/2 -2 -1/6 4/3 11/4 4/3 1/4 1/4
193707721 * 761838257287 12/5 1/6 25/12
37/2 [1/2, 3/2] 2/3
{"a": 4, "b": [-6]} [0, 1, 2, 3] [0, 0, 0, 0] e x b'\\xfa\\xff\\xff\\xff\\xff\\xff\\xff\\xff' 4     4 004
True True True 0.5
` });
}));

test("each way to import it, and a module sage of the person's own", () => inFolder((dir) => {
  writeFileSync(join(dir, "b.py"), `import sage
from sage import all as A
from sage.rings.integer import Integer
import sage.all
print(Integer(1)/3, A.factor(12), sage.all.ZZ(7)/2)
`);
  assert.deepEqual(run(["b.py"], dir), { status: 0, out: "1/3 2^2 * 3 7/2\n", err: "" });
  writeFileSync(join(dir, "sage.py"), "herb = 1\n");
  writeFileSync(join(dir, "c.py"), "import sage\nprint(sage.herb)\n");
  assert.deepEqual(run(["c.py"], dir), { status: 0, out: "1\n", err: "" });
  // (a folder without an __init__.py, and a module on a path added while running)
  rmSync(join(dir, "sage.py"));
  mkdirSync(join(dir, "vendor"));
  writeFileSync(join(dir, "vendor", "sage.py"), "answer = 73\n");
  writeFileSync(join(dir, "d.py"), "import sys\nsys.path.append('vendor')\nimport sage\nprint(sage.answer)\n");
  assert.deepEqual(run(["d.py"], dir), { status: 0, out: "73\n", err: "" });
  mkdirSync(join(dir, "sage"));
  writeFileSync(join(dir, "sage", "helper.py"), "answer = 42\n");
  writeFileSync(join(dir, "e.py"), "from sage.helper import answer\nprint(answer)\ntry: import sage.all\nexcept ImportError as e: print(e)\n");
  assert.deepEqual(run(["e.py"], dir), { status: 0, out: "42\nNo module named 'sage.all'\n", err: "" });
}));

// (a process for each session: the library is loaded once in one)
const session = (cells: [string, string][]): string[] => {
  const program = `const { notebookSession } = require(${JSON.stringify(join(__dirname, "../src/notebook-session.js"))});
(async () => { const msgs = [], out = []; const s = notebookSession((m) => msgs.push(m), { captureStreams: true }); await s.ready; let id = 0;
for (const [mode, code] of ${JSON.stringify(cells)}) { msgs.length = 0; await s.handle({ id: ++id, code, [mode]: true }); out.push(msgs.map((m) => m.text ?? "").join("").trim()); }
process.stdout.write(JSON.stringify(out)); process.exit(0); })();`;
  const r = spawnSync(process.execPath, ["-e", program], { encoding: "utf8", input: "" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test("a notebook: Python's import first, then Sage cells; and a Sage cell first, where the import says whose numbers they are", () => {
  assert.deepEqual(session([["python", "from sage.all import *\nd = matrix(ZZ, 2, 2, [2, 4, 6, 9]).det()\nprint(d/4, 1/2)"], ["sage", "print(d/4, 1/2, 2^3, (12).factor(), (48/175).prime_to_S_part([2, 5]), discrete_log(1, GF(7)(3)))"], ["python", "print(d/4, 1/2)"]]),
    ["-3/2 0.5", "-3/2 1/2 8 2^2 * 3 3/7 0", "-3/2 0.5"]);
  const note = "Whole numbers in this session are Python's, also those that Sage's functions give: 1/2 is 0.5. Write QQ(a)/b, or use a Sage cell.";
  assert.deepEqual(session([["sage", "print(1/2)"], ["python", "from sage.all import *\nprint(QQ(3)/4)"], ["python", "import sage.all"], ["sage", "from sage.all import *\nprint(3/4)"]]),
    ["1/2", "3/4\n" + note, "", "3/4"]);
});
