import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A call's keywords in the order written, with a ** mapping merged as soon as it is evaluated (src/emit.ts plainCall,
// introspectionCall's eval/exec, classDef's keywords; R.kwMerge, kwAdds, kwDone, starArgs), as CPython 3.14: issue #7357's
// eval('x', **g(), locals=l()). test/kwargs_order_cases.py; its .out is CPython 3.14.10's.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/kwargs_order_cases.py");
const OUT = join(ROOT, "test/kwargs_order_cases.out");

test("a call's keywords in the order written, as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("kwargs_order_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
