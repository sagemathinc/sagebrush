# Recorded results
Each block: the program, then what R 4.5.3 printed. Errors and warnings are shown as R prints them; the call in the header is the program's own.

## qr() and its helpers, svd(), eigen() from size 3, chol(), backsolve(), norm(), rcond(), kappa()

### 1
```r
# Manual section #Singular-value-decomposition-and-determinants-1
absdet <- function(M) prod(svd(M)$d)
# Observe the result.
absdet(matrix(c(4, 0, 0, 3), nrow = 2))
```
```
[1] 12
```

### 2
```r
eigen(1:4)
```
```
Error in eigen(1:4) : non-square matrix in 'eigen'
```

### 3
```r
chol(diag(2), pivot = 0)
```
```
     [,1] [,2]
[1,]    1    0
[2,]    0    1
```

### 4
```r
# Manual section #Singular-value-decomposition-and-determinants-1
# Set up the objects described in the manual.
M <- matrix(c(4, 0, 0, 3), nrow = 2)
absdetM <- prod(svd(M)$d)
# Observe the result.
absdetM
```
```
[1] 12
```

### 5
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

### 6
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

### 7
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

### 8
```r
chol(matrix(c(4, 2, 2, 3), 2))
```
```
     [,1]     [,2]
[1,]    2 1.000000
[2,]    0 1.414214
```

### 9
```r
eigen(factor(1))
```
```
Error in eigen(factor(1)) : infinite or missing values in 'x'
```

### 10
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

### 11
```r
eigen(matrix(1:6, 2))
```
```
Error in eigen(matrix(1:6, 2)) : non-square matrix in 'eigen'
```

### 12
```r
chol2inv(chol(matrix(c(4, 2, 2, 3), 2)))
```
```
       [,1]  [,2]
[1,]  0.375 -0.25
[2,] -0.250  0.50
```

### 13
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

### 14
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

### 15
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

### 16
```r
eigen(factor(c("a", "b")))
```
```
Error in eigen(factor(c("a", "b"))) : non-square matrix in 'eigen'
```

### 17
```r
eigen(matrix(numeric(0), 0, 0))
```
```
Error in eigen(matrix(numeric(0), 0, 0)) : 0 x 0 matrix
```

### 18
```r
with(list(a = 1), eigen(a, symmetric = absent))
```
```
Error: object 'absent' not found
```

### 19
```r
eigen(matrix(c(NA, 1, 1, 2), 2))
```
```
Error in eigen(matrix(c(NA, 1, 1, 2), 2)) :
  infinite or missing values in 'x'
```

### 20
```r
with(list(a = 1), eigen(a, only.values = absent))
```
```
Error: object 'absent' not found
```

### 21
```r
eigen(matrix(c(2, 1, 1, 2), 2), foo = 1)
```
```
Error in eigen(matrix(c(2, 1, 1, 2), 2), foo = 1) :
  unused argument (foo = 1)
```

### 22
```r
eigen(matrix(c("1", "2", "2", "1"), 2))
```
```
Error in eigen(matrix(c("1", "2", "2", "1"), 2)) :
  infinite or missing values in 'x'
```

### 23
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

### 24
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

### 25
```r
eigen(matrix(c(4, 1, 2, 1, 5, 3, 2, 3, 6), 3), only.values = TRUE)
```
```
$values
[1] 9.418833 3.386770 2.194397

$vectors
NULL
```

### 26
```r
eigen(matrix(c(2, 1, 1, 2), 2), only.values = NA)
```
```
Error in eigen(matrix(c(2, 1, 1, 2), 2), only.values = NA) :
  invalid 'only.values' argument
```

### 27
```r
eigen(matrix(c(Inf, 1, 1, 2), 2), only.values = NA)
```
```
Error in eigen(matrix(c(Inf, 1, 1, 2), 2), only.values = NA) :
  infinite or missing values in 'x'
```

### 28
```r
eigen(matrix(c(2, 1, 1, 2), 2), only.values = "yes")
```
```
Error in eigen(matrix(c(2, 1, 1, 2), 2), only.values = "yes") :
  invalid 'only.values' argument
```

