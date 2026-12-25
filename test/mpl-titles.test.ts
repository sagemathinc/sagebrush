import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const TEST = join(__dirname, "..", "..", "test");

async function compare(cases: string) {
  const { stdout } = await run(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, `${cases}.py`)], { encoding: "utf8" });
  const got = stdout.split("\n");
  const want = readFileSync(join(TEST, `${cases}.out`), "utf8").split("\n");
  assert.equal(got.length, want.length);
  // (from here on the cases name what the review found, titles among them)
  const SECOND = Math.max(0, want.findIndex((line) => line.startsWith("2a ")));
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
}

test("titles, labels and texts are drawn with the place, color, alpha, turn, style and box given, as Matplotlib 3.11.1's", async () => {
  // (side by side: each takes most of a minute)
  await Promise.all([compare("mpl_titles_cases"), compare("mpl_text_size_cases")]);
});

test("each line of a title or axis label is drawn at its own height, inside the figure", () => {
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", `
import re
import matplotlib.pyplot as plt
def lines(fig, words):
    s = fig._repr_svg_()
    plt.close(fig)
    at = [re.search(r'<text x="([0-9.]+)" y="([0-9.]+)"[^>]*>%s</text>' % w, s) for w in words]
    return [(float(m[1]), float(m[2])) if m else None for m in at]
def down(p, size):
    return all(p) and all(abs(b[1] - a[1] - 1.2 * size) < 2 for a, b in zip(p, p[1:]))
fig, ax = plt.subplots()
ax.set_title("One\\nTwo\\nThree"); ax.set_xlabel("Four\\nFive"); ax.set_ylabel("Six\\nSeven")
p = lines(fig, ["One", "Two", "Three", "Four", "Five", "Six", "Seven"])
print("title", down(p[:3], 16.67), p[0][1] > 12)
print("xlabel", down(p[3:5], 13.89), p[4][1] < 480)
print("ylabel", p[5] is not None and p[6] is not None)
fig, ax = plt.subplots()
ax.set_title("Left\\nright", loc="left")
print("left", down(lines(fig, ["Left", "right"]), 16.67))
fig, ax = plt.subplots(subplot_kw={"projection": "3d"})
ax.set_title("One\\nTwo")
p = lines(fig, ["One", "Two"])
print("3-D", down(p, 16.67), p[0][1] > 12)
`], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["title True True", "xlabel True True", "ylabel True", "left True", "3-D True True"]);
});
