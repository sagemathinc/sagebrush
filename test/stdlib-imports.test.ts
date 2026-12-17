import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import * as C from "../src/compile";

// What networkx imports from the standard library: ast.literal_eval (CPython's, over the node classes built from
// Sagebrush's parser), queue (CPython's, with _queue's Empty and SimpleQueue), hashlib's blake2b and blake2s, bz2 (its
// compressor and decompressor not yet), importlib.util.resolve_name and importlib.resources.files/as_file.
// test/stdlib_imports_cases.py; its .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/stdlib_imports_cases.py");
const OUT = join(ROOT, "test/stdlib_imports_cases.out");

test("ast.literal_eval, queue, blake2, bz2 and importlib.util/resources, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 100, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `stdlib_imports_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("stdlib_imports_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (what is not here yet says so: NotImplementedError naming it, or bz2's when a stream is made; _ast's PyCF_* flags,
// which compile() doesn't take yet, as ast's, and so `from _ast import *`, which CPython's gives them)
test("what ast, _ast, importlib.util, importlib.resources and bz2 don't have yet is refused", () => {
  const src = String.raw`
import ast, _ast, bz2, importlib.util, importlib.resources
for f in (lambda: ast.parse, lambda: ast.dump, lambda: _ast.PyCF_ONLY_AST, lambda: exec("from _ast import *", {}),
          lambda: importlib.util.find_spec, lambda: importlib.util.LazyLoader,
          lambda: importlib.resources.read_text, lambda: bz2.compress(b"x"), lambda: bz2.decompress(b"BZh9")):
    try:
        f()
        print("answered")
    except NotImplementedError as e:
        print("NotImplementedError", e)
for f in (lambda: ast.nothing, lambda: importlib.util.nothing):
    try:
        f()
    except AttributeError as e:
        print("AttributeError", e)
`;
  const got = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(got, [
    "NotImplementedError ast.parse is not supported yet: Sagebrush's ast has literal_eval and the node classes so far",
    "NotImplementedError ast.dump is not supported yet: Sagebrush's ast has literal_eval and the node classes so far",
    "NotImplementedError _ast.PyCF_ONLY_AST is not supported yet: Sagebrush's ast has literal_eval and the node classes so far",
    "NotImplementedError _ast.PyCF_ALLOW_TOP_LEVEL_AWAIT is not supported yet: Sagebrush's ast has literal_eval and the node classes so far",
    "NotImplementedError importlib.util.find_spec is not supported yet: Sagebrush's modules have no specs; importlib.import_module imports a module",
    "NotImplementedError importlib.util.LazyLoader is not supported yet: Sagebrush's modules have no specs; importlib.import_module imports a module",
    "NotImplementedError importlib.resources: importlib.resources.read_text is not supported yet in Sagebrush",
    "NotImplementedError bz2 compression is not supported yet in Sagebrush",
    "NotImplementedError bz2 decompression is not supported yet in Sagebrush",
    "AttributeError module 'ast' has no attribute 'nothing'",
    "AttributeError module 'importlib.util' has no attribute 'nothing'",
  ]);
});

// (the bundle carries the library at virtual paths no open() reaches: importlib.resources reads them through the
// runtime, and as_file copies one out)
test("importlib.resources reads the library's files in the bundle too", (t) => {
  const bundle = join(ROOT, "build/cli/pyjs.cjs");
  if (!existsSync(bundle)) return t.skip("no build/cli/pyjs.cjs");
  const src = String.raw`
import importlib.resources as r
p = r.files("json") / "decoder.py"
print(p.is_file(), p.is_dir(), p.name, r.files("json").is_dir(), "decoder.py" in [c.name for c in r.files("json").iterdir()])
print(p.read_bytes() == p.read_text().encode(), p.open("rb").read(5) == p.read_bytes()[:5], (r.files("json") / "nope").is_file())
with r.as_file(p) as q:
    print(q.read_bytes() == p.read_bytes(), q.name)
with r.as_file(r.files("json")) as d:
    print("decoder.py" in [x.name for x in d.iterdir()])
try:
    (r.files("json") / "nope").read_bytes()
except FileNotFoundError as e:
    print("FileNotFoundError", e.errno)
print(r.files("json").joinpath(".", "decoder.py").is_file(), r.files("json").joinpath("..", "json", "decoder.py").is_file())
for mode in ("rb", "r"):
    with p.open(mode) as f:
        print(mode, f.readable(), f.writable())
`;
  const got = execFileSync(process.execPath, [bundle, "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(got, ["True False decoder.py True True", "True True False", "True decoder.py", "True", "FileNotFoundError 2", "True True", "rb True False", "r True False"]);
});

// (issue #6553: a module run by -m has a spec in CPython, so files() is its directory, and its relative imports work;
// only a script's __main__ raises; as CPython 3.14.10's python3 -m prints)
test("-m: files() is the run module's directory and relative imports work; a script's __main__ is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-resources-m-"));
  try {
    mkdirSync(join(dir, "pkg", "sub"), { recursive: true });
    const body = "from importlib.resources import files\nprint(files().name, repr(__package__))\n";
    writeFileSync(join(dir, "pkg", "__init__.py"), "");
    writeFileSync(join(dir, "pkg", "a.py"), "X = 1\n");
    writeFileSync(join(dir, "pkg", "__main__.py"), "from . import a\n" + body);
    writeFileSync(join(dir, "pkg", "sub", "__init__.py"), "");
    writeFileSync(join(dir, "pkg", "sub", "m.py"), "from .. import a\n" + body);
    writeFileSync(join(dir, "top.py"), body);
    const run = (...args: string[]) => execFileSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" }).trim();
    assert.equal(run("-m", "pkg"), "pkg 'pkg'");
    assert.equal(run("-m", "pkg.__main__"), "pkg 'pkg'");
    assert.equal(run("-m", "pkg.sub.m"), "sub 'pkg.sub'");
    assert.equal(run("-m", "top"), `${basename(dir)} ''`);
    const refused = "AttributeError 'NoneType' object has no attribute 'name'";
    const script = "import importlib.resources as r\ntry:\n    print(r.files().name)\nexcept AttributeError as e:\n    print('AttributeError', e)\n";
    writeFileSync(join(dir, "script.py"), script);
    assert.equal(run("script.py"), refused);
    assert.equal(run("-c", script), refused);
    assert.equal(execFileSync(process.execPath, [CLI], { cwd: dir, input: script, encoding: "utf8" }).trim(), refused);
    // (PEP 366: a script that sets its own __package__ is still a script, with no spec: refused, as CPython's)
    writeFileSync(join(dir, "pep366.py"), "if not __package__:\n    __package__ = 'pkg'\n" + script);
    assert.equal(run("pep366.py"), refused);
    // (a direct relative __import__ from a script, -c or stdin: CPython's ImportError, never a lookup under __main__)
    const rel = "try:\n    __import__('sibling', globals(), locals(), (), 1)\nexcept ImportError as e:\n    print(type(e).__name__, e)\n";
    const noParent = "ImportError attempted relative import with no known parent package";
    writeFileSync(join(dir, "rel.py"), rel);
    assert.equal(run("rel.py"), noParent);
    assert.equal(run("-c", rel), noParent);
    assert.equal(execFileSync(process.execPath, [CLI], { cwd: dir, input: rel, encoding: "utf8" }).trim(), noParent);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (a file run as __main__ some other way than -m, as the Terminal's `python FILE` runs it (web/term-run.ts:
// execModule(source, file, "__main__")), is a script: files() refused, as CPython's)
test("files() refuses a __main__ that -m didn't run, whoever ran it", async () => {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
  const dir = mkdtempSync(join(tmpdir(), "sb-resources-term-"));
  try {
    const src = "from importlib.resources import files\ntry:\n    got = files().is_dir()\nexcept AttributeError as e:\n    got = 'AttributeError ' + str(e)\n";
    const m = C.execModule(src, join(dir, "probe.py"), "__main__");
    assert.equal(m.got, "AttributeError 'NoneType' object has no attribute 'name'");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (a timed wait on an empty queue sleeps its whole timeout: here, the only thread, it can't be ended any other way.
// Checked against a fake clock and a recording time.sleep, never against elapsed time (the flake rule): the requested
// sleeps add up to the timeout, so a wait cut short, or a timeout in the wrong unit, is caught deterministically)
test("a queue's timed wait on an empty queue sleeps its timeout out (fake clock, no real time)", () => {
  const src = String.raw`
import time, queue, threading
clock = [0.0]
slept = []
def sleep(s):
    slept.append(s)
    clock[0] += s
time.sleep = sleep
queue.time = lambda: clock[0]
threading._time = lambda: clock[0]
for label, f in (("SimpleQueue", lambda: queue.SimpleQueue().get(timeout=0.075)), ("Queue", lambda: queue.Queue().get(timeout=0.05))):
    slept.clear()
    try:
        f()
        print(label, "returned")
    except queue.Empty:
        print(label, "Empty", round(sum(slept), 9))
`;
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }), "SimpleQueue Empty 0.075\nQueue Empty 0.05\n");
});
