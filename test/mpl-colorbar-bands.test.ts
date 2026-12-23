import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

test("a BoundaryNorm's colorbar has Matplotlib 3.11.1's equal bands, ticks and extensions; ticks above or left of an Axes given; an RGB image's limits", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_colorbar_bands.py")], { encoding: "utf8" });
  assert.equal(got, readFileSync(join(TEST, "mpl_colorbar_bands.out"), "utf8"));
});
