import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// head() and tail() of a tibble keep it a tibble (head.tbl_df and tail.tbl_df, lib/_rill/tibble.py, dispatched by
// lib/_rill/dispatch.py apply_method): the tbl_df class, automatic row names (tail's rows numbered from 1), and a
// grouped tibble's groups, as tibble 3.3.1 and dplyr 1.2.1 give them; a plain data frame's head and tail are as
// before. Expected output: the oracle's (R 4.5.3, LC_ALL=C.UTF-8).

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const PROGRAM = "library(tibble); t <- tibble(a = 1:3, b = c(2.5, 3, 4)); print(class(head(t))); print(head(t, 2)); print(tail(t, 2))\nsuppressPackageStartupMessages(library(dplyr)); g <- group_by(tibble(a = c(1, 1, 2), b = 1:3), a); print(class(head(g, 2))); print(head(g, 2)); print(tail(g, 1)); print(head(t, -1)); print(tail(t, 0))\ndf <- data.frame(a = 1:3); print(class(head(as_tibble(df), 2))); print(class(head(df, 2))); print(tail(df, 1))\n";
const R_OUTPUT = "[1] \"tbl_df\"     \"tbl\"        \"data.frame\"\n# A tibble: 2 \u00d7 2\n      a     b\n  <int> <dbl>\n1     1   2.5\n2     2   3  \n# A tibble: 2 \u00d7 2\n      a     b\n  <int> <dbl>\n1     2     3\n2     3     4\n[1] \"grouped_df\" \"tbl_df\"     \"tbl\"        \"data.frame\"\n# A tibble: 2 \u00d7 2\n# Groups:   a [1]\n      a     b\n  <dbl> <int>\n1     1     1\n2     1     2\n# A tibble: 1 \u00d7 2\n# Groups:   a [1]\n      a     b\n  <dbl> <int>\n1     2     3\n# A tibble: 2 \u00d7 2\n      a     b\n  <int> <dbl>\n1     1   2.5\n2     2   3  \n# A tibble: 0 \u00d7 2\n# \u2139 2 variables: a <int>, b <dbl>\n[1] \"tbl_df\"     \"tbl\"        \"data.frame\"\n[1] \"data.frame\"\n  a\n3 3\n";

test("head() and tail() of a tibble keep it a tibble, a grouped one grouped, as R", { timeout: 300000 }, () => {
  assert.deepEqual(run([PROGRAM])[0], [R_OUTPUT, "", 0]);
});