### 29
```r
eigen(matrix(c(Inf, 0, 0, 2), 2), symmetric = absent)
```
```
Error in eigen(matrix(c(Inf, 0, 0, 2), 2), symmetric = absent) :
  infinite or missing values in 'x'
```

### 30
```r
# Manual section #Eigenvalues-and-eigenvectors-1
# Set up the objects described in the manual.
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

### 31
```r
# Manual section #Eigenvalues-and-eigenvectors-1
# Set up the objects described in the manual.
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
evals <- eigen(Sm)$values
# Observe the result.
evals
```
```
[1] 3 1
```

### 32
```r
# Manual section #Eigenvalues-and-eigenvectors-1
# Set up the objects described in the manual.
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
evals <- eigen(Sm, only.values = TRUE)$values
# Observe the result.
evals
```
```
[1] 3 1
```

### 33
```r
# Manual section #Eigenvalues-and-eigenvectors-1
# Set up the objects described in the manual.
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
ev <- eigen(Sm)
# Observe the result.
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

### 34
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

### 35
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

### 36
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

### 37
```r
eigen(matrix(c(NA, 1, 1, 2), 2), only.values = { cat("forced\n"); TRUE })
```
```
Error in eigen(matrix(c(NA, 1, 1, 2), 2), only.values = { :
  infinite or missing values in 'x'
```

### 38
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

### 39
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

### 40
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

### 41
```r
for (s in c(1e-119, 1e-60, 1e60, 9e74)) print(eigen(matrix(c(0.5, -0.1, -0.1, 0.3), 2) * s), digits = 17)
```
```
eigen() decomposition
$values
[1] 5.4142135623730955e-120 2.5857864376269043e-120

$vectors
                     [,1]                 [,2]
[1,] -0.92387953251128674 -0.38268343236508973
[2,]  0.38268343236508973 -0.92387953251128674

eigen() decomposition
$values
[1] 5.4142135623730958e-61 2.5857864376269042e-61

$vectors
                     [,1]                 [,2]
[1,] -0.92387953251128674 -0.38268343236508973
[2,]  0.38268343236508973 -0.92387953251128674

eigen() decomposition
$values
[1] 5.4142135623730949e+59 2.5857864376269045e+59

$vectors
                     [,1]                 [,2]
[1,] -0.92387953251128674 -0.38268343236508978
[2,]  0.38268343236508978 -0.92387953251128674

eigen() decomposition
$values
[1] 4.8727922061357860e+74 2.3272077938642138e+74

$vectors
                     [,1]                 [,2]
[1,] -0.92387953251128674 -0.38268343236508973
[2,]  0.38268343236508973 -0.92387953251128674
```

### 42
```r
e <- eigen(matrix(c(0.5, -1, -1, 3), 2)); print(e$values, digits = 17); print(e$vectors, digits = 17)
e <- eigen(matrix(c(1e5, 0.5, 0.5, -1e5), 2)); print(e$values, digits = 17); print(e$vectors, digits = 17)
e <- eigen(matrix(c(1, 1e-17, 1e-17, 2), 2), only.values = TRUE); print(e$values, digits = 17)
e <- eigen(matrix(c(-0.748, 0, 0, -0.789), 2), only.values = TRUE); print(e$values, digits = 17)
print(eigen(matrix(c(2, 1, 1, 2), 2)), digits = 3); eigen(matrix(c(1e70, 1e70, 1e70, 1e70), 2))
```
```
[1] 3.35078105935821213 0.14921894064178781
                     [,1]                 [,2]
[1,] -0.33100694143550047 -0.94362831916041767
[2,]  0.94362831916041767 -0.33100694143550047
[1]  100000.00000124999 -100000.00000124999
                        [,1]                    [,2]
[1,] -9.9999999999687517e-01  2.4999999999765628e-06
[2,] -2.4999999999765628e-06 -9.9999999999687517e-01
[1] 2 1
[1] -0.74800000000000000 -0.78900000000000003
eigen() decomposition
$values
[1] 3 1

$vectors
      [,1]   [,2]
[1,] 0.707 -0.707
[2,] 0.707  0.707

eigen() decomposition
$values
[1] 2e+70 0e+00

$vectors
          [,1]       [,2]
[1,] 0.7071068 -0.7071068
[2,] 0.7071068  0.7071068
```
