# Recorded results
Each block: the program, then what R 4.5.3 printed. Errors and warnings are shown as R prints them; the call in the header is the program's own.

## rowSums() and kin

### 1
```r
r <- table(mtcars$cyl, mtcars$am)
r[, "1"] / rowSums(r)
```
```
        4         6         8
0.7272727 0.4285714 0.1428571
```

### 2
```r
f <- function() stop("e")
h <- function() colSums(f())
try(h())
```
```
Error in f() : e
```

### 3
```r
x <- c(5, 7, 6, 9, 12, 10)
print(rowMeans(embed(x, 3)))
```
```
[1]  6.000000  7.333333  9.000000 10.333333
```

### 4
```r
colMeans(iris[, 1:4])
```
```
Sepal.Length  Sepal.Width Petal.Length  Petal.Width
    5.843333     3.057333     3.758000     1.199333
```

### 5
```r
write.table(rowSums(matrix(1:4, 2)))
```
```
"x"
"1" 4
"2" 6
```

### 6
```r
d <- data.frame(a=1:2,b=3:4)
r <- function(x) print(attr(x,"row.names"))
d[3,] <- colSums(d)
r(d)
```
```
[1] 1 2 3
```

### 7
```r
write.csv(colMeans(iris[, 1:4]))
```
```
"","x"
"Sepal.Length",5.84333333333333
"Sepal.Width",3.05733333333333
"Petal.Length",3.758
"Petal.Width",1.19933333333333
```

### 8
```r
r <- table(mtcars$cyl, mtcars$am)
r[order(rowSums(r)), ]
```
```

     0  1
  6  4  3
  4  3  8
  8 12  2
```

### 9
```r
s <- scale(matrix(c(1, 2, 4, 3), 2))
s / colSums(s^2)
```
```
           [,1]       [,2]
[1,] -0.7071068  0.7071068
[2,]  0.7071068 -0.7071068
attr(,"scaled:center")
[1] 1.5 3.5
attr(,"scaled:scale")
[1] 0.7071068 0.7071068
```

### 10
```r
df <- data.frame(x = 1:3, y = 4:6)
colMeans(df); sapply(df, class)
```
```
x y
2 5
        x         y
"integer" "integer"
```

### 11
```r
r <- table(mtcars$cyl, mtcars$am)
r[2, 2] <- NA
r
sum(r, na.rm = TRUE)
rowSums(r, na.rm = TRUE)
```
```

     0  1
  4  3  8
  6  4
  8 12  2
[1] 29
 4  6  8
11  4 14
```

### 12
```r
f <- function() { for (i in 1:2) { h <- function(z) { on.exit(cat("h\n")); z }; colSums(h(break)) }; i }; f()
f <- function() { for (i in 1:2) { h <- function(z) { on.exit(cat("h\n")); z }; colSums(h(next)) }; i }; f()
for (i in 1:3) { h <- function(z) { on.exit(cat("h\n")); z }; colSums(h(if (i == 2) break else matrix(1:4, 2))) }; i
```
```
h
[1] 1
h
h
[1] 2
h
h
[1] 2
```

### 13
```r
s <- scale(matrix(c(1, 2, 4, 4), 2))
colMeans(s)
```
```
[1]   0 NaN
```

### 14
```r
d <- data.frame(a=1:3)
d[2:5,"a"] <- 0L
apply(d,1,sum)
rowSums(d)
d <- data.frame(a=1:3)
apply(d,1,sum)
rowSums(d)
```
```
1 2 3 4 5
1 0 0 0 0
1 2 3 4 5
1 0 0 0 0
[1] 1 2 3
[1] 1 2 3
```

### 15
```r
rowSums(matrix(1:6, 2)); colMeans(matrix(1:6, 2))
```
```
[1]  9 12
[1] 1.5 3.5 5.5
```

### 16
```r
rowSums(array(1:8, c(2, 2, 2)), stop("d"))
```
```
Error in rowSums(array(1:8, c(2, 2, 2)), stop("d")) : d
```

### 17
```r
m <- matrix(1:6, nrow = 2)
apply(m, 1, sum)
apply(m, 2, mean)
rowSums(m)
colMeans(m)
```
```
[1]  9 12
[1] 1.5 3.5 5.5
[1]  9 12
[1] 1.5 3.5 5.5
```

### 18
```r
d <- data.frame(a=1:2)
d[4,"a"] <- 9L
d
apply(d,1,function(v) v)
rowSums(d)
sapply(d, length)
```
```
   a
1  1
2  2
3 NA
4  9
 1  2  3  4
 1  2 NA  9
 1  2  3  4
 1  2 NA  9
a
4
```

