import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

// Each line is Matplotlib 3.11.1's for the same program (CPython 3.14.10, NumPy 2.5.1): the box of what is drawn in each
// color, within 3 pixels (the letters' own shapes differ by up to that much at 16 points).
test("tick labels, axis labels and a part of an axhline end where Matplotlib's do", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_tick_distance_cases.py")], { encoding: "utf8" }).trimEnd().split("\n");
  const want = readFileSync(join(TEST, "mpl_tick_distance_cases.out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  got.forEach((line, i) => {
    const message = `${line}\nMatplotlib: ${want[i]}`;
    const a = line.split(" | "), b = want[i].split(" | ");
    assert.equal(a[0], b[0], message);
    assert.equal(a.length, b.length, message);
    a.slice(1).forEach((box, k) => {
      const u = box.split(" "), v = b[k + 1].split(" ");
      assert.ok(u.length === v.length && u.every((n, j) => n === v[j] || Math.abs(Number(n) - Number(v[j])) <= 3), message);
    });
  });
});
