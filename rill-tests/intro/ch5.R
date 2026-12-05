# An Introduction to R, version 4.6.2 (2026-10-29), chapter 5.
# https://cran.r-project.org/doc/manuals/r-release/R-intro.html
# Manual copyright and permission notice in MANUAL-LICENSE.
# Cases follow the published blocks in order and run in fresh sessions.

#-- intro-5-01
# Manual section #Arrays-1
# Set up the objects described in the manual.
z <- 1:1500
dim(z) <- c(3,5,100)
# Observe the result.
dim(z)

#-- intro-5-02
# Manual section #Array-indexing_002e-Subsections-of-an-array
# Set up the objects described in the manual.
a <- array(1:24, dim = c(3, 4, 2))
c(a[2,1,1], a[2,2,1], a[2,3,1], a[2,4,1],
  a[2,1,2], a[2,2,2], a[2,3,2], a[2,4,2])

#-- intro-5-03
# Manual section #Index-matrices-1
x <- array(1:20, dim=c(4,5))   # Generate a 4 by 5 array.
x
i <- array(c(1:3,3:1), dim=c(3,2))
i                             # i is a 3 by 2 index array.
x[i]                          # Extract those elements
x[i] <- 0                     # Replace those elements by zeros.
x

#-- intro-5-04
# Manual section #Index-matrices-1
# Set up the objects described in the manual.
blocks <- factor(c(1, 1, 2, 2))
varieties <- factor(c(1, 2, 1, 2))
n <- length(blocks)
b <- nlevels(blocks)
v <- nlevels(varieties)
Xb <- matrix(0, n, b)
Xv <- matrix(0, n, v)
ib <- cbind(1:n, blocks)
iv <- cbind(1:n, varieties)
Xb[ib] <- 1
Xv[iv] <- 1
X <- cbind(Xb, Xv)
# Observe the result.
X

#-- intro-5-05
# Manual section #Index-matrices-1
# The two indicator matrices for the preceding case's block design.
Xb <- matrix(c(1, 1, 0, 0, 0, 0, 1, 1), nrow = 4)
Xv <- matrix(c(1, 0, 1, 0, 0, 1, 0, 1), nrow = 4)
N <- crossprod(Xb, Xv)
# Observe the result.
N

#-- intro-5-06
# Manual section #Index-matrices-1
# Set up the objects described in the manual.
blocks <- factor(c(1, 1, 2, 2))
varieties <- factor(c(1, 2, 1, 2))
n <- length(blocks)
b <- nlevels(blocks)
v <- nlevels(varieties)
N <- table(blocks, varieties)
# Observe the result.
N

#-- intro-5-07
# Manual section #The-array_0028_0029-function-1
# Set up the objects described in the manual.
data_vector <- 1:6
dim_vector <- c(2, 3)
Z <- array(data_vector, dim_vector)
# Observe the result.
Z

#-- intro-5-08
# Manual section #The-array_0028_0029-function-1
# Set up the objects described in the manual.
h <- 1:12
Z <- array(h, dim=c(3,4,2))
# Observe the result.
Z

#-- intro-5-09
# Manual section #The-array_0028_0029-function-1
# Set up the objects described in the manual.
h <- 1:24
Z <- h ; dim(Z) <- c(3,4,2)
# Observe the result.
Z

#-- intro-5-10
# Manual section #The-array_0028_0029-function-1
Z <- array(0, c(3,4,2))
# Observe the result.
Z

#-- intro-5-11
# Manual section #The-array_0028_0029-function-1
# Set up the objects described in the manual.
A <- matrix(1:4, nrow = 2)
B <- matrix(2:5, nrow = 2)
C <- matrix(0:3, nrow = 2)
D <- 2*A*B + C + 1
# Observe the result.
D

#-- intro-5-12
# Manual section #The-outer-product-of-two-arrays-1
# Set up the objects described in the manual.
a <- matrix(1:4, nrow = 2)
b <- matrix(5:6, nrow = 2)
ab <- a %o% b
# Observe the result.
ab

