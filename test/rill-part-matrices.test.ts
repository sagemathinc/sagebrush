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
