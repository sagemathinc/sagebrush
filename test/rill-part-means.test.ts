import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// mean(), also of complex numbers, weighted.mean(), fivenum() and summary() of numbers and logical values (lib/_rill/parts/means, written from
// public documentation; rill-tests/basis/means has the basis of each step): the author's own tests, run in the engine
// on Rill's values; when arguments are evaluated; the digits of summary(); and the measured memory.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-parts", "means");
const rill = (src: string) => spawnSync(process.execPath, [CLI, "--rill", "-c", src], { encoding: "utf8", timeout: 100000 });

test("the author's tests", { timeout: 400000 }, () => {
  const r = spawnSync(process.execPath, [CLI, join(DIR, "test_means.py")], { encoding: "utf8", timeout: 380000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("recorded results run: 316 in 71 cases; as recorded 285, kept exact instead 31"), r.stdout);
  assert.ok(r.stdout.includes("checks passed 15783, failed 0; odd argument combinations 55000"), r.stdout);
});

// (R evaluates x, then w, then na.rm once the lengths agree, and never what goes to "...")
test("arguments are evaluated when the function reads them", { timeout: 120000 }, () => {
  const r = rill(`weighted.mean(na.rm = { cat("n "); TRUE }, w = { cat("w "); 1:3 }, x = { cat("x "); 1:3 })
weighted.mean(1:3, 1:3, stop("never"))
f <- function(x, w) weighted.mean(x, w)
f(1:3); f(1:3, 3:1)
g <- function(x, w) f(x, w)
g(1:3)
mean(c(4, 6), foo = stop("never"))
weighted.mean({ cat("x "); 1:3 }, { cat("w "); 1:2 }, na.rm = { cat("n "); TRUE })
`);
  assert.match(r.stderr, /^Error in weighted\.mean/);
  assert.equal(r.stdout, "x w n [1] 2.333333\n[1] 2.333333\n[1] 2\n[1] 1.666667\n[1] 2\n[1] 5\nx w ");
});

// (13.075 and 25.275 are held a little below the half, and signif() goes by that, as its help page says; R 4.5.3 prints
// 13.08 and 25.28: rill-tests/basis/means/DIFFERENCES.md)
test("summary(x, digits =) gives signif()'s digits, for every number", { timeout: 120000 }, () => {
  const r = rill(`x <- c(60.35, 18.2, -47.6, 3.75)
all(as.numeric(summary(x, digits = 2)) == signif(as.numeric(summary(x)), 2))
summary(ToothGrowth$len, digits = 4)
summary(1.23e-20, digits = 2)[["Mean"]]
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, `[1] TRUE
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.${" "}
   4.20   13.07   19.25   18.81   25.27   33.90${" "}
[1] 1.2e-20
`);
});

test("a factor's mean is NA with a warning; only mean() takes complex numbers", { timeout: 120000 }, () => {
  const r = rill(`mean(factor(3))\nweighted.mean(c(1+2i, 3), 1:2)\n`);
  assert.equal(r.stdout, "[1] NA\n");
  assert.match(r.stderr, /mean\(\) needs numbers or logical values, so the result is NA/);
  assert.match(r.stderr, /doesn't support weighted\.mean\(\) of complex numbers yet/);
});

// (R 4.5.3 gives numbers for all three: a factor's codes, the days)
test("sapply() joins dates and time differences with at most names, no other class", { timeout: 120000 }, () => {
  for (const value of [`factor("a")`, `t(as.Date(c("2024-01-05", "2024-01-09")))`, `t(as.Date("2024-01-05"))`]) {
    const r = rill(`sapply(1:2, function(i) ${value})\n`);
    assert.deepEqual([r.stdout, r.stderr], ["", "Error: Sagebrush's R doesn't support simplifying callback results with attributes other than names yet\n"], value);
  }
});

// (as R 4.5.3 prints them, but for the last one: R's sum has lost digits there, 0+0.3336589i)
test("mean() of complex numbers", { timeout: 120000 }, () => {
  const r = rill(`mean(c(1+2i, 3)); mean(c(a = 1i, b = 2)); mean(matrix(c(1i, 2, 3, 4+4i), 2)); mean(complex(0))
mean(c(1i, NA)); mean(c(1i, NaN)); mean(c(1i, NA, NaN)); mean(c(1i, NaN, NA)); mean(c(NA, 1i), na.rm = TRUE); mean(c(NaN, 1i), na.rm = TRUE)
x <- complex(real = c(1, 2), imaginary = c(NA, 1)); mean(x); Re(mean(x)); mean(x, na.rm = TRUE); mean(NA_complex_, na.rm = TRUE)
mean(c(Inf, 1i)); mean(c(Inf, -Inf) + 1i); mean(c(1i, 2), trim = 0); mean(complex(0), trim = 0.1)
tryCatch(mean(c(1i, 2), trim = 0.1), error = function(e) cat(conditionMessage(e), "\\n"))
mean(complex(real = 0, imaginary = c(1e16, 1, -1e16)))
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout.replace(/ +$/gm, ""), `[1] 2+1i
[1] 1+0.5i
[1] 2.25+1.25i
[1] NaN+NaNi
[1] NA
[1] NaN+0.5i
[1] NA
[1] NaN+0.3333333i
[1] 0+1i
[1] 0+1i
[1] NA
[1] 1.5
[1] 2+1i
[1] NaN+NaNi
[1] Inf+0.5i
[1] NaN+1i
[1] 1+0.5i
[1] NaN+NaNi
trimmed means are not defined for complex data
[1] 0+0.3333333i
`);
});

test("§8.5: the measured peak of each function stays within its reservation", { timeout: 300000 }, () => {
  const r = spawnSync("python3", ["-I", join(DIR, "memory.py")], { encoding: "utf8", timeout: 280000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /within the reservation/);
});

// (what R 4.5.3 prints: arguments that write their names, and random ones after set.seed(1), in the order of the help
// page and reversed)
const IN_ORDER: [string, string][] = [
  [`invisible(mean(x = { cat("x "); c(1, 2, 9) }, trim = { cat("trim "); 0.4 }, na.rm = { cat("na.rm "); TRUE }))`,
    `x na.rm trim`],
  [`invisible(mean(na.rm = { cat("na.rm "); TRUE }, trim = { cat("trim "); 0.4 }, x = { cat("x "); c(1, 2, 9) }))`,
    `x na.rm trim`],
  [`invisible(mean(x = { cat("x "); c(1i, 2) }, trim = { cat("trim "); 0 }, na.rm = { cat("na.rm "); TRUE }))`,
    `x na.rm trim`],
  [`invisible(mean(na.rm = { cat("na.rm "); TRUE }, trim = { cat("trim "); 0 }, x = { cat("x "); c(1i, 2) }))`,
    `x na.rm trim`],
  [`invisible(weighted.mean(x = { cat("x "); 1:3 }, w = { cat("w "); 3:1 }, na.rm = { cat("na.rm "); TRUE }))`,
    `x w na.rm`],
  [`invisible(weighted.mean(na.rm = { cat("na.rm "); TRUE }, w = { cat("w "); 3:1 }, x = { cat("x "); 1:3 }))`,
    `x w na.rm`],
  [`invisible(fivenum(x = { cat("x "); c(3, 1, 2) }, na.rm = { cat("na.rm "); TRUE }))`,
    `x`],
  [`invisible(fivenum(na.rm = { cat("na.rm "); TRUE }, x = { cat("x "); c(3, 1, 2) }))`,
    `x`],
  [`fivenum(na.rm = { cat("na.rm "); TRUE }, x = { cat("x "); c(3, NA, 2) })`,
    `x na.rm [1] 2.0 2.0 2.5 3.0 3.0
`],
  [`fivenum(1:3, na.rm = stop('never'))`,
    `[1] 1.0 1.5 2.0 2.5 3.0
`],
  [`mean(na.rm = { cat("na.rm "); TRUE }, trim = { cat("trim "); 0.1 }, x = { cat("x "); c(1, NA, 3) })`,
    `x na.rm trim [1] 2
`],
  [`set.seed(1); mean(x = rnorm(9), trim = runif(1) / 2, na.rm = runif(1) > 0.5)`,
    `[1] 0.3335267
`],
  [`set.seed(1); mean(na.rm = runif(1) > 0.5, trim = runif(1) / 2, x = rnorm(9))`,
    `[1] 0.3335267
`],
  [`set.seed(1); mean(x = complex(real = rnorm(3), imaginary = 1), trim = -runif(1), na.rm = runif(1) > 0.5)`,
    `[1] -0.4261464+1i
`],
  [`set.seed(1); mean(na.rm = runif(1) > 0.5, trim = -runif(1), x = complex(real = rnorm(3), imaginary = 1))`,
    `[1] -0.4261464+1i
`],
  [`set.seed(1); weighted.mean(x = rnorm(4), w = runif(4), na.rm = runif(1) > 0.5)`,
    `[1] -0.2545341
`],
  [`set.seed(1); weighted.mean(na.rm = runif(1) > 0.5, w = runif(4), x = rnorm(4))`,
    `[1] -0.2545341
`],
  [`set.seed(1); fivenum(x = rnorm(5), na.rm = runif(1) > 0.5)`,
    `[1] -0.8356286 -0.6264538  0.1836433  0.3295078  1.5952808
`],
  [`set.seed(1); fivenum(na.rm = runif(1) > 0.5, x = rnorm(5))`,
    `[1] -0.8356286 -0.6264538  0.1836433  0.3295078  1.5952808
`],
];

test("the order in which arguments are evaluated is R's", { timeout: 120000 }, () => {
  const r = rill(IN_ORDER.map(([code]) => `${code}\ncat("\\n----\\n")`).join("\n"));
  assert.equal(r.stderr, "");
  const printed = r.stdout.split("\n----\n").map((s) => s.replace(/ +$/gm, "").trim());
  IN_ORDER.forEach(([code, want], i) => assert.equal(printed[i], want.trim(), code));
});

// (as R 4.5.3 prints them)
test("names and values stay paired, also through sapply() and do.call()", { timeout: 120000 }, () => {
  const r = rill(`x <- c(1.234, 5.678, 9.1011); y <- c(20.5, 3.25, 1); m <- matrix(c(4, 1, 2, 1, 5, 3, 2, 3, 6), 3)
summary(digits = 3, x)
do.call(summary, list(digits = 3, object = x))
do.call(summary, list(x, digits = 2))
do.call(mean, list(trim = 0.5, x))
sapply(list(x, y), mean, trim = 0.5)
sapply(list(1i, c(2, 4i, NA)), mean, na.rm = TRUE)
mean(na.rm = TRUE, c(1i, NA, 3))
do.call('mean', list(na.rm = TRUE, c(1i, NA, 3)))
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout.replace(/ +$/gm, ""), `   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
   1.23    3.46    5.68    5.34    7.39    9.10
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
   1.23    3.46    5.68    5.34    7.39    9.10
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.
    1.2     3.5     5.7     5.3     7.4     9.1
[1] 5.678
[1] 5.678 3.250
[1] 0+1i 1+2i
[1] 1.5+0.5i
[1] 1.5+0.5i
`);
});
