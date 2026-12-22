# Rill corpus: elementary mathematical functions (first-hour fh-005, fh-006, fh-069): sqrt, exp, expm1, log, log10,
# log2, log1p, floor, ceiling, trunc, round and signif.  Each case runs in a fresh R session; its recorded output is
# test_1.out.json (run.py --regen).
#-- math-sqrt
sqrt(16)
sqrt(2)
sqrt(c(0, 1, 4, 9, 2.25))
sqrt(1e-320)
#-- math-sqrt-negative-warns
sqrt(-1)
#-- math-sqrt-names-keep
sqrt(c(a = 4, b = -1, c = NA))
#-- math-sqrt-integer-logical
sqrt(4L)
typeof(sqrt(4L))
sqrt(TRUE)
sqrt(c(NA, FALSE))
#-- math-exp
exp(1)
exp(c(-Inf, 0, 1, 2, 709, 710, NA))
exp(-746)
print(exp(1), digits = 17)
#-- math-expm1-log1p
expm1(1e-10)
expm1(c(0, 1, -Inf))
log1p(1e-10)
log1p(c(0, -1, 1))
#-- math-log1p-negative-warns
log1p(-2)
#-- math-log
log(100)
log(c(1, exp(1), 10, Inf, 0))
log(-1:1)
#-- math-log-warns-once
log(c(-1, 0, 1, NA, NaN, Inf))
#-- math-log10-log2
log10(1000)
log10(c(0.001, 1, 10, 100))
log2(8)
log2(c(0.5, 1, 1024, 0))
#-- math-log10-negative-warns-without-call
log10(-1:1)
#-- math-log-base
log(8, base = 2)
log(100, 10)
log(1000, 10) == 3
log(9, 3)
log(2, 2:4)
log(c(1, 8, 64), base = c(2, 4))
log(1:4, c(2, 4))
#-- math-log-base-edges
log(8, 0)
log(8, 1)
log(8, base = NA)
log(NA, 2)
log(numeric(0), 2)
log(8, numeric(0))
#-- math-log-base-names
log(c(a = 1, b = 8), 2)
#-- math-log-base-negative-warns
log(-8, 2)
#-- math-log-base-nan-warns
log(1, 1)
#-- math-log-matching
log(x = 8, 2)
log(base = 2, 8)
log(100, b = 10)
#-- math-log-e-base-warns-without-call
log(-1, exp(1))
#-- math-floor-ceiling-trunc
floor(2.7)
ceiling(2.1)
trunc(-2.7)
floor(c(-2.5, -0.5, 0.5, 2.5, NA))
ceiling(c(-2.5, -0.5, 0.5, 2.5, NaN))
trunc(c(-2.7, 2.7, Inf, -Inf))
#-- math-signed-zero
1 / ceiling(-0.5)
1 / trunc(-0.4)
1 / floor(0.4)
#-- math-floor-types
floor(2L)
typeof(floor(2L))
ceiling(TRUE)
trunc(2.7, 1)
floor(1e300)
#-- math-matrix-keeps-dim
m <- matrix(c(1, 4, 9, 16), 2, dimnames = list(c("r1", "r2"), c("A", "B")))
sqrt(m)
floor(matrix(c(1.5, -2.5, 3.9, 4), 2, dimnames = list(NULL, c("A", "B"))))
#-- math-round
round(3.14159, 2)
round(3.14159)
round(2.5)
round(-1.5)
round(0.5 + -2:4)
round(123.456, -1)
round(1234.5, -2)
#-- math-round-half-even-by-measure
round(0.15, 1)
round(2.675, 2)
round(0.125, 2)
round(-1.005, 2)
round(1/3, 5)
round(-2.5)
#-- math-round-integer
round(5L)
typeof(round(2L))
round(c(5L, 15L, 25L), -1)
#-- math-round-digits-forms
round(digits = 1, 2.345)
round(x = 2.567, d = 1)
round(2.567, TRUE)
round(2.5, 0.7)
round(2.567, 1.9)
round(1.23456789, 2.5)
round(1.23456789, -0.5)
round(5.5, -0.4)
#-- math-round-digits-na-nan
round(3.14159, NA)
round(2.567, NA_integer_)
round(2.567, NaN)
round(NA, 2)
round(NaN)
#-- math-round-recycles-digits
round(3.14159, c(1, 2))
round(c(1.234, 5.678), 1:2)
round(c(1.11, 2.22, 3.33), 1:2)
round(c(a = 1.26, b = 2.5), c(1, 0, 2))
round(c(a = 1.26, b = 2.5), 1)
round(numeric(0), 1:2)
#-- math-round-large-digits
round(1e300, 2)
round(1.5, 400)
round(12345, -400)
round(Inf, 2)
round(123, -3)
round(1500, -3)
round(5e307, -308)
round(1e308, -308)
#-- math-round-matrix
round(matrix(c(1.26, 2.5, 3.14, 4.4), 2), 1)
#-- math-round-signed-zero
1 / round(-0.4)
1 / round(-0.04, 1)
#-- math-signif
signif(123456, 2)
signif(0.000123456, 2)
signif(-123.456, 1)
signif(123.456)
signif(pi, 3)
signif(1:3)
signif(pi)
signif(123456789)
#-- math-signif-digits-limits
signif(123, 0)
signif(123.456, -1)
signif(123.456, 30)
signif(2.567, 1.9)
signif(1.23456789, 2.5)
signif(c(123.456, 0.001234), NA)
signif(0)
signif(Inf, 3)
#-- math-signif-integer
signif(123456L, 2)
typeof(signif(123456L, 2))
#-- math-non-numeric-sqrt
sqrt("a")
#-- math-non-numeric-log
log("a")
#-- math-non-numeric-log-base
log(8, "a")
#-- math-non-numeric-floor
floor("a")
#-- math-non-numeric-trunc
trunc("a")
#-- math-non-numeric-round
round("a")
#-- math-non-numeric-round-digits
round(2.567, "1")
#-- math-non-numeric-signif
signif("a", 2)
#-- math-null
sqrt(NULL)
#-- math-null-round
round(NULL)
#-- math-list
sqrt(list(1))
#-- math-digits-length-zero
round(1:3, numeric(0))
#-- math-factor-sqrt
sqrt(factor("a"))
#-- math-factor-floor
floor(factor("a"))
#-- math-factor-round
round(factor(c("a", "b")))
#-- math-factor-round-reversed
round(factor(c("c", "b", "a")))
#-- math-factor-round-one
round(factor("z"))
#-- math-factor-round-digits
round(factor(c("b", "a", "b")), 2)
#-- math-factor-signif
signif(factor(c("b", "a", "b")))
#-- math-arity-sqrt-none
sqrt()
#-- math-arity-sqrt-two
sqrt(1, 2)
#-- math-arity-trunc-none
trunc()
#-- math-arity-log-none
log()
#-- math-arity-log-three
log(1, 2, 3)
#-- math-arity-round-none
round()
#-- math-arity-round-three
round(1, 2, 3)
#-- math-arity-signif-none
signif()
#-- math-two-warnings
log(-1)
sqrt(-4)
#-- math-warning-then-error
log(-1)
sqrt("a")
#-- math-attrs-from-longer-second-argument
log(8, c(a = 2, b = 4))
round(1.234, c(a = 1, b = 2))
signif(1.234, c(a = 1, b = 2))
round(c(x = 1.234), c(a = 1, b = 2))
round(c(a = 1.234, b = 5.6), c(x = 1, y = 2, z = 3))
log(8, matrix(c(2, 4), 1))
#-- math-attrs-x-wins-at-equal-length
round(c(x = 1.234, y = 5.678), c(a = 1, b = 2))
log(c(x = 8, y = 16), c(a = 2, b = 4))
round(matrix(c(1.234, 5.678), 1), c(a = 1, b = 2))
round(c(1.234, 5.678), matrix(1:2, 1))
round(c(1.234, 5.6), c(a = 1))
#-- math-round-scaling-underflow
round(1e-320, -10)
round(1e-300, -100)
round(5e-324, -1)
1 / round(-1e-320, -10)
1 / round(-12345, -308)
1 / round(-12345, -309)
#-- math-infinite-digits
round(1.23, Inf)
round(1.23, -Inf)
1 / round(-1.23, -Inf)
signif(1.23, Inf)
signif(1.23, -Inf)
round(numeric(0), Inf)
round(c(1.5, NA), Inf)
round(Inf, Inf)
#-- math-digits-beyond-integer-range
round(c(1.23, NA, NaN, Inf), 2147483648)
round(c(1.23, NA, NaN, Inf), -2147483648)
signif(c(1.23, NA, NaN, Inf), 2147483648)
signif(c(1.23, NA, NaN, Inf), -2147483648)
round(2.5, digits = 1e10)
round(2.5, digits = -1e10)
signif(2.5, 1e10)
#-- math-empty-result-takes-x-attributes
dim(log(8, matrix(numeric(0), 3, 0)))
dim(log(matrix(numeric(0), 3, 0), 2))
dim(round(matrix(numeric(0), 3, 0), 2))
dim(signif(matrix(numeric(0), 0, 2), 2))
#-- math-break-in-log-argument
log(8, break)
#-- math-break-in-round-argument
round(1, break)
#-- math-next-in-signif-argument
signif(next)
#-- math-break-in-one-argument-log
log(break)
