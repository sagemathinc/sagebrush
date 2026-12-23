import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// message() (lib/_rill/messages.py): its arguments as as.character() makes them, every element joined with
// nothing between, written to stderr with a final newline unless appendLF = FALSE; all the arguments evaluated before
// conversion, appendLF after them; arrays and tables as their elements; an invisible NULL. Expected
// outputs: the oracle's (R 4.5.3, LC_ALL=C.UTF-8), stdout and stderr each. Before this, the program failed at its
// first line: message was not implemented.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const PROGRAM = "message(\"hello\")\nmessage(\"a\", 1:3, \"b\")\nmessage(c(\"x\", \"y\"), NA, TRUE)\nmessage(1/3, \" \", 1e6, \" \", 123456789012, \" \", 1e-20)\nmessage(\"no newline\", appendLF = FALSE); message(\" then\")\nmessage(NULL); message()\nmessage(factor(c(\"u\", \"v\")))\nf <- function(n) { message(\"n is \", n); n * 2 }\nf(21)\nx <- message(\"value\"); print(x)\ncat(\"out\\n\"); message(\"err\")\nmessage(\"multi\\nline\")\nmessage(sprintf(\"%.2f\", pi))\nx <- 1; message(appendLF = {x <- 2; TRUE}, x)\nmessage(1e6, appendLF = {options(scipen = 20); TRUE}); options(scipen = 0)\nmessage(array(1:2, 2)); message(table(c(1, 2, 1)))\nf <- function(n) message(\"n = \", n, appendLF = FALSE); f(3); message(\"\")\n";
const R_OUTPUT = "[1] 42\nNULL\nout\n";
const R_ERRORS = "hello\na123b\nxyNATRUE\n0.333333333333333 1e+06 123456789012 1e-20\nno newline then\n\n\nuv\nn is 21\nvalue\nerr\nmulti\nline\n3.14\n1\n1e+06\n12\n21\nn = 3\n";
const REFUSED: [string, string][] = [
 ["message(list(1:2, 2))\n", "message() of this list"],
 ["message(\"x\", appendLF = NA)\n", "message(appendLF =) other than TRUE or FALSE"],
 ["message(\"x\", domain = NA)\n", "message(domain =)"]
];

test("message, as R", { timeout: 300000 }, () => {
  const got = run([PROGRAM, ...REFUSED.map(([p]) => p)]);
  assert.deepEqual(got[0], [R_OUTPUT, R_ERRORS, 0]);
  REFUSED.forEach(([p, what], k) => {
    const [, err, status] = got[1 + k];
    assert.equal(status, 1, p);
    assert.ok(err.includes("doesn't support " + what), p + " " + err);
  });
});

const ORDER: [string, string, string, number][] = [
  ["message(1e6,{options(scipen=20);\"!\"})\n",
   "", "1000000!\n", 0],
  ["message(1e6,{options(scipen=20);\"!\"},appendLF={options(scipen=0);TRUE})\n",
   "", "1000000!\n", 0],
  ["message(\"a\",warning(\"x\")); warnings()[[1]]\n",
   "NULL\n", "ax\nWarning message:\nx \n", 0],
  ["message(\"x\",stop(\"bad\"))\n",
   "", "Error: bad\n", 1],
];

// (an error or a warning whose call is not the program's: the message alone, everything else as it was)
const PLAIN: [string, string, string, number][] = [
  ["as.Date(c(a = 0L, b = 1L)) + matrix(1L)\n", '[1] "1970-01-02" "1970-01-03"\n',
   "Warning message:\nRecycling array of length 1 in vector-array arithmetic is deprecated.\n  Use c() or as.vector() instead. \n", 0],
  ['Reduce(mean, list("a", "b"))\n', "[1] NA\n", "Warning message:\nargument is not numeric or logical: returning NA \n", 0],
  // (R's value there is a call of its own code)
  ["x <- Map(warning, 1); warnings()[[1]]\n", "NULL\n", "Warning message:\n1 \n", 0],
  ["apply(matrix(1:4, 2), 1, seq, by = -1)\n", "", "Error: 'from' must be of length 1\n", 1],
  ["apply(matrix(1:4, 2), 1, diff, lag = 0)\n", "", "Error: 'lag' and 'differences' must be integers >= 1\n", 1],
  ['try(stop("x", call. = FALSE)); try(setNames(1:2, 1:3))\n', "",
   "Error : x\nError : 'names' attribute [3] must be the same length as the vector [2]\n", 0],
  // (nor a "Calls:" line that would list the frames of message()'s or local()'s own code)
  ['k <- function(x) stop("b"); message("a", k(1))\n', "", "Error in k(1) : b\n", 1],
  ['k <- function(x) stop("b"); local(k(1))\n', "", "Error in k(1) : b\n", 1],
  ['lapply(list("a"), mean)\n', "[[1]]\n[1] NA\n\n",
   "Warning message:\nIn mean.default(X[[i]], ...) :\n  argument is not numeric or logical: returning NA\n", 0],
];

test("an error or a warning of a function's own code is its message alone", { timeout: 300000 }, () => {
  const got = run(PLAIN.map(([p]) => p));
  PLAIN.forEach(([p, out, err, status], i) => assert.deepEqual(got[i], [out, err, status], p));
});

test("message argument order, as R 4.5.3", { timeout: 300000 }, () => {
  const got = run(ORDER.map(([p]) => p));
  ORDER.forEach(([p, out, err, status], i) => assert.deepEqual(got[i], [out, err, status], p));
});
