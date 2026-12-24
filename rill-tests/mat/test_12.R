# Rill corpus: solve(), det() and eigen() at the steps that decide whether R stops, which number it prints and the
# last digits, on R 4.5.3.  Each case runs in a fresh session.
#-- solve-singular-hilbert-number
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
h <- function(n) { i <- rep(1:n, n); j <- rep(1:n, each = n); matrix(1 / (i + j - 1), n) }
for (n in c(8, 12, 80)) print(g(solve(h(n))))
#-- solve-scaled-diagonal-past-64
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
for (e in c(1e-15, 2.3e-16, 2.2e-16, 1e-17)) print(g(solve(diag(c(rep(1, 63), e)))))
for (n in c(65, 100)) for (e in c(2e-15, 1e-17)) print(g(solve(diag(c(rep(1, n - 1), e)))))
#-- solve-diagonal-near-tol-past-64-refused
solve(diag(c(rep(1, 64), 2.3e-16)))[1, 1]
#-- solve-near-tol-past-64
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
for (n in c(60, 70, 90)) {
  m <- matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n) + diag(n)
  m[, n] <- m[, 1] + m[, n] * 1e-3
  for (tol in c(1e-3, 1e-4, 2e-5, 1e-5, 5e-6, 1e-6, 1e-7)) print(g(solve(m, tol = tol)))
}
#-- solve-default-tol
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
for (e in c(2^-52, 2^-52 * (1 - 2^-53), 2^-52 * (1 + 2^-52))) print(g(solve(diag(c(1, e)))))
#-- det-by-logarithm
for (m in list(matrix(c(1, 2, 3, 4), 2), matrix(c(2, -1, 0, -1, 2, -1, 0, -1, 2), 3), diag(c(3, 5, 7)), matrix(c(0.3, 1.7, 2.9, 1.1), 2), matrix(7)))
  print(det(m), digits = 17)
#-- det-past-32
s <- function(n) { m <- matrix(((1:(n * n) * 37) %% 101) / 50 - 1, n); m[, n] <- m[, 1]; m }
for (n in c(5, 31, 32, 33, 34, 50, 70)) { m <- diag(n); m[1, 2] <- 1e17; m[2, 1] <- 1e-17 * 3; cat(n, format(det(m), digits = 15), det(m * 0), "\n") }
for (n in c(32, 33, 40, 70)) { m <- matrix(0, n, n); m[col(m) == n + 1 - row(m)] <- 1e10; cat(n, det(m), "\n") }
for (n in c(4, 33)) { m <- diag(n) * 1e200; cat(n, det(m), det(-m), "\n") }
#-- eigen-equal-values
eigen(matrix(c(7, 0, 0, 7), 2))
eigen(diag(2) * 1e-3)$vectors
#-- eigen-largest-entry-range
for (s in c(1e-119, 1e-60, 1e60, 9e74)) print(eigen(matrix(c(0.5, -0.1, -0.1, 0.3), 2) * s), digits = 17)
#-- chol2inv-digits
u <- matrix(c(1.3, 0, 0, 0.7, 2.1, 0, -0.4, 0.9, 1.7), 3); print(chol2inv(u), digits = 17)
#-- solve-large-tol-decides
a <- diag(65) * 3; a[1:2, 1:2] <- matrix(c(2, 4, -3, 0), 2); solve(a, tol = 0.45)[2, 1]
solve(diag(1e-300, 65))[1, 1]
#-- solve-large-singular-by-the-estimate
a <- diag(65); a[1:2, 1:2] <- matrix(c(5, 7, 3, 4.2), 2); solve(a)[1, 1]
#-- solve-large-tol-equal-refused
solve(diag(c(3, rep(5, 64))), tol = 0.6000000000000001)[1, 1]
#-- solve-large-near-singular-refused
a <- diag(65); a[1:3, 1:3] <- matrix(c(5, 0, 3, 0, 1, 1, 5, 1, 4 - 14 * 2^-51), 3); solve(a)[3, 3]
#-- solve-large-tiny-refused
solve(diag(1e-307, 65))[1, 1]
#-- solve-large-infinite-inverse
a <- diag(65); a[1:3, 1:3] <- matrix(c(1, 0, 0, 1, 1, 0, 1, 1, 1e-309), 3); solve(a)[1, 3]
#-- det-33-pivots-overflow
a <- diag(33); a[1:2, 1:2] <- matrix(c(0.13, 0.1, 15e307, -6.43846981016162e307), 2); det(a)
a <- diag(100); a[1:2, 1:2] <- matrix(c(0.13, 0.1, 15e307, -6.43846981016162e307), 2); det(a)
#-- det-zero-or-infinite-refused
a <- diag(33) * 1e12; a[1:3, 1:3] <- matrix(c(5, 0, 3, 0, 1, 1, 5, 1, 4), 3); det(a)
#-- det-infinite-or-zero-refused
a <- diag(33) * 1e12; a[1:3, 1:3] <- matrix(c(5, 0, 3, 0, 1, 1, 7, -4.200000000000001, 0), 3); det(a)
#-- chol2inv-cancelled-entry
s <- 2^54; u <- matrix(c(3, 0, 0, 0, 2, 1, 0, 0, 5, 7, 1, 0, -9 * s, 0, s, 1), 4); chol2inv(u)[1, 4]
