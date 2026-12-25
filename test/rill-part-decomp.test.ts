import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

// qr() and its family, svd(), chol(), backsolve(), norm(), rcond(), kappa() and eigen() above size 2
// (lib/_rill/parts/decomp, written from public documentation; rill-tests/basis/decomp has the basis of each step):
// the author's own tests, run in the engine on Rill's values; when arguments are evaluated; how the results print;
// what is refused; and the measured memory.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-parts", "decomp");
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
  // (--few: the shorter loops; without it test_decomp.py runs them all)
  const parts = [["cases", "pages", "choices", "round2", "round3", "round4"], ["round5", "round6", "round7", "attributes"], ["odd", "accuracy"]];
  await Promise.all(parts.map((names) => t.test(names.join(" "), { timeout: 400000 }, async () => {
    const r = await run(process.execPath, [CLI, join(DIR, "test_decomp.py"), ...names, "--few"]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /\d+ checks passed, 0 failed/, r.out);
  })));
});

// Each call with its arguments in the reverse order; the names in the order in which R 4.5.3 evaluated them.
const ORDER: [string, string, string][] = [
  ["qr", "LAPACK = FALSE, tol = 1e-7, x = m", "x LAPACK tol"],
  ["qr.coef", "y = y, qr = q", "qr y"],
  ["qr.fitted", "k = 2, y = y, qr = q", "qr k y"],
  ["qr.resid", "y = y, qr = q", "qr y"],
  ["qr.qy", "y = y, qr = q", "qr y"],
  ["qr.qty", "y = y, qr = q", "qr y"],
  ["qr.Q", "Dvec = c(1,1,1), complete = TRUE, qr = q", "qr complete Dvec"],
  ["qr.R", "complete = TRUE, qr = q", "qr complete"],
  ["qr.X", "ncol = 3, complete = TRUE, qr = q", "qr ncol"],
  ["is.qr", "x = q", "x"],
  ["qr.solve", "tol = 1e-7, b = y, a = m", "a tol b"],
  ["solve.qr", "b = y, a = q", "a b"],
  ["solve", "b = y, a = q", "a b"],
  ["svd", "nv = 2, nu = 2, x = m", "x nu nv"],
  ["La.svd", "nv = 2, nu = 2, x = m", "x nu nv"],
  ["eigen", "only.values = TRUE, symmetric = TRUE, x = m", "x symmetric only.values"],
  ["chol", "tol = -1, pivot = TRUE, x = m", "x pivot tol"],
  ["backsolve", "transpose = FALSE, upper.tri = TRUE, k = 2, x = y, r = u", "r x k upper.tri transpose"],
  ["forwardsolve", "transpose = FALSE, upper.tri = FALSE, k = 2, x = y, l = t(u)", "l x k upper.tri transpose"],
  ["norm", 'type = "F", x = m', "type x"],
  ["rcond", 'uplo = "U", triangular = TRUE, norm = "O", x = m', "norm x triangular uplo"],
  ["kappa", 'LINPACK = TRUE, uplo = "U", triangular = FALSE, inv_z = m, method = "qr", norm = "1", exact = FALSE, z = m', "z norm exact method LINPACK"],
  ["chol", "tol = -1, pivot = FALSE, x = m", "x pivot tol"],
  ["kappa", 'LINPACK = TRUE, uplo = "U", triangular = FALSE, inv_z = m, method = "qr", norm = "1", exact = TRUE, z = m', "z norm exact inv_z"],
  ["kappa", 'inv_z = m, method = "qr", norm = "2", exact = TRUE, z = m', "z norm exact"],
  ["kappa", 'inv_z = m, method = "direct", exact = TRUE, z = m', "z exact"],
  ["kappa", 'LINPACK = TRUE, uplo = "U", triangular = TRUE, method = "direct", norm = "1", exact = FALSE, z = m', "z norm exact method triangular LINPACK uplo"],
  ["kappa", 'LINPACK = TRUE, uplo = "U", triangular = FALSE, method = "direct", norm = "1", z = m', "z norm method triangular"],
  ["kappa", 'LINPACK = FALSE, uplo = "U", triangular = TRUE, method = "qr", norm = "1", z = m', "z norm method LINPACK"],
  ["kappa", 'LINPACK = FALSE, uplo = "U", triangular = TRUE, method = "qr", norm = "1", z = q', "z norm LINPACK uplo"],
  ["kappa", 'LINPACK = FALSE, uplo = "U", method = "qr", norm = "1", exact = TRUE, z = q', "z exact norm"],
  ["rcond", 'uplo = "U", triangular = FALSE, norm = "O", x = m', "norm x triangular"],
  ["qr", "LAPACK = TRUE, tol = 1e-7, x = m", "x LAPACK"],
  ["qr.solve", "tol = 1e-7, b = y, a = q", "a b"],
  ["norm", 'type = "2", x = m', "type x"],
  ["eigen", "only.values = TRUE, x = m", "x only.values"],
  ["qr.fitted", "k = 0, y = y, qr = qr(m*0)", "qr k y"],
  ["qr.X", "ncol = 3, complete = FALSE, qr = q", "qr ncol"],
  ["qr.Q", "Dvec = c(1,1,1), qr = q", "qr Dvec"],
];

