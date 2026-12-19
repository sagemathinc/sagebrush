import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// stopifnot() (lib/_rill/assertions.py): its arguments evaluated in order, stopping at the first that is not all
// TRUE; R's messages ("is not TRUE", "are not all TRUE", a named argument's name, a long expression's first line
// and " ...."), the caller's call in the error and stopifnot (as it was called) on the "Calls:" line, an error or a
// warning in an argument under stopifnot's own call, and an invisible NULL. Expected outputs: the oracle's (R 4.5.3,
// LC_ALL=C.UTF-8). Before this, every case here failed: stopifnot was not implemented.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const PROGRAM = "r <- function(e) tryCatch(e, error = function(c) cat(\"ERR\", conditionMessage(c), \"\\n\"))\nr(stopifnot(1 == 1, 2 > 3))\nr(stopifnot(c(TRUE, FALSE)))\nr(stopifnot(1))\nr(stopifnot(NA))\nr(stopifnot(logical(0)))\nr(stopifnot(\"x must be positive\" = -1 > 0))\nr(stopifnot(c(TRUE, NA)))\nr(stopifnot(NULL))\nr(stopifnot(a = TRUE, \"b\" = FALSE))\nr(stopifnot(matrix(TRUE, 2, 2)))\nr(stopifnot(c(a = TRUE, b = FALSE)))\nx <- stopifnot(TRUE); print(x)\nstopifnot(TRUE)\nstopifnot()\nf <- function(x) { stopifnot(is.numeric(x), x > 0); x }\nf(3)\nr(f(-1))\n\nr(stopifnot(all.equal(1, 1 + 1e-10), is.numeric(\"a\")))\nr(stopifnot(c(TRUE, TRUE) & c(TRUE, FALSE) & c(TRUE, TRUE) & c(TRUE, TRUE) & c(TRUE, TRUE) & c(TRUE, TRUE)))\nr(stopifnot(is.numeric(1), {cat(\"evaluated\\n\"); FALSE}, {cat(\"not evaluated\\n\"); TRUE}))\nr(stopifnot(nchar(paste(\"a fairly long string\", \"and another fairly long string\", sep = \"\")) == 3))\ng <- function(...) stopifnot(...); g(TRUE, c(a = TRUE)); cat(\"forwarded ok\\n\")\n";
const R_OUTPUT = "ERR 2 > 3 is not TRUE \nERR c(TRUE, FALSE) are not all TRUE \nERR 1 is not TRUE \nERR NA is not TRUE \nERR x must be positive \nERR c(TRUE, NA) are not all TRUE \nERR NULL are not all TRUE \nERR b \nERR c(a = TRUE, b = FALSE) are not all TRUE \nNULL\n[1] 3\nERR x > 0 is not TRUE \nERR is.numeric(\"a\") is not TRUE \nERR c(TRUE, TRUE) & c(TRUE, FALSE) & c(TRUE, TRUE) & c(TRUE, TRUE) &  .... are not all TRUE \nevaluated\nERR { .... is not TRUE \nERR nchar(paste(\"a fairly long string\", \"and another fairly long string\",  .... is not TRUE \nforwarded ok\n";
const ERRORS: [string, string, string, number][] = [
 [
  "stopifnot(2 > 3)\n",
  "",
  "Error: 2 > 3 is not TRUE\n",
  1
 ],
 [
  "stopifnot(TRUE, stop(\"boom\"))\n",
  "",
  "Error in stopifnot(TRUE, stop(\"boom\")) : boom\n",
  1
 ],
 [
  "stopifnot(as.integer(\"a\") == 1L)\n",
  "",
  "Error: as.integer(\"a\") == 1L is not TRUE\nIn addition: Warning message:\nIn stopifnot(as.integer(\"a\") == 1L) : NAs introduced by coercion\n",
  1
 ],
 [
  "h <- function() stopifnot(is.character(1))\nh()\n",
  "",
  "Error in h() : is.character(1) is not TRUE\nCalls: h -> stopifnot\n",
  1
 ],
 [
  "f <- function(x) stopifnot(x > 0)\ng <- function(y) f(y)\ng(-1)\n",
  "",
  "Error in f(y) : x > 0 is not TRUE\nCalls: g -> f -> stopifnot\n",
  1
 ],
 [
  "f <- function(n) { stopifnot(\"n must be one number\" = length(n) == 1); n }\nf(1:2)\n",
  "",
  "Error in f(1:2) : n must be one number\nCalls: f -> stopifnot\n",
  1
 ],
 [
  "stopifnot(is.numeric(1), {cat(\"evaluated\\n\"); FALSE}, {cat(\"not evaluated\\n\"); TRUE})\n",
  "evaluated\n",
  "Error: { .... is not TRUE\n",
  1
 ],
 [
  "s <- stopifnot\nf <- function() s(FALSE)\nf()\n",
  "",
  "Error in f() : FALSE is not TRUE\nCalls: f -> s\n",
  1
 ]
];
const REFUSED: [string, string][] = [
 ["stopifnot(exprObject = quote(TRUE))\n", "stopifnot(exprObject =)"],
 ["stopifnot(TRUE, local = FALSE)\n", "stopifnot(local =)"],
 ["stopifnot(exprs = {TRUE; 1 > 2})\n", "stopifnot(exprs =)"],
 ["stopifnot(all.equal(pi, 3.14))\n", "stopifnot() of a failing all.equal()"],
 ["f <- function(...) stopifnot(...)\nf(1 > 2)\n", "stopifnot() of a failing argument not written in its call"],
 ["lapply(c(TRUE, FALSE), stopifnot)\n", "stopifnot() of a failing argument not written in its call"],
 ["do.call(\"stopifnot\", list(c(TRUE, FALSE)))\n", "stopifnot() of a failing argument not written in its call"]
];

test("stopifnot, as R", { timeout: 300000 }, () => {
  const got = run([PROGRAM, ...ERRORS.map(([p]) => p), ...REFUSED.map(([p]) => p)]);
  assert.deepEqual(got[0], [R_OUTPUT, "", 0]);
  ERRORS.forEach(([p, out, err, status], i) => assert.deepEqual(got[1 + i], [out, err, status], p));
  REFUSED.forEach(([p, what], k) => {
    const [, err, status] = got[1 + ERRORS.length + k];
    assert.equal(status, 1, p);
    assert.ok(err.includes("doesn't support " + what), p + " " + err);
  });
});
