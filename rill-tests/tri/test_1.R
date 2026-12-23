#-- tri-1
M <- matrix(1:6, 2)
v <- row(M); print(v); print(typeof(v)); print(class(v)); print(attributes(v))
#-- tri-2
N <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y")))
v <- row(N); print(v); print(typeof(v)); print(class(v)); print(attributes(v))
#-- tri-3
E0 <- matrix(0, 0, 3)
v <- row(E0, as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v))
#-- tri-4
A <- array(1:8, c(2, 2, 2))
tryCatch({ v <- row(A); print(v); print(typeof(v)); print(class(v)); print(attributes(v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-5
A <- array(1:8, c(2, 2, 2))
tryCatch({ v <- row(A, as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-6
C <- matrix(c("a", "b", "c", "d"), 2)
v <- row(C); print(v); print(typeof(v)); print(class(v)); print(attributes(v))
#-- tri-7
tryCatch({ v <- row(list(1,2)); print(v); print(typeof(v)); print(class(v)); print(attributes(v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-8
tryCatch({ v <- row(list(1,2), as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-9
tryCatch({ v <- row("a"); print(v); print(typeof(v)); print(class(v)); print(attributes(v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-10
v <- row(matrix(0,0,0), as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v))
#-- tri-11
M <- matrix(1:6, 2)
v <- row(t(M), as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v))
#-- tri-12
N <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y")))
v <- col(N); print(v); print(typeof(v)); print(class(v)); print(attributes(v))
#-- tri-13
N <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y")))
v <- col(N, as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v))
#-- tri-14
D <- data.frame(p = 1:2, q = c("u", "v"))
v <- col(D, as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v))
#-- tri-15
S <- matrix(1:9, 3)
v <- col(S, as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v))
#-- tri-16
O <- array(1:3, 3)
tryCatch({ v <- col(O); print(v); print(typeof(v)); print(class(v)); print(attributes(v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-17
T <- table(c(1, 1, 2), c("a", "b", "a"))
v <- col(T); print(v); print(typeof(v)); print(class(v)); print(attributes(v))
#-- tri-18
T <- table(c(1, 1, 2), c("a", "b", "a"))
v <- col(T, as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v))
#-- tri-19
tryCatch({ v <- col(5, as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-20
tryCatch({ v <- col(list(1,2)); print(v); print(typeof(v)); print(class(v)); print(attributes(v)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-21
v <- col(matrix(0,3,0)); print(v); print(typeof(v)); print(class(v)); print(attributes(v))
#-- tri-22
v <- col(matrix(0,0,0)); print(v); print(typeof(v)); print(class(v)); print(attributes(v))
#-- tri-23
v <- col(matrix(0,0,0), as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v))
#-- tri-24
v <- col(array(1:2, c(2, 1)), as.factor = TRUE); print(v); print(class(v)); print(levels(v)); print(attributes(v))
#-- tri-25
tryCatch({ print(col(c(2, 3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-26
tryCatch({ print(col()) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-27
M <- matrix(1:6, 2)
print(M[col(M) == 1])
#-- tri-28
E0 <- matrix(0, 0, 3)
print(upper.tri(E0, diag = TRUE))
#-- tri-29
A <- array(1:8, c(2, 2, 2))
v <- upper.tri(A); print(v); print(typeof(v)); print(attributes(v))
#-- tri-30
S <- matrix(1:9, 3)
print(upper.tri(S, diag = TRUE))
#-- tri-31
O <- array(1:3, 3)
v <- upper.tri(O); print(v); print(typeof(v)); print(attributes(v))
#-- tri-32
O <- array(1:3, 3)
print(upper.tri(O, TRUE))
#-- tri-33
T <- table(c(1, 1, 2), c("a", "b", "a"))
print(upper.tri(T, diag = TRUE))
#-- tri-34
C <- matrix(c("a", "b", "c", "d"), 2)
v <- upper.tri(C); print(v); print(typeof(v)); print(attributes(v))
#-- tri-35
C <- matrix(c("a", "b", "c", "d"), 2)
print(upper.tri(C, diag = TRUE))
#-- tri-36
v <- upper.tri(1:3); print(v); print(typeof(v)); print(attributes(v))
#-- tri-37
v <- upper.tri(5); print(v); print(typeof(v)); print(attributes(v))
#-- tri-38
tryCatch({ print(upper.tri(NULL, diag = TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-39
v <- upper.tri(list(1,2)); print(v); print(typeof(v)); print(attributes(v))
#-- tri-40
print(upper.tri(list(1,2), TRUE))
#-- tri-41
v <- upper.tri("a"); print(v); print(typeof(v)); print(attributes(v))
#-- tri-42
v <- upper.tri(matrix(0,0,0)); print(v); print(typeof(v)); print(attributes(v))
#-- tri-43
v <- upper.tri(array(1:2, c(2, 1))); print(v); print(typeof(v)); print(attributes(v))
#-- tri-44
M <- matrix(1:6, 2)
v <- upper.tri(t(M)); print(v); print(typeof(v)); print(attributes(v))
#-- tri-45
M <- matrix(1:6, 2)
print(upper.tri(t(M), diag = TRUE))
#-- tri-46
S <- matrix(1:9, 3)
print(upper.tri(S, diag = 1))
#-- tri-47
S <- matrix(1:9, 3)
print(S[upper.tri(S)])
#-- tri-48
S <- matrix(1:9, 3)
X <- S; X[upper.tri(X)] <- 0L; print(X)
#-- tri-49
M <- matrix(1:6, 2)
v <- lower.tri(M); print(v); print(typeof(v)); print(attributes(v))
#-- tri-50
A <- array(1:8, c(2, 2, 2))
print(lower.tri(A, TRUE))
#-- tri-51
S <- matrix(1:9, 3)
v <- lower.tri(S); print(v); print(typeof(v)); print(attributes(v))
#-- tri-52
O <- array(1:3, 3)
print(lower.tri(O, diag = TRUE))
#-- tri-53
O <- array(1:3, 3)
print(lower.tri(O, TRUE))
#-- tri-54
T <- table(c(1, 1, 2), c("a", "b", "a"))
print(lower.tri(T, diag = TRUE))
#-- tri-55
T <- table(c(1, 1, 2), c("a", "b", "a"))
print(lower.tri(T, TRUE))
#-- tri-56
print(lower.tri(1:3, TRUE))
#-- tri-57
v <- lower.tri(5); print(v); print(typeof(v)); print(attributes(v))
#-- tri-58
print(lower.tri(5, diag = TRUE))
#-- tri-59
v <- lower.tri("a"); print(v); print(typeof(v)); print(attributes(v))
#-- tri-60
print(lower.tri("a", diag = TRUE))
#-- tri-61
print(lower.tri("a", TRUE))
#-- tri-62
print(lower.tri(matrix(0,0,0), diag = TRUE))
#-- tri-63
print(lower.tri(array(1:2, c(2, 1)), TRUE))
#-- tri-64
M <- matrix(1:6, 2)
v <- lower.tri(t(M)); print(v); print(typeof(v)); print(attributes(v))
#-- tri-65
M <- matrix(1:6, 2)
print(lower.tri(t(M), diag = TRUE))
#-- tri-66
S <- matrix(1:9, 3)
tryCatch({ print(lower.tri(S, diag = "a")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-67
S <- matrix(1:9, 3)
tryCatch({ print(lower.tri(S, diag = c(TRUE, FALSE))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-68
S <- matrix(1:9, 3)
print(S[lower.tri(S)])
#-- tri-69
S <- matrix(1:9, 3)
X <- S; X[lower.tri(X)] <- 0L; print(X)
#-- tri-70
S <- matrix(1:9, 3)
X <- S; X[lower.tri(X)] <- NA; print(X)
#-- tri-71
tryCatch({ print(row(1:3, as.factor = stop("b"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-72
tryCatch({ print(row(as.factor = stop("b"), x = stop("a"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-73
print(row(as.factor = { cat("f "); TRUE }, x = { cat("x "); matrix(1:4, 2) }))
#-- tri-74
tryCatch({ print(col(1:3, as.factor = stop("b"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-75
tryCatch({ print(col(as.factor = stop("b"), x = stop("a"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-76
print(col(as.factor = { cat("f "); TRUE }, x = { cat("x "); matrix(1:4, 2) }))
#-- tri-77
tryCatch({ print(upper.tri(NULL, diag = stop("b"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-78
tryCatch({ print(upper.tri(diag = stop("b"), x = stop("a"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-79
print(upper.tri(diag = { cat("d "); TRUE }, x = { cat("x "); matrix(1:4, 2) }))
#-- tri-80
tryCatch({ print(upper.tri(diag = "a", x = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-81
tryCatch({ print(lower.tri(NULL, diag = stop("b"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-82
tryCatch({ print(lower.tri(diag = stop("b"), x = stop("a"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-83
print(lower.tri(diag = { cat("d "); TRUE }, x = { cat("x "); matrix(1:4, 2) }))
#-- tri-84
tryCatch({ print(lower.tri(diag = "a", x = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-85
tryCatch({ print(row(sum)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-86
print(row(matrix(1:4, 2, dimnames = list(c("a", "a"), NULL)), as.factor = TRUE))
#-- tri-87
print(row(matrix(1:4, 2, dimnames = list(c("b", "a"), NULL)), as.factor = TRUE)); print(col(matrix(1:4, 2, dimnames = list(c("b", "a"), NULL)), as.factor = TRUE))
#-- tri-88
print(row(data.frame(p = 1:2, row.names = c("z", "y")), as.factor = TRUE)); print(col(data.frame(q = 1:2, p = 1), as.factor = TRUE))
#-- tri-89
v <- row(matrix(0, 2, 3), as.factor = "TRUE"); print(v)
#-- tri-90
print(col(matrix(0, 2, 12)))
#-- tri-91
m <- matrix(c(1,2,3,4), 2)
print(m[1])
#-- tri-92
m <- matrix(c(1,2,3,4), 2)
print(m[m > 2])
#-- tri-93
m <- matrix(c(1,2,3,4), 2)
print(m[c(TRUE, FALSE, FALSE, TRUE)])
#-- tri-94
d <- matrix(1:4, 2, dimnames=list(c("a","b"), c("p","q")))
print(d[d > 2])
#-- tri-95
d <- matrix(1:4, 2, dimnames=list(c("a","b"), c("p","q")))
print(d[2:3])
#-- tri-96
m <- matrix(c(1,2,3,4), 2)
x <- m; x[x > 2] <- 0; print(x)
#-- tri-97
d <- matrix(1:4, 2, dimnames=list(c("a","b"), c("p","q")))
x <- d; x[x > 2] <- 0L; print(x)
#-- tri-98
m <- matrix(c(1,2,3,4), 2)
x <- m; x[row(x) == col(x)] <- NA; print(x)
#-- tri-99
m <- matrix(c(1,2,3,4), 2)
x <- m; x[3] <- 9; print(x)
#-- tri-100
m <- matrix(c(1,2,3,4), 2)
print(which(m > 2))
#-- tri-101
m <- matrix(c(1,2,3,4), 2)
print(m[-1])
#-- tri-102
m <- matrix(c(1,2,3,4), 2)
print(sum(m[m > 1]))
#-- tri-103
m <- matrix(c(1,2,3,4), 2)
print(row(m) == col(m)); print(row(m) - col(m)); print(abs(row(m) - col(m))); print(row(m) + 10 * col(m))
#-- tri-104
n <- matrix(1:9, 3)
x <- n; x[abs(row(x) - col(x)) == 1] <- 0L; print(x)
#-- tri-105
m <- matrix(c(1,2,3,4), 2)
print(m[1]); print(m[5]); print(m[NA]); print(m[c(1, NA)]); print(m[0]); print(m[-1]); print(m[-(1:4)]); print(m[c(-1, -4)])
#-- tri-106
m <- matrix(c(1,2,3,4), 2)
print(m[m > 2]); print(m[c(TRUE, FALSE)]); print(m[c(TRUE, NA, FALSE, TRUE, TRUE, TRUE)])
#-- tri-107
d <- matrix(1:4, 2, dimnames=list(c("a","b"), c("p","q")))
print(d["a"]); print(d["p"]); print(d[c("a", NA)]); print(typeof(d["a"]))
#-- tri-108
m <- matrix(c(1,2,3,4), 2)
d <- matrix(1:4, 2, dimnames=list(c("a","b"), c("p","q")))
print(m[]); print(d[])
#-- tri-109
m <- matrix(c(1,2,3,4), 2)
tryCatch({ m[cbind(3, 1)] }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-110
m <- matrix(c(1,2,3,4), 2)
tryCatch({ m[cbind(-1, 1)] }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-111
m <- matrix(c(1,2,3,4), 2)
tryCatch({ print(m[cbind(TRUE, FALSE)]); print(m[matrix(TRUE, 1, 2)]); print(m[matrix(1:3, 1)]); print(m[matrix(1:2, 2)]); print(m[matrix(1:4, 2)]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-112
d <- matrix(1:4, 2, dimnames=list(c("a","b"), c("p","q")))
n <- matrix(1:9, 3)
print(d[upper.tri(d)]); print(d[lower.tri(d, diag = TRUE)]); print(n[row(n) + col(n) == 4])
#-- tri-113
m <- matrix(c(1,2,3,4), 2)
tryCatch({ m[1, 2, 3] }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-115
m <- matrix(c(1,2,3,4), 2)
d <- matrix(1:4, 2, dimnames=list(c("a","b"), c("p","q")))
print(d[d > 5]); print(m[NULL]); print(m[integer(0)]); print(m[2.9]); print(m[factor(c("b", "a"))])
#-- tri-116
A <- array(1:12, c(2, 3, 2)); print(A[1]); print(A[A > 9]); print(A[-(1:9)]); print(A[cbind(1, 2, 2)]); print(A[]); print(A[cbind(1, 2)])
#-- tri-117
m <- matrix(c(1,2,3,4), 2)
n <- matrix(1:9, 3)
print(sum(m[m > 1])); print(mean(n[n %% 2 == 0])); print(m[which(m > 1)]); print(m[which.max(m)]); print(max(m[-1])); print(m[order(m, decreasing = TRUE)])
#-- tri-118
n <- matrix(1:9, 3)
C <- cor(n + c(0, 1, 5, 2, 2, 0, 1, 9, 3)); print(round(C[upper.tri(C)], 4)); print(C[lower.tri(C)] == C[upper.tri(C)])
#-- tri-119
m <- matrix(c(1,2,3,4), 2)
tryCatch({ m[3, 1] }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-120
m <- matrix(c(1,2,3,4), 2)
tryCatch({ print(m[m]); print(m[row(m) == 1]); print(m[drop = TRUE, 2]); print(m[2, drop = FALSE]) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- tri-121
m <- matrix(c(1,2,3,4), 2)
x <- m; x[upper.tri(x)] <- 0; print(x); x[lower.tri(x)] <- c(7); print(x); x[row(x) == col(x)] <- 1:2; print(x)
#-- tri-122
d <- matrix(1:4, 2, dimnames=list(c("a","b"), c("p","q")))
x <- d; x[upper.tri(x)] <- NA; print(x); x[is.na(x)] <- 0L; print(x)
#-- tri-123
dim(row(matrix(0, 1e9, 0))); dim(col(matrix(0, 0, 1e9))); dim(col(matrix(0, 1e9, 0))); dim(row(matrix(0, 0, 1e9)))
#-- tri-124
dim(upper.tri(matrix(0, 1e9, 0))); dim(lower.tri(matrix(0, 0, 1e9)))
