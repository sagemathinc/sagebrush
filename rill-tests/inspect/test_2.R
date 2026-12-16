# Rill corpus: summary() of vectors through stats.py, and str() (missing and named objects, how many numbers it shows), A3.
# Each case runs in a fresh R session; its recorded output is test_2.out.json (run.py --regen).
#-- sum-int
summary(1:10)
#-- sum-double
summary(c(1.5, 2.25, 3, 10))
#-- sum-na
summary(c(1, NA, 3, 4))
#-- sum-big
summary(c(123456, 234567, 345678))
#-- sum-small
summary(c(0.001234, 0.002, 0.0031))
#-- sum-one
summary(5)
#-- sum-neg
summary(c(-3, 0, 2.5, 7))
#-- sum-logical
summary(c(TRUE, FALSE, TRUE, NA))
#-- sum-logical-all-true
summary(c(TRUE, TRUE))
#-- sum-character
summary(c("a", "b", "c"))
#-- sum-factor
summary(factor(c("a", "b", "a", "c")))
#-- sum-factor-na
summary(factor(c("x", NA, "y", "x")))
#-- sum-value
s <- summary(c(2, 4, 6))
s[["Mean"]]
names(s)
#-- sum-zap
summary(c(1e-10, 1, 2)); summary(c(1e-8, 1)); summary(c(1e-7, 200))
#-- sum-wide-range
summary(c(1e10, 1)); summary(c(0.1, 123456))
#-- sum-all-na
summary(c(NA_real_, NA))
#-- sum-infinite
summary(c(1.5, Inf)); summary(c(-Inf, Inf, NaN, 1))
#-- sum-integer-na
summary(c(1L, NA))
#-- sum-empty
summary(NULL); summary(character(0)); summary(logical(0)); summary(factor(character(0)))
#-- str-df-empty
str(data.frame()); str(data.frame(a = 1:2)[, 0]); str(data.frame(a = integer(0), b = character(0)))
#-- str-object-missing
str()
#-- str-object-named
str(foo = 1)
#-- str-numbers-shown
str((1:10) + 0.25); str(as.numeric(1:20)); str(rep(1.25, 20)); str(1:20 / 3); str(c(123456.7, 2, 3, 4, 5, 6, 7)); str(rep(1e15, 12)); str(c(1e-5, 1:11)); str(seq(0.1, 2, by = 0.1))
#-- str-numbers-shown-nested
str(list(a = (1:10) + 0.25)); str(data.frame(x = (1:10) + 0.25)); str(c(rep(1, 9), 1.25, rep(1, 10)))
