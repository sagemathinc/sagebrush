import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A scatter's buffer alpha (array.array, memoryview) around drawings (test/mpl_scatter_buffer_alpha_cases.py). The
// expected readings are those Matplotlib 3.11.1 (CPython 3.14.10, NumPy 2.5.1) gave in the black-box run of the review
// of PR #6836: a view the caller releases still read; an array resized (Matplotlib's BufferError) still one alpha per
// point; an edit after a drawing not seen before the next, and then only by mapped colors; an alpha out of [0, 1] the
// drawing's ValueError, the colors as they were; a float32 buffer handed to the colormap as float32; a hidden scatter's
// buffer not read until it is shown and drawn; edges given on a mapped scatter read at each drawing (review round 2).
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = [
  "released view False ([0.5, 0.75], [0.5, 0.75])",
  "released view True ([0.5, 0.75], [0.5, 0.75])",
  "resized False ([0.25, 0.75], [0.25, 0.75])",
  "resized True ([0.25, 0.75], [0.25, 0.75])",
  "edit between drawings array False ([0.25, 0.75], [0.25, 0.75]) ([0.25, 0.75], [0.25, 0.75])",
  "edit between drawings memoryview False ([0.25, 0.75], [0.25, 0.75]) ([0.25, 0.75], [0.25, 0.75])",
  "edit between drawings array True ([0.25, 0.75], [0.25, 0.75]) ([0.5, 0.75], [0.5, 0.75])",
  "edit between drawings memoryview True ([0.25, 0.75], [0.25, 0.75]) ([0.5, 0.75], [0.5, 0.75])",
  "out of range -0.25 ValueError ([0.25, 0.75], [0.25, 0.75])",
  "out of range 1.25 ValueError ([0.25, 0.75], [0.25, 0.75])",
  "float32 array [0.0, 1.0, 0.0, 0.5]",
  "float32 memoryview [0.0, 1.0, 0.0, 0.5]",
  "hidden then shown ([0.25, 0.75], [0.25, 0.75]) ([0.625, 0.75], [0.625, 0.75])",
  "mapped edges given ([0.5, 0.75], [0.5, 0.75])",
].join("\n") + "\n";

test("scatter's buffer alpha read at the drawings as Matplotlib's", () => {
  assert.equal(run([TEST + "mpl_scatter_buffer_alpha_cases.py"]), expected);
});
