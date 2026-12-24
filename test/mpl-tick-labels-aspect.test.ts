import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

test("tick labels set by position with aspect='equal', and inverting an axis with one limit given, as Matplotlib 3.11.1", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_tick_labels_aspect_cases.py")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.deepEqual(got.trimEnd().split("\n"), readFileSync(join(TEST, "mpl_tick_labels_aspect_cases.out"), "utf8").trimEnd().split("\n"));
});
