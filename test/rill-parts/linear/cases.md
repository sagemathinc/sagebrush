# Recorded results
Each block: the program, then what R 4.5.3 printed. Errors and warnings are shown as R prints them; the call in the header is the program's own.

## solve()

### 1
```r
A <- matrix(c(4, 1, 1, 3), nrow = 2)
x <- c(1, 2)
b <- A %*% x
solve(A,b)
```
```
     [,1]
[1,]    1
[2,]    2
```

### 2
```r
A <- matrix(c(4, 1, 1, 3), nrow = 2)
solve(A)
```
```
            [,1]        [,2]
[1,]  0.27272727 -0.09090909
[2,] -0.09090909  0.36363636
```

### 3
```r
m <- matrix(c(2, 1, 1, 3), 2)
solve(m)
```
```
     [,1] [,2]
[1,]  0.6 -0.2
[2,] -0.2  0.4
```

### 4
```r
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
for (e in c(2^-52, 2^-52 * (1 - 2^-53), 2^-52 * (1 + 2^-52))) print(g(solve(diag(c(1, e)))))
```
```
[1] "solved"
[1] "system is computationally singular: reciprocal condition number = 2.22045e-16"
[1] "solved"
```

### 5
```r
solve(diag(c(rep(1, 64), 2.3e-16)))[1, 1]
```
```
[1] 1
```

### 6
```r
a <- diag(65) * 3; a[1:2, 1:2] <- matrix(c(2, 4, -3, 0), 2); solve(a, tol = 0.45)[2, 1]
solve(diag(1e-300, 65))[1, 1]
```
```
[1] -0.3333333
[1] 1e+300
```

### 7
```r
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
for (n in c(60, 70, 90)) {
  m <- matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n) + diag(n)
  m[, n] <- m[, 1] + m[, n] * 1e-3
  for (tol in c(1e-3, 1e-4, 2e-5, 1e-5, 5e-6, 1e-6, 1e-7)) print(g(solve(m, tol = tol)))
}
```
```
[1] "system is computationally singular: reciprocal condition number = 2.55207e-07"
[1] "system is computationally singular: reciprocal condition number = 2.55207e-07"
[1] "system is computationally singular: reciprocal condition number = 2.55207e-07"
[1] "system is computationally singular: reciprocal condition number = 2.55207e-07"
[1] "system is computationally singular: reciprocal condition number = 2.55207e-07"
[1] "system is computationally singular: reciprocal condition number = 2.55207e-07"
[1] "solved"
[1] "system is computationally singular: reciprocal condition number = 9.49965e-06"
[1] "system is computationally singular: reciprocal condition number = 9.49965e-06"
[1] "system is computationally singular: reciprocal condition number = 9.49965e-06"
[1] "system is computationally singular: reciprocal condition number = 9.49965e-06"
[1] "solved"
[1] "solved"
[1] "solved"
[1] "system is computationally singular: reciprocal condition number = 8.19132e-07"
[1] "system is computationally singular: reciprocal condition number = 8.19132e-07"
[1] "system is computationally singular: reciprocal condition number = 8.19132e-07"
[1] "system is computationally singular: reciprocal condition number = 8.19132e-07"
[1] "system is computationally singular: reciprocal condition number = 8.19132e-07"
[1] "system is computationally singular: reciprocal condition number = 8.19132e-07"
[1] "solved"
```

### 8
```r
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
for (e in c(1e-15, 2.3e-16, 2.2e-16, 1e-17)) print(g(solve(diag(c(rep(1, 63), e)))))
for (n in c(65, 100)) for (e in c(2e-15, 1e-17)) print(g(solve(diag(c(rep(1, n - 1), e)))))
```
```
[1] "solved"
[1] "solved"
[1] "system is computationally singular: reciprocal condition number = 2.2e-16"
[1] "system is computationally singular: reciprocal condition number = 1e-17"
[1] "solved"
[1] "system is computationally singular: reciprocal condition number = 1e-17"
[1] "solved"
[1] "system is computationally singular: reciprocal condition number = 1e-17"
```

### 9
```r
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
h <- function(n) { i <- rep(1:n, n); j <- rep(1:n, each = n); matrix(1 / (i + j - 1), n) }
for (n in c(8, 12, 80)) print(g(solve(h(n))))
```
```
[1] "solved"
[1] "system is computationally singular: reciprocal condition number = 2.34967e-17"
[1] "system is computationally singular: reciprocal condition number = 5.89149e-21"
```

### 10
```r
solve(matrix(c(2, 1, 1, 3), 2))
```
```
     [,1] [,2]
[1,]  0.6 -0.2
[2,] -0.2  0.4
```

### 11
```r
a <- matrix(c(4, 2, 7, 6), 2)
solve(a, c(1, 2))
solve(a, matrix(1:4, 2))
```
```
[1] -0.8  0.6
     [,1] [,2]
[1,] -0.8   -1
[2,]  0.6    1
```

### 12
```r
solve(matrix(c(NA, 1, 2, 3), 2))
```
```
     [,1] [,2]
[1,]   NA   NA
[2,]   -1    1
```

### 13
```r
solve(matrix(c(1, 1, 1, 1 + 1e-15), 2))
```
```
              [,1]          [,2]
[1,]  9.007199e+14 -9.007199e+14
[2,] -9.007199e+14  9.007199e+14
```

### 14
```r
solve(matrix(c(1, 1, 1, 1 + 1e-12), 2))
```
```
              [,1]          [,2]
[1,]  999911107321 -999911107320
[2,] -999911107320  999911107320
```

### 15
```r
solve(matrix(c(2, -1, 0, -1, 2, -1, 0, -1, 2), 3))
```
```
     [,1] [,2] [,3]
[1,] 0.75  0.5 0.25
[2,] 0.50  1.0 0.50
[3,] 0.25  0.5 0.75
```

