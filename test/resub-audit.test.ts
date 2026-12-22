import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// re.sub templates: bytearray subclasses' own buffers, bytes subclasses' storage, as CPython 3.14.10 (audit B2037).
// test/resub_audit_cases.py; its .out is CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/resub_audit_cases.py");
const OUT = join(ROOT, "test/resub_audit_cases.out");

// (under a 96 MiB old space: a template of 2000 empty groups over 10,000 matches fits, as it must)
test("re.sub templates, as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, ["--max-old-space-size=96", CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

test("resub_audit_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});
