import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// dataclasses (CPython 3.14.10's, with one marked change), keyword (unchanged), annotationlib (Sagebrush's, for
// annotations evaluated at definition time), types.new_class and its family, and sys._clear_type_descriptors.
// test/dataclasses_cases.py; its .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/dataclasses_cases.py");
const OUT = join(ROOT, "test/dataclasses_cases.out");
const py = (code: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" });

test("dataclasses, annotationlib, keyword and types.new_class, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 50, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `dataclasses_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("dataclasses_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// the shipped files are CPython 3.14.10's below their header: keyword.py byte for byte, dataclasses.py but for its
// one marked change (a method's __class__ cell from sys._sagebrush_class_cell), pinned by the upstream SHA-256s
const UPSTREAM = {
  "keyword.py": "18c2be738c04ad20ad375f6a71db34b3823c7f40b0340f5294d0e89f3c9b093b",
  "dataclasses.py": "e8439c8b111856645a8b31e0dbbba532b494426399bad456079c0e5730ad322e",
};
const OURS = `    # (Sagebrush: the function's class cell from the runtime, as its functions list no co_freevars or __closure__)
    closure = sys._sagebrush_class_cell(f)
    if closure is None:
        # This function doesn't reference __class__, so nothing to do.
        return False
    # Fix the cell to point to the new class, if it's already pointing
    # at the old class.
`;
const THEIRS = `    try:
        idx = f.__code__.co_freevars.index("__class__")
    except ValueError:
        # This function doesn't reference __class__, so nothing to do.
        return False
    # Fix the cell to point to the new class, if it's already pointing
    # at the old class.
    closure = f.__closure__[idx]
`;
const upstreamOf = (f: string): string => {
  const ours = readFileSync(join(ROOT, "lib", f), "utf8");
  if (f === "keyword.py") {
    assert.match(ours, /^# Copied unchanged from CPython 3\.14 Lib\/keyword\.py \(PSF License; see cdn\/LICENSE-CPython\.txt\)\.\n/);
    return ours.slice(ours.indexOf("\n") + 1);
  }
  assert.match(ours, /^# Ported from CPython 3\.14 Lib\/dataclasses\.py \(PSF License; see cdn\/LICENSE-CPython\.txt\): see NOTICE\.md\./);
  const body = ours.split("\n").slice(2).join("\n");
  assert.equal(body.split(OURS).length, 2, "the one marked change, once");
  return body.replace(OURS, THEIRS);
};

test("lib/keyword.py and lib/dataclasses.py are CPython 3.14.10's (dataclasses.py but for its marked change)", () => {
  for (const [f, sha] of Object.entries(UPSTREAM)) assert.equal(createHash("sha256").update(upstreamOf(f)).digest("hex"), sha, f);
});

test("the pins are the machine's CPython 3.14.10 Lib", (t) => {
  const dir = execFileSync("python3", ["-I", "-c", "import sys, os, keyword; print('%d.%d.%d' % sys.version_info[:3], os.path.dirname(keyword.__file__))"], { encoding: "utf8" }).trim().split(" ");
  if (dir[0] !== "3.14.10") return t.skip(`python3 is ${dir[0]}, not 3.14.10`);
  for (const f of Object.keys(UPSTREAM)) assert.equal(upstreamOf(f), readFileSync(join(dir[1], f), "utf8"), f);
});

test("sys._sagebrush_class_cell: the cell a function's __class__ and super() read, or None", () => {
  assert.equal(
    py(`import sys
class A:
    def plain(self): return 1
    def sup(self): return super().__repr__()
    def named(self): return __class__
    def outer(self):
        def inner(): return __class__
        return inner
    @staticmethod
    def st(): return 2
    def text(self): return '$cc0'
    lam = lambda self: super().__repr__()
cell = sys._sagebrush_class_cell(A.sup)
print(type(cell).__name__, cell.cell_contents is A)
print(sys._sagebrush_class_cell(A.named) is cell, sys._sagebrush_class_cell(A.outer) is cell, sys._sagebrush_class_cell(A().outer()) is cell)
print(sys._sagebrush_class_cell(A.plain), sys._sagebrush_class_cell(A.__dict__["st"].__func__), sys._sagebrush_class_cell(len), sys._sagebrush_class_cell(3))
print(sys._sagebrush_class_cell(A.text), sys._sagebrush_class_cell(A.lam) is cell)
def make():
    __class__ = int
    def inner(): return __class__
    return inner
c2 = sys._sagebrush_class_cell(make())
print(c2.cell_contents is int, type(c2).__name__)
c2.cell_contents = str
print(make.__name__, c2.cell_contents is str)
def top(): return 1
print(sys._sagebrush_class_cell(top))
def two():
    __class__ = int
    def a(): return __class__
    def b(): return __class__
    return a, b
a, b = two()
print(sys._sagebrush_class_cell(a) is sys._sagebrush_class_cell(b), sys._sagebrush_class_cell(two))
class B:
    def m(self):
        def inner():
            __class__ = 5
            return __class__
        return inner
    def n(self):
        __class__ = 3
        def inner(): return __class__
        return inner
print(sys._sagebrush_class_cell(B.m), sys._sagebrush_class_cell(B().m()), sys._sagebrush_class_cell(B.n), sys._sagebrush_class_cell(B().n()).cell_contents)
`),
    "cell True\nTrue True True\nNone None None None\nNone True\nTrue cell\nmake True\nNone\nTrue None\nNone None None 3\n",
  );
});