### 16
```r
solve(diag(c(1, 2)), tol = 0.4)
solve(diag(2), foo = 1)
```
```
     [,1] [,2]
[1,]    1  0.0
[2,]    0  0.5
     [,1] [,2]
[1,]    1    0
[2,]    0    1
```

### 17
```r
c(-0, 1e20)
solve(matrix(c(1, 2, 0, 0, 1, 0, 0, 0, 2^-46), 3))
```
```
[1] 0e+00 1e+20
     [,1] [,2]         [,3]
[1,]    1    0 0.000000e+00
[2,]   -2    1 0.000000e+00
[3,]    0    0 7.036874e+13
```

### 18
```r
solve(5)
solve(matrix(4))
```
```
     [,1]
[1,]  0.2
     [,1]
[1,] 0.25
```

### 19
```r
a <- matrix(c(1e200, 0, 0, 1e200, 1e200, 0, 1e200, 1e200, 1e-110), 3); a <- rbind(cbind(a, matrix(0, 3, 62)), cbind(matrix(0, 62, 3), diag(62)))
x <- solve(a, c(1e200, rep(0, 64)), tol = 1e-312); c(x[1], sum(abs(x[-1])))
```
```
[1] 1 0
```

### 20
```r
solve(diag(4.5e-308, 2)); solve(diag(1e-307, 2)); solve(diag(2^-1021, 2), c(2^-1021, 2^-1020))
solve(diag(c(3e-308, 7e-308)), c(3e-308, 1.4e-307)); solve(diag(1e-300, 2)); solve(matrix(c(2, 1, 1, 3), 2) * 1e-290)
```
```
              [,1]          [,2]
[1,] 2.222222e+307  0.000000e+00
[2,]  0.000000e+00 2.222222e+307
       [,1]   [,2]
[1,] 1e+307  0e+00
[2,]  0e+00 1e+307
[1] 1 2
[1] 1 2
       [,1]   [,2]
[1,] 1e+300  0e+00
[2,]  0e+00 1e+300
        [,1]    [,2]
[1,]  6e+289 -2e+289
[2,] -2e+289  4e+289
```

### 21
```r
s <- 2^1022; solve(matrix(c(s, -s, 0, 0, s, 0, 2 * s, 0, s), 3), c(s, -s, 0))
```
```
[1] 1 0 0
```

### 22
```r
a <- matrix(c(1e200, 0, 0, 1e200, 1e200, 0, 1e200, 1e200, 1e-110), 3); solve(a, c(1e200, 0, 0), tol = 1e-312)
solve(a, cbind(c(1e200, 0, 0), c(0, 1e200, 0)), tol = 1e-312); solve(a, c(0, 0, 1e200), tol = 1e-312); solve(a, tol = 1e-312)
x <- rbind(cbind(a, matrix(0, 3, 6)), cbind(matrix(0, 6, 3), diag(6))); solve(x, c(1e200, rep(0, 8)), tol = 1e-312)
solve(matrix(c(1e200, 0, 0, 1e-110), 2), tol = 1e-312); solve(matrix(1e-309), tol = 0)
```
```
[1] 1 0 0
     [,1] [,2]
[1,]    1   -1
[2,]    0    1
[3,]    0    0
[1]  NaN -Inf  Inf
       [,1]    [,2]   [,3]
[1,] 1e-200 -1e-200    NaN
[2,]  0e+00  1e-200   -Inf
[3,]  0e+00   0e+00 1e+110
[1] 1 0 0 0 0 0 0 0 0
       [,1]   [,2]
[1,] 1e-200  0e+00
[2,]  0e+00 1e+110
     [,1]
[1,]  Inf
```

### 23
```r
s <- 5.132599956780345e307; t <- 3.8494499675852585e307
a <- matrix(c(0.3, -0.285, -0.27, -0.135, 0, 1.1, -1.045, -0.5225, 0, 0, 0.3, 0.075, s, s, t, -t), 4)
tryCatch(solve(a, c(0.3, -0.285, -0.27, -0.135)), error = function(e) cat(substr(conditionMessage(e), 1, 34), "\n"))
tryCatch(solve(a), error = function(e) cat(substr(conditionMessage(e), 1, 34), "\n"))
```
```
system is computationally singular
system is computationally singular
```

### 24
```r
solve(matrix(2.3e-308)); solve(matrix(1e-308), tol = 0); solve(matrix(c(2, 1, 1, 3), 2) * 1e-300)
```
```
              [,1]
[1,] 4.347826e+307
       [,1]
[1,] 1e+308
        [,1]    [,2]
[1,]  6e+299 -2e+299
[2,] -2e+299  4e+299
```

### 25
```r
A <- matrix(((1:9 * 37) %% 11) / 7 + c(3, 0, 0, 0, 3, 0, 0, 0, 3), 3); b <- c(1, 2, 3)
print(solve(A, b, tol = 0)); print(solve(A, tol = 0))
print(solve(A, b, tol = -1)); print(solve(A, cbind(b, 2 * b), tol = 0))
```
```
[1] 0.03986429 0.16963528 0.85920271
             [,1]        [,2]        [,3]
[1,]  0.296861747 -0.04580153 -0.05513147
[2,] -0.077184054  0.25190840 -0.08566582
[3,] -0.005937235 -0.01908397  0.30110263
[1] 0.03986429 0.16963528 0.85920271
              b
[1,] 0.03986429 0.07972858
[2,] 0.16963528 0.33927057
[3,] 0.85920271 1.71840543
```

### 26
```r
n <- 100; A <- matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n) + diag(n); b <- ((1:n * 13) %% 7) - 3
x <- solve(A, b, tol = 0); print(signif(x[c(1:4, 97:100)], 10)); max(abs(A %*% x - b)) < 1e-10
```
```
[1] -12.3027128  -4.4578538  -0.2314894   1.8186925   2.7080401   2.4193371
[7]   2.6391809  -1.2320300
[1] TRUE
```

