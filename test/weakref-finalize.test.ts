import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// weakref.finalize as CPython 3.14.10's (lib/weakref.py, CPython's class with the registered-weakref guard).
// test/weakref_finalize_cases.py; its .out is CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/weakref_finalize_cases.py");
const OUT = join(ROOT, "test/weakref_finalize_cases.out");

test("weakref.finalize, as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

test("weakref_finalize_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

// (a successful re-__init__: the old referent's death never runs the finalizer, only the weakref registered now
// counts; the old weakref's callback is driven directly, collection being the JS engine's to time)
test("weakref.finalize re-initialized: the old referent's weakref callback is ignored, the new one runs it", () => {
  const src = [
    "import weakref",
    "class C: pass",
    "calls = []",
    "a, b = C(), C()",
    "f = weakref.finalize(a, calls.append, 'a')",
    "old = weakref.finalize._registry[f].weakref",
    "f.__init__(b, calls.append, 'b')",
    "new = weakref.finalize._registry[f].weakref",
    "f._collected(old)",
    "print(f.alive, calls)",
    "f._collected(new)",
    "print(f.alive, calls)",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }), "True []\nFalse ['b']\n");
});

// (a finalizer that raises at exit, its report failing too (stderr gone): the older finalizers still run)
test("weakref.finalize at exit: a failing report doesn't stop the finalizers still to run", () => {
  const src = [
    "import sys, weakref",
    "class C: pass",
    "keep = [C(), C()]",
    "out = sys.stdout",
    "weakref.finalize(keep[0], out.write, 'older cleanup\\n')",
    "def boom():",
    "    raise ValueError('cleanup failed')",
    "weakref.finalize(keep[1], boom)",
    "class Broken:",
    "    def write(self, s):",
    "        raise OSError(28, 'No space left on device')",
    "    def flush(self):",
    "        pass",
    "sys.stderr = Broken()",
  ].join("\n");
  const out = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  assert.equal(out, "older cleanup\n");
});
