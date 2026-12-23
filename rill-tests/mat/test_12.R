# Rill corpus: solve(), det() and eigen() at the steps that decide whether R stops, which number it prints and the
# last digits, on R 4.5.3.  Each case runs in a fresh session.
#-- solve-singular-hilbert-number
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
h <- function(n) { i <- rep(1:n, n); j <- rep(1:n, each = n); matrix(1 / (i + j - 1), n) }
for (n in c(8, 12, 80)) print(g(solve(h(n))))
#-- solve-scaled-diagonal-past-64
g <- function(e) tryCatch({ x <- e; "solved" }, error = function(e) conditionMessage(e))
for (n in c(64, 65, 100)) for (e in c(1e-15, 2.3e-16, 2.2e-16, 1e-17)) print(g(solve(diag(c(rep(1, n - 1), e)))))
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