### 27
```r
A <- matrix(((1:9 * 37) %% 11) / 7 + c(3, 0, 0, 0, 3, 0, 0, 0, 3), 3); b <- c(p = 1, q = 2, r = 3)
solve(A, b, tol = 0); solve(A, cbind(u = b, v = -b), tol = 0)
```
```
[1] 0.03986429 0.16963528 0.85920271
              u           v
[1,] 0.03986429 -0.03986429
[2,] 0.16963528 -0.16963528
[3,] 0.85920271 -0.85920271
```

### 28
```r
solve(diag(c(1, 1e-309)), c(1, 1e-309), tol = 0)
solve(matrix(c(1, 1, 1, 1 + 1e-15), 2), c(2, 2), tol = 0)
```
```
[1] 1 1
[1] 2 0
```

## chol2inv() and chol()

### 29
```r
s <- 2^54; u <- matrix(c(3, 0, 0, 0, 2, 1, 0, 0, 5, 7, 1, 0, -9 * s, 0, s, 1), 4); chol2inv(u)[1, 4]
```
```
[1] 8
```

### 30
```r
chol(matrix(c(4, 2, 2, 3), 2))
```
```
     [,1]     [,2]
[1,]    2 1.000000
[2,]    0 1.414214
```

### 31
```r
chol2inv(chol(matrix(c(4, 2, 2, 3), 2)))
```
```
       [,1]  [,2]
[1,]  0.375 -0.25
[2,] -0.250  0.50
```

### 32
```r
chol2inv(matrix(numeric(0), 0, 0))
```
```
Error in chol2inv(matrix(numeric(0), 0, 0)) :
  'size' argument must be a positive integer
```

### 33
```r
chol2inv(diag(c(2, 3)), size = 1)
chol2inv(matrix(1:6, 3))
chol2inv(5)
chol2inv(matrix(c(1, 0, 1, 1e-10), 2))
```
```
     [,1]
[1,] 0.25
      [,1]  [,2]
[1,]  1.64 -0.16
[2,] -0.16  0.04
     [,1]
[1,] 0.04
       [,1]   [,2]
[1,]  1e+20 -1e+20
[2,] -1e+20  1e+20
```

### 34
```r
chol2inv(diag(c(2, 0)))
```
```
Error in chol2inv(diag(c(2, 0))) :
  element (2, 2) is zero, so the inverse cannot be computed
```

### 35
```r
chol2inv(diag(c(2, 3)), size = 3)
```
```
Error in chol2inv(diag(c(2, 3)), size = 3) :
  'size' cannot exceed ncol(x) = 2
```

### 36
```r
chol2inv(matrix(1:6, 2))
```
```
Error in chol2inv(matrix(1:6, 2)) : 'size' cannot exceed nrow(x) = 2
```

### 37
```r
chol2inv(diag(c(2, 3)), size = 0)
```
```
Error in chol2inv(diag(c(2, 3)), size = 0) :
  'size' argument must be a positive integer
```

### 38
```r
chol(diag(2), pivot = FALSE)
det(diag(c(1e200, 1e200)))
det(diag(c(-1e200, 1e200)))
```
```
     [,1] [,2]
[1,]    1    0
[2,]    0    1
[1] Inf
[1] -Inf
```

### 39
```r
det(foo = diag(c(1, 1)), x = diag(c(2, 3)))
chol(foo = diag(9), x = matrix(c(4, 2, 2, 3), 2))
```
```
[1] 6
     [,1]     [,2]
[1,]    2 1.000000
[2,]    0 1.414214
```

### 40
```r
chol(diag(2), pivot = 0)
```
```
     [,1] [,2]
[1,]    1    0
[2,]    0    1
```

### 41
```r
chol2inv(matrix(c(2, 0, 1, 3), 2), size = "1"); chol2inv(matrix(c(2, 0, 1, 3), 2), size = " 2 "); chol2inv(matrix(c(2, 0, 1, 3), 2), size = 1 + 0i); chol(diag(2), pivot = 0 + 0i); chol(diag(2), pivot = c(FALSE, TRUE))
```
```
     [,1]
[1,] 0.25
            [,1]        [,2]
[1,]  0.27777778 -0.05555556
[2,] -0.05555556  0.11111111
     [,1]
[1,] 0.25
     [,1] [,2]
[1,]    1    0
[2,]    0    1
     [,1] [,2]
[1,]    1    0
[2,]    0    1
```

### 42
```r
chol(matrix(c(4, NA, 2, 3), 2)); chol(matrix(c(4, NaN, 2, 3), 2)); chol(matrix(c(4L, NA, 2L, 3L), 2))
chol(matrix(c(4, -Inf, 2, 3), 2, dimnames = list(c("a", "b"), c("c", "d")))); chol(matrix(c(TRUE, NA, FALSE, TRUE), 2))
```
```
     [,1]     [,2]
[1,]    2 1.000000
[2,]    0 1.414214
     [,1]     [,2]
[1,]    2 1.000000
[2,]    0 1.414214
     [,1]     [,2]
[1,]    2 1.000000
[2,]    0 1.414214
  c        d
a 2 1.000000
b 0 1.414214
     [,1] [,2]
[1,]    1    0
[2,]    0    1
```

### 43
```r
chol(diag(2), pivot = -0.5); chol(diag(2), pivot = "0.9")
```
```
     [,1] [,2]
[1,]    1    0
[2,]    0    1
     [,1] [,2]
[1,]    1    0
[2,]    0    1
```

