import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// colSums, colMeans, rowSums and rowMeans of a matrix or a data frame, colnames and rownames and their replacement
// forms (lib/_rill/rowcol.py): extended-precision sums, a mean as that sum over n without mean()'s second pass,
// the names R gives, na.rm dropping NA and NaN, and R's errors. Expected outputs: the oracle's (R 4.5.3,
// LC_ALL=C.UTF-8); the last case is one where colMeans() and mean() differ in R.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const PROGRAM = "m <- matrix(c(1L, NA, 3L, 4L, 5L, 6L), 2, dimnames = list(c(\"r1\", \"r2\"), c(\"a\", \"b\", \"c\")))\nprint(colSums(m)); print(colSums(m, na.rm = TRUE)); print(rowSums(m)); print(rowSums(m, na.rm = TRUE))\nprint(colMeans(m)); print(colMeans(m, na.rm = TRUE)); print(rowMeans(m, na.rm = TRUE))\nl <- matrix(c(TRUE, FALSE, NA, TRUE), 2); print(colSums(l)); print(colSums(l, na.rm = TRUE)); print(rowMeans(l, na.rm = TRUE))\nd <- matrix(c(1.5, NaN, NA, 2, NA, NA), 2); print(colSums(d)); print(colSums(d, na.rm = TRUE)); print(colMeans(d, na.rm = TRUE)); print(rowSums(d))\ne <- matrix(numeric(0), 0, 2); print(colSums(e)); print(colMeans(e)); print(rowSums(e))\ndf <- data.frame(x = c(1, 2, NA), y = 4:6, z = c(TRUE, FALSE, TRUE)); print(colSums(df)); print(colMeans(df, na.rm = TRUE)); print(rowSums(df)); print(rowMeans(df, na.rm = TRUE))\nrn <- data.frame(p = 1:2, q = c(0.5, 1), row.names = c(\"u\", \"v\")); print(rowSums(rn)); print(colMeans(rn))\nprint(colnames(m)); print(rownames(m)); print(colnames(df)); print(rownames(df)); print(rownames(rn)); print(colnames(matrix(1:4, 2))); print(rownames(matrix(1:4, 2)))\nm2 <- matrix(1:4, 2); colnames(m2) <- c(\"x\", \"y\"); print(m2); rownames(m2) <- c(\"first\", \"second\"); print(m2); print(colSums(m2)); colnames(m2) <- NULL; print(m2)\ndf2 <- data.frame(a = 1:2, b = 3:4); colnames(df2) <- c(\"A\", \"B\"); print(df2); rownames(df2) <- c(\"one\", \"two\"); print(df2); print(rowSums(df2))\n";
const MORE: [string, string, string, number][] = [
 [
  "flag <- FALSE; print(colSums(matrix(c(1,NA)),na.rm=flag,dims={flag <- TRUE; 1}))\n",
  "[1] 1\n",
  "",
  0
 ],
 [
  "rowSums(matrix(1:4,2),dims=NULL)\n",
  "",
  "Error in rowSums(matrix(1:4, 2), dims = NULL) : invalid 'dims'\n",
  1
 ],
 [
  "rowSums(matrix(1:4,2),na.rm=NULL)\n",
  "",
  "Error in rowSums(matrix(1:4, 2), na.rm = NULL) : invalid 'na.rm' argument\n",
  1
 ],
 [
  "print(colMeans(data.frame(x=character(0)))); print(names(colSums(data.frame()))); print(colSums(data.frame(f=factor(character(0)))))\n",
  "  x \nNaN \nNULL\nf \n0 \n",
  "",
  0
 ],
 [
  "m <- matrix(1:4,2); colnames(m) <- c(\"a\",\"b\"); colnames(m) <- NULL; print(is.null(dimnames(m))); print(m)\n",
  "[1] FALSE\n     [,1] [,2]\n[1,]    1    3\n[2,]    2    4\n",
  "",
  0
 ],
 [
  "m <- matrix(1:4,2); colnames(m) <- character(0); print(is.null(colnames(m)))\n",
  "[1] TRUE\n",
  "",
  0
 ],
 [
  "print(rowSums(matrix(numeric(0),0,5)))\n",
  "numeric(0)\n",
  "",
  0
 ],
 [
  "colSums(1:3,dims=0)\n",
  "",
  "Error in colSums(1:3, dims = 0) : \n  'x' must be an array of at least two dimensions\n",
  1
 ],
 [
  "f <- function(m) colSums(m); f(1:2)\n",
  "",
  "Error in colSums(m) : 'x' must be an array of at least two dimensions\nCalls: f -> colSums\n",
  1
 ],
 [
  "print(colSums(matrix(1:6, 2), TRUE)); print(rowMeans(dims = 1, x = matrix(c(1, NA, 3, 4), 2), na.rm = TRUE))\n",
  "[1]  3  7 11\n[1] 2 4\n",
  "",
  0
 ],
 [
  "m <- matrix(1:4, 2); rownames(m) <- character(0); print(is.null(rownames(m)))\n",
  "[1] TRUE\n",
  "",
  0
 ]
];
const REFUSED: [string, string][] = [
 [
  "`colnames<-`()\n",
  "colnames<- with arguments other than x and value"
 ],
 [
  "m <- matrix(1:4,2); colnames(m,foo=1) <- c(\"a\",\"b\")\n",
  "colnames<- with arguments other than x and value"
 ],
 [
  "d <- data.frame(x = 1:2); rownames(d) <- character(0); print(rownames(d))\n",
  "rownames<- of a data frame with a value of another length, or repeated"
 ],
 [
  "d <- data.frame(x = 1:2); colnames(d) <- character(0); print(names(d))\n",
  "colnames<- of a data frame with a value of another length"
 ],
 [
  "suppressPackageStartupMessages(library(dplyr))\ng <- group_by(tibble(a=c(1,1,2), b=1:3), a)\ncolnames(g) <- c(\"k\",\"v\")\nprint(group_vars(g))\nprint(summarise(g,n=n()))\n",
  "colnames<- of a grouped tibble"
 ],
 [
  "suppressPackageStartupMessages(library(dplyr))\ng <- group_by(tibble(a=c(1,1,2), b=1:3), a)\nrownames(g) <- c(\"x\",\"y\",\"z\")\n",
  "rownames<- of a grouped tibble"
 ]
];
const R_OUTPUT = " a  b  c \nNA  7 11 \n a  b  c \n 1  7 11 \nr1 r2 \n 9 NA \nr1 r2 \n 9 10 \n  a   b   c \n NA 3.5 5.5 \n  a   b   c \n1.0 3.5 5.5 \nr1 r2 \n 3  5 \n[1]  1 NA\n[1] 1 1\n[1] 1.0 0.5\n[1] NaN  NA  NA\n[1] 1.5 2.0 0.0\n[1] 1.5 2.0 NaN\n[1]  NA NaN\n[1] 0 0\n[1] NaN NaN\nnumeric(0)\n x  y  z \nNA 15  2 \n        x         y         z \n1.5000000 5.0000000 0.6666667 \n[1]  6  7 NA\n[1] 2.000000 2.333333 3.500000\n  u   v \n1.5 3.0 \n   p    q \n1.50 0.75 \n[1] \"a\" \"b\" \"c\"\n[1] \"r1\" \"r2\"\n[1] \"x\" \"y\" \"z\"\n[1] \"1\" \"2\" \"3\"\n[1] \"u\" \"v\"\nNULL\nNULL\n     x y\n[1,] 1 3\n[2,] 2 4\n       x y\nfirst  1 3\nsecond 2 4\nx y \n3 7 \n       [,1] [,2]\nfirst     1    3\nsecond    2    4\n  A B\n1 1 3\n2 2 4\n    A B\none 1 3\ntwo 2 4\none two \n  4   6 \n";
const ERRORS: [string, string, string, number][] = [
 [
  "colSums(1:3)\n",
  "",
  "Error in colSums(1:3) : 'x' must be an array of at least two dimensions\n",
  1
 ],
 [
  "colSums(data.frame(a = c(\"x\", \"y\")))\n",
  "",
  "Error in colSums(data.frame(a = c(\"x\", \"y\"))) : \n  'x' must be numeric or complex\n",
  1
 ],
 [
  "rowMeans(matrix(c(\"a\", \"b\"), 1))\n",
  "",
  "Error in rowMeans(matrix(c(\"a\", \"b\"), 1)) : \n  'x' must be numeric or complex\n",
  1
 ],
 [
  "colSums(matrix(1:4, 2), dims = 2)\n",
  "",
  "Error in colSums(matrix(1:4, 2), dims = 2) : invalid 'dims'\n",
  1
 ],
 [
  "m <- matrix(1:4, 2)\ncolnames(m) <- c(\"a\", \"b\", \"c\")\n",
  "",
  "Error in dimnames(x) <- dn : \n  length of 'dimnames' [2] not equal to array extent\nCalls: colnames<-\n",
  1
 ],
 [
  "m <- matrix(1:4, 2)\nrownames(m) <- \"a\"\n",
  "",
  "Error in dimnames(x) <- dn : \n  length of 'dimnames' [1] not equal to array extent\nCalls: rownames<-\n",
  1
 ],
 [
  "colMeans(data.frame(f = factor(c(\"u\", \"v\"))))\n",
  "",
  "Error in colMeans(data.frame(f = factor(c(\"u\", \"v\")))) : \n  'x' must be numeric or complex\n",
  1
 ]
];
const MEANS = "v <- c(7, -0x1.5af1d78b58c40p+66, 0x1.5af1d78b58c40p+66)\ncat(sprintf(\"%a\", c(colMeans(matrix(v)), rowMeans(matrix(v, 1)), mean(v))), sep = \"\\n\")\n";

test("colSums, colMeans, rowSums, rowMeans, colnames and rownames, as R", { timeout: 300000 }, () => {
  const got = run([PROGRAM, MEANS, ...ERRORS.map(([p]) => p)]);
  assert.deepEqual(got[0], [R_OUTPUT, "", 0]);
  assert.deepEqual(got[1], ["0x1.5555555555555p+1\n0x1.5555555555555p+1\n0x1.5555555555555p+2\n", "", 0]);
  ERRORS.forEach(([p, out, err, status], i) => assert.deepEqual(got[2 + i], [out, err, status], p));
  const more = run([...MORE.map(([p]) => p), ...REFUSED.map(([p]) => p)]);
  MORE.forEach(([p, out, err, status], i) => assert.deepEqual(more[i], [out, err, status], p));
  REFUSED.forEach(([p, what], k) => {
    const [, err, status] = more[MORE.length + k];
    assert.equal(status, 1, p);
    assert.ok(err.includes("doesn't support " + what), p + " " + err);
  });
});
