# Rill corpus: matrix edges from the B84r audit (lib/_rill/mat.py, lib/_rill/access.py), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_6.out.json (run.py --regen).
#-- isna-keeps-dim
m <- matrix(c(1, NA, NaN, Inf), 2, dimnames = list(c("a", "b"), c("c", "d"))); is.na(m); is.nan(m); is.finite(m); is.infinite(m)
is.na(matrix(c("a", NA), 1)); is.na(matrix(logical(0), 0, 3)); which(is.na(matrix(c(1, NA, NA, 2), nrow = 2)), arr.ind = TRUE)
#-- crossprod-na-nan-order
crossprod(NA, NaN); crossprod(NaN, NA); tcrossprod(NA, NaN); NA %*% NaN; crossprod(c(NA, 1), c(1, NaN)); crossprod(c(NaN, 1), c(1, NA)); crossprod(c(NaN, NA))
#-- bind-na-labels
a <- matrix(1:4, 2, dimnames = list(c("a", NA), c("a", NA))); cbind(a); rbind(a); cbind(a, a); cbind(x = c(1, 2), a)
#-- product-zero-extent
dim(matrix(numeric(0), 1, 0) %*% 1:2); dim(1:2 %*% matrix(numeric(0), 0, 2)); dim(crossprod(1, matrix(numeric(0), 0, 1))); dim(matrix(numeric(0), 2, 0) %*% 1); dim(crossprod(matrix(numeric(0), 0, 2), 1))
#-- product-zero-extent-error
matrix(numeric(0), 2, 2) %*% 1:3
#-- solve-tiny-singular
solve(matrix(2.3e-308)); solve(matrix(1e-308), tol = 0); solve(matrix(c(2, 1, 1, 3), 2) * 1e-300)
#-- solve-tiny-singular-error
solve(matrix(1e-308))
#-- solve-zero-rows
solve(matrix(numeric(0), 0, 2))
#-- chol-nonsquare
chol(matrix(1, 2, 3))
#-- chol-coercible-arguments
chol2inv(matrix(c(2, 0, 1, 3), 2), size = "1"); chol2inv(matrix(c(2, 0, 1, 3), 2), size = " 2 "); chol2inv(matrix(c(2, 0, 1, 3), 2), size = 1 + 0i); chol(diag(2), pivot = 0 + 0i); chol(diag(2), pivot = c(FALSE, TRUE))
#-- chol2inv-size-text
chol2inv(matrix(c(2, 0, 1, 3), 2), size = "x")
#-- isna-array-names-dropped
m <- matrix(c(NA, 1), 2); names(m) <- c("a", "b"); names(is.na(m)); names(is.nan(m)); names(is.finite(m)); names(is.infinite(m)); is.na(m); x <- c(a = 1, b = NA); is.na(x)
#-- chol-pivot-integer-coercion
chol(diag(2), pivot = 0+1i); chol(diag(2), pivot = "0.9"); chol(diag(2), pivot = 0.5); chol(diag(2), pivot = c(0+1i, 1))
#-- chol-pivot-text-na
chol(diag(2), pivot = "TRUE")
#-- chol-pivot-integer-range
chol(diag(2), pivot = 1e10)
#-- chol-pivot-complex-nan
chol(diag(2), pivot = complex(real = 0, imaginary = NaN))
#-- chol-pivot-after-shape
chol(matrix(1, 2, 3), pivot = "x")
#-- chol2inv-size-integer-coercion
chol2inv(diag(2), size = 1+1i); chol2inv(diag(2), size = 2.5+1i); chol2inv(diag(2), size = c(1+1i, 2))
#-- chol2inv-size-complex-nan
chol2inv(diag(2), size = complex(real = 1, imaginary = NaN))
#-- chol2inv-size-complex-na
chol2inv(diag(2), size = complex(real = 1, imaginary = NA))
#-- chol2inv-size-integer-range
chol2inv(diag(2), size = "2147483648")
#-- chol2inv-size-integer-range-complex
chol2inv(diag(2), size = 3e9+1i)
#-- chol-pivot-two
chol(diag(2), pivot = "2")
#-- chol-pivot-two-complex
chol(diag(2), pivot = 2+1i)
#-- chol-pivot-minus-one
chol(diag(2), pivot = -1)
#-- chol-pivot-fractions
chol(diag(2), pivot = -0.5); chol(diag(2), pivot = "0.9")
#-- chol-pivot-before-entries
chol(matrix(Inf, 1, 1), pivot = NA)
#-- chol-pivot-after-dims
chol(matrix(numeric(0), 0, 0), pivot = 0+1i)
#-- solve-near-largest-singular
solve(diag(2.3e-308, 2))
#-- solve-near-largest-singular-boundary
solve(diag(4.4e-308, 2))
#-- solve-near-largest-solves
solve(diag(4.5e-308, 2)); solve(diag(1e-307, 2)); solve(diag(2^-1021, 2), c(2^-1021, 2^-1020))
solve(diag(c(3e-308, 7e-308)), c(3e-308, 1.4e-307)); solve(diag(1e-300, 2)); solve(matrix(c(2, 1, 1, 3), 2) * 1e-290)
#-- solve-dense-near-largest-singular
solve(matrix(c(-3, -4, 1, 1), 2) * 2.24e-307)
#-- solve-inverse-nan-singular
solve(matrix(c(1, 0, 0, 1, 1, 0, 1, 1, 1e-309), 3))
#-- solve-large-entries-singular
solve(matrix(c(1e308, 0, 0, 1e308, 1e308, 0, 1, 1, 1e-309), 3))
#-- solve-overflowing-inverse-tiny-tol
a <- matrix(c(1e200, 0, 0, 1e200, 1e200, 0, 1e200, 1e200, 1e-110), 3); solve(a, c(1e200, 0, 0), tol = 1e-312)
solve(a, cbind(c(1e200, 0, 0), c(0, 1e200, 0)), tol = 1e-312); solve(a, c(0, 0, 1e200), tol = 1e-312); solve(a, tol = 1e-312)
x <- rbind(cbind(a, matrix(0, 3, 6)), cbind(matrix(0, 6, 3), diag(6))); solve(x, c(1e200, rep(0, 8)), tol = 1e-312)
solve(matrix(c(1e200, 0, 0, 1e-110), 2), tol = 1e-312); solve(matrix(1e-309), tol = 0)
#-- solve-overflowing-inverse-default-tol
a <- matrix(c(1e200, 0, 0, 1e200, 1e200, 0, 1e200, 1e200, 1e-110), 3); solve(a, c(1e200, 0, 0))
#-- solve-subnormal-diagonal-singular
solve(diag(c(1e-298, 1e-309)), c(1e-298, 1e-309))
#-- solve-subnormal-diagonal-tiny-tol
solve(diag(c(1, 1e-309)), c(1, 1e-309), tol = 1e-310)
#-- solve-small-rcond-diagnostic
solve(diag(c(1, 1e-307)))
#-- solve-rcond-estimate-printed
solve(matrix(c(1, 2, 2, 4.0000001), 2), tol = 1e-6)
#-- solve-large-tiny-tol
a <- matrix(c(1e200, 0, 0, 1e200, 1e200, 0, 1e200, 1e200, 1e-110), 3); a <- rbind(cbind(a, matrix(0, 3, 62)), cbind(matrix(0, 62, 3), diag(62)))
x <- solve(a, c(1e200, rep(0, 64)), tol = 1e-312); c(x[1], sum(abs(x[-1])))
#-- solve-large-subnormal-singular
solve(diag(c(1e-309, rep(1, 64))), c(1e-309, rep(1, 64)))
#-- solve-overflowing-column-norms
s <- 2^1022; solve(matrix(c(s, -s, 0, 0, s, 0, 2 * s, 0, s), 3), c(s, -s, 0))
#-- solve-overflowing-column-norms-tol
s <- 2^1022; solve(matrix(c(s, -s, 0, 0, s, 0, 2 * s, 0, s), 3), c(s, -s, 0), tol = 1)
#-- solve-rcond-estimate-not-exact
solve(matrix(c(2, 4, -3, 0), 2), c(-1, 4), tol = 0.5)
#-- solve-reference-lu-overflows-singular
s <- 5.132599956780345e307; t <- 3.8494499675852585e307
a <- matrix(c(0.3, -0.285, -0.27, -0.135, 0, 1.1, -1.045, -0.5225, 0, 0, 0.3, 0.075, s, s, t, -t), 4)
tryCatch(solve(a, c(0.3, -0.285, -0.27, -0.135)), error = function(e) cat(substr(conditionMessage(e), 1, 34), "\n"))
tryCatch(solve(a), error = function(e) cat(substr(conditionMessage(e), 1, 34), "\n"))
#-- chol2inv-sizes-around-64
for (k in c(63, 64, 65, 100, 160)) { i <- rep(1:k, k); j <- rep(1:k, each = k); u <- matrix(ifelse(j > i, ((i * k + j) * 7919 %% 1009) / 1009 / k / k, ifelse(i == j, 2 + i / k, 0)), k); x <- chol2inv(u); print(dim(x)); print(sum(diag(x))); print(max(abs(x))); print(as.vector(x)[c(1, 2, k + 1, k * k)]) }
#-- chol2inv-size-arg-block
k <- 80; i <- rep(1:k, k); j <- rep(1:k, each = k); u <- matrix(ifelse(j > i, ((i * k + j) * 7919 %% 1009) / 1009 / k / k, ifelse(i == j, 3, 0)), k); x <- chol2inv(u, size = 70); print(dim(x)); sum(diag(x)); max(abs(x))
#-- chol2inv-na-below-diagonal
u <- as.vector(diag(64)); u[2] <- NA_real_; sum(chol2inv(matrix(u, 64)))
u <- as.vector(diag(3)); u[2] <- NA_real_; u[3 + 3] <- NaN; chol2inv(matrix(u, 3))
u <- as.vector(diag(65)) * 2; u[2] <- NA_real_; sum(chol2inv(matrix(u, 65)))
#-- chol2inv-mixed-scale-overflow
u <- as.vector(diag(64)) * 1e154; u[1] <- 1e-160; u[2 * 64 + 1] <- -1e300; x <- chol2inv(matrix(u, 64)); c(sum(is.nan(x)), sum(is.infinite(x)), sum(x == 0, na.rm = TRUE))
u <- as.vector(diag(3)) * 1e154; u[1] <- 1e-160; u[2 * 3 + 1] <- -1e300; chol2inv(matrix(u, 3))
u <- as.vector(diag(100)) * 1e-200; x <- chol2inv(matrix(u, 100)); c(sum(is.infinite(x)), sum(x == 0))
#-- chol2inv-nonfinite-below-diagonal
u <- as.vector(diag(64)); u[2] <- NA_real_; sum(chol2inv(matrix(u, 64)))
chol2inv(matrix(c(2, NaN, 1, 3), 2)); chol2inv(matrix(c(2, -Inf, 1, 3), 2)); chol2inv(matrix(c(TRUE, NA, FALSE, TRUE), 2))
chol2inv(matrix(c(1L, NA, 0L, 2L), 2)); chol2inv(matrix(c(2, NA, NA, NA), 2), size = 1); chol2inv(matrix(c(2, NA, Inf, 1, 3, NA), 3))
#-- chol-nonfinite-below-diagonal
chol(matrix(c(4, NA, 2, 3), 2)); chol(matrix(c(4, NaN, 2, 3), 2)); chol(matrix(c(4L, NA, 2L, 3L), 2))
chol(matrix(c(4, -Inf, 2, 3), 2, dimnames = list(c("a", "b"), c("c", "d")))); chol(matrix(c(TRUE, NA, FALSE, TRUE), 2))
