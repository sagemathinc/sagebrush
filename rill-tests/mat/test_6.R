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
#-- solve-tiny-not-singular
solve(diag(1e-280, 2)); solve(diag(1e-307, 2)); solve(diag(2^-1021, 2), c(2^-1021, 2^-1020)); solve(diag(c(3e-308, 7e-308)), c(3e-308, 1.4e-307)); solve(diag(1e-307, 2), c(1e-307, 2e-307)); solve(diag(4.5e-308, 2))
solve(matrix(c(2, 1, 1, 3), 2) * 1e-290); solve(diag(c(1, 1e-309)), c(1, 1e-309), tol = 0)
#-- solve-small-rcond-diagnostic
solve(diag(c(1, 1e-307)))
#-- solve-inverse-nan-singular
solve(matrix(c(1, 0, 0, 1, 1, 0, 1, 1, 1e-309), 3))
#-- solve-inverse-overflow-singular
solve(matrix(c(1.0073560464915052e-308, -4.6784481508575411e-309, 3.585386119646508e-309, -1.0561608701300981e-308, 7.9196553767336859e-309, 4.9122902892503377e-309, 1.0831294434221383e-308, 6.4134905001777983e-309, 4.5769065596834587e-309, -3.5315211846443826e-309, 8.7062116298225876e-309, 5.1124985248051854e-309, 8.3701148863845049e-309, 7.6150325797145135e-310, 4.0072070143159065e-311, 2.9815463797716577e-309, 3.3628608212035869e-309, 2.2647251743580241e-309, 1.7302935938952706e-308, -4.4702432909366912e-309, 1.3024091852916387e-308, -4.7559051185022375e-309, 1.8015556701698662e-309, 2.084633758964738e-309, 1.0317696768185373e-308), 5))
#-- solve-inverse-overflow-large-entries
solve(matrix(c(1e308, 0, 0, 1e308, 1e308, 0, 1, 1, 1e-309), 3))
#-- solve-overflowing-inverse-tiny-tol
a <- matrix(c(1e200, 0, 0, 1e200, 1e200, 0, 1e200, 1e200, 1e-110), 3); solve(a, c(1e200, 0, 0), tol = 1e-312)
solve(a, cbind(c(1e200, 0, 0), c(0, 1e200, 0)), tol = 1e-312)
#-- solve-overflowing-inverse-default-tol
a <- matrix(c(1e200, 0, 0, 1e200, 1e200, 0, 1e200, 1e200, 1e-110), 3); solve(a, c(1e200, 0, 0))
