import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Font weights (fontweight=, weight=, set_fontweight, fontdict, rcParams): bold text was drawn in the regular weight.
const TEST = __dirname + "/../../test/";
const run = (file: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + file], { encoding: "utf8" });

test("a text's weight, its defaults and errors are Matplotlib 3.11.1's (test/mpl_text_weights.out is its output)", () => {
  assert.equal(run("mpl_text_weights.py"), readFileSync(TEST + "mpl_text_weights.out", "utf8"));
});

test("bold titles, labels, texts, tick labels, legends and figure titles are drawn bold, and measured as bold", () => {
  assert.equal(run("mpl_text_weights_drawn.py"), readFileSync(TEST + "mpl_text_weights_drawn.out", "utf8"));
});

test("one text's weight properties after another, titles let go by a figure cleared, tables' fitting and the errors are Matplotlib 3.11.1's", () => {
  assert.equal(run("mpl_text_weight_rules.py"), readFileSync(TEST + "mpl_text_weight_rules.out", "utf8"));
});