### 44
```r
u <- as.vector(diag(64)) * 1e154; u[1] <- 1e-160; u[2 * 64 + 1] <- -1e300; x <- chol2inv(matrix(u, 64)); c(sum(is.nan(x)), sum(is.infinite(x)), sum(x == 0, na.rm = TRUE))
u <- as.vector(diag(3)) * 1e154; u[1] <- 1e-160; u[2 * 3 + 1] <- -1e300; chol2inv(matrix(u, 3))
u <- as.vector(diag(100)) * 1e-200; x <- chol2inv(matrix(u, 100)); c(sum(is.infinite(x)), sum(x == 0))
```
```
[1]  127    0 3906
     [,1]   [,2]   [,3]
[1,]  Inf    NaN    Inf
[2,]  NaN 1e-308  0e+00
[3,]  Inf  0e+00 1e-308
[1]  100 9900
```

### 45
```r
u <- as.vector(diag(64)); u[2] <- NA_real_; sum(chol2inv(matrix(u, 64)))
u <- as.vector(diag(3)); u[2] <- NA_real_; u[3 + 3] <- NaN; chol2inv(matrix(u, 3))
u <- as.vector(diag(65)) * 2; u[2] <- NA_real_; sum(chol2inv(matrix(u, 65)))
```
```
[1] 64
     [,1] [,2] [,3]
[1,]    1    0    0
[2,]    0    1    0
[3,]    0    0    1
[1] 16.25
```

### 46
```r
u <- as.vector(diag(64)); u[2] <- NA_real_; sum(chol2inv(matrix(u, 64)))
chol2inv(matrix(c(2, NaN, 1, 3), 2)); chol2inv(matrix(c(2, -Inf, 1, 3), 2)); chol2inv(matrix(c(TRUE, NA, FALSE, TRUE), 2))
chol2inv(matrix(c(1L, NA, 0L, 2L), 2)); chol2inv(matrix(c(2, NA, NA, NA), 2), size = 1); chol2inv(matrix(c(2, NA, Inf, 1, 3, NA), 3))
```
```
[1] 64
            [,1]        [,2]
[1,]  0.27777778 -0.05555556
[2,] -0.05555556  0.11111111
            [,1]        [,2]
[1,]  0.27777778 -0.05555556
[2,] -0.05555556  0.11111111
     [,1] [,2]
[1,]    1    0
[2,]    0    1
     [,1] [,2]
[1,]    1 0.00
[2,]    0 0.25
     [,1]
[1,] 0.25
            [,1]        [,2]
[1,]  0.27777778 -0.05555556
[2,] -0.05555556  0.11111111
```

### 47
```r
k <- 80; i <- rep(1:k, k); j <- rep(1:k, each = k); u <- matrix(ifelse(j > i, ((i * k + j) * 7919 %% 1009) / 1009 / k / k, ifelse(i == j, 3, 0)), k); x <- chol2inv(u, size = 70); print(dim(x)); sum(diag(x)); max(abs(x))
```
```
[1] 70 70
[1] 8.241313
[1] 0.1245831
```

### 48
```r
chol2inv(diag(2), size = complex(real = 1, imaginary = NA))
```
```
Error in chol2inv(diag(2), size = complex(real = 1, imaginary = NA)) :
  'size' argument must be a positive integer
```

### 49
```r
chol2inv(diag(2), size = complex(real = 1, imaginary = NaN))
```
```
Error in chol2inv(diag(2), size = complex(real = 1, imaginary = NaN)) :
  'size' argument must be a positive integer
```

### 50
```r
for (k in c(63, 64, 65, 100, 160)) { i <- rep(1:k, k); j <- rep(1:k, each = k); u <- matrix(ifelse(j > i, ((i * k + j) * 7919 %% 1009) / 1009 / k / k, ifelse(i == j, 2 + i / k, 0)), k); x <- chol2inv(u); print(dim(x)); print(sum(diag(x))); print(max(abs(x))); print(as.vector(x)[c(1, 2, k + 1, k * k)]) }
```
```
[1] 63 63
[1] 11.15149
[1] 0.2462126
[1]  0.246212595 -0.001443197 -0.001443197  0.111111111
[1] 64 64
[1] 11.33069
[1] 0.2462699
[1]  0.246269950 -0.001422442 -0.001422442  0.111111111
[1] 65 65
[1] 11.50991
[1] 0.2463256
[1]  0.246325587 -0.001402286 -0.001402286  0.111111111
[1] 100 100
[1] 17.78583
[1] 0.2475846
[1]  0.2475845852 -0.0009397047 -0.0009397047  0.1111111111
[1] 160 160
[1] 28.55286
[1] 0.2484769
[1]  0.2484769072 -0.0006028949 -0.0006028949  0.1111111111
```

### 51
```r
n <- 64; u <- as.vector(diag(n)); a <- 2^54
u[c(2, 3) + (1:2) * n] <- a; u[1 + (1:3) * n] <- c(a, -a, 1); u[2:4 + 4 * n] <- c(-a, -a, -1)
x <- as.vector(chol2inv(matrix(u, n))); print(c(x[1 + 4 * n], x[1], sum(!is.finite(x))))
```
```
[1] -1  5  0
```

### 52
```r
n <- 80; M <- crossprod(matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n)) + diag(n); R <- chol(M); X <- chol2inv(R)
max(abs(X %*% M - diag(n))) < 1e-8; print(signif(as.vector(X)[c(1:3, 81:83, 6400)], 12))
dim(chol2inv(R, size = 70)); print(signif(as.vector(chol2inv(R, size = 64))[63 * 64 + 60:64], 12))
```
```
[1] TRUE
[1] 0.570465644 0.007855858 0.008822374 0.007855858 0.304307952 0.008314102
[7] 0.252410190
[1] 70 70
[1] 0.011688414 0.010178114 0.009657673 0.010332419 0.248672404
```

### 53
```r
n <- 64; M <- crossprod(matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n)) + diag(n); R <- chol(M)
for (s in c(1e150, 1e-150, 1e300, 1e-300)) {
  x <- as.vector(chol2inv(R * s)); print(c(sum(!is.finite(x)), sum(x == 0)), digits = 3); print(signif(x[c(1, 2, 4096)] * s^2, 8))
}
```
```
[1] 0 0
[1] 0.25994150 0.01617315 0.24937340
[1] 0 0
[1] 0.25994150 0.01617315 0.24937340
[1]    0 4096
[1] NaN NaN NaN
[1] 4096   NA
[1] NaN NaN NaN
```

