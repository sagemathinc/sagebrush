# Rill corpus: solve() with tol = 0 or less solves on engine/nd's solve alone, its errors R's; chol2inv() at
# sizes around 64, extreme magnitudes and cancellation (#6706).
# Each case runs in a fresh R session; its recorded output is test_8.out.json (run.py --regen).
#-- solve-tol-zero
A <- matrix(((1:9 * 37) %% 11) / 7 + c(3, 0, 0, 0, 3, 0, 0, 0, 3), 3); b <- c(1, 2, 3)
print(solve(A, b, tol = 0)); print(solve(A, tol = 0))
print(solve(A, b, tol = -1)); print(solve(A, cbind(b, 2 * b), tol = 0))
#-- solve-tol-zero-names
A <- matrix(((1:9 * 37) %% 11) / 7 + c(3, 0, 0, 0, 3, 0, 0, 0, 3), 3); b <- c(p = 1, q = 2, r = 3)
solve(A, b, tol = 0); solve(A, cbind(u = b, v = -b), tol = 0)
#-- solve-tol-zero-singular
solve(matrix(c(1, 2, 2, 4), 2), c(1, 1), tol = 0)
#-- solve-tol-zero-singular-first
solve(matrix(c(0, 0, 0, 1, 0, 0, 0, 0, 1), 3), c(1, 1, 1), tol = 0)
#-- solve-tol-zero-tiny
solve(diag(c(1, 1e-309)), c(1, 1e-309), tol = 0)
solve(matrix(c(1, 1, 1, 1 + 1e-15), 2), c(2, 2), tol = 0)
#-- solve-tol-tiny-refused
solve(diag(c(1, 1e-309)), c(1, 1e-309), tol = 1e-310)
#-- solve-tol-zero-large
n <- 100; A <- matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n) + diag(n); b <- ((1:n * 13) %% 7) - 3
x <- solve(A, b, tol = 0); print(signif(x[c(1:4, 97:100)], 10)); max(abs(A %*% x - b)) < 1e-10
#-- chol2inv-engine
n <- 80; M <- crossprod(matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n)) + diag(n); R <- chol(M); X <- chol2inv(R)
max(abs(X %*% M - diag(n))) < 1e-8; print(signif(as.vector(X)[c(1:3, 81:83, 6400)], 12))
dim(chol2inv(R, size = 70)); print(signif(as.vector(chol2inv(R, size = 64))[63 * 64 + 60:64], 12))
#-- chol2inv-engine-unit
N <- outer(1:64, 1:64, "<=") * 1; Y <- chol2inv(N); print(as.vector(Y)[c(1:3, 65:67, 4095:4096)]); sum(Y)
#-- chol2inv-engine-zero-pivot
n <- 80; M <- crossprod(matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n)) + diag(n); R <- as.vector(chol(M))
R[69 * 80 + 70] <- 0; chol2inv(matrix(R, 80))
#-- chol2inv-engine-size-past-ncol
chol2inv(outer(1:64, 1:64, "<=") * 1, size = 65)
#-- chol2inv-engine-huge-entries
for (n in c(63, 64, 65, 80)) {
  u <- as.vector(diag(n)); u[1 + (0:3) * n] <- c(1e308, -1e308, 1e308, 1e308); u[3 * n + 2:3] <- -1
  x <- as.vector(chol2inv(matrix(u, n))); print(c(sum(!is.finite(x)), x[1], x[1 + 3 * n], sum(x)))
}
#-- chol2inv-engine-extreme-scale
n <- 64; M <- crossprod(matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n)) + diag(n); R <- chol(M)
for (s in c(1e150, 1e-150, 1e300, 1e-300)) {
  x <- as.vector(chol2inv(R * s)); print(c(sum(!is.finite(x)), sum(x == 0)), digits = 3); print(signif(x[c(1, 2, 4096)] * s^2, 8))
}
#-- chol2inv-engine-overflowing-inverse
u <- as.vector(diag(64)); u[1] <- 1e-200; u[65] <- 1
x <- as.vector(chol2inv(matrix(u, 64))); print(c(sum(!is.finite(x)), sum(is.nan(x)))); print(x[c(1, 2, 65, 66, 4096)])
#-- chol2inv-cancellation
n <- 64; u <- as.vector(diag(n)); a <- 2^54
u[c(2, 3) + (1:2) * n] <- a; u[1 + (1:3) * n] <- c(a, -a, 1); u[2:4 + 4 * n] <- c(-a, -a, -1)
x <- as.vector(chol2inv(matrix(u, n))); print(c(x[1 + 4 * n], x[1], sum(!is.finite(x))))
