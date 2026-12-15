import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/numpy/random.py binds numpy.random.bytes to the module-level name bytes, so an isinstance(x, bytes) in that
// file gets a function as its second argument and raises TypeError on every call (as RandomState.set_state did).
// test/random_shadowed_builtins.py reads the file's AST: an isinstance or issubclass naming a builtin type that the
// module rebinds is listed; the type is written _builtins.bytes.
const ROOT = join(__dirname, "../..");
const CHECK = join(ROOT, "test/random_shadowed_builtins.py");

function check(...files: string[]): string {
  return execFileSync("python3", ["-I", CHECK, ...files], { encoding: "utf8" }).trim();
}

test("lib/numpy/random.py: no isinstance or issubclass uses the module's own bytes (numpy.random.bytes) for the type", () => {
  assert.equal(check(join(ROOT, "lib/numpy/random.py")), "");
});

test("the check finds an isinstance on a shadowed builtin type, in a tuple or alone, and passes the builtins alias", () => {
  const dir = mkdtempSync(join(tmpdir(), "shadowed-"));
  const bad = join(dir, "bad.py");
  writeFileSync(bad, [
    "import builtins as _builtins",
    "def f(x):",
    "    return isinstance(x, (str, bytes, bytearray))",
    "def g(x):",
    "    return issubclass(x, bytes) or isinstance(x, _builtins.bytes)",
    "bytes = object()",
    "",
  ].join("\n"));
  const got = check(bad).split("\n");
  assert.equal(got.length, 2, got.join("\n"));
  assert.match(got[0], /bad\.py:3: isinstance\(\.\.\., bytes\)/);
  assert.match(got[1], /bad\.py:5: issubclass\(\.\.\., bytes\)/);
  const good = join(dir, "good.py");
  writeFileSync(good, "def f(x):\n    return isinstance(x, (str, bytes))\n");
  assert.equal(check(good), "");
});