### 19
```r
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- as.data.frame.matrix(t2)
d$total <- rowSums(d)
rownames(d)
```
```
[1] "a" "b" "c"
```

### 20
```r
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- as.data.frame.matrix(t2)
d$total <- rowSums(d)
d
```
```
  u v total
a 0 1     1
b 2 1     3
c 0 1     1
```

## crossprod(), kronecker(), products

### 21
```r
crossprod(1:3, 1)
```
```
Error: non-conformable arguments
```

### 22
```r
crossprod(1, 1:3)
crossprod(matrix(1:3, 1), 1:2)
tcrossprod(1:3, matrix(1:6, 2))
tcrossprod(1:3, 1:2)
```
```
     [,1] [,2] [,3]
[1,]    1    2    3
     [,1] [,2]
[1,]    1    2
[2,]    2    4
[3,]    3    6
     [,1] [,2]
[1,]   22   28
     [,1] [,2]
[1,]    1    2
[2,]    2    4
[3,]    3    6
```

### 23
```r
kronecker(1:2, 1:2, "nosuch")
```
```
Error: object 'nosuch' of mode 'function' was not found
```

### 24
```r
crossprod(NA, NaN); crossprod(NaN, NA); tcrossprod(NA, NaN); NA %*% NaN; crossprod(c(NA, 1), c(1, NaN)); crossprod(c(NaN, 1), c(1, NA)); crossprod(c(NaN, NA))
```
```
     [,1]
[1,]  NaN
     [,1]
[1,]   NA
     [,1]
[1,]   NA
     [,1]
[1,]   NA
     [,1]
[1,]   NA
     [,1]
[1,]  NaN
     [,1]
[1,]  NaN
```

### 25
```r
for (i in 1:2) { kronecker(break, 1) }; i
```
```
[1] 1
```

### 26
```r
crossprod(matrix(1:6, 2))
tcrossprod(matrix(1:6, 2))
crossprod(matrix(1:6, 2), matrix(1:4, 2))
```
```
     [,1] [,2] [,3]
[1,]    5   11   17
[2,]   11   25   39
[3,]   17   39   61
     [,1] [,2]
[1,]   35   44
[2,]   44   56
     [,1] [,2]
[1,]    5   11
[2,]   11   25
[3,]   17   39
```

### 27
```r
kronecker(1:2, 3, function(...) ..1 + ..2)
```
```
[1] 4 5
```

### 28
```r
# Manual section #Index-matrices-1
# The two indicator matrices for the preceding case's block design.
Xb <- matrix(c(1, 1, 0, 0, 0, 0, 1, 1), nrow = 4)
Xv <- matrix(c(1, 0, 1, 0, 0, 1, 0, 1), nrow = 4)
N <- crossprod(Xb, Xv)
# Observe the result.
N
```
```
     [,1] [,2]
[1,]    1    1
[2,]    1    1
```

### 29
```r
kronecker(1:2, 3, function(a, b, k) a + b + k, k = 1)
```
```
[1] 5 6
```

### 30
```r
kronecker(1:2, 3, function(k, key, y) k + key * y, k = 5)
```
```
[1]  8 11
```

### 31
```r
f <- function() { kronecker(return(5), 1); 6 }; f()
```
```
[1] 5
```

### 32
```r
tryCatch(kronecker(1, stop("b")), error = function(e, ...) cat(conditionMessage(e), "\n"))
```
```
b
```

### 33
```r
tryCatch({print(kronecker(1:2, 1:3))}, error = function(e) cat(conditionMessage(e), "\n"))
```
```
[1] 1 2 3 2 4 6
```

### 34
```r
tryCatch(kronecker(warning("w"), 1), warning = function(w, ...) cat(conditionMessage(w), "\n"))
```
```
w
```

### 35
```r
tryCatch({print(kronecker())}, error = function(e) cat(conditionMessage(e), "\n"))
```
```
argument "X" is missing, with no default
```

### 36
```r
tryCatch({print(kronecker(1:2, 1:2, "+"))}, error = function(e) cat(conditionMessage(e), "\n"))
```
```
[1] 2 3 3 4
```

### 37
```r
tryCatch({print(kronecker(1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
```
```
argument "Y" is missing, with no default
```

### 38
```r
tryCatch({print(kronecker(1:2, 1:2, `*`))}, error = function(e) cat(conditionMessage(e), "\n"))
```
```
[1] 1 2 2 4
```

