import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");
const run = (...args: string[]) => execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), ...args], { encoding: "utf8" }).trimEnd().split("\n");

// Each line is Matplotlib 3.11.1's for the same program (CPython 3.14.10, NumPy 2.5.1).
test("artists are drawn by zorder, given or not, whatever the order of the calls, as Matplotlib's", () => {
  assert.deepEqual(run(join(TEST, "mpl_draw_order_cases.py")), readFileSync(join(TEST, "mpl_draw_order_cases.out"), "utf8").trimEnd().split("\n"));
});

test("an artist's zorder: None given or set, the attribute assigned, set_zorder's level=; titles, legends, axis labels, ticks, the grid and the frame in that order", () => {
  assert.deepEqual(run(join(TEST, "mpl_zorder_set_cases.py")), readFileSync(join(TEST, "mpl_zorder_set_cases.out"), "utf8").trimEnd().split("\n"));
});

test("a 3-D line above the legend and the titles covers them, the collections at the zorder computed from their depth, in a PNG and an SVG; a figure's title under its legend at one zorder; zorder = None", () => {
  assert.deepEqual(run(join(TEST, "mpl_zorder_3d_cases.py")), readFileSync(join(TEST, "mpl_zorder_3d_cases.out"), "utf8").trimEnd().split("\n"));
});

test("an SVG has that order too: an image and filled contours before the line plotted before them, the unclipped text last", () => {
  const got = run("-c", [
    "import io, re, matplotlib.pyplot as plt",
    "for name in ('imshow', 'contourf'):",
    "    f, a = plt.subplots(); a.text(1, 1, 'TXT'); a.plot([0, 2], [0, 2], color='red'); a.scatter([1], [1], color='blue')",
    "    getattr(a, name)([[0, 1, 2]] * 3); b = io.StringIO(); f.savefig(b, format='svg'); s = b.getvalue()",
    "    at = dict(image=s.index('<image'), scatter=s.index('<circle'), line=s.index('stroke=\"red\"'), text=s.index('>TXT<'))",
    "    print(name, *sorted(at, key=at.get))",
  ].join("\n"));
  // (scatter and contourf are both 1: in the order they are added)
  assert.deepEqual(got, ["imshow image scatter line text", "contourf scatter image line text"]);
});

test("MATLAB's figures keep MATLAB's order: an image over the line plotted before it", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-order-"));
  try {
    const file = join(dir, "p.svg"), program = join(dir, "p.m");
    writeFileSync(program, `h = figure; plot([0 5], [1.5 1.5], 'r', 'LineWidth', 40); hold on; imagesc([1 1; 1 1]); saveas(h, '${file}')\n`);
    run(program);
    const s = readFileSync(file, "utf8"), line = s.search(/<path [^>]*stroke="(red|#ff0000)"/);
    assert.ok(line > 0 && s.indexOf("<image") > line, "the image after the line");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
