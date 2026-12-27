import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// matrix(), t(), the products, rowSums() and its like, triangles and positions (lib/_rill/parts/matrices, written from
// public documentation; rill-tests/basis/matrices has the basis of each step): the author's own tests, run in the
// engine on Rill's values; the order in which arguments are evaluated; functions found by name; printing; and the
// measured memory. What a test expects of Rill's output is what R 4.5.3 printed for the same program.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-parts", "matrices");
const rill = (src: string) => spawnSync(process.execPath, [CLI, "--rill", "-c", src], { encoding: "utf8", timeout: 100000 });
const same = (src: string, want: string) => {
  const r = rill(src);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, want);
};

test("the author's tests", { timeout: 400000 }, () => {
  const r = spawnSync(process.execPath, [CLI, join(DIR, "test_matrices.py"), "--few"], { encoding: "utf8", timeout: 380000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("cases of CASES.md run: 62 of 80"), r.stdout);
  assert.match(r.stdout, /odd values: \d+ calls, 0 Python exceptions/);
  assert.ok(r.stdout.includes("checks passed 948, failed 0"), r.stdout);
});

test("arguments are evaluated in R's order", { timeout: 120000 }, () => same(`m <- matrix(1:4,2)
\`matrix\`(data={cat("data ");1:4}, nrow={cat("nrow ");2}, ncol={cat("ncol ");2}, byrow={cat("byrow ");TRUE}, dimnames={cat("dimnames ");NULL})
m <- matrix(1:4,2)
\`matrix\`(dimnames={cat("dimnames ");NULL}, byrow={cat("byrow ");TRUE}, ncol={cat("ncol ");2}, nrow={cat("nrow ");2}, data={cat("data ");1:4})
m <- matrix(1:4,2)
\`kronecker\`(X={cat("X ");1:2}, Y={cat("Y ");1:2}, FUN={cat("FUN ");"*"}, make.dimnames={cat("mk ");TRUE})
m <- matrix(1:4,2)
\`kronecker\`(make.dimnames={cat("mk ");TRUE}, FUN={cat("FUN ");"*"}, Y={cat("Y ");1:2}, X={cat("X ");1:2})
m <- matrix(1:4,2)
\`kronecker\`(X={cat("X ");1:2}, Y={cat("Y ");1:2}, FUN={cat("FUN ");"paste"}, make.dimnames={cat("mk ");TRUE}, sep={cat("sep ");"-"})
m <- matrix(1:4,2)
\`kronecker\`(sep={cat("sep ");"-"}, make.dimnames={cat("mk ");TRUE}, FUN={cat("FUN ");"paste"}, Y={cat("Y ");1:2}, X={cat("X ");1:2})
m <- matrix(1:4,2)
\`rowSums\`(x={cat("x ");m}, na.rm={cat("na ");TRUE}, dims={cat("dims ");1})
m <- matrix(1:4,2)
\`rowSums\`(dims={cat("dims ");1}, na.rm={cat("na ");TRUE}, x={cat("x ");m})
m <- matrix(1:4,2)
\`colSums\`(x={cat("x ");m}, na.rm={cat("na ");TRUE}, dims={cat("dims ");1})
m <- matrix(1:4,2)
\`colSums\`(dims={cat("dims ");1}, na.rm={cat("na ");TRUE}, x={cat("x ");m})
m <- matrix(1:4,2)
\`rowMeans\`(x={cat("x ");m}, na.rm={cat("na ");TRUE}, dims={cat("dims ");1})
m <- matrix(1:4,2)
\`rowMeans\`(dims={cat("dims ");1}, na.rm={cat("na ");TRUE}, x={cat("x ");m})
m <- matrix(1:4,2)
\`colMeans\`(x={cat("x ");m}, na.rm={cat("na ");TRUE}, dims={cat("dims ");1})
m <- matrix(1:4,2)
\`colMeans\`(dims={cat("dims ");1}, na.rm={cat("na ");TRUE}, x={cat("x ");m})
m <- matrix(1:4,2)
\`lower.tri\`(x={cat("x ");m}, diag={cat("diag ");TRUE})
m <- matrix(1:4,2)
\`lower.tri\`(diag={cat("diag ");TRUE}, x={cat("x ");m})
m <- matrix(1:4,2)
\`upper.tri\`(x={cat("x ");m}, diag={cat("diag ");TRUE})
m <- matrix(1:4,2)
\`upper.tri\`(diag={cat("diag ");TRUE}, x={cat("x ");m})
m <- matrix(1:4,2)
\`row\`(x={cat("x ");m}, as.factor={cat("f ");TRUE})
m <- matrix(1:4,2)
\`row\`(as.factor={cat("f ");TRUE}, x={cat("x ");m})
m <- matrix(1:4,2)
\`col\`(x={cat("x ");m}, as.factor={cat("f ");TRUE})
m <- matrix(1:4,2)
\`col\`(as.factor={cat("f ");TRUE}, x={cat("x ");m})
m <- matrix(1:4,2)
\`slice.index\`(x={cat("x ");m}, MARGIN={cat("M ");1})
m <- matrix(1:4,2)
\`slice.index\`(MARGIN={cat("M ");1}, x={cat("x ");m})
m <- matrix(1:4,2)
\`crossprod\`(x={cat("x ");m}, y={cat("y ");m})
m <- matrix(1:4,2)
\`crossprod\`(y={cat("y ");m}, x={cat("x ");m})
m <- matrix(1:4,2)
\`tcrossprod\`(x={cat("x ");m}, y={cat("y ");m})
m <- matrix(1:4,2)
\`tcrossprod\`(y={cat("y ");m}, x={cat("x ");m})
m <- matrix(1:4,2)
\`%x%\`(X={cat("X ");1:2}, Y={cat("Y ");1:2})
m <- matrix(1:4,2)
\`%x%\`(Y={cat("Y ");1:2}, X={cat("X ");1:2})
`, `data nrow ncol byrow dimnames      [,1] [,2]
[1,]    1    2
[2,]    3    4
data nrow ncol byrow dimnames      [,1] [,2]
[1,]    1    2
[2,]    3    4
X Y mk FUN [1] 1 2 2 4
X Y mk FUN [1] 1 2 2 4
X Y mk FUN sep [1] "1-1" "1-2" "2-1" "2-2"
X Y mk FUN sep [1] "1-1" "1-2" "2-1" "2-2"
x dims na [1] 4 6
x dims na [1] 4 6
x dims na [1] 3 7
x dims na [1] 3 7
x dims na [1] 2 3
x dims na [1] 2 3
x dims na [1] 1.5 3.5
x dims na [1] 1.5 3.5
x diag      [,1]  [,2]
[1,] TRUE FALSE
[2,] TRUE  TRUE
x diag      [,1]  [,2]
[1,] TRUE FALSE
[2,] TRUE  TRUE
x diag       [,1] [,2]
[1,]  TRUE TRUE
[2,] FALSE TRUE
x diag       [,1] [,2]
[1,]  TRUE TRUE
[2,] FALSE TRUE
f x      [,1] [,2]
[1,] 1    1${"   "}
[2,] 2    2${"   "}
Levels: 1 2
f x      [,1] [,2]
[1,] 1    1${"   "}
[2,] 2    2${"   "}
Levels: 1 2
f x      [,1] [,2]
[1,] 1    2${"   "}
[2,] 1    2${"   "}
Levels: 1 2
f x      [,1] [,2]
[1,] 1    2${"   "}
[2,] 1    2${"   "}
Levels: 1 2
x M      [,1] [,2]
[1,]    1    1
[2,]    2    2
x M      [,1] [,2]
[1,]    1    1
[2,]    2    2
x y      [,1] [,2]
[1,]    5   11
[2,]   11   25
y x      [,1] [,2]
[1,]    5   11
[2,]   11   25
x y      [,1] [,2]
[1,]   10   14
[2,]   14   20
y x      [,1] [,2]
[1,]   10   14
[2,]   14   20
X Y [1] 1 2 2 4
X Y [1] 1 2 2 4
`));

test("kronecker() finds a function by its name, and rep() repeats its operands", { timeout: 120000 }, () => same(`f <- function(x, y) x * 10 + y
kronecker(1:2, 1:3, "f"); kronecker(1:2, 1:3, f)
paste <- function(x, y) x; kronecker(1:2, 3, "+")
kronecker(c("a", "b"), 1:2, function(x, y) x, make.dimnames = TRUE)
g <- function() { h <- function(x, y) x; tryCatch(kronecker(1:2, 1, "h"), error = function(e) cat(conditionMessage(e), "\\n")) }; g()
kronecker(factor(c("u", "v")), 1:2, function(x, y) { print(class(x)); as.integer(x) + y })
kronecker(as.Date("2024-01-01"), 1:2, function(x, y) { print(x); y })
`, `[1] 11 12 13 21 22 23
[1] 11 12 13 21 22 23
[1] 4 5
[1] "a" "a" "b" "b"
object 'h' of mode 'function' was not found${" "}
[1] "factor"
[1] 2 3 3 4
[1] "2024-01-01" "2024-01-01"
[1] 1 2
`));

test("matrices whose dimnames have names, of nine rows, and as wide as the line", { timeout: 120000 }, () => same(`m <- matrix(1:4, 2, dimnames = list(row = c("a", "b"), col = c("x", "y"))); m; t(m); m %*% m; m + 0.5
matrix(1:4, 2, dimnames = list(cylinder = c("4", "6"), NULL))
matrix(c("a", NA), 1, dimnames = list(NULL, letter = c("p", "q")))
apply(m, c(2, 1), function(v) v * 2); apply(m, 1, sum)
matrix(1:9, 9); matrix(1:18 * 1000, 9)
matrix(1:5, 1, 5, dimnames = list(NULL, c("xxxxxxxxxxxxxx", "xxxxxxxxxxxxxx", "xxxxxxxxxxxxxx", "xxxxxxxxxxxxxx", "xxxxxxxxxxxxxxx"))); matrix(1:5, 1, 5, dimnames = list(NULL, c("xxxxxxxxxxxxxx", "xxxxxxxxxxxxxx", "xxxxxxxxxxxxxx", "xxxxxxxxxxxxxx", "xxxxxxxxxxxxxx")))
matrix(0, 0, 2, dimnames = list(r = NULL, g = c("a", "b"))); matrix(0, 2, 0, dimnames = list(r = c("a", "b"), g = NULL))
`, `   col
row x y
  a 1 3
  b 2 4
   row
col a b
  x 1 2
  y 3 4
   col
row  x  y
  a  7 15
  b 10 22
   col
row   x   y
  a 1.5 3.5
  b 2.5 4.5
${"        "}
cylinder [,1] [,2]
       4    1    3
       6    2    4
      letter
       p   q${" "}
  [1,] "a" NA
   row
col a b
  x 2 4
  y 6 8
a b${" "}
4 6${" "}
      [,1]
 [1,]    1
 [2,]    2
 [3,]    3
 [4,]    4
 [5,]    5
 [6,]    6
 [7,]    7
 [8,]    8
 [9,]    9
      [,1]  [,2]
 [1,] 1000 10000
 [2,] 2000 11000
 [3,] 3000 12000
 [4,] 4000 13000
 [5,] 5000 14000
 [6,] 6000 15000
 [7,] 7000 16000
 [8,] 8000 17000
 [9,] 9000 18000
     xxxxxxxxxxxxxx xxxxxxxxxxxxxx xxxxxxxxxxxxxx xxxxxxxxxxxxxx
[1,]              1              2              3              4
     xxxxxxxxxxxxxxx
[1,]               5
     xxxxxxxxxxxxxx xxxxxxxxxxxxxx xxxxxxxxxxxxxx xxxxxxxxxxxxxx xxxxxxxxxxxxxx
[1,]              1              2              3              4              5
      g
r      a b
   g
r${"  "}
  a
  b
`));

test("what is refused", { timeout: 120000 }, () => {
  for (const [src, why] of [
    ["colMeans(mtcars[1:3])", "as.matrix()"],
    ['sd <- function(x, y) x; kronecker(1:2, 1, "sd")', "a function by its name, sd, which both R and this program have"],
    ["slice.index(matrix(1:4, 2), TRUE)", "MARGIN given as logical values or a factor"],
    ['apply(matrix(1:4, 2, dimnames = list(a = NULL, b = NULL)), 1, range)', "apply() with more than one value"],
  ]) {
    const r = rill(src);
    assert.equal(r.stdout, "", src);
    assert.ok(r.stderr.includes("doesn't support " + why), r.stderr);
  }
});

test("§8.5: the measured peak of each function stays within its reservation", { timeout: 300000 }, () => {
  const r = spawnSync("python3", ["-I", join(DIR, "memory.py")], { encoding: "utf8", timeout: 280000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /within the reservation/);
});

// (what R 4.5.3 prints: arguments that write their names, and random ones after set.seed(1), in the order of the help
// page and reversed)
const IN_ORDER: [string, string][] = [
  [`set.seed(1); matrix(data = rnorm(6), nrow = 2 + (runif(1) > 0.5), byrow = runif(1) > 0.5)`,
    `           [,1]       [,2]
[1,] -0.6264538  1.5952808
[2,]  0.1836433  0.3295078
[3,] -0.8356286 -0.8204684
`],
  [`set.seed(1); matrix(byrow = runif(1) > 0.5, nrow = 2 + (runif(1) > 0.5), data = rnorm(6))`,
    `           [,1]       [,2]
[1,] -0.6264538  1.5952808
[2,]  0.1836433  0.3295078
[3,] -0.8356286 -0.8204684
`],
  [`set.seed(1); crossprod(x = matrix(rnorm(9), 3), y = matrix(rnorm(9), 3))`,
    `           [,1]       [,2]       [,3]
[1,]  0.1431761 -0.9575608 -0.7635209
[2,] -0.3088906 -2.6437842 -0.8514043
[3,]  1.1917947 -1.2902641  0.5095877
`],
  [`set.seed(1); crossprod(y = matrix(rnorm(9), 3), x = matrix(rnorm(9), 3))`,
    `           [,1]       [,2]       [,3]
[1,]  0.1431761 -0.9575608 -0.7635209
[2,] -0.3088906 -2.6437842 -0.8514043
[3,]  1.1917947 -1.2902641  0.5095877
`],
  [`set.seed(1); tcrossprod(x = matrix(rnorm(9), 3), y = matrix(rnorm(9), 3))`,
    `           [,1]       [,2]       [,3]
[1,] -0.8216434 -4.4880209  2.0104151
[2,] -0.2939617 -0.4640860  1.1391232
[3,]  0.7390276  0.5444816 -0.7052911
`],
  [`set.seed(1); tcrossprod(y = matrix(rnorm(9), 3), x = matrix(rnorm(9), 3))`,
    `           [,1]       [,2]       [,3]
[1,] -0.8216434 -4.4880209  2.0104151
[2,] -0.2939617 -0.4640860  1.1391232
[3,]  0.7390276  0.5444816 -0.7052911
`],
  [`set.seed(1); \`%*%\`(matrix(rnorm(9), 3), matrix(rnorm(9), 3))`,
    `           [,1]        [,2]      [,3]
[1,]  2.7930481 -2.59556567 0.4623740
[2,]  0.7298920 -0.01328322 0.6832710
[3,] -0.7607129  2.98393189 0.5942747
`],
  [`set.seed(1); \`%x%\`(X = rnorm(2), Y = rnorm(2))`,
    `[1]  0.5234827 -0.9993697 -0.1534576  0.2929627
`],
  [`set.seed(1); \`%x%\`(Y = rnorm(2), X = rnorm(2))`,
    `[1]  0.5234827 -0.9993697 -0.1534576  0.2929627
`],
  [`set.seed(1); kronecker(X = rnorm(2), Y = rnorm(2), make.dimnames = runif(1) > 0.5)`,
    `[1]  0.5234827 -0.9993697 -0.1534576  0.2929627
`],
  [`set.seed(1); kronecker(make.dimnames = runif(1) > 0.5, Y = rnorm(2), X = rnorm(2))`,
    `[1]  0.5234827 -0.9993697 -0.1534576  0.2929627
`],
  [`set.seed(1); rowSums(x = matrix(rnorm(9), 3), na.rm = runif(1) > 0.5, dims = 1 + 0 * runif(1))`,
    `[1]  1.456256  1.251476 -1.080316
`],
  [`set.seed(1); rowSums(dims = 1 + 0 * runif(1), na.rm = runif(1) > 0.5, x = matrix(rnorm(9), 3))`,
    `[1]  1.456256  1.251476 -1.080316
`],
  [`set.seed(1); colSums(x = matrix(rnorm(9), 3), na.rm = runif(1) > 0.5, dims = 1 + 0 * runif(1))`,
    `[1] -1.278439  1.104320  1.801535
`],
  [`set.seed(1); colSums(dims = 1 + 0 * runif(1), na.rm = runif(1) > 0.5, x = matrix(rnorm(9), 3))`,
    `[1] -1.278439  1.104320  1.801535
`],
  [`set.seed(1); rowMeans(x = matrix(rnorm(9), 3), na.rm = runif(1) > 0.5, dims = 1 + 0 * runif(1))`,
    `[1]  0.4854187  0.4171586 -0.3601052
`],
  [`set.seed(1); rowMeans(dims = 1 + 0 * runif(1), na.rm = runif(1) > 0.5, x = matrix(rnorm(9), 3))`,
    `[1]  0.4854187  0.4171586 -0.3601052
`],
  [`set.seed(1); colMeans(x = matrix(rnorm(9), 3), na.rm = runif(1) > 0.5, dims = 1 + 0 * runif(1))`,
    `[1] -0.4261464  0.3681067  0.6005117
`],
  [`set.seed(1); colMeans(dims = 1 + 0 * runif(1), na.rm = runif(1) > 0.5, x = matrix(rnorm(9), 3))`,
    `[1] -0.4261464  0.3681067  0.6005117
`],
  [`set.seed(1); lower.tri(x = matrix(rnorm(9), 3), diag = runif(1) > 0.5)`,
    `      [,1]  [,2]  [,3]
[1,] FALSE FALSE FALSE
[2,]  TRUE FALSE FALSE
[3,]  TRUE  TRUE FALSE
`],
  [`set.seed(1); lower.tri(diag = runif(1) > 0.5, x = matrix(rnorm(9), 3))`,
    `      [,1]  [,2]  [,3]
[1,] FALSE FALSE FALSE
[2,]  TRUE FALSE FALSE
[3,]  TRUE  TRUE FALSE
`],
  [`set.seed(1); upper.tri(x = matrix(rnorm(9), 3), diag = runif(1) > 0.5)`,
    `      [,1]  [,2]  [,3]
[1,] FALSE  TRUE  TRUE
[2,] FALSE FALSE  TRUE
[3,] FALSE FALSE FALSE
`],
  [`set.seed(1); upper.tri(diag = runif(1) > 0.5, x = matrix(rnorm(9), 3))`,
    `      [,1]  [,2]  [,3]
[1,] FALSE  TRUE  TRUE
[2,] FALSE FALSE  TRUE
[3,] FALSE FALSE FALSE
`],
  [`set.seed(1); row(x = matrix(rnorm(6), 2 + (runif(1) > 0.5)), as.factor = runif(1) > 0.5)`,
    `     [,1] [,2] [,3]
[1,]    1    1    1
[2,]    2    2    2
`],
  [`set.seed(1); row(as.factor = runif(1) > 0.5, x = matrix(rnorm(6), 2 + (runif(1) > 0.5)))`,
    `     [,1] [,2] [,3]
[1,]    1    1    1
[2,]    2    2    2
`],
  [`set.seed(1); col(x = matrix(rnorm(6), 2 + (runif(1) > 0.5)), as.factor = runif(1) > 0.5)`,
    `     [,1] [,2] [,3]
[1,]    1    2    3
[2,]    1    2    3
`],
  [`set.seed(1); col(as.factor = runif(1) > 0.5, x = matrix(rnorm(6), 2 + (runif(1) > 0.5)))`,
    `     [,1] [,2] [,3]
[1,]    1    2    3
[2,]    1    2    3
`],
  [`set.seed(1); slice.index(x = matrix(rnorm(6), 2 + (runif(1) > 0.5)), MARGIN = 1 + (runif(1) > 0.5))`,
    `     [,1] [,2]
[1,]    1    1
[2,]    2    2
[3,]    3    3
`],
  [`set.seed(1); slice.index(MARGIN = 1 + (runif(1) > 0.5), x = matrix(rnorm(6), 2 + (runif(1) > 0.5)))`,
    `     [,1] [,2]
[1,]    1    1
[2,]    2    2
[3,]    3    3
`],
];

test("the order in which arguments are evaluated is R's", { timeout: 120000 }, () => {
  const r = rill(IN_ORDER.map(([code]) => `${code}\ncat("\\n----\\n")`).join("\n"));
  assert.equal(r.stderr, "");
  const printed = r.stdout.split("\n----\n").map((s) => s.replace(/ +$/gm, "").trim());
  IN_ORDER.forEach(([code, want], i) => assert.equal(printed[i], want.trim(), code));
});

// (as R 4.5.3 prints them)
test("kronecker() keeps names and values paired, also through do.call()", { timeout: 120000 }, () => {
  const r = rill(`x <- c(1.234, 5.678, 9.1011); y <- c(20.5, 3.25, 1); m <- matrix(c(4, 1, 2, 1, 5, 3, 2, 3, 6), 3)
kronecker(Y = c(1, 10), 1:2, '-')
kronecker(FUN = '-', 1:2, c(1, 10))
do.call(kronecker, list(Y = c(1, 10), 1:2, '-'))
do.call('kronecker', list(FUN = 'paste', 1:2, c('a', 'b'), sep = '-'))
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout.replace(/ +$/gm, ""), `[1]  0 -9  1 -8
[1]  0 -9  1 -8
[1]  0 -9  1 -8
[1] "1-a" "1-b" "2-a" "2-b"
`);
});

// (as R 4.5.3 prints them)
test("a complex number with NA in one part is NA in products and sums, and is kept by t()", { timeout: 120000 }, () => {
  const r = rill(`x <- matrix(c(1i, complex(real = NA, imaginary = 1), 3, 4+1i), 2)
rowSums(x); colMeans(x); c(1, 2) %*% x; x %x% 1i; Im(t(x)); colSums(x, na.rm = TRUE)
`);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, `[1] 3+1i   NA
[1]       NA 3.5+0.5i
     [,1]  [,2]
[1,]   NA 11+2i
      [,1]  [,2]
[1,] -1+0i  0+3i
[2,]    NA -1+4i
     [,1] [,2]
[1,]    1    1
[2,]    0    1
[1] 0+1i 7+1i
`);
});

// (R 4.5.3 prints them without their names: a fitted model as "Call: NULL" and "No coefficients")
test("t() of a list with a class is refused, and a fitted model without names isn't an exception", { timeout: 120000 }, () => {
  for (const call of ["t(fit)", "t(summary(fit))", "summary(t(fit))", "t(qr(diag(2)))", "t(eigen(diag(2)))"]) {
    const r = rill(`fit <- lm(mpg ~ wt, mtcars)\n${call}\n`);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /^Error: Sagebrush's R doesn't support t\(\) of this kind of value yet/);
  }
  for (const [call, message] of [["names(fit) <- NULL; fit", "a fitted model whose elements have no names"],
    ["names(fit) <- NULL; summary(fit)", "a fitted model whose elements have no names"],
    ["names(fit)[1] <- \"z\"; fit", "printing a fitted model without its coefficients"]]) {
    const r = rill(`fit <- lm(mpg ~ wt, mtcars)\n${call}\n`);
    assert.equal(r.stdout, "");
    assert.ok(r.stderr.includes(`doesn't support ${message} yet`), r.stderr);
  }
});
