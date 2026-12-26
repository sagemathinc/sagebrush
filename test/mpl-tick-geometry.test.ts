import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");
const NUMBER = /\d+(?:\.\d+)?/g;

// Each line is Matplotlib 3.11.1's for the same program (CPython 3.14.10, NumPy 2.5.1): its words the same, its pixels
// within 2 (the two rasterizers' edges), tight_layout's fractions of the figure within 0.001.
test("ticks have the length, width, direction and pad tick_params and rcParams give, and labels move with them, as Matplotlib's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_tick_geometry_cases.py")], { encoding: "utf8" }).trimEnd().split("\n");
  const want = readFileSync(join(TEST, "mpl_tick_geometry_cases.out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  got.forEach((line, i) => {
    const message = `${line}\nMatplotlib: ${want[i]}`;
    assert.equal(line.replace(NUMBER, "#"), want[i].replace(NUMBER, "#"), message);
    const a = line.match(NUMBER) ?? [], b = want[i].match(NUMBER) ?? [], within = line.startsWith("tight_layout") ? 0.001 : 2;
    assert.ok(a.every((v, j) => Math.abs(Number(v) - Number(b[j])) <= within), message);
  });
});
