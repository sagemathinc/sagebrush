import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// tidyr's drop_na() (lib/_rill/dplyr/tidyr.py drop_na_): the rows without a missing value in the columns selected
// (all of them by default; names, ranges, -x and helpers as select() takes them). NA and NaN count, "" doesn't;
// a frame's own row names are kept, automatic ones numbered again; a tibble stays a tibble and a grouped one grouped.
// data = binds the frame, element names are kept; a matrix or data frame column (selected or not) and a renaming
// selection (a named all_of() or any_of()) are refused. Expected output: the oracle's (R 4.5.3, tidyr 1.3.2,
// LC_ALL=C.UTF-8).

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const PROGRAM = "suppressPackageStartupMessages(library(tidyr))\ndf <- data.frame(a = c(1, NA, 3, NaN), b = c(\"x\", \"y\", NA, \"\"), c = c(TRUE, FALSE, TRUE, NA))\nprint(drop_na(df))\nprint(drop_na(df, a))\nprint(drop_na(df, a, c))\nprint(drop_na(df, b:c))\nprint(drop_na(df, -a))\nprint(drop_na(df, starts_with(\"b\")))\nstr(drop_na(df))\nr <- data.frame(x = c(1L, NA, 3L), row.names = c(\"p\", \"q\", \"s\")); print(drop_na(r))\nsuppressPackageStartupMessages(library(tibble)); t <- tibble(a = c(1, NA), b = c(NA_integer_, 2L)); print(drop_na(t)); print(drop_na(t, a))\nsuppressPackageStartupMessages(library(dplyr)); g <- group_by(tibble(k = c(1, 1, 2), v = c(NA, 1, 2)), k); print(drop_na(g))\n";
const MORE: [string, string][] = [
 [
  "suppressPackageStartupMessages(library(tidyr)); d <- data.frame(x=c(1,NA,3)); print(drop_na(data=d,x)$x); print(drop_na(data=d)$x)\n",
  "[1] 1 3\n[1] 1 3\n"
 ],
 [
  "suppressPackageStartupMessages(library(tidyr)); d <- as_tibble(list(x=c(a=1,b=NA,c=3))); print(names(drop_na(d)$x))\n",
  "[1] \"a\" \"c\"\n"
 ],
 [
  "suppressPackageStartupMessages(library(tidyr)); d <- data.frame(x=c(1,NA), y=c(NA,2)); print(drop_na(d, all_of(\"x\"))); print(drop_na(d, any_of(c(\"y\", \"zz\"))))\n",
  "  x  y\n1 1 NA\n   x y\n1 NA 2\n"
 ]
];
const REFUSED: [string, string][] = [
 [
  "suppressPackageStartupMessages(library(tidyr)); d <- as_tibble(list(x=c(NA,2), m=matrix(1:2,ncol=1))); print(drop_na(d,x)$m)\n",
  "drop_na() of a frame with a matrix or data frame column"
 ],
 [
  "suppressPackageStartupMessages(library(tidyr)); d <- as_tibble(list(x=c(NA,2), y=data.frame(a=1:2,b=3:4))); print(drop_na(d,x)$y[[1]])\n",
  "drop_na() of a frame with a matrix or data frame column"
 ],
 [
  "suppressPackageStartupMessages(library(tidyr)); d <- data.frame(x=c(1,NA)); print(drop_na(d,all_of(c(y=\"x\")))$x)\n",
  "all_of() of a named vector"
 ]
];
const R_OUTPUT = "  a b    c\n1 1 x TRUE\n  a    b    c\n1 1    x TRUE\n2 3 <NA> TRUE\n  a    b    c\n1 1    x TRUE\n2 3 <NA> TRUE\n   a b     c\n1  1 x  TRUE\n2 NA y FALSE\n   a b     c\n1  1 x  TRUE\n2 NA y FALSE\n    a b     c\n1   1 x  TRUE\n2  NA y FALSE\n3 NaN      NA\n'data.frame':\t1 obs. of  3 variables:\n $ a: num 1\n $ b: chr \"x\"\n $ c: logi TRUE\n  x\np 1\ns 3\n# A tibble: 0 \u00d7 2\n# \u2139 2 variables: a <dbl>, b <int>\n# A tibble: 1 \u00d7 2\n      a     b\n  <dbl> <int>\n1     1    NA\n# A tibble: 2 \u00d7 2\n# Groups:   k [2]\n      k     v\n  <dbl> <dbl>\n1     1     1\n2     2     2\n";

test("drop_na() drops the rows with a missing value in the columns selected, as tidyr", { timeout: 300000 }, () => {
  const got = run([PROGRAM, ...MORE.map(([p]) => p), ...REFUSED.map(([p]) => p)]);
  assert.deepEqual(got[0], [R_OUTPUT, "", 0]);
  MORE.forEach(([p, want], i) => assert.deepEqual(got[1 + i], [want, "", 0], p));
  REFUSED.forEach(([p, what], k) => {
    const [out, err, status] = got[1 + MORE.length + k];
    assert.equal(status, 1, p);
    assert.ok(err.includes("doesn't support " + what), p + " " + err);
  });
});
