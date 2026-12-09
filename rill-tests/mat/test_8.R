# Rill corpus: solve() with tol = 0 or less solves on engine/nd's solve alone, and chol2inv() inverts a factor
# from 64 x 64 on engine/nd's triangular solve; the errors stay R's.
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
