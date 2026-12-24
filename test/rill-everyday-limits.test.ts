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
    ["m <- matrix(1:4, 2); m[cbind(Inf, 1)] <- 9L", "indexing an array by these coordinates"],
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
      // (`s` is known without running anything, so not even the header is written)
      assert.equal(out, "", forms[i]);
      assert.equal(status, 1, forms[i]);
      assert.ok(err.includes("Not enough memory for this computation."), forms[i] + ": " + err);
    }
    assert.equal(left, false, "big.csv");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Whatever the allowance is, a refusal comes before the file is opened, so the file is as it was; else it is complete.
// The allowances run from too little for the smallest step to enough for all, in steps of 2 percent.
test("write.table and write.csv leave the file as it was where the memory is refused", { timeout: 300000 }, () => {
  const forms = [
    'write.csv(rep(strrep("a", 100), 200), "o.csv", row.names = FALSE)',
    'write.csv(data.frame(a = 1:200, b = (1:200) / 7), "o.csv")',
    'n <- strrep("n", 50); write.table(data.frame(a = rep(NA, 200)), "o.csv", na = n)',
    'e <- c(strrep("e", 50), "\\n"); write.table(matrix(0, 200, 0), "o.csv", row.names = FALSE, eol = e)',
    'write.csv(data.frame(a = rep("\\u00e4\\"x", 300)), "o.csv")',
    'write.csv(as.data.frame(matrix(1:300, 1)), "o.csv")',
    'k <- file("o.csv"); write.csv(data.frame(a = 1:300), k)',
    'write.table(data.frame(a = 1:300), "o.csv", append = TRUE, col.names = FALSE)',
  ];
  const dir = mkdtempSync(join(tmpdir(), "rill-writecap-"));
  try {
    const src = [
      "import json, _rill",
      "from _rill import mem",
      "mem._allowance = lambda: (None, 'no memory figure')",
      "mem.SMALL_BYTES = 0",
      "def run(form, cap):",
      "    mem.UNMEASURED_OPERATION_BYTES = cap",
      "    with open('o.csv', 'w') as f: f.write('old\\n')",
      "    status = _rill.run_cases([('x', form + '\\n')])[0]['status']",
      "    with open('o.csv') as f: return status, f.read()",
      "out = []",
      "for form in json.loads(" + JSON.stringify(JSON.stringify(forms)) + "):",
      "    done = run(form, 1 << 28)",
      "    seen, cap = [], 400",
      "    while cap < 2e6:",
      "        seen.append(run(form, cap)); cap = int(cap * 1.02) + 1",
      "    refused = sum(s == (1, 'old\\n') for s in seen)",
      "    out.append([done[0], done[1] != 'old\\n', refused, len(seen) - refused - sum(s == done for s in seen), done in seen])",
      "print(json.dumps(out))",
    ].join("\n");
    const r = spawnSync(process.execPath, [CLI, "-c", src], { cwd: dir, encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
    assert.equal(r.status, 0, r.stderr);
    for (const [i, [status, wrote, refused, other, complete]] of (JSON.parse(r.stdout) as [number, boolean, number, number, boolean][]).entries()) {
      assert.deepEqual([status, wrote, other, complete], [0, true, 0, true], forms[i]);
      assert.ok(refused > 0, forms[i]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
