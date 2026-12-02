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
