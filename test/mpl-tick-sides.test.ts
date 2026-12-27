import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");
// (a string, a number with a point in it, an integer)
const PART = /'(?:[^'\\]|\\.)*'|-?\d+\.\d+(?:e[-+]?\d+)?|-?\d+/g;

// (the same words, strings (numbers in a label's text too) and other numbers (limits), and each integer, a row, a column
// or a size of the picture, within 5 pixels at 100 dpi of Matplotlib's)
function same(name: string) {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, name + ".py")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trimEnd().split("\n");
  const want = readFileSync(join(TEST, name + ".out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => {
    const told = `${got[i]} (Matplotlib: ${line})`;
    assert.equal(got[i].replace(PART, "#"), line.replace(PART, "#"), told);
    const mine = got[i].match(PART) ?? [];
    (line.match(PART) ?? []).forEach((v, k) => assert.ok(/^-?\d+$/.test(v) ? /^-?\d+$/.test(mine[k]) && Math.abs(Number(v) - Number(mine[k])) <= 5 : v === mine[k], told));
  });
}

test("ticks and labels on the far side, resets, clear and titles of two lines where Matplotlib 3.11.1 draws them", () => same("mpl_tick_sides_cases"));

test("transforms, clip_on, tight boxes of arrows, and values of 0 or less on log axes as Matplotlib 3.11.1 draws them", () => same("mpl_transforms_log_cases"));
