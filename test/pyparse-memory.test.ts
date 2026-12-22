import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";

// The parser's memo is forgotten behind each statement it has finished, and is
// flat (pyparse/src/pegen.ts, gen/build.py).  Before, every token's memo lived
// to the end of the parse: parsing lib/_matlab.py (478 KB) needed an 84 MiB
// heap, and starting MATLAB 88-94 MiB.  Then 32 MiB and 44 MiB, on Node 24 and
// on Node 26.  The caps below are a little above the current needs, and far
// below the old peaks.  MATLAB's start grows with its library: on Dec 5 2026,
// with lib/_matlab.py at 559 KB, the least heap that ran it 5 times in 5 was
// 52 MiB on Node 24.21 and 50 MiB on Node 26.13 (48 MiB failed every run), and
// CI ran out at 56 MiB once (#3691, run 47470316304), so its cap was 64 MiB.
// Dec 12 2026, lib/_matlab.py at 571 KB: master's start needed about 56 MiB
// (52 MiB failed 2 of 2, 56 MiB passed 1 of 2, at load about 55), so a 64 MiB
// cap left room only for host noise, and CI aborted at it with no MATLAB
// change. The cap is 80 MiB, and the cost that drives the heap, the library's
// size, has its own deterministic budget below, so growth is still caught
// without depending on how noisy the host is.
// Parsing lib/_matlab.py then needed 36 MiB on Node 24.21 (34 MiB passed once
// in 3), so its cap is 48 MiB.
const cli = __dirname + "/../src/cli.js";
const pyparse = __dirname + "/../pyparse/src/index.js";
const matlab = __dirname + "/../../lib/_matlab.py";

test("pyparse parses lib/_matlab.py under a 48 MiB heap", () => {
  const code = `const t = require(${JSON.stringify(pyparse)}).parse(require("fs").readFileSync(${JSON.stringify(matlab)}, "utf8")); console.log(t.body.length > 100)`;
  const r = spawnSync(process.execPath, ["--max-old-space-size=48", "-e", code], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual([r.status, r.stdout], [0, "true\n"], `signal ${r.signal}; ${r.stderr.slice(0, 300)}`);
});

test("MATLAB starts and runs under an 80 MiB heap", () => {
  const r = spawnSync(process.execPath, ["--max-old-space-size=80", cli, "--matlab"], { input: "x = [1 2 3];\ndisp(sum(x))\n", encoding: "utf8", timeout: 120000 });
  assert.deepEqual([r.status, r.stdout], [0, "     6\n"], `signal ${r.signal}; ${r.stderr.slice(0, 300)}`);
});

// MATLAB's start heap grows with lib/_matlab.py, the library it parses at
// start: 56 MiB at 571 KB (Dec 12 2026). This budget fails on that growth
// deterministically, before the heap cap above is near; raising it is made
// here, in review, with a measurement of the start heap at the new size.
const MATLAB_LIB_BUDGET = 640 * 1024;

test("lib/_matlab.py stays within its size budget (the MATLAB start heap's driver)", () => {
  const size = statSync(matlab).size;
  assert.ok(size <= MATLAB_LIB_BUDGET, `lib/_matlab.py is ${size} bytes, over its ${MATLAB_LIB_BUDGET}-byte budget: measure MATLAB's start heap (node --max-old-space-size=N dist/src/cli.js --matlab) and raise the budget here in review, or move code out of the file loaded at start`);
});

