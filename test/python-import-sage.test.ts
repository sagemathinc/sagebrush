import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// `from sage.all import *` in Python mode (src/runtime/modules.ts NO_SAGE): a ModuleNotFoundError that says how to run the program, and
// what it says to do works
const cli = join(__dirname, "../src/cli.js");
const run = (args: string[], cwd?: string) => {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", input: "", cwd });
  return { status: r.status, out: r.stdout, err: r.stderr };
};
const HINT = /^ModuleNotFoundError: No module named 'sage' in Python mode\. .*`sagebrush --sage FILE\.py`, or name it FILE\.sage; .*`sagebrush --sage -c '\.\.\.'`$/m;

test("Python code that imports sage is told how to run it; a program that asks whether sage is there goes on", () => {
  const dir = mkdtempSync(join(tmpdir(), "py-sage-"));
  try {
    const text = "from sage.all import *\nprint(ZZ(1)/3, factor(2**67 - 1))\n";
    writeFileSync(join(dir, "a.py"), text);
    writeFileSync(join(dir, "a.sage"), text);
    const r = run(["a.py"], dir);
    assert.deepEqual([r.status, r.out], [1, ""]);
    assert.match(r.err, HINT);
    const right = { status: 0, out: "1/3 193707721 * 761838257287\n", err: "" };
    assert.deepEqual(run(["--sage", "a.py"], dir), right);
    assert.deepEqual(run(["a.sage"], dir), right);
    assert.deepEqual(run(["--sage", "-c", text]), right);
    // (each way to write it, twice, and a module of the person's own)
    writeFileSync(join(dir, "b.py"), `import sys
for s in ("import sage.all", "import sage", "from sage import all", "from sage.rings.integer import Integer", "import sage"):
    try: exec(s)
    except ModuleNotFoundError as e: print(s, "|", e.name, "--sage" in str(e), "sage" in sys.modules)
try: from sage.all import ZZ
except ImportError: print("without sage")
`);
    assert.deepEqual(run(["b.py"], dir), { status: 0, err: "", out: `import sage.all | sage True False
import sage | sage True False
from sage import all | sage True False
from sage.rings.integer import Integer | sage True False
import sage | sage True False
without sage
` });
    writeFileSync(join(dir, "sage.py"), "herb = 1\n");
    writeFileSync(join(dir, "c.py"), "import sage\nprint(sage.herb)\n");
    assert.deepEqual(run(["c.py"], dir), { status: 0, out: "1\n", err: "" });
    // (a folder of the person's own without an __init__.py, and a module on a path added while running)
    rmSync(join(dir, "sage.py"));
    mkdirSync(join(dir, "vendor"));
    writeFileSync(join(dir, "vendor", "sage.py"), "answer = 73\n");
    writeFileSync(join(dir, "d.py"), "import sys\nsys.path.append('vendor')\nimport sage\nprint(sage.answer)\n");
    assert.deepEqual(run(["d.py"], dir), { status: 0, out: "73\n", err: "" });
    mkdirSync(join(dir, "sage"));
    writeFileSync(join(dir, "sage", "helper.py"), "answer = 42\n");
    writeFileSync(join(dir, "e.py"), "from sage.helper import answer\nprint(answer)\ntry: import sage.all\nexcept ImportError as e: print(e)\n");
    assert.deepEqual(run(["e.py"], dir), { status: 0, out: "42\nNo module named 'sage.all'\n", err: "" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
