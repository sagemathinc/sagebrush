# Rill corpus: elementwise functions keep a matrix's dim and dimnames, and diff() differences a matrix's rows (#3276).
# Each case runs in a fresh R session; its recorded output is test_5.out.json (run.py --regen).
#-- dims-is-tests
m <- matrix(c(1, NA, 3, Inf, NaN, -Inf), 2, dimnames = list(c("a", "b"), c("x", "y", "z")))
is.na(m); is.finite(m); is.nan(m); is.infinite(m)
is.na(matrix(c(1L, NA), 1)); is.finite(matrix(c("a", NA), 2))
#-- dims-nchar
nchar(matrix(c("a", "bb", "ccc", "d"), 2)); nchar(matrix(1:4, 2))
s <- matrix(c(" a", "Bb ", "ccc", NA), 2, dimnames = list(c("r1", "r2"), c("c1", "c2")))
nchar(s)
#-- dims-strings
s <- matrix(c(" a", "Bb ", "ccc", NA), 2, dimnames = list(c("r1", "r2"), c("c1", "c2")))
toupper(s); tolower(s); substr(s, 1, 2); substring(s, 1, 2); substring(s, 1:2, 2); trimws(s)
substring(matrix(c("abc", "de"), 1), 1:3, 3)
#-- dims-format
s <- matrix(c(" a", "Bb ", "ccc", NA), 2, dimnames = list(c("r1", "r2"), c("c1", "c2")))
format(s); formatC(s)
format(matrix(c(1.5, 2, 3, 4), 2)); formatC(matrix(c(1.5, 2, 3, 4), 2), format = "f", digits = 1)
format(matrix(c(TRUE, NA), 1)); format(matrix(1:4, 2, dimnames = list(NULL, c("a", "b"))), width = 3)
#-- dims-diff
diff(matrix(1:6, 3))
m <- matrix(c(1, NA, 3, Inf, NaN, -Inf), 2, dimnames = list(c("a", "b"), c("x", "y", "z")))
diff(m)
diff(matrix(1:12, 4), lag = 2); diff(matrix(1:12, 4), differences = 2)
diff(matrix(1:3, 3, dimnames = list(c("a", "b", "c"), "v")))
diff(matrix(c(1, NA, NaN, 4, 5, 6), 3), differences = 2)
diff(matrix(c(TRUE, FALSE, TRUE, TRUE), 2))
#-- dims-diff-empty
diff(matrix(1:6, 3), lag = 3); diff(matrix(1:3, 1)); diff(matrix(1:6, 3), lag = Inf); diff(matrix(numeric(0), 0, 2))
#-- dims-diff-overflow
diff(matrix(c(-2147483647L, 2147483647L, 1L, 2L), 2))
#-- dims-cumsum-drops
cumsum(matrix(1:4, 2))
