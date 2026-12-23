// What a grid is drawn over and under: with axes.axisbelow 'line' (the default) the grid is above patches and
// collections and below lines, a line's markers alone (plot's "o", errorbar's) being a line too.  The orders
// are Matplotlib 3.11.1's, read from the colors in its own SVG by the same program.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("plot's and errorbar's markers are drawn over the grid and in turn with the lines, bars and scatters under it", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `import io, re
import matplotlib.pyplot as plt
x = [0.0, 1.0, 2.0]
plt.rcParams["grid.color"] = "#1b0000"
def put(ax, k):
    if k == "line": ax.plot(x, x, color="#110000")
    if k == "dots": ax.plot(x, x, "o", color="#120000")
    if k == "both": ax.plot(x, x, "o-", color="#130000")
    if k == "scatter": ax.scatter(x, x, color="#140000")
    if k == "bar": ax.bar(x, x, color="#150000")
    if k == "fill": ax.fill_between(x, x, color="#160000")
    if k == "err": ax.errorbar(x, x, yerr=1, fmt="o", capsize=3, color="#170000")
names = dict(zip(["#110000", "#120000", "#130000", "#140000", "#150000", "#160000", "#170000", "#1b0000"], ["line", "dots", "both", "scatter", "bar", "fill", "err", "GRID"]))
for what in ("line dots", "dots line", "both dots", "line scatter", "dots scatter", "dots bar", "dots fill", "line err", "err line", "err dots", "err scatter", "line dots scatter bar", "scatter err line"):
    fig, ax = plt.subplots()
    for k in what.split():
        put(ax, k)
    ax.grid(True)
    f = io.StringIO()
    fig.savefig(f, format="svg")
    seen = []
    for c in re.findall("#1[1-7b]0000", f.getvalue().lower()):
        if not seen or seen[-1] != names[c]:
            seen.append(names[c])
    print(what, "->", " ".join(seen))
    plt.close(fig)
`], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "line dots -> GRID line dots",
    "dots line -> GRID dots line",
    "both dots -> GRID both dots",
    "line scatter -> scatter GRID line",
    "dots scatter -> scatter GRID dots",
    "dots bar -> bar GRID dots",
    "dots fill -> fill GRID dots",
    "line err -> GRID line err",
    "err line -> GRID err line err",
    "err dots -> GRID err dots err",
    "err scatter -> scatter GRID err",
    "line dots scatter bar -> scatter bar GRID line dots",
    "scatter err line -> scatter GRID err line err",
  ]);
});

test("a MATLAB plot's grid is under everything, and its plots are drawn as they were added", () => {
  const dir = mkdtempSync(join(tmpdir(), "mpl-grid-order-"));
  try {
    writeFileSync(join(dir, "a.m"), `x = [0 1 2]; hold on
bar(x, x, 'FaceColor', [0 0 1]);
plot(x, x, 'Color', [1 0 0]);
plot(x, x, 'o', 'Color', [0 1 0]);
bar(x, x / 2, 'FaceColor', [0 1 1]);
grid on
saveas(gcf, 'a.svg');
`);
    execFileSync(process.execPath, [__dirname + "/../src/cli.js", "a.m"], { cwd: dir, encoding: "utf8" });
    const names: Record<string, string> = { "stroke-opacity=\"0.15\"": "grid", "#0000ff": "bar", "#ff0000": "line", "#00ff00": "dots", "#00ffff": "bar2" };
    const seen = (readFileSync(join(dir, "a.svg"), "utf8").match(/stroke-opacity="0\.15"|#(?:0000ff|ff0000|00ff00|00ffff)/g) ?? []).map((c) => names[c]);
    assert.deepEqual(seen.filter((c, i) => c !== seen[i - 1]), ["grid", "bar", "line", "dots", "bar2"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