#-- intro-5-13
# Manual section #The-outer-product-of-two-arrays-1
# Set up the objects described in the manual.
a <- matrix(1:4, nrow = 2)
b <- matrix(5:6, nrow = 2)
ab <- outer(a, b, "*")
# Observe the result.
ab

#-- intro-5-14
# Manual section #The-outer-product-of-two-arrays-1
# Set up the objects described in the manual.
x <- 1:3
y <- 0:1
f <- function(x, y) cos(y)/(1 + x^2)
z <- outer(x, y, f)
# Observe the result.
z

#-- intro-5-15
# Manual section #An-example_003a-Determinants-of-2-by-2-single_002ddigit-matrices
d <- outer(0:9, 0:9)
fr <- table(outer(d, d, "-"))
plot(fr, xlab="Determinant", ylab="Frequency")

#-- intro-5-16
# Manual section #Generalized-transpose-of-an-array-1
# Set up the objects described in the manual.
A <- matrix(1:6, nrow = 2)
B <- aperm(A, c(2,1))
# Observe the result.
B

#-- intro-5-17
# Manual section #Matrix-multiplication
# Set up the objects described in the manual.
A <- matrix(c(4, 1, 1, 3), nrow = 2)
B <- matrix(1:4, nrow = 2)
A * B

#-- intro-5-18
# Manual section #Matrix-multiplication
# Set up the objects described in the manual.
A <- matrix(c(4, 1, 1, 3), nrow = 2)
B <- matrix(1:4, nrow = 2)
A %*% B

#-- intro-5-19
# Manual section #Matrix-multiplication
# Set up the objects described in the manual.
A <- matrix(c(4, 1, 1, 3), nrow = 2)
x <- c(1, 2)
x %*% A %*% x

#-- intro-5-20
# Manual section #Linear-equations-and-inversion-1
# Set up the objects described in the manual.
A <- matrix(c(4, 1, 1, 3), nrow = 2)
x <- c(1, 2)
b <- A %*% x
# Observe the result.
b

#-- intro-5-21
# Manual section #Linear-equations-and-inversion-1
# Set up the objects described in the manual.
A <- matrix(c(4, 1, 1, 3), nrow = 2)
x <- c(1, 2)
b <- A %*% x
solve(A,b)

#-- intro-5-22
# Manual section #Linear-equations-and-inversion-1
# Set up the objects described in the manual.
A <- matrix(c(4, 1, 1, 3), nrow = 2)
solve(A)

#-- intro-5-23
# Manual section #Eigenvalues-and-eigenvectors-1
# Set up the objects described in the manual.
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
ev <- eigen(Sm)
# Observe the result.
ev

#-- intro-5-24
# Manual section #Eigenvalues-and-eigenvectors-1
# Set up the objects described in the manual.
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
evals <- eigen(Sm)$values
# Observe the result.
evals

#-- intro-5-25
# Manual section #Eigenvalues-and-eigenvectors-1
# Set up the objects described in the manual.
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
eigen(Sm)

#-- intro-5-26
# Manual section #Eigenvalues-and-eigenvectors-1
# Set up the objects described in the manual.
Sm <- matrix(c(2, 1, 1, 2), nrow = 2)
evals <- eigen(Sm, only.values = TRUE)$values
# Observe the result.
evals

#-- intro-5-27
# Manual section #Singular-value-decomposition-and-determinants-1
# Set up the objects described in the manual.
M <- matrix(c(4, 0, 0, 3), nrow = 2)
absdetM <- prod(svd(M)$d)
# Observe the result.
absdetM

#-- intro-5-28
# Manual section #Singular-value-decomposition-and-determinants-1
absdet <- function(M) prod(svd(M)$d)
# Observe the result.
absdet(matrix(c(4, 0, 0, 3), nrow = 2))

#-- intro-5-29
# Manual section #Least-squares-fitting-and-the-QR-decomposition-1
# Set up the objects described in the manual.
X <- 1:4
y <- c(3, 5, 6, 9)
ans <- lsfit(X, y)
# Observe the result.
ans