### 54
```r
for (n in c(63, 64, 65, 80)) {
  u <- as.vector(diag(n)); u[1 + (0:3) * n] <- c(1e308, -1e308, 1e308, 1e308); u[3 * n + 2:3] <- -1
  x <- as.vector(chol2inv(matrix(u, n))); print(c(sum(!is.finite(x)), x[1], x[1 + 3 * n], sum(x)))
}
```
```
[1]  0  3 -1 67
[1]  0  3 -1 68
[1]  0  3 -1 69
[1]  0  3 -1 84
```

### 55
```r
u <- as.vector(diag(64)); u[1] <- 1e-200; u[65] <- 1
x <- as.vector(chol2inv(matrix(u, 64))); print(c(sum(!is.finite(x)), sum(is.nan(x)))); print(x[c(1, 2, 65, 66, 4096)])
```
```
[1] 1 0
[1]     Inf -1e+200 -1e+200   1e+00   1e+00
```

### 56
```r
chol2inv(outer(1:64, 1:64, "<=") * 1, size = 65)
```
```
Error in chol2inv(outer(1:64, 1:64, "<=") * 1, size = 65) :
  'size' cannot exceed ncol(x) = 64
```

### 57
```r
N <- outer(1:64, 1:64, "<=") * 1; Y <- chol2inv(N); print(as.vector(Y)[c(1:3, 65:67, 4095:4096)]); sum(Y)
```
```
[1]  2 -1  0 -1  2 -1 -1  1
[1] 1
```

### 58
```r
n <- 80; M <- crossprod(matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n)) + diag(n); R <- as.vector(chol(M))
R[69 * 80 + 70] <- 0; chol2inv(matrix(R, 80))
```
```
Error in chol2inv(matrix(R, 80)) :
  element (70, 70) is zero, so the inverse cannot be computed
```

## det()

### 59
```r
m <- matrix(c(2, 1, 1, 3), nrow = 2)
det(m)
solve(m)
```
```
[1] 5
     [,1] [,2]
[1,]  0.6 -0.2
[2,] -0.2  0.4
```

### 60
```r
det(matrix(c(1, 2, 3, 4), 2)); diag(2)
```
```
[1] -2
     [,1] [,2]
[1,]    1    0
[2,]    0    1
```

### 61
```r
a <- diag(33); a[1:2, 1:2] <- matrix(c(0.13, 0.1, 15e307, -6.43846981016162e307), 2); det(a)
a <- diag(100); a[1:2, 1:2] <- matrix(c(0.13, 0.1, 15e307, -6.43846981016162e307), 2); det(a)
```
```
[1] -2.337001e+307
[1] -2.337001e+307
```

### 62
```r
a <- diag(33) * 1e12; a[1:3, 1:3] <- matrix(c(5, 0, 3, 0, 1, 1, 7, -4.200000000000001, 0), 3); det(a)
```
```
[1] 0
```

### 63
```r
s <- function(n) { m <- matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n); m[, n] <- m[, 1]; m }
for (n in c(5, 31, 32, 33, 34, 50, 70)) { m <- diag(n); m[1, 2] <- 1e17; m[2, 1] <- 1e-17 * 3; cat(n, format(det(m), digits = 15), det(m * 0), "\n") }
for (n in c(32, 33, 40, 70)) { m <- matrix(0, n, n); m[col(m) == n + 1 - row(m)] <- 1e10; cat(n, det(m), "\n") }
for (n in c(4, 33)) { m <- diag(n) * 1e200; cat(n, det(m), det(-m), "\n") }
```
```
5 -2 0
31 -2 0
32 -2 0
33 -2 0
34 -2 0
50 -2 0
70 -2 0
32 Inf
33 Inf
40 Inf
70 -Inf
4 Inf Inf
33 Inf -Inf
```

### 64
```r
a <- diag(33) * 1e12; a[1:3, 1:3] <- matrix(c(5, 0, 3, 0, 1, 1, 5, 1, 4), 3); det(a)
```
```
[1] 0
```

### 65
```r
x <- 0; det(matrix(1), x <- 2); x; det(matrix(c(2, 1, 1, 3), 2), log = FALSE)
```
```
[1] 1
[1] 0
[1] 5
```

### 66
```r
det(t(matrix(c(1, 1e17, 1, 0, 1, 0, 0, 1e75, 1), 3, 3))); det(matrix(c(1, 2, 2, 4), 2)); det(matrix(1:9, 3)); det(matrix(c(3, 1, 1, 1/3), 2)); det(matrix(c(1, 0.1, 10, 1), 2)); det(matrix(c(1e300, 1, 1, 1e-300), 2))
```
```
[1] 1
[1] 0
[1] 0
[1] 0
[1] 0
[1] 0
```

### 67
```r
det(matrix(c(1, 1e17, 1, 0, 1, 0, 0, 1e75, 1), 3, 3))
```
```
[1] 1
```

### 68
```r
det(invisible(matrix(7))); det(m <- matrix(2)); for (i in 1:2) { det({ break; matrix(1) }); cat("after\n") }; for (i in 1:2) { det({ next; matrix(1) }); cat("after\n") }; cat("done\n")
```
```
[1] 7
[1] 2
done
```

### 69
```r
det(matrix(7))
det(matrix(numeric(0), 0, 0))
```
```
[1] 7
[1] 1
```

### 70
```r
det(matrix(c(1, 2, 3, 4), 2))
det(matrix(c(1, 2, 2, 4), 2))
det(matrix(c(2, -1, 0, -1, 2, -1, 0, -1, 2), 3))
```
```
[1] -2
[1] 0
[1] 4
```

## diag()

