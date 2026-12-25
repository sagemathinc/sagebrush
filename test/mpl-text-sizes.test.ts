import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Text sizes, colours and properties of labels, ticks, titles, ax.text and ax.annotate, as matplotlib 3.11.1's
// (test/mpl_text_sizes_cases.py, against what CPython with matplotlib printed: test/mpl-oracle.json), and drawn so.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("labels, ticks, titles and texts keep the sizes, colours and properties given, as matplotlib's (test/mpl_text_sizes_cases.py)", () => {
  assert.equal(run([TEST + "mpl_text_sizes_cases.py"]), oracle["mpl_text_sizes_cases.py"]);
});

test("each axis's label size, the three titles and a hidden text are drawn as they are set", () => {
  const out = run(["-c", `
import re, matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax.plot([0, 1])
ax.set_xlabel("xx", fontsize=20)
ax.set_ylabel("yy", fontsize=8, color="red")
ax.set_title("cc"); ax.set_title("ll", loc="left"); ax.set_title("rr", loc="right")
ax.text(0.5, 0.5, "hid", visible=False)
s = fig._svg(background=False)
size = lambda t: re.search(r'font-size="([0-9.]+)"', re.search(r'<text[^>]*>(?:<[^>]*>)*' + t, s).group(0)).group(1)
print(round(float(size("xx")) / float(size("yy")), 2), [t in s for t in ("cc", "ll", "rr", "hid")])
`]);
  assert.equal(out.trim(), "2.5 [True, True, True, False]");
});
