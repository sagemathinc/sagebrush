import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// The exponential of a hugely negative interval end has too many digits for the memory, or, with much memory, for an
// exact end at all (2^20 bits): the enclosure from 0 is the same whichever of the two limits is met first.
const CLI = join(__dirname, "..", "src", "cli.js");

test("RIF's exp of hugely negative ends is the same enclosure on a small and on a large heap", () => {
  const src = (figure: string) => `import _capacity\n_capacity.heap_figure = lambda: ${figure}\n` +
    "print(RIF(-10^9).exp(), RIF(-10^12, -10^6).exp(), RIF(1/2 + exp(-SR(10^9))), RIF(-1000).exp())";
  const run = (figure: string) => execFileSync(process.execPath, [CLI, "--sage", "-c", src(figure)], { encoding: "utf8" }).trim();
  const want = "1.?e-19728 1.?e-19728 0.5000000000000001? 5.075958897549457?e-435";
  assert.equal(run("2^27"), want);
  assert.equal(run("2^36"), want);
});
