// compile()'s flags and optimize, what exec, eval and compile inherit from their caller, and module docstrings, as
// CPython 3.14.10: test/compile_flags_cases.py, whose .out is CPython's.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/compile_flags_cases.py");
const OUT = join(ROOT, "test/compile_flags_cases.out");

test("compile's flags and optimize, inherited features and module docstrings, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 290, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `compile_flags_cases.py line ${i + 1}`);
});

test("compile_flags_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (CPython compiles these to a coroutine's code; here they are refused in words until that is supported)
test("PyCF_ALLOW_TOP_LEVEL_AWAIT is refused where the code awaits at its top level, and nowhere else", () => {
  const src = String.raw`
for s, mode in (("await x", "eval"), ("async with a: pass", "exec"), ("async for a in b: pass", "single"), ("[x async for x in y]", "exec"), ("x", "eval"),
                ("async def f(): await x", "exec"), ("def f(): await x", "exec"), ("lambda: await x", "eval"), ("class C: await x", "exec")):
    try:
        print(type(compile(s, "x", mode, 0x2000)).__name__)
    except Exception as e:
        print(type(e).__name__, "PyCF_ALLOW_TOP_LEVEL_AWAIT" in str(e))
`;
  const got = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(got, [...Array(4).fill("NotImplementedError True"), "code", "code", ...Array(3).fill("SyntaxError False")]);
});

test("a Sage script's docstring is its __doc__, as in Sage 10.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, "--sage", "-c", '"""main doc"""\nprint(repr(__doc__))'], { encoding: "utf8" }).trim(), "'main doc'");
});

// (a doctest's examples are compiled this way)
test("one Sage statement still compiles in single mode, whose check reads Python only", () => {
  const src = 'for s in ("R.<x> = ZZ[]\\n", "x^4 - 1\\n", "[k for k in [1..3]]\\n", "if 1:\\n  2^3\\n"): exec(__pyjs_compile_sage__(s, "s", "single"), globals())';
  assert.equal(execFileSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8" }).trim(), "x^4 - 1\n[1, 2, 3]\n8");
});

// (CPython reads the caller's locals: they can't be found on the stack here, and a global of that name is no answer)
test("eval and exec called by another name refuse the caller's local names, and exec in a class body, and write no global", () => {
  const src = String.raw`v = 100
def t(l, f):
    try: r = f()
    except BaseException as e: r = type(e).__name__ + ": " + str(e)
    print(l, "->", r)
def a(v): e = eval; return e("v")
def b():
    v = 7
    return list(map(eval, ["v"]))
def c():
    v = 7
    def g(): v; e = eval; return e("v")
    return g()
def d(): e = eval; return e("v")
def h(): global v; v = 101; e = eval; return e("v")
def i(): e = exec; e("v = 1; print(v)"); return v
t("param", lambda: a(1)); t("local", b); t("free", c); t("global", d); t("declared", h); t("write", i)
t("lambda", lambda: (lambda v, e: e("v"))(5, eval))
e = eval
t("comp", lambda: [e("v") for v in [1]])
try: print([e("v") for v in [1]])
except NotImplementedError as x: print(x)
print([e("w") for u in [1]] if 0 else e("v"))
t("class", lambda: exec("class C:\n e=exec; e('v=4')", {"v": 3}))
t("class2", lambda: exec("class C:\n v=5\n w=list(map(eval,['v']))", {"v": 3}))
t("class3", lambda: exec("class C:\n w=list(map(eval,['__qualname__']))", {}))
def j(x): e = eval; return e("locals().get('x', 0)")
t("locals", lambda: j(9))
t("barry", lambda: exec(compile("def f(v):\n e=eval\n return e('v')\nif 1 <> 2: print(f(9))", "x", "exec", 0x400000), {"v": 5}))
t("late", lambda: eval("(lambda v,\n e: e('v'))(1, eval)", {"v": 5}))
`;
  const got = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim().split("\n").map((l) => l.replace(/NotImplementedError: |: pass globals.*/g, ""));
  const local = "eval called by another name can't read the caller's local variable 'v' yet";
  assert.deepEqual(got, [`param -> ${local}`, `local -> ${local}`, `free -> ${local}`, "global -> 100", "declared -> 101", "1", "write -> 101", `lambda -> ${local}`, `comp -> ${local}`, local, "101",
    "class -> exec called by another name in a class body is not supported yet", `class2 -> ${local}`,
    "class3 -> eval called by another name can't read the caller's local variable '__qualname__' yet",
    "locals -> locals() in code that eval runs, called by another name, can't show the caller's local variables yet", `barry -> ${local}`, `late -> ${local}`]);
});
