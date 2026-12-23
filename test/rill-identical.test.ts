import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// identical() (lib/_rill/equal.py): one type and length, the same elements and attributes (as a set), lists element
// by element; 1 and 1L differ, NA and NaN differ, NaN and NaN, 0 and -0 don't; a data frame's automatic row names
// are 1..n; two environments are identical when they are the same one; the flags at their defaults; x forced before
// y whatever the call's order; deep and shared lists; arrays and tables. Expected
// outputs: the oracle's (R 4.5.3, LC_ALL=C.UTF-8). Before this, every case here failed: identical was not implemented.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const PROGRAM = "identical(data.frame(a=1:2), data.frame(a=1:2, row.names=1:2))\nidentical(data.frame(a=1:3)[2:3,,drop=FALSE], data.frame(a=2:3, row.names=2:3))\nidentical(data.frame(a=1:2), data.frame(a=1:2))\nidentical(head(data.frame(a=1:3), 2), data.frame(a=1:2))\nidentical(c(a=1,b=2), c(a=1,b=2)); identical(c(a=1,b=2), c(b=1,a=2))\nidentical(NA, NA_real_); identical(NA_real_, NaN); identical(NaN, 0/0); identical(NA_real_, NA_real_)\nidentical(list(1, \"a\"), list(1, \"a\")); identical(list(1), list(1L))\nidentical(factor(c(\"a\",\"b\")), factor(c(\"a\",\"b\"))); identical(factor(\"a\"), \"a\")\nidentical(matrix(1:4,2), matrix(1:4,2)); identical(matrix(1:4,2), 1:4)\nidentical(NULL, NULL); identical(NULL, list()); identical(character(0), NULL)\nidentical(as.Date(\"2020-01-01\"), as.Date(\"2020-01-01\"))\nidentical(.GlobalEnv, environment())\nidentical(1, 1, num.eq = TRUE)\nx <- 1:3; y <- x; y[2] <- 2L; identical(x, y)\nidentical(c(1, 2), c(1, 2, 3))\nidentical(\"a\", \"a\"); identical(TRUE, 1)\nf <- function(a) identical(a, 2); f(2); f(3)\nidentical(list(a=1, b=list(c=\"x\")), list(a=1, b=list(c=\"x\"))); identical(list(a=1), list(b=1))\nidentical(c(x=NA), c(x=NA)); identical(letters, letters[1:26]); identical(seq(1, 3), 1:3); identical(seq(1, 3, by = 1), c(1, 2, 3))\nidentical(1, 1, num.eq = TRUE, ignore.environment = FALSE)\nif (identical(names(c(a = 1)), \"a\")) cat(\"named\\n\")\na <- 1; identical(y = {a <- 2; 1}, x = a)\nx <- y <- 1; for (i in 1:2000) { x <- list(x); y <- list(y) }; identical(x, y)\ns <- 1; for (i in 1:25) s <- list(s, s); identical(s, s)\narr <- array(1:8, c(2, 2, 2)); identical(arr, arr); tb <- table(c(1, 1, 2)); identical(tb, table(c(2, 1, 1)))\nx <- 1:3; identical(x, x[1:3]); identical(letters[1:3], c(\"a\", \"b\", \"c\"))\n";
const R_OUTPUT = "[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] FALSE\n[1] FALSE\n[1] FALSE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] FALSE\n[1] TRUE\n[1] FALSE\n[1] TRUE\n[1] FALSE\n[1] TRUE\n[1] FALSE\n[1] FALSE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] FALSE\n[1] TRUE\n[1] FALSE\n[1] TRUE\n[1] FALSE\n[1] TRUE\n[1] FALSE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] TRUE\nnamed\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n[1] TRUE\n";
const ERRORS: [string, string, string, number][] = [
 [
  "identical(1)\n",
  "",
  "Error in identical(1) : argument \"y\" is missing, with no default\n",
  1
 ],
 [
  "g <- function(v) identical(v)\ng(1)\n",
  "",
  "Error in identical(v) : argument \"y\" is missing, with no default\nCalls: g -> identical\n",
  1
 ],
 [
  "identical(print(1))\n",
  "[1] 1\n",
  "Error in identical(print(1)) : argument \"y\" is missing, with no default\n",
  1
 ],
 [
  "g <- function(x) identical(x, 1)\ng()\n",
  "",
  "Error in g() : argument \"x\" is missing, with no default\nCalls: g -> identical\n",
  1
 ],
 [
  "identical(stop(\"boom\"))\n",
  "",
  "Error in identical(stop(\"boom\")) : boom\n",
  1
 ],
 // (the same builtin; two calls are compared part by part)
 ["identical(sum, sum)\nidentical(quote(a + b), quote(a + b))\nidentical(quote(f(x = 1)), quote(f(1)))\n", "[1] TRUE\n[1] TRUE\n[1] FALSE\n", "", 0]
];
const REFUSED: [string, string][] = [
 ["identical(sum, prod)\n", "identical() of this kind of value"],
 ["identical(1+2i, 1+2i)\n", "identical() of complex values"],
 ["identical(0, -0, num.eq = FALSE)\n", "identical(num.eq =) other than TRUE"]
];

test("identical, as R", { timeout: 300000 }, () => {
  const got = run([PROGRAM, ...ERRORS.map(([p]) => p), ...REFUSED.map(([p]) => p)]);
  assert.deepEqual(got[0], [R_OUTPUT, "", 0]);
  ERRORS.forEach(([p, out, err, status], i) => assert.deepEqual(got[1 + i], [out, err, status], p));
  REFUSED.forEach(([p, what], k) => {
    const [, err, status] = got[1 + ERRORS.length + k];
    assert.equal(status, 1, p);
    assert.ok(err.includes("doesn't support " + what), p + " " + err);
  });
});

const ORDER: [string, string, string, number][] = [
  ["identical(1,1,ignore.environment={cat(\"e\");FALSE},num.eq={cat(\"q\");TRUE})\n",
   "qe[1] TRUE\n", "", 0],
  ["identical(1,1,extptr.as.ref={cat(\"r\");FALSE},ignore.srcref={cat(\"s\");TRUE},ignore.environment={cat(\"e\");FALSE},ignore.bytecode={cat(\"b\");TRUE},attrib.as.set={cat(\"a\");TRUE},single.NA={cat(\"n\");TRUE},num.eq={cat(\"q\");TRUE})\n",
   "qnabesr[1] TRUE\n", "", 0],
];

test("identical argument order, as R 4.5.3", { timeout: 300000 }, () => {
  const got = run(ORDER.map(([p]) => p));
  ORDER.forEach(([p, out, err, status], i) => assert.deepEqual(got[i], [out, err, status], p));
});