/** Splits `a = f(1, 2), b = 3` at the commas outside of parentheses. */
function splitArgs(s: string): string[] {
  const out = [""];
  let depth = 0;
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) out.push("");
    else out[out.length - 1] += ch;
  }
  return out.map((a) => a.trim());
}

test("arguments are evaluated when the function reads them, in R's order", { timeout: 120000 }, () => {
  const calls = ORDER.map(([f, args]) => {
    const told = splitArgs(args).map((a) => {
      const at = a.indexOf(" = ");
      return `${a.slice(0, at)} = { cat("${a.slice(0, at)} "); ${a.slice(at + 3)} }`;
    });
    return `invisible(${f}(${told.join(", ")})); cat("\\n")`;
  });
  const r = rill(`m <- matrix(c(4,1,2,1,5,3,2,3,6),3); q <- qr(m); y <- c(1,2,3); u <- chol(m)\n${calls.join("\n")}\n`);
  assert.equal(r.stderr, "");
  assert.deepEqual(r.stdout.trimEnd().split("\n").map((l, i) => `${ORDER[i]?.[0]}: ${l.trim()}`), ORDER.map(([f, , names]) => `${f}: ${names}`));
});

// (as R 4.5.3 prints them)
test("qr() and chol(pivot = TRUE) print as in R; a model matrix keeps its attributes; solve() takes a qr object", { timeout: 120000 }, () => {
  const r = rill(`m <- matrix(c(4,1,2,1,5,3,2,3,6),3)
qr(m, LAPACK = TRUE)
chol(matrix(c(4,2,2,3),2), pivot = TRUE)
x <- model.matrix(y ~ g, data.frame(y = c(1,3,2,5), g = factor(c("a","b","a","b"))))
attr(qr(x)$qr, "assign"); qr(x)$rank
all.equal(solve(qr(m), 1:3), c(0, 1/7, 3/7))
attr(chol(diag(2), pivot = 1.9+0i), "rank")
f <- function(e) cat(conditionMessage(tryCatch(e, error = function(e) e)), "\\n")
f(solve(qr(matrix(1:6, 2)))); f(solve(qr(matrix(1, 2, 2)), 1:2)); f(solve(qr(m), 1:2))
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout.replace(/ +$/gm, ""), `$qr
           [,1]      [,2]       [,3]
[1,] -7.0000000 -3.285714 -5.0000000
[2,]  0.3333333  3.194383 -0.4472136
[3,]  0.6666667  0.618034 -3.1304952

$rank
[1] 3

$qraux
[1] 1.285714 1.447214 0.000000

$pivot
[1] 3 1 2

attr(,"useLAPACK")
[1] TRUE
attr(,"class")
[1] "qr"
     [,1]     [,2]
[1,]    2 1.000000
[2,]    0 1.414214
attr(,"pivot")
[1] 1 2
attr(,"rank")
[1] 2
[1] 0 1
[1] 2
[1] TRUE
[1] 2
only square matrices can be inverted
singular matrix 'a' in 'solve'
'qr' and 'y' must have the same number of rows
`);
});

test("what is refused says so, and nothing ends in a Python exception", { timeout: 120000 }, () => {
  for (const src of ["q <- qr(diag(3)); q$pivot <- 3:1; solve(q, 1:3)", "eigen(matrix(c(1+1i, 2, 3, 4, 5, 6, 7, 8, 10), 3))",
    "qr.fitted(qr(diag(3), LAPACK = TRUE), 1:3)", "svd(matrix(c(1i, 2, 3, 4), 2))"]) {
    const r = rill(src);
    assert.notEqual(r.status, 0, src);
    assert.match(r.stderr, /Error/, src);
    assert.doesNotMatch(r.stderr, /Traceback/, src);
  }
});

test("matrices of order 60 go through the engine's product", { timeout: 120000 }, () => {
  const r = rill(`set.seed(2); a <- matrix(rnorm(3600), 60); s <- crossprod(a); e <- eigen(s); d <- svd(a)
max(abs(e$vectors %*% (e$values * t(e$vectors)) - s)) < 1e-10; max(abs(d$u %*% (d$d * t(d$v)) - a)) < 1e-11
max(abs(crossprod(chol(s)) - s)) < 1e-11; max(abs(qr.Q(qr(a)) %*% qr.R(qr(a)) - a)) < 1e-12
`);
  assert.equal(r.stdout, "[1] TRUE\n".repeat(4), r.stderr);
});

test("§8.5: the measured peak of each function stays within its reservation", { timeout: 300000 }, () => {
  const r = spawnSync("python3", ["-I", join(DIR, "memory.py")], { encoding: "utf8", timeout: 280000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /within the reservation/);
});
