import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

test("tick marks and tick labels are drawn in the colors tick_params, set_xticks, xticks and rcParams give, as Matplotlib 3.11.1's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_tick_colors_cases.py")], { encoding: "utf8" });
  assert.deepEqual(got.trimEnd().split("\n"), readFileSync(join(TEST, "mpl_tick_colors_cases.out"), "utf8").trimEnd().split("\n"));
});
