import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

test("colorbars are Matplotlib 3.11.1's: a BoundaryNorm's bands, boundaries= and values=, a contour set's levels, extensions, the side of the ticks, the range", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_colorbar_bands.py")], { encoding: "utf8" }).split("\n");
  const want = readFileSync(join(TEST, "mpl_colorbar_bands.out"), "utf8").split("\n");
  assert.equal(got.length, want.length);
  // (every line as it is but the lengths of a bar's colors, pixels, each within 6: outlines and antialiasing)
  const length = /(?<=\['#[0-9a-f]{6}', )\d+/g;
  want.forEach((line, i) => {
    assert.equal(got[i].replace(length, "n"), line.replace(length, "n"));
    const have = got[i].match(length) || [];
    (line.match(length) || []).forEach((n, k) => assert.ok(Math.abs(Number(n) - Number(have[k])) <= 6, `${got[i]}, Matplotlib ${line}`));
  });
});
