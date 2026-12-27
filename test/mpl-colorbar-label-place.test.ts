import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

// The columns of the label's ink on a vertical colorbar, as Matplotlib 3.11.1 drew the same program (CPython 3.14.10,
// NumPy 2.5.1), within 2 px: the two rasterizers' edges differ by up to that (the label was 4 to 6 px off, or lost).
test("a vertical colorbar's label is beyond its measured tick labels, where Matplotlib puts it", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_colorbar_label_place_cases.py")], { encoding: "utf8" }).trimEnd().split("\n");
  const want = readFileSync(join(TEST, "mpl_colorbar_label_place_cases.out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  got.forEach((line, i) => {
    const [name, at] = line.split(" | "), [wname, wat] = want[i].split(" | ");
    assert.equal(name, wname);
    const a = at.split(" ").map(Number), b = wat.split(" ").map(Number);
    assert.ok(a.length === 2 && a.every((v, j) => Math.abs(v - b[j]) <= 2), `${name}: ${at}, Matplotlib ${wat}`);
  });
});

test("a vertical colorbar's tick labels and marks are hidden by labelright=False and right=False, as Matplotlib's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_colorbar_ticks_shown_cases.py")], { encoding: "utf8" });
  assert.deepEqual(got.trimEnd().split("\n"), readFileSync(join(TEST, "mpl_colorbar_ticks_shown_cases.out"), "utf8").trimEnd().split("\n"));
});
