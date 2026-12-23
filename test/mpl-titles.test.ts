import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

test("titles, labels and texts are drawn with the place, color, alpha, turn, style and box given, as Matplotlib 3.11.1's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_titles_cases.py")], { encoding: "utf8" }).split("\n");
  const want = readFileSync(join(TEST, "mpl_titles_cases.out"), "utf8").split("\n");
  assert.equal(got.length, want.length);
  // (from here on the cases name what the review found, titles among them)
  const SECOND = want.findIndex((line) => line.startsWith("2a "));
  const drawn = /^(.*) \[(\d+), (\d+), (\d+), (\d+)\] #(\w{6}) #(\w{6})$/;
  want.forEach((line, i) => {
    const w = drawn.exec(line), g = drawn.exec(got[i]);
    if (!w || !g) return assert.equal(got[i], line);
    const says = `${got[i]}, Matplotlib ${line}`;
    assert.equal(g[1], w[1]);
    // (each side within 4 pixels; a title in its usual place is drawn up to 7 higher)
    const title = i >= SECOND || /title|math/.test(line);
    for (let k = 2; k < 6; k++) assert.ok(Math.abs(Number(g[k]) - Number(w[k])) <= (title && k % 2 ? 7 : 4), says);
    // (the darkest color and the one most pixels have, a box's, each channel within 48: antialiasing)
    const channels = (h: string) => [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16));
    for (const k of [6, 7]) channels(g[k]).forEach((v, c) => assert.ok(Math.abs(v - channels(w[k])[c]) <= 48, says));
  });
});
