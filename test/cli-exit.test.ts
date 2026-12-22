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

// (what a program that catches the exception sees; every expected line is CPython 3.14.10's own)
const caught = (body: string) => {
  const src = `import sys, traceback
def leave(x):
    try:
        sys.exit(x)
    except BaseException as e:
        return e
${body}`;
  const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.deepEqual([r.status, r.stderr], [0, ""], body);
  return r.stdout;
};

test("sys.exit(exception): a SystemExit instance is raised as it is", () => {
  assert.equal(caught("class E(SystemExit): pass\nx = E(5)\ne = leave(x)\nprint(e is x, type(e).__name__, e.code, e.args)"), "True E 5 (5,)\n");
  // (another exception, or an object that only claims to be a SystemExit or a tuple, is the one argument)
  assert.equal(caught("class P: __class__ = SystemExit\nclass Q: __class__ = tuple\nfor x in (ValueError(3), P(), Q()):\n    e = leave(x)\n    print(type(e).__name__, e.code is x, len(e.args))"), "SystemExit True 1\n".repeat(3));
});

test("sys.exit(tuple): the tuple itself is the exception's args", () => {
  assert.equal(caught("x = (7, 8)\ne = leave(x)\nprint(e.args is x, e.code is x, e.code is e.args, str(e), repr(e))"), "True True True (7, 8) SystemExit(7, 8)\n");
  assert.equal(caught("for x in ((7,), (), None):\n    e = leave(x)\n    print(e.args, e.code, repr(e))"), "(7,) 7 SystemExit(7)\n() None SystemExit()\n() None SystemExit()\n");
  // (longer than the JavaScript engine's argument limit)
  assert.equal(caught("e = leave((0,) * 150_000)\nprint(type(e).__name__, len(e.args), len(e.code))"), "SystemExit 150000 150000\n");
});

const T = "class T(tuple):\n    def __str__(self): return 'custom status'\n    def __repr__(self): return '<T>'\n    def __iter__(self): return iter((99,))\n";
test("sys.exit(tuple subclass): kept as it is, its own text written, its __iter__ not asked", () => {
  assert.equal(caught(`${T}for x in (T((7, 8)), T((7,)), T()):\n    e = leave(x)\n    print(e.args is x, e.code is x, type(e.args).__name__, len(e.args), [str(e)], repr(e))`),
    "True True T 2 ['custom status'] SystemExit<T>\nTrue False T 1 ['7'] SystemExit(7)\nTrue False T 0 [''] SystemExit<T>\n");
  const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `import sys\n${T}sys.exit(T((7, 8)))`], { encoding: "utf8" });
  assert.deepEqual([r.status, r.stderr], [1, "custom status\n"]);
});

test("sys.exit: the exception's traceback and context are this raise's", () => {
  // (an instance made, or raised before, elsewhere: its traceback has the function that calls sys.exit)
  const where = "    text = ''.join(traceback.format_exception(e))\n    print('in call_exit' in text, 'in make_exit' in text)\n";
  const defs = "def make_exit():\n    return SystemExit(7)\ndef call_exit(x):\n    sys.exit(x)\n";
  assert.equal(caught(`${defs}x = make_exit()\ntry:\n    call_exit(x)\nexcept SystemExit as e:\n${where}`), "True False\n");
  assert.equal(caught(`${defs}x = leave(7)\ntry:\n    call_exit(x)\nexcept SystemExit as e:\n${where}`), "True False\n");
  // (the exception being handled is the context, over one set before; a new exception's too)
  assert.equal(caught("x = SystemExit(7)\nx.__context__ = TypeError('old')\ntry:\n    raise ValueError('active')\nexcept ValueError as active:\n    for v in (x, 7, (7, 8), None):\n        print(leave(v).__context__ is active)"), "True\n".repeat(4));
  // (none being handled: one set before is kept)
  assert.equal(caught("x = SystemExit(7)\nx.__context__ = old = TypeError('old')\nprint(leave(x).__context__ is old, leave(7).__context__)"), "True None\n");
});
