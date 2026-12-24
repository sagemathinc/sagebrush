import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Axes.pie's options, which were ignored or refused: data=, labels of None, wedgeprops, textprops, rotatelabels, shadow, the
// second positional argument (explode), and the background of an Axes without its frame.
const TEST = __dirname + "/../../test/";
const run = (file: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + file], { encoding: "utf8" });
const read = (file: string) => readFileSync(TEST + file, "utf8");

test("pie's options, wedges, texts and errors are Matplotlib 3.11.1's (test/mpl_pie_options.out is its output)", () => {
  assert.equal(run("mpl_pie_options.py"), read("mpl_pie_options.out"));
});

test("a pie's pixels are Matplotlib 3.11.1's: donuts, shadows, transparency, no background without the frame, cla", () => {
  const got = run("mpl_pie_pixels.py").trim().split("\n"), want = read("mpl_pie_pixels.out").trim().split("\n");
  assert.equal(got.length, want.length);
  const rgb = (line: string) => [...line.matchAll(/#(..)(..)(..)/g)].flatMap((m) => m.slice(1).map((h) => parseInt(h, 16)));
  want.forEach((line, i) => {
    const a = rgb(got[i]), b = rgb(line);
    assert.equal(got[i].split(" [")[0], line.split(" [")[0]);
    // (blended colors are rounded differently by at most 1)
    assert.ok(a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) <= 1), `${got[i]} is not ${line}`);
  });
});

test("a patch's edge is as wide as Matplotlib 3.11.1's, and its dashes as long: the width in points, not pixels", () => {
  const got = run("mpl_patch_edges.py").trim().split("\n"), want = read("mpl_patch_edges.out").trim().split("\n");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => {
    const ink = (l: string) => Number(l.split(" ").pop()), name = line.split(" [")[0];
    assert.equal(got[i].split(" [")[0], name);
    // (Matplotlib snaps straight edges to whole pixels, Sagebrush doesn't: up to a tenth of the ink of a 1 point edge)
    assert.ok(Math.abs(ink(got[i]) - ink(line)) <= 0.1 * ink(line), `${name}: ${got[i]}, Matplotlib ${line}`);
  });
});

test("pies' wedges, shadows, texts and errors, and a patch's dashes are Matplotlib 3.11.1's (test/mpl_pie_rules.out is its output)", () => {
  assert.equal(run("mpl_pie_rules.py"), read("mpl_pie_rules.out"));
});
