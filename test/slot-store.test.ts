import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// __slots__ stores through a cached attribute-store site (src/runtime/object.ts setattrMiss: the member's runtime key
// cached per site, as its reads are), and every receiver that must take the slow path: another instance unset, a
// subclass, one with a __dict__, a __setattr__ of its own, a deleted slot, a class attribute replacing the member.
// test/slot_store_cases.py; its .out is CPython 3.14.10's.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/slot_store_cases.py");
const OUT = join(ROOT, "test/slot_store_cases.out");

test("__slots__ stores through a cached site, as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("slot_store_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
