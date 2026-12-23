import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(__dirname, "..", ".."), CLI = join(__dirname, "..", "src", "cli.js");
const run = (file: string, ...extra: string[]) =>
  execFileSync(process.execPath, [CLI, ...extra, join(ROOT, "test", file)], { encoding: "utf8" }).trimEnd().split("\n");
const read = (file: string) => readFileSync(join(ROOT, "test", file), "utf8").trimEnd().split("\n");

// (the text and the limits as they are; the ink of a picture, the list a line ends with, within 1%: antialiasing)
function same(name: string) {
  const got = run(name + ".py"), want = read(name + ".out"), ink = / \[([\d., ]+)\]\)?$/;
  assert.equal(got.length, want.length);
  want.forEach((line, i) => {
    assert.equal(got[i].replace(ink, ""), line.replace(ink, ""));
    const a = got[i].match(ink), b = line.match(ink);
    if (b) b[1].split(", ").forEach((v, k) => {
      const x = Number(a![1].split(", ")[k]);
      assert.ok(Math.abs(x - Number(v)) <= Math.max(0.5, 0.01 * Number(v)), `${got[i]}, Matplotlib ${line}`);
    });
  });
}

test("hist's steps, places and scales and plot's format strings are Matplotlib 3.11.1's", () => same("mpl_step_formats"));

test("hist's colors, styles, keywords, shares and log bars, and the markers' shapes, are Matplotlib 3.11.1's", () => same("mpl_hist_rules"));

test("seaborn.heatmap's mask is matched by its labels and its range checked, as seaborn 0.13.2's", () => {
  const work = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "sb-heatmap-mask-"));
  try {
    const id = execFileSync(process.execPath, [join(ROOT, "scripts", "optional-packages.mjs"), "build", "--out", work, "pandas"],
      { encoding: "utf8" }).trim().split("\n").pop()!;
    assert.deepEqual(run("seaborn_heatmap_mask.py", "--pkgset", join(work, "pkgset", id + ".json")), read("seaborn_heatmap_mask.out"));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