### 71
```r
m <- matrix(1:9, 3, byrow = TRUE)
m[2, ]; m[, 3]; m[2, 3]; diag(m)
```
```
[1] 4 5 6
[1] 3 6 9
[1] 6
[1] 1 5 9
```

### 72
```r
diag(3)
diag(c(1.5, 2, 3))
diag(2, 3)
diag(1, 2, 3)
```
```
     [,1] [,2] [,3]
[1,]    1    0    0
[2,]    0    1    0
[3,]    0    0    1
     [,1] [,2] [,3]
[1,]  1.5    0    0
[2,]  0.0    2    0
[3,]  0.0    0    3
     [,1] [,2] [,3]
[1,]    2    0    0
[2,]    0    2    0
[3,]    0    0    2
     [,1] [,2] [,3]
[1,]    1    0    0
[2,]    0    1    0
```

### 73
```r
diag(matrix(1:9, 3))
diag(matrix(1:6, 2))
```
```
[1] 1 5 9
[1] 1 4
```

### 74
```r
diag(c(a = 1, b = 2))
diag(0)
```
```
     [,1] [,2]
[1,]    1    0
[2,]    0    2
<0 x 0 matrix>
```

### 75
```r
diag(NaN)
```
```
Error in diag(NaN) : invalid 'nrow' value (too large or NA)
```

### 76
```r
diag(-1)
```
```
Error in diag(-1) : invalid 'nrow' value (< 0)
```

### 77
```r
diag(NA)
```
```
Error in diag(NA) : invalid 'nrow' value (too large or NA)
```

### 78
```r
diag(2.7)
diag(c(1, 2), nrow = 2.5)
diag(TRUE, 2)
```
```
     [,1] [,2]
[1,]    1    0
[2,]    0    1
     [,1] [,2]
[1,]    1    0
[2,]    0    2
      [,1]  [,2]
[1,]  TRUE FALSE
[2,] FALSE  TRUE
```

### 79
```r
diag(matrix(numeric(0), 0, 3))
outer(numeric(0), 1:3)
outer(1:2, 1:3, "%%")
```
```
numeric(0)
     [,1] [,2] [,3]
     [,1] [,2] [,3]
[1,]    0    1    1
[2,]    0    0    2
```

### 80
```r
diag()
```
```
Error in diag() : argument "nrow" is missing, with no default
```

### 81
```r
diag(matrix(1:4, 2), nrow = 3)
```
```
Error in diag(matrix(1:4, 2), nrow = 3) :
  'nrow' or 'ncol' cannot be specified when 'x' is a matrix
```

### 82
```r
diag(matrix(1:4, 2, dimnames = list(c("a", "b"), c("a", "b"))))
diag(matrix(1:6, 2, dimnames = list(c("a", "b"), c("a", "b", "c"))))
diag(matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))))
diag(numeric(0))
diag(x = NULL)
```
```
a b
1 4
a b
1 4
[1] 1 4
<0 x 0 matrix>
<0 x 0 matrix>
```

### 83
```r
diag(numeric(0), 2)
```
```
Error in diag(numeric(0), 2) : 'x' must have positive length
```

### 84
```r
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("a", "b")))
diag(m, names = 0)
diag(m, names = 2)
diag(m, names = "T")
```
```
[1] 1 4
a b
1 4
a b
1 4
```

### 85
```r
m <- matrix(1:6, 2, dimnames = list(rows = c("a", "b"), cols = c("x", "y", "z"))); print(m, max = 3); print(m, max = 2); options(max.print = 6); cbind(u = 1:4, v = 2); diag(3)
```
```
    cols
rows x y z
   a 1 3 5
 [ reached 'max' / getOption("max.print") -- omitted 1 row ]
    cols
rows x y
   a 1 3
 [ reached 'max' / getOption("max.print") -- omitted 1 row and 1 column ]
     u v
[1,] 1 2
[2,] 2 2
[3,] 3 2
 [ reached 'max' / getOption("max.print") -- omitted 1 row ]
     [,1] [,2] [,3]
[1,]    1    0    0
[2,]    0    1    0
 [ reached 'max' / getOption("max.print") -- omitted 1 row ]
```

## eigen()

### 86
```r
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
ev <- eigen(Sm)
ev
```
```
eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068
```

### 87
```r
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
evals <- eigen(Sm)$values
evals
```
```
[1] 3 1
```

### 88
```r
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
eigen(Sm)
```
```
eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068
```

### 89
```r
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
evals <- eigen(Sm, only.values = TRUE)$values
evals
```
```
[1] 3 1
```

### 90
```r
eigen(matrix(c(7, 0, 0, 7), 2))
eigen(diag(2) * 1e-3)$vectors
```
```
eigen() decomposition
$values
[1] 7 7

$vectors
     [,1] [,2]
[1,]    0   -1
[2,]    1    0

     [,1] [,2]
[1,]    0   -1
[2,]    1    0
```

### 91
```r
m <- matrix(c(2, 1, 1, 2), 2); eigen(m, only.values = "TRUE"); eigen(m, only.values = 0); eigen(m, symmetric = "TRUE")
eigen(m, sym = TRUE, only = 1); eigen(m, TRUE, TRUE); eigen(m, EISPACK = TRUE); eigen(m, symmetric = "T", only.values = "F")
```
```
$values
[1] 3 1

$vectors
NULL

eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068

eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068

$values
[1] 3 1

$vectors
NULL

$values
[1] 3 1

$vectors
NULL

eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068

eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068
```