### 39
```r
tryCatch({print(kronecker("a", "b", paste))}, error = function(e) cat(conditionMessage(e), "\n"))
```
```
[1] "a b"
```

### 40
```r
tryCatch({print(kronecker(NULL, 1))}, error = function(e) cat(conditionMessage(e), "\n"))
```
```
attempt to set an attribute on NULL
```

## triangles, row(), col()

### 41
```r
print(lower.tri("a", TRUE))
```
```
     [,1]
[1,] TRUE
```

### 42
```r
print(upper.tri(list(1,2), TRUE))
```
```
      [,1]
[1,]  TRUE
[2,] FALSE
```

### 43
```r
v <- row(matrix(0, 2, 3), as.factor = "TRUE"); print(v)
```
```
     [,1] [,2] [,3]
[1,] 1    1    1
[2,] 2    2    2
Levels: 1 2
```

### 44
```r
M <- matrix(1:6, 2)
print(M[col(M) == 1])
```
```
[1] 1 2
```

### 45
```r
print(lower.tri(5, diag = TRUE))
```
```
     [,1]
[1,] TRUE
```

### 46
```r
S <- matrix(1:9, 3)
print(S[upper.tri(S)])
```
```
[1] 4 7 8
```

### 47
```r
m <- matrix(c(1,2,3,4), 2)
print(row(m) == col(m)); print(row(m) - col(m)); print(abs(row(m) - col(m))); print(row(m) + 10 * col(m))
```
```
      [,1]  [,2]
[1,]  TRUE FALSE
[2,] FALSE  TRUE
     [,1] [,2]
[1,]    0   -1
[2,]    1    0
     [,1] [,2]
[1,]    0    1
[2,]    1    0
     [,1] [,2]
[1,]   11   21
[2,]   12   22
```

### 48
```r
print(col(matrix(0, 2, 12)))
```
```
     [,1] [,2] [,3] [,4] [,5] [,6] [,7] [,8] [,9] [,10] [,11] [,12]
[1,]    1    2    3    4    5    6    7    8    9    10    11    12
[2,]    1    2    3    4    5    6    7    8    9    10    11    12
```

### 49
```r
print(lower.tri(1:3, TRUE))
```
```
     [,1]
[1,] TRUE
[2,] TRUE
[3,] TRUE
```

### 50
```r
O <- array(1:3, 3)
print(upper.tri(O, TRUE))
```
```
      [,1]
[1,]  TRUE
[2,] FALSE
[3,] FALSE
```

### 51
```r
tryCatch({ row() }, error = function(e) cat(conditionMessage(e), "\n"))
```
```
argument "x" is missing, with no default
```

### 52
```r
tryCatch({ col() }, error = function(e) cat(conditionMessage(e), "\n"))
```
```
argument "x" is missing, with no default
```

### 53
```r
print(lower.tri("a", diag = TRUE))
```
```
     [,1]
[1,] TRUE
```

### 54
```r
E0 <- matrix(0, 0, 3)
print(upper.tri(E0, diag = TRUE))
```
```
     [,1] [,2] [,3]
```

### 55
```r
m <- matrix(c(1,2,3,4), 2)
x <- m; x[row(x) == col(x)] <- NA; print(x)
```
```
     [,1] [,2]
[1,]   NA    3
[2,]    2   NA
```

### 56
```r
tryCatch({ print(col()) }, error = function(e) cat(conditionMessage(e), "\n"))
```
```
argument "x" is missing, with no default
```

### 57
```r
S <- matrix(1:9, 3)
print(S[lower.tri(S)])
```
```
[1] 2 3 6
```

### 58
```r
S <- matrix(1:9, 3)
print(upper.tri(S, diag = 1))
```
```
      [,1]  [,2] [,3]
[1,]  TRUE  TRUE TRUE
[2,] FALSE  TRUE TRUE
[3,] FALSE FALSE TRUE
```

### 59
```r
tryCatch({ row(matrix(0, 0, 2)) }, error = function(e) cat(conditionMessage(e), "\n"))
```
```
     [,1] [,2]
```

### 60
```r
tryCatch({ col(stop('x'), NA) }, error = function(e) cat(conditionMessage(e), "\n"))
```
```
missing value where TRUE/FALSE needed
```

## matrix(), t()

### 61
```r
m <- matrix(1:4, 2)
m[5]
```
```
[1] NA
```

### 62
```r
t(combn(4, 2))
```
```
     [,1] [,2]
[1,]    1    2
[2,]    1    3
[3,]    1    4
[4,]    2    3
[5,]    2    4
[6,]    3    4
```

