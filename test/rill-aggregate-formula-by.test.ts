import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// aggregate(<data frame>, <formula>, FUN) (lib/_rill/aggregate.py): R 4.5.3's aggregate.data.frame forces FUN with
// match.fun, which looks a string up in the caller's frame, then hands the formula to aggregate.formula. Rill takes
// that path only for a formula written as by; FUN is forced first; a FUN that is a string, however written or
// computed, is refused, never resolved to the builtin of that name (mean <- sum makes R's "mean" the sum). A symbol
// FUN is the caller's binding, as in R.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};
const D = 'd <- data.frame(y = 1:2, g = c("a", "a")); mean <- sum; ';

test("a string FUN, literal, from a variable or computed, is refused, never the builtin of that name", { timeout: 300000 }, () => {
  const forms = ['print(aggregate(d, y ~ g, "mean"))', 'fn <- "mean"; print(aggregate(d, y ~ g, fn))',
    'print(aggregate(d, y ~ g, FUN = ("mean")))', 'print(aggregate(d, y ~ g, paste0("me", "an")))'];
  for (const [i, [out, err, status]] of run(forms.map((f) => D + f + "\n")).entries()) {
    assert.equal(out, "", forms[i]);
    assert.equal(status, 1, forms[i]);
    assert.match(err, /doesn't support aggregate\(\) of a data frame by a formula with FUN given as a string/, forms[i]);
  }
});

test("a symbol FUN is the caller's binding, and FUN is forced before by, as R does", { timeout: 300000 }, () => {
  const res = run([
    D + "print(aggregate(d, y ~ g, mean))\n",
    'd <- data.frame(y = 1:2, g = c("a", "a")); print(aggregate(d, y ~ g, mean))\n',
    'd <- data.frame(y = 1:2); f <- sum; print(aggregate(d, by = {f <- mean; list(c("a", "a"))}, FUN = f))\n',
  ]);
  // (R 4.5.3: 3, the user's mean being sum; 1.5; and 3, FUN forced before by)
  assert.deepEqual(res.map((r) => r[0]), ["  g y\n1 a 3\n", "  g   y\n1 a 1.5\n", "  Group.1 y\n1       a 3\n"]);
});
