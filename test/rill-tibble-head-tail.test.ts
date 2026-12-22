import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// head() and tail() of a tibble keep it a tibble (head.tbl_df and tail.tbl_df, lib/_rill/tibble.py, dispatched by
// lib/_rill/dispatch.py apply_method): the tbl_df class, automatic row names (tail's rows numbered from 1), and a
// grouped tibble's groups, as tibble 3.3.1 and dplyr 1.2.1 give them; a plain data frame's head and tail are as
// before; x and n by name or position (a named n first), digits ignored by print as R does, a Date column kept a
// Date, a grouping variable that is no longer a column dropped. A tibble with a list or complex column is still
// given a data frame's head (Rill can't print such a tibble yet). Expected outputs: the oracle's (R 4.5.3,
// LC_ALL=C.UTF-8).

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const PROGRAM = "library(tibble); t <- tibble(a = 1:3, b = c(2.5, 3, 4)); print(class(head(t))); print(head(t, 2)); print(tail(t, 2))\nsuppressPackageStartupMessages(library(dplyr)); g <- group_by(tibble(a = c(1, 1, 2), b = 1:3), a); print(class(head(g, 2))); print(head(g, 2)); print(tail(g, 1)); print(head(t, -1)); print(tail(t, 0))\ndf <- data.frame(a = 1:3); print(class(head(as_tibble(df), 2))); print(class(head(df, 2))); print(tail(df, 1))\n";
const MORE: [string, string][] = [
 [
  "suppressPackageStartupMessages(library(dplyr)); g <- group_by(tibble(a=1:3,b=4:6),a); g$a <- NULL; print(head(g,2)$b); print(tail(g,2)$b)\n",
  "[1] 4 5\n[1] 5 6\n"
 ],
 [
  "library(tibble); print(head(tibble(a=1:3),2),digits=3)\n",
  "# A tibble: 2 \u00d7 1\n      a\n  <int>\n1     1\n2     2\n"
 ],
 [
  "library(tibble); print(width=40,x=head(tibble(a=1:3),2))\n",
  "# A tibble: 2 \u00d7 1\n      a\n  <int>\n1     1\n2     2\n"
 ],
 [
  "library(tibble); t <- tibble(d=as.Date(\"2024-01-01\")+0:1); print(class(head(t,1)$d)); print(tail(t,1))\n",
  "[1] \"Date\"\n# A tibble: 1 \u00d7 1\n  d         \n  <date>    \n1 2024-01-02\n"
 ],
 [
  "library(tibble); t <- tibble(a=1:3); print(tail(n=2,x=t)$a)\n",
  "[1] 2 3\n"
 ],
 [
  "library(tibble); t <- tibble(a=1:3); print(tail(t,1,n=2)$a)\n",
  "[1] 2 3\n"
 ],
 [
  "suppressPackageStartupMessages(library(dplyr)); g <- group_by(tibble(k=c(\"x\",\"y\",\"x\"), v=1:3), k); h <- head(g, 2); print(h); print(group_vars(h)); print(summarise(h, s = sum(v)))\n",
  "# A tibble: 2 \u00d7 2\n# Groups:   k [2]\n  k         v\n  <chr> <int>\n1 x         1\n2 y         2\n[1] \"k\"\n# A tibble: 2 \u00d7 2\n  k         s\n  <chr> <int>\n1 x         1\n2 y         2\n"
 ],
 [
  "library(tibble); t <- tibble(f = factor(c(\"u\",\"v\",\"u\")), n = c(1.5, NA, 3)); print(head(t, 2)); print(levels(tail(t, 1)$f))\n",
  "# A tibble: 2 \u00d7 2\n  f         n\n  <fct> <dbl>\n1 u       1.5\n2 v      NA  \n[1] \"u\" \"v\"\n"
 ],
 [
  "library(tibble); t <- tibble(a=1:5); print(nrow(head(t, -2))); print(tail(t, -3)); print(head(t, Inf)$a); print(nrow(head(t, 2.7)))\n",
  "[1] 3\n# A tibble: 2 \u00d7 1\n      a\n  <int>\n1     4\n2     5\n[1] 1 2 3 4 5\n[1] 2\n"
 ],
 [
  "suppressPackageStartupMessages(library(dplyr)); g <- group_by(tibble(k = c(1, 2, 2), z = c(1+1i, 2+2i, 3+3i)), k); print(summarise(head(g, 2), n = n())$n)\n",
  "[1] 1 1\n"
 ],
 [
  "suppressPackageStartupMessages(library(dplyr)); g <- group_by(as_tibble(list(k = c(1, 2, 2), l = list(1, 2, 3))), k); print(summarise(head(g, 2), n = n())$n); print(summarise(tail(g, 2), n = n())$n)\n",
  "[1] 1 1\n[1] 2\n"
 ]
];
const R_OUTPUT = "[1] \"tbl_df\"     \"tbl\"        \"data.frame\"\n# A tibble: 2 \u00d7 2\n      a     b\n  <int> <dbl>\n1     1   2.5\n2     2   3  \n# A tibble: 2 \u00d7 2\n      a     b\n  <int> <dbl>\n1     2     3\n2     3     4\n[1] \"grouped_df\" \"tbl_df\"     \"tbl\"        \"data.frame\"\n# A tibble: 2 \u00d7 2\n# Groups:   a [1]\n      a     b\n  <dbl> <int>\n1     1     1\n2     1     2\n# A tibble: 1 \u00d7 2\n# Groups:   a [1]\n      a     b\n  <dbl> <int>\n1     2     3\n# A tibble: 2 \u00d7 2\n      a     b\n  <int> <dbl>\n1     1   2.5\n2     2   3  \n# A tibble: 0 \u00d7 2\n# \u2139 2 variables: a <int>, b <dbl>\n[1] \"tbl_df\"     \"tbl\"        \"data.frame\"\n[1] \"data.frame\"\n  a\n3 3\n";

test("head() and tail() of a tibble keep it a tibble, a grouped one grouped, as R", { timeout: 300000 }, () => {
  const got = run([PROGRAM, ...MORE.map(([p]) => p)]);
  assert.deepEqual(got[0], [R_OUTPUT, "", 0]);
  MORE.forEach(([p, want], i) => assert.deepEqual(got[1 + i], [want, "", 0], p));
});
