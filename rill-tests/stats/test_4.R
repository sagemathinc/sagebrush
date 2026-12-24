# Rill corpus: summary() of a data frame and its printing as a table (lib/_rill/stats.py), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_4.out.json (run.py --regen).
# (sum-df-*, summary-df-no-columns and the factor folding cases were written for #3150's review.)
#-- sum-df-mtcars
summary(mtcars)
#-- sum-df-iris
summary(iris)
#-- sum-df
summary(data.frame(x = 1:4, y = c(2.5, 3, 4, 10)))
#-- sum-df-mixed
summary(data.frame(n = c(1, 2, 3), f = factor(c("u", "v", "u")), s = c("p", "q", "r")))
#-- sum-df-na
summary(data.frame(a = c(1, NA, 3))); summary(data.frame(a = c(1, 2, NA), b = c("x", "y", "z"), f = factor(c("u", "v", "u")), l = c(TRUE, NA, FALSE)))
#-- sum-df-logical
summary(data.frame(b = c(TRUE, FALSE, TRUE)))
#-- sum-df-headers
summary(data.frame(abcd = 1:3, abcdefghijkl = 1:3, averyveryverylongname = 1:3)); summary(data.frame(abcdefghijklmnop = c(1, 2), i = 1:2))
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
#-- sum-df-factor-other
summary(data.frame(f = factor(letters[1:10]))); summary(data.frame(f = factor(c(letters[1:10], NA)))); summary(data.frame(f = factor(rep(letters[1:9], 9:1))))
#-- sum-df-factor-na-slot
summary(data.frame(f = factor(c(rep(letters[1:8], 8:1), NA, NA)))); summary(data.frame(f = factor(letters[1:7]))); summary(data.frame(f = factor(c(letters[1:7], NA))))
#-- sum-df-factor-sorted
summary(data.frame(f = factor(letters[1:8]))); summary(data.frame(f = factor(c("b", "a", "b", "c", "c", "c", "d", "e", "f", "g", "h"))))
#-- sum-df-padded-column
summary(data.frame(x = 1:12, f = factor(letters[1:12])))
#-- sum-df-zap-digits
summary(data.frame(s = c(1e-10, 1, 2), t = c(NA, NaN, 1))); summary(data.frame(x = c(1.5, 2.25, 1000))); summary(data.frame(a = 1:3), digits = 2)
#-- sum-df-table-dim
x <- summary(data.frame(a = 1:3, b = c(0.001, 2, 3))); dim(x); x
#-- sum-factor-double-codes
f <- factor(c("a", "a")) / ordered(c("a", "b")); summary(f)
#-- sum-factor-double-codes-frame
f <- factor(c("a", "b", "b")) / ordered(c("b", "a", "b")); summary(f); summary(data.frame(f = f))
#-- sum-factor-double-codes-na
f <- factor(c("a", "b", NA)) * ordered(c("b", "b", "a")); summary(f)
#-- sum-factor-maxsum-explicit
summary(factor(letters[1:8]), maxsum = 2); summary(factor(letters[1:8]), maxsum = 3L); summary(factor(letters[1:8]), maxsum = 2.7)
summary(data.frame(f = factor(letters[1:8])), maxsum = 3)
#-- sum-df-empty-factor
summary(data.frame(f = factor(character(0)))); summary(data.frame(f = ordered(character(0))))
#-- sum-df-empty-factor-mixed
summary(data.frame(x = numeric(0), f = factor(character(0)))); summary(data.frame(x = 1:3, f = factor(c(NA, NA, NA), levels = character(0))))
#-- sum-factor-maxsum-small
summary(factor(letters[1:8]), maxsum = 0); summary(factor(letters[1:3]), maxsum = 1); summary(factor(c(letters[1:3], NA)), maxsum = 1)
#-- sdf-quantile-type
summary(data.frame(a = 1:4), quantile.type = 1); summary(data.frame(a = c(2, 9, 4, 7, 1), b = 1:5), quantile.type = 6)
#-- sdf-positional-maxsum-digits
summary(data.frame(x = c(0.123456789, 3.456789, 9.99)), 7L, 2L); summary(data.frame(a = 1:4, f = factor(c("x", "y", "y", "z"))), 2); summary(factor(c("x", "y", "y", "z")), 2)
#-- sdf-digits-field-width
summary(data.frame(a = c(0.123456789, 3.456789, 9.99)), digits = 2); print(c(0.123456789, 9.99), digits = 2); print(c(9.996, 0.5), digits = 3)
#-- sdf-escaped-labels
summary(data.frame(f = factor("a\n", levels = "a\n"))); summary(data.frame(f = factor("a\tb", levels = "a\tb"), g = factor("c\\d")))
#-- sdf-empty-dimnames
attr(summary(data.frame()), "dimnames"); attr(summary(data.frame(f = factor(character(0)))), "dimnames")[[1]]; dim(summary(data.frame(f = factor(character(0))))); summary(data.frame())
#-- factor-maxsum-fuzz
summary(factor(letters[1:2]), maxsum = 1.0000000000000002); summary(factor(letters[1:3]), maxsum = 2.0000000001); summary(factor(letters[1:3]), maxsum = 2.00000000001)
#-- sdf-partial-names
summary(factor(letters[1:4]), maxs = 5, 2); summary(data.frame(a = 1:4), dig = 2, 3); summary(data.frame(a = c(1.23456, 2)), max = 7, 2); summary(data.frame(a = c(1.23456, 2), f = factor(c("x", "y"))), 2, max = 1)
#-- sdf-digits-null
summary(data.frame(x = 1:4), 7, NULL); summary(data.frame(x = c(1.2345, 2)), digits = 2.7)
#-- sdf-quantile-type-unused
summary(data.frame(x = TRUE), quantile.type = 10); summary(data.frame(f = factor("a")), quantile.type = 0)
#-- sdf-escaped-label-padding
summary(data.frame(f = factor(c("\n", "x"), levels = c("\n", "x")))); summary(data.frame(f = factor(c("ab\n", "x"), levels = c("ab\n", "x")))); summary(data.frame(f = factor(c("c\\d", "x")), g = c(1, 2)))
#-- factor-maxsum-colon-fuzz
f2 <- factor(letters[1:2]); names(summary(f2, maxsum = 1 + 1e-8)); names(summary(f2, maxsum = 1.0000000002)); names(summary(f2, maxsum = 1 + 1.1920928e-07)); names(summary(f2, maxsum = 1 + 1.2e-07)); names(summary(factor(letters[1:9]), maxsum = 3 + 1e-7)); names(summary(factor(letters[1:4]), maxsum = 2.000001))
#-- sdf-digits-null-session
summary(data.frame(x = 1.23456789), digits = NULL); summary(data.frame(x = c(1.5, NA, 1.23456789)), NULL, NULL); summary(data.frame(x = c(1.23456, 2)), digits = 2, digi = 4); summary(factor(letters[1:4]), maxsum = 2, max = 3)
#-- sdf-digits-twice
summary(data.frame(x = c(1.23456, 2)), digits = 2, digits = 4)
#-- factor-maxsum-twice-partial
summary(factor(letters[1:4]), max = 2, maxs = 3)
#-- sdf-twelve-digits
options(digits = 15); summary(data.frame(x = 1.234567890123456), digits = NULL); options(digits = 17); summary(data.frame(x = c(1.234567890123456789, 123456.7890123456))); summary(data.frame(x = 1.234567890123456789), digits = NULL)
#-- sdf-twice-formal-order
d <- data.frame(x = 1:4); summary(d, digits = 2, digits = 4, maxsum = 2, maxsum = 3)
#-- sdf-twelve-digits-boundary
summary(data.frame(x = 1.234567890135), digits = 12); summary(data.frame(x = 1.000000000005), digits = 12); summary(data.frame(x = c(1.000000000015, 0.1234567890125)), digits = 12)
#-- sdf-twelve-digits-small
summary(data.frame(x = c(2.234567890135e-12, 5.135180451225e-12)), digits = 12)
#-- sdf-table-builtins
rev(summary(data.frame(f = factor(c("a", "b"))))); s <- summary(data.frame(x = 1:2, f = factor(c("a", "b")))); which(is.na(s))
