// Audit B1080, Rill: integer() lengths, seq with by, [[ with a logical, rep's counts and unused arguments, stop (R 4.5.3).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";

function rill(item: number, rows: [string, number, string, string][]) {
  test(`B1080 #${item} R 4.5.3`, () => {
    for (const [expr, status, stdout, stderr] of rows) {
      const run = spawnSync(process.execPath, [cli, "--rill", "-c", expr], { encoding: "utf8" });
      assert.deepEqual([run.status, run.stdout, run.stderr], [status, stdout, stderr], expr);
    }
  });
}

rill(12, [
  ['integer("x")', 1, "", 'Error in integer("x") : vector size cannot be NA/NaN\nIn addition: Warning message:\nIn integer("x") : NAs introduced by coercion\n'],
  ['integer("")', 1, "", 'Error in integer("") : vector size cannot be NA/NaN\n'],
  ["integer(0)", 0, "integer(0)\n", ""],
]);

rill(23, [
  ["seq(0,1,by=Inf)", 0, "[1] NaN\n", ""],
  ["seq(0,0,by=Inf)", 0, "[1] 0\n", ""],
  ["seq(0,1,by=0.5)", 0, "[1] 0.0 0.5 1.0\n", ""],
  ["seq(0,1,by=NA_real_)", 1, "", "Error in seq.default(0, 1, by = NA_real_) : invalid '(to - from)/by'\nCalls: seq -> seq.default\n"],
]);
rill(24, [
  ["1[[TRUE]]", 0, "[1] 1\n", ""],
  ["(1)[[NA]]", 1, "", "Error in (1)[[NA]] : subscript out of bounds\n"],
  ["integer(0)[[TRUE]]", 1, "", "Error in integer(0)[[TRUE]] : subscript out of bounds\n"],
]);
rill(25, [
  ['rep(1,"1")', 0, "[1] 1\n", ""],
  ['rep(1,"x")', 1, "", 'Error in rep(1, "x") : invalid \'times\' argument\nIn addition: Warning message:\nNAs introduced by coercion \n'],
]);
rill(26, [['stop("x")', 1, "", "Error: x\n"]]);

rill(29, [["rep(1,a=0)", 0, "[1] 1\n", ""]]);
