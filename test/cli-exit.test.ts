import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// sys.exit(status) from `sagebrush -c`: the process's exit code and what it
// writes, by CPython's rule (src/cli.ts exitCode), from the status's Python
// type, not how the runtime holds it. Each row is CPython 3's own result.
const run = (status: string) => spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `import sys\nclass Code(int): pass\nclass Index(int):\n    def __index__(self): return 99\n    def __bool__(self): return False\nsys.exit(${status})`], { encoding: "utf8" });

test("sys.exit(status): the exit code and stderr CPython gives", () => {
  const rows: [string, number, string][] = [
    ["", 0, ""], ["None", 0, ""], ["0", 0, ""], ["3", 3, ""], ["263", 7, ""], ["-1", 255, ""],
    ["True", 1, ""], ["False", 0, ""], ["2**100", 255, ""], ["-(2**63)", 0, ""], ["2**63", 255, ""],
    ["Code(3)", 3, ""], ["Code(0)", 0, ""], ["Index(3)", 3, ""],
    ["-2.5", 1, "-2.5\n"], ["0.0", 1, "0.0\n"], ["'a message'", 1, "a message\n"], ["[1]", 1, "[1]\n"],
    // (a tuple is the exception's arguments, as CPython normalizes the value it sets: one item is the code, none is
    // None, more are the tuple itself; a SystemExit instance, or a subclass's, is raised as it is; another exception
    // is a status like any other object, written with str)
    ["(7,)", 7, ""], ["()", 0, ""], ["(7, 8)", 1, "(7, 8)\n"], ["((7,),)", 1, "(7,)\n"],
    ["SystemExit(7)", 7, ""], ["SystemExit()", 0, ""], ["type('E', (SystemExit,), {})(5)", 5, ""],
    ["ValueError(3)", 1, "3\n"],
  ];
  for (const [status, code, err] of rows) {
    const r = run(status);
    assert.deepEqual([r.status, r.stderr], [code, err], `sys.exit(${status})`);
  }
});

// (the SystemExit instance sys.exit is given is the one raised, not a copy wrapping it)
test("sys.exit(exception): a SystemExit instance is raised as it is", () => {
  const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-c", "import sys\nclass E(SystemExit): pass\nx = E(5)\ntry:\n    sys.exit(x)\nexcept SystemExit as e:\n    print(e is x, type(e).__name__, e.code, e.args)\ntry:\n    sys.exit((7, 8))\nexcept SystemExit as e:\n    print(e.code, e.args)"], { encoding: "utf8" });
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, "True E 5 (5,)\n(7, 8) (7, 8)\n", ""]);
});
