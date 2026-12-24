import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Rill, Sagebrush's R mode: a long number with a wrong end takes time by its length. Each call once tried every split of
// its digits: 8,000 of them took 2.6 s, four times that for twice as many, and Stop couldn't end it.

const CLI = __dirname + "/../src/cli.js";

test("a long number with a wrong end is told in one pass", { timeout: 120000 }, () => {
  const src = `
import time, _rill
assert _rill.run_cell('z <- strrep("0", 200000); quiet <- function(x) suppressWarnings(x)') == 0
for call in ('stopifnot(is.na(quiet(as.numeric(paste0(z, "x")))))', 'stopifnot(is.na(quiet(as.integer(paste0(z, "x")))))',
             'stopifnot(is.na(quiet(as.numeric(paste0(z, ".", z, "x")))))', 'stopifnot(as.numeric(paste0(z, "7")) == 7)',
             'stopifnot(nchar(read.csv(text = paste0("a\\\\n", z, "x"))$a) == 200001)',
             'x <- tryCatch(quiet(sample(5, paste0(z, "x"))), error = function(e, ...) "error"); stopifnot(x == "error")'):
    t = time.perf_counter()
    status = _rill.run_cell(call)
    t = time.perf_counter() - t
    print("ok" if status == 0 and t < 10 else "%s: status %d, %.1f s" % (call, status, t))
`;
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 100000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), Array(6).fill("ok"));
});
