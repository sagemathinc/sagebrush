import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

test("grid(visible, which, axis, **style), tick_params(grid_*=) and rcParams' grid draw Matplotlib 3.11.1's lines", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_grid_options.py")], { encoding: "utf8" }).trimEnd().split("\n");
  const want = readFileSync(join(TEST, "mpl_grid_options.out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  // a line drawn: its place (within 1 pixel), its ink (within half a pixel of width) and, when it is wide enough to have a
  // pixel of its own, its color (within 1): Matplotlib snaps lines to whole pixels, Sagebrush doesn't
  const line = /\((\d+), ([\d.]+), '#(..)(..)(..)'\)/g;
  want.forEach((w, i) => {
    if (w.startsWith("dashes")) {
      const [a, b] = [got[i], w].map((s) => s.match(/\d+/g)!.map(Number));
      return assert.ok(a.every((v, k) => Math.abs(v - b[k]) <= 1), `${got[i]}, Matplotlib ${w}`);
    }
    assert.equal(got[i].replace(line, "L"), w.replace(line, "L"));
    const a = [...got[i].matchAll(line)], b = [...w.matchAll(line)];
    b.forEach((m, k) => {
      const n = a[k], hex = (r: RegExpMatchArray) => r.slice(3).map((h) => parseInt(h, 16));
      assert.ok(Math.abs(Number(n[1]) - Number(m[1])) <= 1 && Math.abs(Number(n[2]) - Number(m[2])) <= 0.5
        && (Number(m[2]) < 2 || hex(n).every((v, j) => Math.abs(v - hex(m)[j]) <= 1)), `${got[i]}, Matplotlib ${w}`);
    });
  });
});
