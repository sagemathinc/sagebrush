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

// (what R 4.5.3 prints: arguments that write their names, and random ones after set.seed(1), in the order of the help
// page and reversed)
const IN_ORDER: [string, string][] = [
  [`invisible(solve(a = { cat("a "); matrix(c(4,1,2,1,5,3,2,3,6),3) }, b = { cat("b "); 1:3 }, tol = { cat("tol "); 0 }))`,
    `a b tol`],
  [`invisible(solve(tol = { cat("tol "); 0 }, b = { cat("b "); 1:3 }, a = { cat("a "); matrix(c(4,1,2,1,5,3,2,3,6),3) }))`,
    `a b tol`],
  [`invisible(\`chol2inv\`(x = { cat("x "); chol(matrix(c(4,1,2,1,5,3,2,3,6),3)) }, size = { cat("size "); 2 }))`,
    `x size`],
  [`invisible(\`chol2inv\`(size = { cat("size "); 2 }, x = { cat("x "); chol(matrix(c(4,1,2,1,5,3,2,3,6),3)) }))`,
    `x size`],
  [`invisible(det(x = { cat("x "); matrix(c(4,1,2,1,5,3,2,3,6),3) }))`,
    `x`],
  [`invisible(determinant(x = { cat("x "); matrix(c(4,1,2,1,5,3,2,3,6),3) }, logarithm = { cat("logarithm "); FALSE }))`,
    `x logarithm`],
  [`invisible(determinant(logarithm = { cat("logarithm "); FALSE }, x = { cat("x "); matrix(c(4,1,2,1,5,3,2,3,6),3) }))`,
    `x logarithm`],
  [`invisible(diag(x = { cat("x "); 5 }, nrow = { cat("nrow "); 2 }, ncol = { cat("ncol "); 3 }))`,
    `x nrow ncol`],
  [`invisible(diag(ncol = { cat("ncol "); 3 }, nrow = { cat("nrow "); 2 }, x = { cat("x "); 5 }))`,
    `x nrow ncol`],
  [`invisible(diag(x = { cat("x "); c(a = 5, b = 6) }, names = { cat("names "); FALSE }))`,
    `x`],
  [`invisible(diag(names = { cat("names "); FALSE }, x = { cat("x "); c(a = 5, b = 6) }))`,
    `x`],
  [`invisible(\`diag<-\`(x = { cat("x "); matrix(c(4,1,2,1,5,3,2,3,6),3) }, value = { cat("value "); 1:3 }))`,
    `x value`],
  [`invisible(\`diag<-\`(value = { cat("value "); 1:3 }, x = { cat("x "); matrix(c(4,1,2,1,5,3,2,3,6),3) }))`,
    `x value`],
  [`invisible(eigen(x = { cat("x "); matrix(c(4,1,2,1,5,3,2,3,6),3) }, symmetric = { cat("symmetric "); TRUE }, only.values = { cat("only.values "); TRUE }))`,
    `x symmetric only.values`],
  [`invisible(eigen(only.values = { cat("only.values "); TRUE }, symmetric = { cat("symmetric "); TRUE }, x = { cat("x "); matrix(c(4,1,2,1,5,3,2,3,6),3) }))`,
    `x symmetric only.values`],
  [`diag(names = { cat("names "); FALSE }, x = { cat("x "); matrix(1:4, 2, dimnames = list(c('a', 'b'), c('a', 'b'))) })`,
    `x names [1] 1 4
`],
  [`diag(ncol = { cat("ncol "); 2 }, nrow = { cat("nrow "); 1 })`,
    `nrow ncol      [,1] [,2]
[1,]    1    0
`],
  [`diag(names = stop('never'), 1:2)`,
    `     [,1] [,2]
[1,]    1    0
[2,]    0    2
`],
  [`diag(names = stop('never'), nrow = 2)`,
    `     [,1] [,2]
[1,]    1    0
[2,]    0    1
`],
  [`tryCatch(\`diag<-\`(value = stop('never'), 1:3), error = function(e) cat('error\\n'))`,
    `error
`],
  [`set.seed(1); solve(a = matrix(rnorm(9), 3), b = rnorm(3))`,
    `[1]  1.1566199 -0.3183784  1.9019868
`],
  [`set.seed(1); solve(b = rnorm(3), a = matrix(rnorm(9), 3))`,
    `[1]  1.1566199 -0.3183784  1.9019868
`],
  [`set.seed(1); \`chol2inv\`(x = matrix(rnorm(9), 3), size = 2 + (runif(1) > 0.5))`,
    `         [,1]      [,2]
[1,] 62.27433 23.453991
[2,] 23.45399  9.210192
`],
  [`set.seed(1); \`chol2inv\`(size = 2 + (runif(1) > 0.5), x = matrix(rnorm(9), 3))`,
    `         [,1]      [,2]
[1,] 62.27433 23.453991
[2,] 23.45399  9.210192
`],
  [`set.seed(1); as.numeric(determinant(x = matrix(rnorm(9), 3), logarithm = runif(1) > 0.5)$modulus)`,
    `[1] 1.590488
`],
  [`set.seed(1); as.numeric(determinant(logarithm = runif(1) > 0.5, x = matrix(rnorm(9), 3))$modulus)`,
    `[1] 1.590488
`],
  [`set.seed(1); diag(x = rnorm(1), nrow = 2 + (runif(1) > 0.5), ncol = 2 + (runif(1) > 0.5))`,
    `           [,1]       [,2]       [,3]
[1,] -0.6264538  0.0000000  0.0000000
[2,]  0.0000000 -0.6264538  0.0000000
[3,]  0.0000000  0.0000000 -0.6264538
`],
  [`set.seed(1); diag(ncol = 2 + (runif(1) > 0.5), nrow = 2 + (runif(1) > 0.5), x = rnorm(1))`,
    `           [,1]       [,2]       [,3]
[1,] -0.6264538  0.0000000  0.0000000
[2,]  0.0000000 -0.6264538  0.0000000
[3,]  0.0000000  0.0000000 -0.6264538
`],
  [`set.seed(1); diag(x = c(a = rnorm(1), b = 6), names = runif(1) > 0.5)`,
    `           [,1] [,2]
[1,] -0.6264538    0
[2,]  0.0000000    6
`],
  [`set.seed(1); diag(names = runif(1) > 0.5, x = c(a = rnorm(1), b = 6))`,
    `           [,1] [,2]
[1,] -0.6264538    0
[2,]  0.0000000    6
`],
  [`set.seed(1); \`diag<-\`(x = matrix(rnorm(9), 3), value = rnorm(3))`,
    `           [,1]       [,2]      [,3]
[1,] -0.3053884  1.5952808 0.4874291
[2,]  0.1836433  1.5117812 0.7383247
[3,] -0.8356286 -0.8204684 0.3898432
`],
  [`set.seed(1); \`diag<-\`(value = rnorm(3), x = matrix(rnorm(9), 3))`,
    `           [,1]       [,2]      [,3]
[1,] -0.3053884  1.5952808 0.4874291
[2,]  0.1836433  1.5117812 0.7383247
[3,] -0.8356286 -0.8204684 0.3898432
`],
  [`set.seed(1); eigen(x = crossprod(matrix(rnorm(9), 3)), symmetric = runif(1) > 0.5, only.values = runif(1) > 0.5)$values`,
    `[1] 3.5239523 1.5898832 0.4515081
`],
  [`set.seed(1); eigen(only.values = runif(1) > 0.5, symmetric = runif(1) > 0.5, x = crossprod(matrix(rnorm(9), 3)))$values`,
    `[1] 3.5239523 1.5898832 0.4515081
`],
];

