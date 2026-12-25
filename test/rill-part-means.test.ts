import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// mean(), weighted.mean(), fivenum() and summary() of numbers and logical values (lib/_rill/parts/means, written from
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
  assert.ok(r.stdout.includes("checks passed 15338, failed 0; odd argument combinations 55000"), r.stdout);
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

test("summary(x, digits =) gives signif()'s digits, also where signif() itself refuses", { timeout: 120000 }, () => {
  const r = rill(`x <- c(60.35, 18.2, -47.6, 3.75)
all(as.numeric(summary(x, digits = 2)) == signif(as.numeric(summary(x)), 2))
summary(ToothGrowth$len, digits = 4)
summary(1.23e-20, digits = 2)[["Mean"]]
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, `[1] TRUE
   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.${" "}
   4.20   13.08   19.25   18.81   25.28   33.90${" "}
[1] 1.2e-20
`);
});

test("complex means are refused, and a factor's mean is NA with a warning", { timeout: 120000 }, () => {
  const r = rill(`mean(factor(3))\nmean(c(1+2i, 3))\n`);
  assert.equal(r.stdout, "[1] NA\n");
  assert.match(r.stderr, /mean\(\) needs numbers or logical values, so the result is NA/);
  assert.match(r.stderr, /doesn't support mean\(\) of complex numbers yet/);
});

test("§8.5: the measured peak of each function stays within its reservation", { timeout: 300000 }, () => {
  const r = spawnSync("python3", ["-I", join(DIR, "memory.py")], { encoding: "utf8", timeout: 280000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /within the reservation/);
});
