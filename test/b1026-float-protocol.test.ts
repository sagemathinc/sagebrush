import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Rows recorded from CPython 3.14.10 and NumPy 2.5.1.
const directory = join(__dirname, "..", "..", "test");
const program = join(directory, "b1026_float_protocol_cases.py");
const expected: Record<string, string[]> = JSON.parse(readFileSync(join(directory, "b1026_float_protocol_cases.json"), "utf8"));
for (const [id, rows] of Object.entries(expected)) {
  test(`B1026 finding ${id}`, () => {
    // The wide grouped result also detects quadratic zero padding.
    const out = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), program, id], {
      encoding: "utf8",
      timeout: 15_000,
    });
    assert.deepEqual(out.trimEnd().split("\n"), rows);
  });
}
