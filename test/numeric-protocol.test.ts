import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assertGolden } from "./x86-golden";

const CLI = join(__dirname, "../src/cli.js");
const CASES = join(__dirname, "../../test/numeric_protocol_cases.py");
const OUT = join(__dirname, "../../test/numeric_protocol_cases.out");

test("numeric protocols match the CPython 3.14.10 recording", async (t) => {
  const want = readFileSync(OUT, "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (let item = 1; item <= 9; item++) {
    await t.test(`B109 #${item}`, () => {
      for (let i = 0; i < want.length; i++) {
        if (want[i].startsWith(`${item} | `)) assert.equal(got[i], want[i], want[i].split(" | ")[1]);
      }
    });
  }
});

test("numeric_protocol_cases.out is what CPython 3.14.10 prints", (t) => {
  const version = execFileSync("python3", ["-I", "-c", "import platform; print(platform.python_implementation(), platform.python_version())"], { encoding: "utf8" }).trim();
  if (version !== "CPython 3.14.10") return t.skip(`python3 is ${version}`);
  // (the recording is x86-64 CPython's; another architecture's CPython may differ in a last bit: x86-golden.ts)
  assertGolden(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
