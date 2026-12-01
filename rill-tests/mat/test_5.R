# Regressions for outer(), %o%, and mixed factor arithmetic.
#-- outer-op-named
`%o%`(Y = 3, X = 1:2)
#-- outer-op-extra
`%o%`(1, 2, 3)
#-- outer-op-missing-y
`%o%`(1)
#-- outer-op-formal-order
`%o%`(Y = {cat("Y"); 2}, X = {cat("X"); 3})
#-- outer-op-empty-x
`%o%`(, {cat("Y"); 2})
#-- outer-op-empty-y
`%o%`(1, Y = )
#-- outer-op-missing-y-effect
`%o%`({cat("X"); 1})
#-- outer-op-duplicate
`%o%`(X = 1, X = 2, Y = 3)
#-- outer-nested-operator
outer(1, 2, "outer", "+", 3)
#-- outer-nested-lazy-dots
outer(1, 2, "outer", "*", cat("forced"))
#-- outer-nested-fun-lookup
outer(1, 2, "outer", "nosuch", unknownExtra)
#-- outer-nested-ok
outer(1, 2, "outer", "+")
#-- outer-nested-op-extra
outer(1, 2, "%o%", cat("extra"))
#-- outer-nested-op-frame
outer(NULL, 2, "%o%")
#-- factor-mixed-names
f <- factor(c("a", "b")); names(f) <- c("a", "b")
o <- ordered("a"); names(o) <- "z"
names(o * f)
#-- factor-mixed-names-tie
f <- factor(c("a", "b")); names(f) <- c("a", "b")
o <- ordered(c("a", "b")); names(o) <- c("c", "d")
names(o * f); names(f * o)
#-- factor-mixed-names-shorter
f <- factor(c("a", "b"))
o <- ordered("a"); names(o) <- "z"
names(o * f); names(f * o)
#-- factor-warning-names
f <- factor(c("a", "b")); names(f) <- c("a", "b")
names(f + 1)
#-- factor-mixed-array-refused
f <- outer(1, c(1, 2), "factor")
o <- ordered("a"); names(o) <- "z"
dim(o * f)
#-- outer-complex-na-inf
outer(NA_complex_, Inf); outer(Inf, NA_complex_)
#-- outer-complex-na-finite
outer(NA_complex_, 1); outer(1, NA_complex_)
#-- outer-complex-na-parts
outer(complex(real = NA, imaginary = 1), Inf); outer(NA_real_, 1i); outer(NA_real_, Inf + 1i)
#-- outer-complex-na-grid
a <- c(NA_complex_, NaN+NaN*1i, 0i, 1i, Inf+0i, complex(real = NA, imaginary = 1))
outer(a, a)
