import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Large inputs R 4.5.3 has no comparable answer for (it runs out of memory, or stops on a missing size): Rill refuses
// them in words, soon, and before it builds anything (lib/_rill/combn.py, tri.py, everyday.py).

const CLI = __dirname + "/../src/cli.js";

test("combn, row and modifyList refuse what is too large", { timeout: 300000 }, () => {
  const forms: [string, string][] = [
    ["combn(2e9, 1e9)", "invalid 'ncol' value (too large or NA)"],
    ["combn(60, 30, sum)", "invalid 'ncol' value (too large or NA)"],
    // (R 4.5.3 warns of the count that fits no integer besides the error)
    ["combn(60, 30)", "In combn(60, 30) : NAs introduced by coercion to integer range"],
    ["combn(2e9, 1e9, sum)", "A vector of 1000000000 integers needs about"],
    ["combn(20000, 10000, simplify = FALSE)", "combn() with more than 2147483647 combinations"],
    ["row(matrix(0, 1e9, 0), as.factor = TRUE)", "row(as.factor = TRUE) of a matrix without elements"],
    ["l <- list(a = 1); for (i in 1:40) l <- list(a = l, b = l); modifyList(l, list(a = 1))",
      "modifyList() of lists with more than 1000000 elements in all"],
    // (a Python int() of an infinity would end the program)
    ...["Inf, 1", "1, -Inf", "0, Inf", "NA, Inf", "3e9, 1", "-3e9, 1", "1e300, 1"].map((at): [string, string] =>
      ["matrix(1:4, 2)[cbind(" + at + ")]", "a matrix subscript past the integer range"]),
    ["m <- matrix(1:4, 2); m[cbind(Inf, 1)] <- 9L", "[<- with a matrix of coordinates"],
  ];
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(forms.map(([f]) => f + "\n"))) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  for (const [i, [out, err, status]] of (JSON.parse(r.stdout) as [string, string, number][]).entries()) {
    assert.equal(out, "", forms[i][0]);
    assert.equal(status, 1, forms[i][0]);
    assert.ok(err.includes(forms[i][1]), forms[i][0] + ": " + err);
  }
});

// combn(n, 0) is one combination of nothing: none of the n elements is made (2e9 of them would need tens of gigabytes).
// Many names removed by modifyList() take one pass, not one each.
test("combn of nothing from many, and modifyList removing many, are immediate", { timeout: 120000 }, () => {
  const forms: [string, string][] = [
    ["print(dim(combn(2e9, 0)))", "[1] 0 1\n"],
    ["print(typeof(combn(2e9, 0)))", '[1] "integer"\n'],
    ["print(combn(2e9, 0, simplify = FALSE))", "[[1]]\ninteger(0)\n\n"],
    ["print(combn(2e9, 0, length))", "[1] 0\n"],
    ["n <- 200000; x <- as.list(1:n); names(x) <- paste0('a', 1:n); v <- rep(list(NULL), n - 1); names(v) <- names(x)[-n]; " +
      "print(modifyList(x, v))", "$a200000\n[1] 200000\n\n"],
  ];
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(forms.map(([f]) => f + "\n"))) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 100000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  for (const [i, got] of (JSON.parse(r.stdout) as [string, string, number][]).entries())
    assert.deepEqual(got, [forms[i][1], "", 0], forms[i][0]);
});

// A long separator, line end or missing-value text multiplies with the rows: the text is reserved before it is built
// (lib/_rill/writetab.py), so the refusal is soon and a file that would have been written is not there.
test("write.table and write.csv refuse text beyond the memory budget, leaving no file", { timeout: 300000 }, () => {
  const long = 's <- paste(rep("x", 1e6), collapse = "")\n';
  const forms = [
    'write.csv(data.frame(a = 1:1e5, b = 2), "big.csv", eol = s)',
    'write.table(data.frame(a = 1:1e5), sep = s)',
    'write.csv(data.frame(a = rep(NA, 1e5)), na = s)',
    'write.table(matrix(0, 0, 1e5), sep = s)',
    // (the columns' own room, though nothing is written)
    'write.table(matrix(0, 0, 1e7), col.names = FALSE)',
  ];
  const dir = mkdtempSync(join(tmpdir(), "rill-writetab-"));
  try {
    const src = "import json, os, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(forms.map((f) => long + f + "\n"))) + ")\n" +
      "out = [[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]\n" +
      "print(json.dumps([out, os.path.exists('big.csv')]))\n";
    const r = spawnSync(process.execPath, [CLI, "-c", src], { cwd: dir, encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
    assert.equal(r.status, 0, r.stderr);
    const [cases, left] = JSON.parse(r.stdout) as [[string, string, number][], boolean];
    for (const [i, [out, err, status]] of cases.entries()) {
      // the header is written before `na` is looked at, as in R
      assert.equal(out, i === 2 ? '"","a"\n' : "", forms[i]);
      assert.equal(status, 1, forms[i]);
      assert.ok(err.includes("Not enough memory for this computation."), forms[i] + ": " + err);
    }
    assert.equal(left, false, "big.csv");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
