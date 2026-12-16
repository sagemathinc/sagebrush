import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Rows recorded from CPython 3.14.10 and NumPy 2.5.1.
const directory = join(__dirname, "..", "..", "test");
const program = join(directory, "b1026_float_protocol_cases.py");
const cli = join(__dirname, "..", "src", "cli.js");
const expected: Record<string, string[]> = JSON.parse(readFileSync(join(directory, "b1026_float_protocol_cases.json"), "utf8"));
const run = (host: string, id: string) => execFileSync(host, [cli, program, id], { encoding: "utf8", timeout: 15_000 });
for (const [id, rows] of Object.entries(expected)) {
  test(`B1026 finding ${id}`, () => {
    // The wide grouped result also detects quadratic zero padding.
    assert.deepEqual(run(process.execPath, id).trimEnd().split("\n"), rows);
  });
}

// (a NaN's sign and payload: JavaScriptCore drops what V8 keeps, so the NaN
// rows run under Bun too, when it is here)
function has(cmd: string): boolean {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
const bun = has("bun");
for (const id of ["5", "6"]) {
  test(`B1026 finding ${id} under Bun`, { skip: !bun && "no bun here" }, () => {
    assert.deepEqual(run("bun", id).trimEnd().split("\n"), expected[id]);
  });
}
