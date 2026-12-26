import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

// Each line is Matplotlib 3.11.1's for the same program (CPython 3.14.10, NumPy 2.5.1): the box of what is drawn within 2
// pixels (the two rasterizers' edges).
test("clip_on=False draws past the Axes' edges, whatever the kind of plot, as Matplotlib's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_clip_on_cases.py")], { encoding: "utf8" }).trimEnd().split("\n");
  const want = readFileSync(join(TEST, "mpl_clip_on_cases.out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  got.forEach((line, i) => {
    const message = `${line}\nMatplotlib: ${want[i]}`;
    const [name, box] = line.split(" | "), [name0, box0] = want[i].split(" | ");
    assert.equal(name, name0, message);
    const a = box.split(" "), b = box0.split(" ");
    assert.ok(a.length === b.length && a.every((v, j) => v === b[j] || Math.abs(Number(v) - Number(b[j])) <= 2), message);
  });
});