### 63
```r
m <- matrix(1:6, 2); m[, 2]
```
```
[1] 3 4
```

### 64
```r
1:3 %*% 1:3
1:3 %*% t(1:3)
matrix(1:6, 2) %*% 1:3
```
```
     [,1]
[1,]   14
     [,1] [,2] [,3]
[1,]    1    2    3
[2,]    2    4    6
[3,]    3    6    9
     [,1]
[1,]   22
[2,]   28
```

### 65
```r
matrix(1:4, nrow = 2)
```
```
     [,1] [,2]
[1,]    1    3
[2,]    2    4
```

### 66
```r
m <- matrix(1:4, 2, dimnames = list(rows = c("a", "b"), cols = c("x", "y")))
t(m)
t(t(m))
n <- matrix(1:4, 2, dimnames = list(rows = NULL, cols = NULL))
t(n)
dimnames(t(n))
```
```
    rows
cols a b
   x 1 2
   y 3 4
    cols
rows x y
   a 1 3
   b 2 4
      rows
cols   [,1] [,2]
  [1,]    1    2
  [2,]    3    4
$cols
NULL

$rows
NULL
```

### 67
```r
matrix(1i, 2, 2) %% 1:8
```
```
Error: unimplemented complex operation
```

### 68
```r
m <- matrix(1:6, 2)
dim(t(m)); m * 2
```
```
[1] 3 2
     [,1] [,2] [,3]
[1,]    2    6   10
[2,]    4    8   12
```

### 69
```r
m <- matrix(1:6, 2)
m[-2147483647.5, 1]
```
```
[1] 1 2
```

### 70
```r
m <- matrix(1:4, 2)
t(m); dim(m); m %*% m
```
```
     [,1] [,2]
[1,]    1    2
[2,]    3    4
[1] 2 2
     [,1] [,2]
[1,]    7   15
[2,]   10   22
```

### 71
```r
matrix(7)
matrix(1:3)
```
```
     [,1]
[1,]    7
     [,1]
[1,]    1
[2,]    2
[3,]    3
```

### 72
```r
m <- matrix(1:6, nrow = 2)
m
dim(m)
t(m)
```
```
     [,1] [,2] [,3]
[1,]    1    3    5
[2,]    2    4    6
[1] 2 3
     [,1] [,2]
[1,]    1    2
[2,]    3    4
[3,]    5    6
```

### 73
```r
matrix(1:4, 2)[[5]]
```
```
Error in matrix(1:4, 2)[[5]] : subscript out of bounds
```

### 74
```r
t(matrix(1:6, 2, dimnames = list(c("a", "b"), c("x", "y", "z"))))
t(1:3)
```
```
  a b
x 1 2
y 3 4
z 5 6
     [,1] [,2] [,3]
[1,]    1    2    3
```

### 75
```r
matrix(1:2, nrow = 0)
```
```
Error in matrix(1:2, nrow = 0) : data is too long
```

### 76
```r
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))); (m + 1) %*% m; t(m * 2); t(m) %*% (m > 1)
```
```
   x  y
a 10 22
b 13 29
  a b
x 2 4
y 6 8
  x y
x 2 3
y 4 7
```

### 77
```r
matrix(1, NaN, 2)
```
```
Error in matrix(1, NaN, 2) : invalid 'nrow' value (too large or NA)
```

### 78
```r
m <- matrix(1:4, 2); m > 2; m == t(m); m != 2L; m <= c(1, 4); 3 >= m
```
```
      [,1] [,2]
[1,] FALSE TRUE
[2,] FALSE TRUE
      [,1]  [,2]
[1,]  TRUE FALSE
[2,] FALSE  TRUE
      [,1] [,2]
[1,]  TRUE TRUE
[2,] FALSE TRUE
     [,1]  [,2]
[1,] TRUE FALSE
[2,] TRUE  TRUE
     [,1]  [,2]
[1,] TRUE  TRUE
[2,] TRUE FALSE
```

### 79
```r
matrix(1, n = 2)
```
```
Error in matrix(1, n = 2) : argument 2 matches multiple formal arguments
```

### 80
```r
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
t(data.frame(a = c("x", "y"), b = c(1.5, NA)))
t(t(data.frame(a = 1:2)))
dim(t(mtcars))
```
```
  [,1]  [,2]
a "x"   "y"
b "1.5" NA
     a
[1,] 1
[2,] 2
[1] 11 32
```
