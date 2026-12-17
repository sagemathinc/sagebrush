import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// transform() of a data frame (lib/_rill/withdata.py transform_): each named value evaluated among the frame's
// original columns, a column of that name replaced in place and the others added in order, recycling, row names
// kept, a plain data frame returned. Expected output: the oracle's (R 4.5.3, LC_ALL=C.UTF-8).

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const PROGRAM = "df <- data.frame(a = 1:4, b = c(2.5, 3, 4, 5.5), g = c(\"x\", \"y\", \"x\", \"y\"))\nprint(transform(df, c = a * 2))\nprint(transform(df, a = a + 100, d = b / a))\nprint(transform(df, b = round(b), a = a * b))\nprint(transform(df, k = 1, h = c(TRUE, FALSE)))\nprint(transform(df, g = toupper(g)))\nstr(transform(df, n = nchar(g)))\nr <- data.frame(v = c(10, 20), row.names = c(\"p\", \"q\")); print(transform(r, w = v / 10))\nx <- 5; print(transform(df, e = a + x))\nagg <- aggregate(b ~ g, data = df, mean); print(transform(agg, b = round(b, 1)))\nprint(transform(df))\n";
const R_OUTPUT = "  a   b g c\n1 1 2.5 x 2\n2 2 3.0 y 4\n3 3 4.0 x 6\n4 4 5.5 y 8\n    a   b g        d\n1 101 2.5 x 2.500000\n2 102 3.0 y 1.500000\n3 103 4.0 x 1.333333\n4 104 5.5 y 1.375000\n     a b g\n1  2.5 2 x\n2  6.0 3 y\n3 12.0 4 x\n4 22.0 6 y\n  a   b g k     h\n1 1 2.5 x 1  TRUE\n2 2 3.0 y 1 FALSE\n3 3 4.0 x 1  TRUE\n4 4 5.5 y 1 FALSE\n  a   b g\n1 1 2.5 X\n2 2 3.0 Y\n3 3 4.0 X\n4 4 5.5 Y\n'data.frame':\t4 obs. of  4 variables:\n $ a: int  1 2 3 4\n $ b: num  2.5 3 4 5.5\n $ g: chr  \"x\" \"y\" \"x\" \"y\"\n $ n: int  1 1 1 1\n   v w\np 10 1\nq 20 2\n  a   b g e\n1 1 2.5 x 6\n2 2 3.0 y 7\n3 3 4.0 x 8\n4 4 5.5 y 9\n  g   b\n1 x 3.2\n2 y 4.2\n  a   b g\n1 1 2.5 x\n2 2 3.0 y\n3 3 4.0 x\n4 4 5.5 y\n";

test("transform() of a data frame, as R", { timeout: 300000 }, () => {
  assert.deepEqual(run([PROGRAM])[0], [R_OUTPUT, "", 0]);
});
