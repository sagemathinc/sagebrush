import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// struct float fields, pack_into's region and offset, binary16 rounding, as CPython 3.14.10 (audit B1428 P1 #3-#8).
// test/struct_audit_cases.py; its .out is CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/struct_audit_cases.py");
const OUT = join(ROOT, "test/struct_audit_cases.out");

test("struct float fields and pack_into, as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

test("struct_audit_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

// (Codex round 2 #2: an arithmetic NaN's sign over many 'e' packs in a fresh process, so the packing code is optimized
// on this input alone; the sign was read through an array literal, whose double elements V8 stores as the canonical NaN
// once the code is optimized. Any count but 0 is the bug, whichever pack the optimizer reaches it at. The NaN's own sign
// is the host's, negative on x86 and positive on ARM64: each half is compared with its double and copysign.)
test("struct 'e' keeps an arithmetic NaN's sign over repeated packs", () => {
  const src = "import math, struct\ninf = float('inf')\nbad = 0\nfor i in range(20000):\n    x = inf - inf\n    if any((struct.pack('>e', y)[0] & 0x80) != (struct.pack('>d', y)[0] & 0x80) or (struct.pack('>e', y)[0] & 0x80 != 0) != (math.copysign(1.0, y) < 0) for y in (x, -x)): bad += 1\nprint(bad)";
  assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }).trim(), "0");
});
