import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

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
    // (a list with something in it whose text isn't written yet, or is too long: once an internal signal that escaped)
    ...["y ~ x", "data.frame(A = 1)", "list(1, sum)", "as.numeric(1:120000) * 1.5"].flatMap((v): [string, string][] => [
      ["casefold(list(" + v + "))", "casefold() of a list with this in it"],
      ["tryCatch(strtrim(list('x', " + v + "), 5), error = function(e) 1)", "strtrim() of a list with this in it"]]),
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

// system.time()'s line about an error nothing catches follows the error, as in R 4.5.3 (its times aren't a recording's to
// keep); inside try() it comes first.  And what the everyday functions refuse rather than answer wrongly.
test("system.time() of an error, and the everyday functions' refusals", { timeout: 120000 }, () => {
  const x = "x <- system.time(1) * 0 + c(1, 2, 3, 0, 0); ";
  const forms: [string, RegExp][] = [
    ['system.time(stop("no"))', /^Error in system.time\(stop\("no"\)\) : no\nTiming stopped at: \S+ \S+ \S+\n$/],
    ['f <- function() system.time(system.time(stop("no"))); f()', /^Error in .*\n(Calls: .*\n)?(Timing stopped at: .*\n){2}$/],
    ['try(system.time(stop("no"))); stop("end")', /^Timing stopped at: .*\nError in system.time\(stop\("no"\)\) : no\nError: end\n$/],
    ['try(system.time(stop("no")), silent = TRUE); f <- function() {system.time(return(1))}; f(); stop("end")',
      /^(Timing stopped at: .*\n){2}Error: end\n$/],
    [x + "print.proc_time <- function(x, ...) NextMethod(); x", /NextMethod\(\) from the program's own print.proc_time\(\)/],
    [x + "summary.proc_time <- function(object, ...) NextMethod(); summary(x)", /NextMethod\(\) from the program's own summary/],
    [x + 'as.character.proc_time <- function(x, ...) "a"; paste(x)', /calling as.character.proc_time as the program defines it/],
    [x + "as.double.proc_time <- function(x, ...) 7; as.numeric(x)", /calling as.double.proc_time as the program defines it/],
    ["arrayInd(3e9, c(4e9, 2))", /arrayInd\(\) with a subscript past R's largest integer/],
    ["arrayInd(1e300, c(10, 10))", /arrayInd\(\) with a position this large/],
    ["arrayInd(-.Machine$integer.max, c(10L, 10L))", /arrayInd\(\) with a position this large/],
    ["arrayInd(0, c(Inf, 2))", /arrayInd\(\) with a subscript past R's largest integer/],
    ["arrayInd(1, c(-Inf, 2))", /arrayInd\(\) with an extent of -Inf/],
    ["x <- matrix(0, 0, 1e5); kronecker(x, x)", /kronecker\(\) with an extent past R's largest integer/],
  ];
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(forms.map(([f]) => f + "\n"))) + ")\n" +
    "print(json.dumps([[r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 100000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  for (const [i, [err, status]] of (JSON.parse(r.stdout) as [string, number][]).entries()) {
    assert.match(err, forms[i][1], forms[i][0]);
    assert.equal(status, 1, forms[i][0]);
  }
});