### 92
```r
tryCatch(outer(NA_real_, 1, eigen), error = function(e) 42)
tryCatch(sapply(NA_real_, eigen), error = function(e) 42)
tryCatch(lapply(list(NA_real_), eigen), error = function(e) 42)
tryCatch(mapply(eigen, NA_real_), error = function(e) 42)
tryCatch(Map(eigen, NA_real_), error = function(e) 42)
tryCatch(Reduce(function(a, b) eigen(b), list(1, NA_real_)), error = function(e) 42)
tryCatch(Reduce(eigen, list(NA_real_, 1)), error = function(e) 42)
tryCatch(Filter(function(x) eigen(x)$values > 0, list(1, NA_real_)), error = function(e) 42)
tryCatch(do.call(eigen, list(NA_real_)), error = function(e) 42)
tryCatch(do.call("eigen", list(NA_real_)), error = function(e) 42)
tryCatch(apply(matrix(NA_real_), 1, eigen), error = function(e) 42)
tryCatch(tapply(NA_real_, 1, eigen), error = function(e) 42)
tryCatch(match.fun("eigen")(NA_real_), error = function(e) 42)
tryCatch(sapply(1, eigen, only.values = NA), error = function(e) 42)
tryCatch(lapply(1, eigen, symmetric = stop("s")), error = function(e) 42)
tryCatch(mapply(eigen, 1, only.values = "x"), error = function(e) 42)
tryCatch(do.call(eigen, list(1, only.values = NA)), error = function(e) 42)
lapply(2, eigen, only.values = TRUE)
```
```
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[1] 42
[[1]]
[[1]]$values
[1] 2

[[1]]$vectors
NULL
```

### 93
```r
mapply(function(v) eigen(v)$values, c(2, 3))
Reduce(function(a, b) a + eigen(b, only.values = TRUE)$values, 1:3, 0)
Filter(function(x) eigen(x)$values > 1, list(1, 2, 3))
apply(matrix(c(1, 2), 2), 1, function(v) eigen(v)$values)
do.call(eigen, list(matrix(c(2, 1, 1, 2), 2), only.values = TRUE))
vapply(c(2, 3), function(v) eigen(v)$values, 1)
```
```
[1] 2 3
[1] 6
[[1]]
[1] 2

[[2]]
[1] 3

[1] 1 2
$values
[1] 3 1

$vectors
NULL

[1] 2 3
```

### 94
```r
eigen(matrix(c("1", "2", "2", "1"), 2))
```
```
Error in eigen(matrix(c("1", "2", "2", "1"), 2)) :
  infinite or missing values in 'x'
```

### 95
```r
eigen(matrix(numeric(0), 0, 0))
```
```
Error in eigen(matrix(numeric(0), 0, 0)) : 0 x 0 matrix
```

### 96
```r
eigen(factor(1))
```
```
Error in eigen(factor(1)) : infinite or missing values in 'x'
```

### 97
```r
eigen(factor(c("a", "b")))
```
```
Error in eigen(factor(c("a", "b"))) : non-square matrix in 'eigen'
```

### 98
```r
f <- function(n) { if (n == 0) return(1); eigen(1, only.values = f(n - 1) > 0)$values }
f(600)
g <- function(n) { if (n == 0) return(TRUE); eigen(1, symmetric = g(n - 1))$values > 0 }
g(600)
```
```
[1] 1
[1] TRUE
```

### 99
```r
eigen(1, symmetric = as.numeric(c("1", "x"))[1]); with(list(a = 1), eigen(a, symmetric = as.numeric(c("1", "x"))[1]))
```
```
eigen() decomposition
$values
[1] 1

$vectors
     [,1]
[1,]    1

eigen() decomposition
$values
[1] 1

$vectors
     [,1]
[1,]    1
Warning message:
In eigen(1, symmetric = as.numeric(c("1", "x"))[1]) :
  NAs introduced by coercion
Warning message:
In eigen(a, symmetric = as.numeric(c("1", "x"))[1]) :
  NAs introduced by coercion
```

### 100
```r
eigen(matrix(c(Inf, 1, 1, 2), 2), only.values = NA)
```
```
Error in eigen(matrix(c(Inf, 1, 1, 2), 2), only.values = NA) :
  infinite or missing values in 'x'
```

### 101
```r
eigen(matrix(c(2L, 1L, 1L, 2L), 2)); eigen(matrix(c(2, 1, 1, 2), 2, dimnames = list(c("a", "b"), c("c", "d"))))
eigen(matrix(c(4, 1, 2, 3), 2), symmetric = TRUE); eigen(matrix(c(2, 1, 5, 2), 2), symmetric = 1)
```
```
eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068

eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068

eigen() decomposition
$values
[1] 4.618034 2.381966

$vectors
           [,1]       [,2]
[1,] -0.8506508  0.5257311
[2,] -0.5257311 -0.8506508

eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068
```

### 102
```r
Sm <- matrix(c(2, 1, 1, 2), nrow = 2); ev <- eigen(Sm); ev; evals <- eigen(Sm)$values; evals; eigen(Sm)
evals <- eigen(Sm, only.values = TRUE)$values; evals; eigen(Sm, only.values = TRUE)
```
```
eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068

[1] 3 1
eigen() decomposition
$values
[1] 3 1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068

[1] 3 1
$values
[1] 3 1

$vectors
NULL
```

### 103
```r
eigen(matrix(c(4, 1, 2, 1, 5, 3, 2, 3, 6), 3), only.values = TRUE)
```
```
$values
[1] 9.418833 3.386770 2.194397

$vectors
NULL
```

### 104
```r
z <- 0; eigen(diag(2), EISPACK = (z <- 1))$values; z; eigen(diag(2), only.values = 1i); eigen(diag(2), symmetric = 1i)$values
for (i in 1:2) { eigen(diag(2), only.values = { cat("forced\n"); TRUE }); cat("after\n") }
for (i in 1:2) { eigen(diag(2), symmetric = { break; TRUE }); cat("after") }; eigen(diag(2), symmetric = invisible(TRUE))
```
```
[1] 1 1
[1] 0
$values
[1] 1 1

$vectors
NULL

[1] 1 1
forced
after
forced
after
eigen() decomposition
$values
[1] 1 1

$vectors
     [,1] [,2]
[1,]    0   -1
[2,]    1    0
```

