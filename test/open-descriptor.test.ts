import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// open()'s argument checks and opener=, files over descriptors and CPython's tempfile (#9699, #9701, #11003).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/open_descriptor_cases.py");
const OUT = join(ROOT, "test/open_descriptor_cases.out");
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

test("open()'s arguments and opener, files over descriptors and tempfile, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = run(process.execPath, [CLI, CASES]).split("\n");
  assert.ok(want.length > 400, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `open_descriptor_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("open_descriptor_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = run("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"]).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(run("python3", ["-I", CASES]), readFileSync(OUT, "utf8"));
});
