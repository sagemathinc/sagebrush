import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

test("images, scatters and colorbars follow their norm, limits, colormap and data set later, as Matplotlib 3.11.1's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_live_mappables_cases.py")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.deepEqual(got.trimEnd().split("\n"), readFileSync(join(TEST, "mpl_live_mappables_cases.out"), "utf8").trimEnd().split("\n"));
});
