import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");
const run = (args: string[]) => execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), ...args], { encoding: "utf8" }).trimEnd().split("\n");

// The rows of ink, Matplotlib 3.11.1's for the same program (CPython 3.14.10, NumPy 2.5.1) within 3 px.
test("an x axis label is below turned x tick labels, where Matplotlib puts it", () => {
  const got = run([join(TEST, "mpl_turned_xlabels_cases.py")]);
  const want = readFileSync(join(TEST, "mpl_turned_xlabels_cases.out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  got.forEach((line, i) => {
    const [name, rows] = line.split(" | "), [wname, wrows] = want[i].split(" | ");
    const message = `${line}\nMatplotlib: ${want[i]}`;
    assert.equal(name, wname);
    assert.equal(rows.replace(/\d+/g, "#"), wrows.replace(/\d+/g, "#"), message);
    const a = rows.match(/\d+/g) ?? [], b = wrows.match(/\d+/g) ?? [];
    assert.ok(a.every((v, j) => Math.abs(Number(v) - Number(b[j])) <= 3), message);
  });
});

test("a plot makes room for its turned x tick labels and the axis label under them, and keeps half its height", () => {
  const got = run(["-c", `import matplotlib.pyplot as plt, re
for n, labels in enumerate([["a long label", "another label"], ["a label far longer than any figure is high " * 3, "b"]]):
    for rotation in (0, 45, 90):
        f, a = plt.subplots(); a.set_xticks([.2, .6], labels, rotation=rotation); a.set_xlabel("xx")
        s = f._svg(); x, y, w, h = map(float, re.search(r'data-box="([^"]*)"', s).group(1).split())
        print(n, rotation, round(h), round(float(re.search(r'<text x="[^"]*" y="([^"]*)"[^>]*>xx', s).group(1))))
        plt.close(f)`]).map((l) => l.split(" ").map(Number));
  const height = got[0][2];
  for (const [n, rotation, h, label] of got) {
    if (n === 0) assert.ok(label < 480 && (rotation === 0 ? h === height : h < height - 40), `${rotation}: ${h}, ${label}`);
    else if (rotation) assert.ok(Math.abs(h - height / 2) <= 1, `${rotation}: ${h}`);
  }
});
