import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// An NA list name passed through do.call() or mapply()'s MoreArgs (lib/_rill/apply.py _na_tag_target): R 4.5.3 passes
// it as the argument name "NA". A closure, and the builtins that take their arguments' names as R does (c, list,
// data.frame, rbind, cbind, table), get it so (rill-tests/fuzz/test_16041.R). Any other builtin's own matching of such
// a name (ignored, matched by position, or warned about) isn't Rill's yet, so Rill refuses rather than guess: R gives
// mean(c(1, 2, 9)) = 4 with the name ignored, where taking the argument by position would give 2.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

test("an NA-named argument to another builtin is refused, never taken by position", { timeout: 300000 }, () => {
  const pre = "a <- Map(function(x) 1, NA_character_)\n";
  const forms: [string, string][] = [
    ['do.call("cumsum", Map(function(x) c(3, 1, 2), NA_character_))', "do.call() with an argument named NA to cumsum()"],
    ["mapply(mean, list(c(1, 2, 9)), MoreArgs = a)", "mapply() with an argument named NA to mean()"],
    ["mapply(head, list(1:8), MoreArgs = a, SIMPLIFY = FALSE)", "mapply() with an argument named NA to head()"],
    ['do.call("seq", Map(function(x) 2, NA_character_))', "do.call() with an argument named NA to seq()"],
    ["mapply(print, 3.14159, MoreArgs = a)", "mapply() with an argument named NA to print()"],
    ['do.call("order", a)', "do.call() with an argument named NA to order()"],
    ['(function() { fun <- cumsum; do.call("fun", a) })()', "do.call() with an argument named NA to cumsum()"],
  ];
  for (const [i, [out, err, status]] of run(forms.map(([f]) => pre + "print(" + f + ")\n")).entries()) {
    assert.equal(out, "", forms[i][0]);
    assert.equal(status, 1, forms[i][0]);
    assert.ok(err.includes(forms[i][1]), forms[i][0] + ": " + err);
  }
});

test("without an NA name the same calls run as before", { timeout: 300000 }, () => {
  const res = run(['print(do.call("cumsum", list(c(3, 1, 2))))\n', "print(mapply(mean, list(c(1, 2, 9))))\n", 'print(do.call("order", list(c(3, 1, 2))))\n']);
  // (R 4.5.3)
  assert.deepEqual(res.map((r) => r[0]), ["[1] 3 4 6\n", "[1] 4\n", "[1] 2 3 1\n"]);
});
