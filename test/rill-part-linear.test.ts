import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

// solve(), chol2inv(), det(), determinant(), diag(), diag<- and eigen() of size 1 and 2 (lib/_rill/parts/linear, written
// from public documentation; rill-tests/basis/linear has the basis of each step): the author's own tests, run in the
// engine on Rill's values; when arguments are evaluated; how the results print; and the measured memory.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-parts", "linear");
const rill = (src: string) => spawnSync(process.execPath, [CLI, "--rill", "-c", src], { encoding: "utf8", timeout: 100000 });

/** Runs a program without holding up the others; its output and exit status. */
function run(cmd: string, args: string[]): Promise<{ status: number | null; out: string }> {
  return new Promise((done) => {
    const p = spawn(cmd, args, { timeout: 380000 });
    let out = "";
    p.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
    p.stderr.setEncoding("utf8").on("data", (d: string) => (out += d));
    p.on("close", (status) => done({ status, out }));
  });
}

test("the author's tests", { timeout: 400000, concurrency: true }, async (t) => {
  // (--few: every 41st pair of odd values and the shorter loops; without it python3 runs them all)
  const files: [string[], string[]][] = [
    [["test_cases.py"], ["recorded cases: 118  the same: 103  only our part of the case run, and the same: [39, 41, 79, 92]"]],
    [["test_choices.py", "checks", "--few"], ["checks: 194, failed: 0 []"]],
    [["test_choices.py", "odd", "--few"], ["5132 calls with odd values, 0 Python exceptions", "failed: 0 []"]],
    [["test_round18.py"], ["checks: 20, failed: 0 []"]],
  ];
  await Promise.all(files.map(([[file, ...args], lines]) => t.test([file, ...args].join(" "), { timeout: 400000 }, async () => {
    const r = await run(process.execPath, [CLI, join(DIR, file), ...args]);
    assert.equal(r.status, 0, r.out);
    for (const line of lines) assert.ok(r.out.includes(line), `${line}\n${r.out}`);
  })));
});

test("arguments are evaluated when the function reads them, and det() refuses `logarithm` before x", { timeout: 120000 }, () => {
  const r = rill(`solve(tol = { cat("tol "); 0 }, b = { cat("b "); 1:2 }, a = { cat("a "); diag(2) })
for (i in 1:3) det(if (i == 2) break else diag(i)); i
det(diag(2), stop("never"))
det({ cat("x "); diag(2) }, logarithm = TRUE)
`);
  assert.equal(r.stdout, "a b tol [1] 1 2\n[1] 2\n[1] 1\n");
  assert.match(r.stderr, /formal argument "logarithm" matched by multiple actual arguments/);
});

// (as R 4.5.3 prints them)
test("eigen() and determinant() print, and their parts are read, as in R", { timeout: 120000 }, () => {
  const r = rill(`e <- eigen(matrix(c(2, 1, 1, 3), 2)); e; e$values; dim(e[["vectors"]])
d <- determinant(diag(c(2, 3)), logarithm = FALSE); d; d$sign
x <- diag(2); diag(x) <- c(5, 6); diag(x)[2] <- 7; x
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, `eigen() decomposition
$values
[1] 3.618034 1.381966

$vectors
          [,1]       [,2]
[1,] 0.5257311 -0.8506508
[2,] 0.8506508  0.5257311

[1] 3.618034 1.381966
[1] 2 2
$modulus
[1] 6
attr(,"logarithm")
[1] FALSE

$sign
[1] 1

attr(,"class")
[1] "det"
[1] 1
     [,1] [,2]
[1,]    5    0
[2,]    0    7
`);
});

test("a matrix of order 200 goes through the engine", { timeout: 120000 }, () => {
  const r = rill(`set.seed(1); a <- matrix(rnorm(40000), 200) + diag(200) * 20
max(abs(solve(a) %*% a - diag(200))) < 1e-10; max(abs(a %*% solve(a, 1:200) - 1:200)) < 1e-10
`);
  assert.equal(r.stdout, "[1] TRUE\n[1] TRUE\n", r.stderr);
});

test("§8.5: the measured peak of each function stays within its reservation", { timeout: 300000 }, () => {
  const r = spawnSync("python3", ["-I", join(DIR, "memory.py")], { encoding: "utf8", timeout: 280000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /within the reservation/);
});