#-- intro-5-30
# Manual section #Least-squares-fitting-and-the-QR-decomposition-1
# Set up the objects described in the manual.
X <- cbind(1, 1:4)
y <- c(3, 5, 6, 9)
Xplus <- qr(X)
b <- qr.coef(Xplus, y)
fit <- qr.fitted(Xplus, y)
res <- qr.resid(Xplus, y)
# Observe the result.
list(b = b, fit = fit, res = res)

#-- intro-5-31
# Manual section #Forming-partitioned-matrices_002c-cbind_0028_0029-and-rbind_0028_0029
# Schematic call. The ellipsis is part of the printed example.
X <- cbind(arg_1, arg_2, arg_3, ...)
# Observe the result.
X

#-- intro-5-32
# Manual section #Forming-partitioned-matrices_002c-cbind_0028_0029-and-rbind_0028_0029
# Set up the objects described in the manual.
X1 <- matrix(1:4, nrow = 2)
X2 <- matrix(5:8, nrow = 2)
X <- cbind(1, X1, X2)
# Observe the result.
X

#-- intro-5-33
# Manual section #The-concatenation-function_002c-c_0028_0029_002c-with-arrays
# Set up the objects described in the manual.
X <- matrix(1:4, nrow = 2)
vec <- as.vector(X)
# Observe the result.
vec

#-- intro-5-34
# Manual section #The-concatenation-function_002c-c_0028_0029_002c-with-arrays
# Set up the objects described in the manual.
X <- matrix(1:4, nrow = 2)
vec <- c(X)
# Observe the result.
vec

#-- intro-5-35
# Manual section #Frequency-tables-from-factors-1
# Set up the objects described in the manual.
state <- c("tas", "sa",  "qld", "nsw", "nsw", "nt",  "wa",  "wa",
             "qld", "vic", "nsw", "vic", "qld", "qld", "sa",  "tas",
             "sa",  "nt",  "wa",  "vic", "qld", "nsw", "nsw", "wa",
             "sa",  "act", "nsw", "vic", "vic", "act")
statef <- factor(state)
statefr <- table(statef)
# Observe the result.
statefr

#-- intro-5-36
# Manual section #Frequency-tables-from-factors-1
# Set up the objects described in the manual.
state <- c("tas", "sa",  "qld", "nsw", "nsw", "nt",  "wa",  "wa",
             "qld", "vic", "nsw", "vic", "qld", "qld", "sa",  "tas",
             "sa",  "nt",  "wa",  "vic", "qld", "nsw", "nsw", "wa",
             "sa",  "act", "nsw", "vic", "vic", "act")
statef <- factor(state)
statefr <- tapply(statef, statef, length)
# Observe the result.
statefr

#-- intro-5-37
# Manual section #Frequency-tables-from-factors-1
# Set up the objects described in the manual.
incomes <- c(60, 49, 40, 61, 64, 60, 59, 54, 62, 69, 70, 42, 56,
               61, 61, 61, 58, 51, 48, 65, 49, 49, 41, 48, 52, 46,
               59, 46, 58, 43)
factor(cut(incomes, breaks = 35+10*(0:7))) -> incomef
# Observe the result.
incomef

#-- intro-5-38
# Manual section #Frequency-tables-from-factors-1
# Set up the objects described in the manual.
state <- c("tas", "sa",  "qld", "nsw", "nsw", "nt",  "wa",  "wa",
             "qld", "vic", "nsw", "vic", "qld", "qld", "sa",  "tas",
             "sa",  "nt",  "wa",  "vic", "qld", "nsw", "nsw", "wa",
             "sa",  "act", "nsw", "vic", "vic", "act")
statef <- factor(state)
incomes <- c(60, 49, 40, 61, 64, 60, 59, 54, 62, 69, 70, 42, 56,
               61, 61, 61, 58, 51, 48, 65, 49, 49, 41, 48, 52, 46,
               59, 46, 58, 43)
factor(cut(incomes, breaks = 35+10*(0:7))) -> incomef
table(incomef,statef)
