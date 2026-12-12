import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// typing: CPython 3.14.10's Lib/typing.py, its PEP 695 lines (six, which Sagebrush's compiler doesn't take yet)
// rewritten with ordinary TypeVars and marked; over lib/_typing.py (CPython's Objects/typevarobject.c in Python), the
// union as typing.Union, and annotationlib's ForwardRef (CPython's, without what needs ast). test/typing_cases.py; its
// .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/typing_cases.py");
const OUT = join(ROOT, "test/typing_cases.out");

test("typing, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 45, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `typing_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("typing_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// lib/typing.py is CPython 3.14.10's but for its marked changes, each undone here: pinned by the upstream SHA-256
const MARK = "# (Sagebrush: no PEP 695 type parameters yet: the module's own TypeVars instead)\n";
const CHANGES: [string, string][] = [
  [
    "    # (Sagebrush: its abc is Lib/_py_abc.py, CPython's pure-Python one, whose frames name it)\n    return _caller(depth) in {'abc', '_py_abc', 'functools', None}",
    "    return _caller(depth) in {'abc', 'functools', None}",
  ],
  ["@runtime_checkable\n" + MARK + "class SupportsAbs(Protocol[T]):", "@runtime_checkable\nclass SupportsAbs[T](Protocol):"],
  ["@runtime_checkable\n" + MARK + "class SupportsRound(Protocol[T]):", "@runtime_checkable\nclass SupportsRound[T](Protocol):"],
  ["\n" + MARK + "def reveal_type(obj: T, /) -> T:", "\ndef reveal_type[T](obj: T, /) -> T:"],
  ["    " + MARK + "    def __call__(self, arg: T, /) -> T:", "    def __call__[T](self, arg: T, /) -> T:"],
  [
    "\n" + MARK + '_Func = TypeAliasType("_Func", Callable[..., Any])\n_F = TypeVar("F", bound=_Func)\n\n\ndef override(method: _F, /) -> _F:',
    "\ntype _Func = Callable[..., Any]\n\n\ndef override[F: _Func](method: F, /) -> F:",
  ],
];
const UPSTREAM = "de569368c2c4958b7aaddbe755056860a89b1d313f69d437177864f37cb2503b";
const upstreamOf = (): string => {
  const ours = readFileSync(join(ROOT, "lib/typing.py"), "utf8");
  assert.match(ours, /^# Ported from CPython 3\.14 Lib\/typing\.py \(PSF License; see cdn\/LICENSE-CPython\.txt\): see NOTICE\.md\./);
  let body = ours.split("\n").slice(2).join("\n");
  for (const [mine, theirs] of CHANGES) {
    assert.equal(body.split(mine).length, 2, `the marked change, once: ${theirs.trim().split("\n")[0]}`);
    body = body.replace(mine, theirs);
  }
  assert.equal(body.split("(Sagebrush:").length, 1, "no other marked change");
  return body;
};

test("lib/typing.py is CPython 3.14.10's but for its marked PEP 695 rewrites", () => {
  assert.equal(createHash("sha256").update(upstreamOf()).digest("hex"), UPSTREAM);
});

test("the pin is the machine's CPython 3.14.10 Lib/typing.py", (t) => {
  const r = execFileSync("python3", ["-I", "-c", "import sys, typing; print('%d.%d.%d' % sys.version_info[:3], typing.__file__)"], { encoding: "utf8" }).trim().split(" ");
  if (r[0] !== "3.14.10") return t.skip(`python3 is ${r[0]}, not 3.14.10`);
  assert.equal(upstreamOf(), readFileSync(r[1], "utf8"));
});

// (lib/_typing.py's hooks, sys._sagebrush_c_member / _c_getset: a heap type takes them, a class statement's or
// type()'s alike, as CPython lets either have any descriptor set on it; a builtin type, a non-type or a missing slot is
// refused (#10370's review))
test("the C-type descriptor hooks take a heap type only", () => {
  const src = [
    "import sys, inspect",
    'C = type("C", (), {"__slots__": ("x",)})',
    'sys._sagebrush_c_member(C, "y", "x"); sys._sagebrush_c_getset(C, "z", lambda o: 1)',
    "c = C(); c.x = 5",
    "print(c.y, c.z, inspect.ismemberdescriptor(C.__dict__['y']), inspect.isgetsetdescriptor(C.__dict__['z']), repr(C.__dict__['y']))",
    "for a in ((int, 'y', 'x'), (list, 'y', 'x'), (1, 'y', 'x'), (C, 'y', '_nope')):",
    "    try: sys._sagebrush_c_member(*a)",
    "    except TypeError as e: print(e)",
    "try: sys._sagebrush_c_getset(list, 'zz', len)",
    "except TypeError as e: print(e)",
    "print(hasattr(list, 'zz'))",
  ].join("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", src], { encoding: "utf8" });
  assert.equal(got, "5 1 True True <member 'y' of '__main__.C' objects>\na heap type expected\na heap type expected\na heap type expected\nno slot '_nope' of 'C'\na heap type expected\nFalse\n");
});
