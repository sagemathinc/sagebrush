import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");
const run = (...args: string[]) => execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), ...args], { encoding: "utf8" }).trimEnd().split("\n");
const NUMBER = /^-?\d+(\.\d+)?$/;

// Each line is Matplotlib 3.11.1's for the same program (CPython 3.14.10, NumPy 2.5.1): words the same, pixels within 7
// (y tick labels are 3.7 closer to their axis here, a top colorbar's 5), positions in the figure within 0.006.
test("ticks, their labels and the axis labels beside them are where and as Matplotlib draws them", () => {
  const got = run(join(TEST, "mpl_tick_rules_cases.py"));
  const want = readFileSync(join(TEST, "mpl_tick_rules_cases.out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  got.forEach((line, i) => {
    const message = `${line}\nMatplotlib: ${want[i]}`;
    const a = line.split(" "), b = want[i].split(" ");
    assert.equal(a.length, b.length, message);
    a.forEach((v, k) => assert.ok(v === b[k] || (NUMBER.test(v) && NUMBER.test(b[k]) &&
      Math.abs(Number(v) - Number(b[k])) <= (b[k].includes(".") ? 0.006 : 7)), message));
  });
});

test("a colorbar's ticks and labels hidden, then reset, are drawn again", () => {
  const got = run("-c", [
    "import matplotlib.pyplot as plt",
    "f, a = plt.subplots(); b = f.colorbar(a.imshow([[0, 1]]), ticks=[.5])",
    "for kw in (dict(labelright=False, right=False), dict(reset=True)):",
    "    b.ax.tick_params(**kw); print([t.get_text() for t in b.ax.get_yticklabels()], '>0.5</text>' in f._svg())",
  ].join("\n"));
  assert.deepEqual(got, ["[] False", "['0.5'] True"]);
});
