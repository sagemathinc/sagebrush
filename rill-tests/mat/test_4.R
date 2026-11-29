# Rill corpus: outer() as R's closure computes it (lib/_rill/mat.py), %o%, factor arithmetic and (-Inf)^y, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_4.out.json (run.py --regen).
#-- outer-signed-zero
sprintf("%.17g", outer(0, -1)); sprintf("%.17g", outer(-0, c(1, -1)))
#-- outer-formal-order
outer(Y = {cat("Y"); 2}, X = {cat("X"); 1}, FUN = "+")
#-- outer-formal-order-fun
outer(FUN = {cat("F"); "*"}, Y = {cat("Y"); 2}, X = {cat("X"); 3})
#-- outer-dots-star
outer(1, 2, "*", cat("forced"))
#-- outer-dots-default
outer(1:2, 3, , 5)
#-- outer-dots-operator
outer(1, 2, "+", cat("forced"))
#-- outer-dots-colon
outer(1, 2, FUN = ":", unused = 0)
#-- outer-empty-fun
outer(1, 2, ); outer(1:2, 3:4, )
#-- outer-fun-names
outer(1, 2, "paste"); outer(1:2, 3:4, "paste", sep = "-"); outer("a", "b", "paste0"); outer(1:3, 1:2, "-"); outer(1:2, 1:3, "=="); outer(c(TRUE, FALSE), 1:2)
#-- outer-fun-unknown
outer(1, 1, "nosuchfn")
#-- outer-fun-number
outer(1, 1, 3)
#-- outer-fun-na
outer(1, 2, FUN = NA_character_)
#-- outer-fun-length-mismatch
outer(1:2, 1:2, FUN = "max")
#-- outer-null
typeof(outer(NULL, 1L, "+")); outer(NULL, 1:2, "+"); outer(numeric(), NULL); outer(complex(), NULL)
#-- outer-null-star-error
outer(NULL, 1:2)
#-- outer-null-y-star
outer(c(a = 1L, b = 2L), NULL)
#-- outer-factor
outer(factor("x"), 1, "+")
#-- outer-complex-product
outer(1i, 1); outer(1:2, c(1i, 2)); outer(c(a = 1i), c(b = 2, c = -1))
#-- outer-names
outer(c(a = 1, b = 2), c(x = 3)); outer(c(a = 1, b = 2), 1:2, "+"); outer(1:2, c(x = 3), "+")
#-- outer-empty-names
x <- numeric(); names(x) <- character(); outer(x, 1, "+")
#-- outer-empty-complex-padding
outer(complex(), c(a = 1), "+"); outer(complex(), c(ab = 1), "+"); outer(numeric(), c(a = 1), "+")
#-- outer-warning-attribution
outer(1e20, 1, "%%")
#-- outer-inf-power-warning
outer(-Inf, 1e20, "^")
#-- outer-matrix-refused
outer(matrix(1, 1), 1)
#-- outer-function-value-refused
outer(1:2, 3:4, paste)
#-- outer-missing-y
outer(1:2)
#-- outer-named-xy
outer(X = 1:2, Y = 3)
#-- outer-op
1 %o% 2; c(a = 1, b = 2) %o% 1:3
#-- factor-ops
f <- factor(c("a", "b")); f + 1
#-- factor-ops-left
1 - factor("x")
#-- factor-ops-unary
f <- factor("a"); -f
#-- factor-ops-ordered
o <- factor("a", ordered = TRUE); o + 1
#-- factor-ops-mod
f <- factor(c(x = "a")); f %% 1:3
#-- inf-power-warning
(-Inf)^1e20; (-Inf)^1.8e19; (-Inf)^-1e20; (-2)^1e20; (-Inf)^Inf
#-- complex-padding
print(c(1+1i, 10+10i)); print(c(1+0i, NaN+NaN*1i)); print(c(1.5+2i, 100-0.25i)); print(c(-2e-01-4e-01i, 2e+299+4e+299i)); x <- c(1+1i, NA, 10+10i); x
#-- brace-deparse
quote({1; 2}); quote(if (a) {b})