test("the order in which arguments are evaluated is R's", { timeout: 120000 }, () => {
  const r = rill(IN_ORDER.map(([code]) => `${code}\ncat("\\n----\\n")`).join("\n"));
  assert.equal(r.stderr, "");
  const printed = r.stdout.split("\n----\n").map((s) => s.replace(/ +$/gm, "").trim());
  IN_ORDER.forEach(([code, want], i) => assert.equal(printed[i], want.trim(), code));
});

test("a data frame with a list on its diagonal is refused by print(), not a Python exception", { timeout: 120000 }, () => {
  const r = rill("x <- `diag<-`(data.frame(a = 1:2, b = 3:4), list(1)); length(x$a); x");
  assert.equal(r.stdout, "[1] 2\n");
  assert.match(r.stderr, /doesn't support printing a data frame with a column that is a list yet/);
});

test("a complex number with NA in one part counts as NA", { timeout: 120000 }, () => {
  const r = rill(`z <- complex(real = NA, imaginary = 1); solve(diag(2) + 0i, c(z, 1)); solve(matrix(c(1i, z, 3, 4), 2), 1:2)\n`);
  assert.deepEqual([r.stdout, r.stderr], [`[1] NA NA
[1] NA NA
`, ""]);
});

test("a fitted model with a renamed element is refused in a sentence", { timeout: 120000 }, () => {
  for (const name of ["coefficients", "residuals", "rank", "fitted.values", "qr", "df.residual", "terms"]) {
    const r = rill(`fit <- lm(mpg ~ wt, mtcars); names(fit)[names(fit) == "${name}"] <- "z"; summary(fit)\n`);
    assert.deepEqual([r.stdout, r.stderr], ["", `Error: Sagebrush's R doesn't support summary() of a fitted model without its ${name} yet\n`]);
  }
  for (const name of ["residuals", "coefficients", "aliased", "sigma", "df", "r.squared", "adj.r.squared"]) {
    const r = rill(`s <- summary(lm(mpg ~ wt, mtcars)); names(s)[names(s) == "${name}"] <- "z"; s\n`);
    assert.deepEqual([r.stdout, r.stderr], ["", `Error: Sagebrush's R doesn't support printing the summary of a fitted model without its ${name} yet\n`]);
  }
});

// (R finds the missing argument inside the method, so its header names that)
test("a missing first argument is an error of the method", { timeout: 120000 }, () => {
  for (const [name, frames, argument] of [["mean", "mean -> mean.default", "x"], ["solve", "solve -> solve.default", "a"],
    ["det", "det -> determinant -> determinant.matrix", "x"], ["qr", "qr", "x"]]) {
    const r = rill(`h <- function() ${name}()\nh()\n`), method = frames.split(" ").pop();
    assert.equal(r.stderr, `Error in ${method}() : argument "${argument}" is missing, with no default\nCalls: h -> ${frames}\n`);
  }
});
