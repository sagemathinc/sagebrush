# Rill corpus: summary(), A3 (numbers, logicals, strings, factors, data frames).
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
#-- sum-df
summary(data.frame(x = 1:4, y = c(2.5, 3, 4, 10)))
#-- sum-df-mixed
summary(data.frame(n = c(1, 2, 3), f = factor(c("u", "v", "u")), s = c("p", "q", "r")))
#-- sum-df-na
summary(data.frame(a = c(1, NA, 3)))
#-- sum-df-logical
summary(data.frame(b = c(TRUE, FALSE, TRUE)))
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
#-- sum-df-headers
summary(data.frame(abcd = 1:3, abcdefghijkl = 1:3, averyveryverylongname = 1:3))
#-- sum-df-factor-counts
summary(data.frame(f = factor(c("a", "a", "a", "a", "a", "a", "a", "a", "a", "a", "bb", NA))))
#-- sum-df-logical-counts
summary(data.frame(b = c(TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, FALSE, NA)))
#-- sum-df-wrap
summary(data.frame(alpha = c(10.4, 15.2, 33.9), beta = c(4, 6, 8), gamma = c(71.1, 120.8, 472),
                   delta = c(52, 96.5, 335), epsilon = c(2.76, 3.08, 4.93), zeta = c(0, 0.4375, 1)))
#-- sum-df-wrap-at-width
summary(data.frame(a = c(10.4, 15.2, 33.9), b = c(10.4, 15.2, 33.9), c = c(10.4, 15.2, 33.9),
                   d = c(10.4, 15.2, 33.9), e = c(10.4, 15.2, 33.9)))
#-- summary-df-no-columns
summary(data.frame()); summary(data.frame(a = 1:2)[, 0]); x <- summary(data.frame()); dim(x)
#-- str-df-empty
str(data.frame()); str(data.frame(a = 1:2)[, 0]); str(data.frame(a = integer(0), b = character(0)))
