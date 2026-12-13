# Rill corpus: median, quantile, var, sd, fivenum, IQR, mad and summary of numeric vectors (lib/_rill/stats.py), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_2.out.json (run.py --regen).
#-- quantile-default
quantile(1:10); quantile(c(1.5, 2.5, 10, 7), probs = c(0.1, 0.9)); quantile(c(TRUE, FALSE, TRUE))
#-- quantile-types
x <- c(2, 4, 4, 5, 7, 9, 10, 12, 15); p <- c(0.1, 0.25, 0.5, 0.75, 0.9)
quantile(x, p, type = 1); quantile(x, p, type = 2); quantile(x, p, type = 3); quantile(x, p, type = 4); quantile(x, p, type = 5)
quantile(x, p, type = 6); quantile(x, p, type = 7); quantile(x, p, type = 8); quantile(x, p, type = 9)
#-- quantile-types-even
x <- c(-3.5, 0.25, 1, 1, 8); p <- c(0, 0.2, 0.3, 0.5, 0.8, 1)
quantile(x, p, 1, names = FALSE); quantile(x, p, 2, names = FALSE); quantile(x, p, 3, names = FALSE); quantile(x, p, 4, names = FALSE)
quantile(x, p, 5, names = FALSE); quantile(x, p, 6, names = FALSE); quantile(x, p, 7, names = FALSE); quantile(x, p, 8, names = FALSE)
quantile(x, p, 9, names = FALSE)
#-- quantile-type7-bits
x <- c(0.1, 0.7, 1.3); sprintf("%.17g", quantile(x, c(0.3, 0.45, 0.6, 0.85), names = FALSE))
#-- quantile-position-fuzz
x <- 1:13 + 0.5^(1:13); sprintf("%.17g", quantile(x, 0.35, type = 8, names = FALSE)); sprintf("%.17g", quantile(x, 0.35, type = 9, names = FALSE))
#-- quantile-position-fuzz-type4
x <- 1:104 + 0.5^(1:104); sprintf("%.17g", quantile(x, 0.57692307692307687, type = 4, names = FALSE))
#-- quantile-position-fuzz-small-g
x <- 1:164 + 0.5^(1:164); sprintf("%.17g", quantile(x, 0.042682926829268296, type = 4, names = FALSE))
#-- quantile-discontinuous-fuzz
x <- 1:275 + 0.5^(1:275); quantile(x, 0.01090909090909091, type = 2, names = FALSE); x <- 1:175 + 0.5^(1:175); quantile(x, 0.7, type = 3, names = FALSE)
#-- quantile-equal-neighbours
x <- c(-0.00175, -0.00175, 1, 2); sprintf("%.17g", quantile(x, 0.2, type = 4, names = FALSE)); quantile(c(5e-324, 5e-324, 2), 0.5, type = 2, names = FALSE)
#-- quantile-infinite
quantile(c(-Inf, Inf), 0.5); quantile(c(-Inf, 1, Inf)); quantile(c(1, Inf, Inf), 0.75, type = 6)
#-- quantile-names
p <- c(0, 1e-10, 1e-5, 0.0123456789, 1/3, 0.5, 2/3, 0.99999999, 1)
names(quantile(1:10, p)); names(quantile(1:10, p, digits = 3)); names(quantile(1:10, p, digits = 12))
#-- quantile-names-na
quantile(1:10, c(NA, 0.5, NaN)); quantile(1:5, probs = numeric(0)); quantile(1:5, probs = NULL)
#-- quantile-probs-edge
quantile(1:5, -2.2e-14); quantile(1:5, 1 + 2.2e-14)
#-- quantile-probs-outside
quantile(1:5, -2.3e-14)
#-- quantile-empty
quantile(numeric(0)); quantile(numeric(0), names = FALSE); quantile(NULL); quantile(c(1, NA), na.rm = TRUE)
#-- quantile-na
quantile(c(1, NA))
#-- quantile-na-before-probs
quantile(c(NA_real_, NaN, Inf, -Inf), probs = c(-1e-10, 1 + 1e-10), type = 2)
#-- quantile-named-matrix
quantile(c(a = 1, b = 5, c = 3)); quantile(matrix(1:6, 2))
#-- quantile-type-errors
quantile(1:5, type = 10)
#-- quantile-type-logical
quantile(1:5, type = TRUE)
#-- quantile-factor
quantile(factor(1:3))
#-- quantile-strings
quantile(c("b", "a", "d", "c"), type = 1); quantile(c("b", "a", NA), c(0.5, NA, NaN), type = 3, na.rm = TRUE); quantile(character(0), c(0.5, NaN), type = 1)
#-- quantile-strings-type7
quantile(letters)
#-- quantile-strings-probs
quantile(1:3, probs = c("0", "1"))
#-- quantile-missing-x
quantile(probs = 0.5)
#-- median-basics
median(1:3); median(1:4); median(c(TRUE, FALSE)); median(TRUE); median(c(TRUE, FALSE, TRUE)); median(c(a = 1, b = 2, c = 3))
#-- median-types
typeof(median(1:4)); typeof(median(1:3)); typeof(median(c(TRUE, FALSE, TRUE))); typeof(median(integer(0)))
#-- median-na
median(c(1, NA)); median(c(1L, NA)); median(c(1, NaN)); median(c(1, NA), na.rm = TRUE); median(integer(0)); median(NULL)
#-- median-extremes
median(c(1.7976931348623157e308, 1.7976931348623157e308)); median(c(-Inf, Inf)); median(2147483647L + c(-1L, 0L)); sprintf("%.17g", median(c(0.1, 0.7)))
#-- median-strings
median(c("b", "a", "c")); median(c(NA_character_, "a")); median(c(1+2i, 3+4i)); median(1i)
#-- median-strings-even
median(c("b", "a", "c", "d"))
#-- median-factor
median(factor(1:3))
#-- median-missing-x
median(na.rm = TRUE)
#-- var-basics
var(1:4); var(c(TRUE, FALSE)); var(c(a = 1, b = 2)); var(c(1, NA, 3), na.rm = TRUE); sd(1:4); sd(c(TRUE, FALSE, TRUE)); sd(c(1, NA, 3), na.rm = TRUE)
#-- var-na
var(1); var(numeric(0)); var(c(1, NA)); var(c(1, NaN, 3)); var(c(1, Inf)); sd(1); sd(c(1, NA)); sd(NULL)
#-- var-extended-precision
sprintf("%.17g", var(c(9999999999999916, 3299999999999825))); sprintf("%.17g", var(c(3.451543365125863, 4.490995230466321e-05)))
sprintf("%.17g", var(c(1.0000000000000026e+16, -1.0000000000000064e+16))); sprintf("%.17g", sd(c(3.451543365125863, 4.490995230466321e-05)))
#-- var-coercion
var(c("1", "3", "x"))
#-- var-complex
var(c(1i, 2)); sd(c(1i, 2))
#-- var-null
var(NULL)
#-- var-factor
var(factor(1:3))
#-- sd-factor
sd(factor(1:3))
#-- sd-strings
sd(letters)
#-- var-na-rm-na
var(1:3, na.rm = NA)
#-- sd-na-rm-na
sd(1:3, na.rm = NA)
#-- var-two
var(1:3, 1:3)
#-- var-missing-x
var()
#-- sd-missing-x
sd()
#-- fivenum-basics
fivenum(c(1, 2, 3, 4)); fivenum(1:5); fivenum(c(1, NA, 3)); fivenum(c(1, NA, 3), na.rm = FALSE); fivenum(numeric(0)); fivenum(c(TRUE, FALSE))
#-- fivenum-names-overflow
fivenum(c(a = 1, b = 2)); fivenum(c(1e308, 1.5e308, 1.7e308, 1.79e308)); fivenum(c(-Inf, Inf)); fivenum(c(1, NaN))
#-- fivenum-strings
fivenum(letters)
#-- iqr-basics
IQR(1:10); IQR(c(1, NA, 5), na.rm = TRUE); IQR(1:10, type = 1); IQR(numeric(0)); IQR(c(TRUE, FALSE)); IQR(factor(1:3))
#-- iqr-na
IQR(c(1, NA))
#-- iqr-strings
IQR(letters)
#-- iqr-missing-x
IQR()
#-- mad-basics
mad(c(1, 2, 3, 4, 100)); mad(1:4); mad(1:4, low = TRUE); mad(1:4, high = TRUE); mad(c(1, NA)); mad(c(1, NA, 3), na.rm = TRUE)
mad(numeric(0)); mad(1); mad(1:4, center = 0); mad(1:4, constant = 1)
#-- mad-low-high
mad(1:4, low = TRUE, high = TRUE)
#-- summary-numeric
summary(c(1, 2, 3, 4, 100)); summary(1:10); summary(c(1.23456789, 2)); summary(c(31.4159, 2.718, 1.414)); summary(c(10.5, 2000.25, 3))
#-- summary-na
summary(c(1e-10, 1, 2, NA)); summary(c(1.5, NA, NA)); summary(c(NA_real_, NA)); summary(c(NaN, 1)); summary(c(1, 3, NA, NaN))
#-- summary-zap
summary(c(1e-10, 1, 2)); summary(c(-1e-5, 1e5)); summary(c(0.00011, 1234567)); summary(c(1, 2.5e-9)); summary(c(1.5e-8, 1))
#-- summary-layouts
summary(c(123456789, 1)); summary(c(0.000012345, 0.00002)); summary(c(1e10, 2e10, 3.33e10)); summary(c(1e15, 1)); summary(2147483647L)
summary(c(1e300, -1e300)); summary(c(1, 1000000)); summary(c(99999.5, 100000.5)); summary(c(1.0001, 1.0002)); summary(-0)
#-- summary-blank
summary(numeric(0)); summary(c(Inf, -Inf)); summary(c(-Inf, 1, 2)); summary(c(Inf, 1, 2, NA)); summary(c(Inf, 1, NaN))
#-- summary-tiny
summary(1e-320); summary(c(1e-304)); summary(c(5e-324, 1e-304, 5e-324), digits = 15); summary(c(1e-304, Inf, -2, -0), quantile.type = 9, digits = 15)
#-- summary-digits
summary(c(1, 2, 3), digits = 2); summary(c(1.23456789, 2), digits = 3); summary(c(1e-20, 1, 2), digits = 10)
#-- summary-quantile-type
summary(1:3, quantile.type = 1); summary(c(1, 2, 3, 4), quantile.type = 6)
#-- summary-print-digits
print(summary(c(1.23456789, 2)), digits = 7); x <- summary(c(0.1, 0.25, 1/3)); x; names(x)
#-- summary-other-types
summary(c(TRUE, FALSE, NA)); summary(c(FALSE, FALSE)); summary(logical(0)); summary(NA); summary(letters); summary(c(1i, 2)); summary(NULL)
#-- summary-factor
summary(factor(c("a", "b", "a"))); summary(factor(c("a", "b", "a", NA))); summary(factor(character(0)))
#-- summary-missing-object
summary()
#-- deparse-division
quote(a/b); quote(1/3 - 2^-52); quote(a %% b); quote(a %/% b); quote(a %in% b); quote((a + b)/c)
#-- audit-witnesses
quantile(c(0, 1), .5, names = FALSE, type = 1); median(1:3); var(1:3); sd(1:3); quantile(1, 0)
#-- quantile-digits-infinite
quantile(1:3, digits = Inf)
#-- quantile-digits-below-one
quantile(1:3, digits = -Inf)
#-- quantile-digits-na-probs
quantile(1:3, c(NA, NaN, 1/3), digits = -Inf)
#-- quantile-digits-nan
quantile(1:3, 0.5, digits = NaN)
#-- quantile-digits-string
quantile(1:3, 0.5, digits = "2")
#-- quantile-digits-unused
quantile(1:3, 0.5, names = FALSE, digits = 0); quantile(1:3, numeric(0), digits = 0); quantile(1:3, 1/3); quantile(1:3, c(NA, NaN, 1/3))
#-- quantile-names-few-digits
quantile(1:3, digits = 1); names(quantile(1:3, c(0.255, 0.995, 0.333, 0.05, 0.125, 0.9995, 0.0123), digits = 1)); names(quantile(1:3, c(0.255, 0.0123), digits = 2)); quantile(1:3, 0.5, digits = 2.5)
#-- zapsmall-rounded-log
summary(c(0.123456789, 9.99, 5)); summary(c(0.0123456789, 0.5, 0.25)); summary(c(1.23456789, 1, 1.1))