### 105
```r
ev <- eigen(matrix(c(2, 1, 1, 2), 2)); class(ev); names(ev); length(ev); ev[[1]]; ev[["vectors"]]; ev$vec; ev$values[1]
ev$vectors %*% diag(ev$values) %*% t(ev$vectors)
```
```
[1] "eigen"
[1] "values"  "vectors"
[1] 2
[1] 3 1
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068
[1] 3
     [,1] [,2]
[1,]    2    1
[2,]    1    2
```

### 106
```r
eigen(matrix(c(NA, 1, 1, 2), 2))
```
```
Error in eigen(matrix(c(NA, 1, 1, 2), 2)) :
  infinite or missing values in 'x'
```

### 107
```r
eigen(matrix(1:6, 2))
```
```
Error in eigen(matrix(1:6, 2)) : non-square matrix in 'eigen'
```

### 108
```r
eigen(matrix(c(2, 1, 1.5, 2), 2))
```
```
eigen() decomposition
$values
[1] 3.2247449 0.7752551

$vectors
          [,1]       [,2]
[1,] 0.7745967 -0.7745967
[2,] 0.6324555  0.6324555
```

### 109
```r
eigen(4); eigen(c(a = 3)); eigen(matrix(-2.5, dimnames = list("a", "b")))
```
```
eigen() decomposition
$values
[1] 4

$vectors
     [,1]
[1,]    1

eigen() decomposition
$values
[1] 3

$vectors
     [,1]
[1,]    1

eigen() decomposition
$values
[1] -2.5

$vectors
     [,1]
[1,]    1
```

### 110
```r
eigen(matrix(c(NA, 1, 1, 2), 2), only.values = { cat("forced\n"); TRUE })
```
```
Error in eigen(matrix(c(NA, 1, 1, 2), 2), only.values = { :
  infinite or missing values in 'x'
```

### 111
```r
eigen(matrix(c(2, 1, 1, 2), 2), only.values = "yes")
```
```
Error in eigen(matrix(c(2, 1, 1, 2), 2), only.values = "yes") :
  invalid 'only.values' argument
```

### 112
```r
eigen(matrix(c(2, 1, 1, 2), 2), only.values = NA)
```
```
Error in eigen(matrix(c(2, 1, 1, 2), 2), only.values = NA) :
  invalid 'only.values' argument
```

### 113
```r
eigen(matrix(c(3, 1e-300, 1e-300, 3), 2))
```
```
eigen() decomposition
$values
[1] 3 3

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068
```

### 114
```r
eigen(matrix(c(-2, 1, 1, -2), 2)); eigen(matrix(c(1, 2, 2, 1), 2)); eigen(matrix(c(0, 1, 1, 0), 2)); eigen(matrix(c(0, -2, -2, 0), 2))
eigen(matrix(c(-0.51, -1.568, -1.568, 0.416), 2)); eigen(matrix(c(-1.846, -0.636, -0.636, 0), 2)); eigen(matrix(c(0.444, 1.117, 1.117, -1.318), 2))
```
```
eigen() decomposition
$values
[1] -1 -3

$vectors
          [,1]       [,2]
[1,] 0.7071068  0.7071068
[2,] 0.7071068 -0.7071068

eigen() decomposition
$values
[1]  3 -1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068

eigen() decomposition
$values
[1]  1 -1

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068

eigen() decomposition
$values
[1]  2 -2

$vectors
           [,1]       [,2]
[1,] -0.7071068 -0.7071068
[2,]  0.7071068 -0.7071068

eigen() decomposition
$values
[1]  1.587929 -1.681929

$vectors
           [,1]       [,2]
[1,]  0.5986682 -0.8009971
[2,] -0.8009971 -0.5986682

eigen() decomposition
$values
[1]  0.1979037 -2.0439037

$vectors
           [,1]       [,2]
[1,]  0.2971172 -0.9548410
[2,] -0.9548410 -0.2971172

eigen() decomposition
$values
[1]  0.9856208 -1.8596208

$vectors
           [,1]       [,2]
[1,] -0.8997999 -0.4363029
[2,] -0.4363029  0.8997999
```

### 115
```r
eigen(diag(2)); eigen(matrix(0, 2, 2)); eigen(matrix(c(5, 0, 0, 3), 2)); eigen(matrix(c(3, 0, 0, 5), 2)); eigen(matrix(c(-3, 0, 0, 5), 2))
eigen(matrix(c(TRUE, FALSE, FALSE, TRUE), 2))
```
```
eigen() decomposition
$values
[1] 1 1

$vectors
     [,1] [,2]
[1,]    0   -1
[2,]    1    0

eigen() decomposition
$values
[1] 0 0

$vectors
     [,1] [,2]
[1,]    0   -1
[2,]    1    0

eigen() decomposition
$values
[1] 5 3

$vectors
     [,1] [,2]
[1,]   -1    0
[2,]    0   -1

eigen() decomposition
$values
[1] 5 3

$vectors
     [,1] [,2]
[1,]    0   -1
[2,]    1    0

eigen() decomposition
$values
[1]  5 -3

$vectors
     [,1] [,2]
[1,]    0   -1
[2,]    1    0

eigen() decomposition
$values
[1] 1 1

$vectors
     [,1] [,2]
[1,]    0   -1
[2,]    1    0
```

### 116
```r
eigen(matrix(c(2, 1, 1, 2), 2), foo = 1)
```
```
Error in eigen(matrix(c(2, 1, 1, 2), 2), foo = 1) :
  unused argument (foo = 1)
```

### 117
```r
eigen(matrix(c(Inf, 0, 0, 2), 2), symmetric = absent)
```
```
Error in eigen(matrix(c(Inf, 0, 0, 2), 2), symmetric = absent) :
  infinite or missing values in 'x'
```

### 118
```r
eigen(1:4)
```
```
Error in eigen(1:4) : non-square matrix in 'eigen'
```
