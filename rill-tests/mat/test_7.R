# Rill corpus: elementwise functions keep a matrix's dim and dimnames, and diff() differences a matrix's rows (#3276).
# Each case runs in a fresh R session; its recorded output is test_7.out.json (run.py --regen).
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
#-- dims-strings-coerced
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))
toupper(m); substr(m, 1, 1); substring(m, 1, 1); trimws(m); nchar(m); formatC(m); format(m)
l <- matrix(c(TRUE, FALSE), 1); toupper(l); nchar(l)
x <- c(a = 1, b = 22); toupper(x); trimws(x); substr(x, 1, 1); nchar(c(a = 1.5))
#-- dims-strings-table
t1 <- table(c("a", "b", "a")); t2 <- table(c("a", "b", "a"), c("x", "y", "y"))
toupper(t1); toupper(t2); tolower(t1); substr(t1, 1, 1); substring(t2, 1, 1); trimws(t1); substring(t1, 1:2, 1)
#-- dims-empty
dim(formatC(matrix(character(0), 0, 2))); dim(format(matrix(character(0), 0, 2))); dim(formatC(matrix(numeric(0), 0, 2)))
dim(substring(matrix(character(0), 0, 2), 1, 2)); dim(substr(matrix(character(0), 0, 2), 1, 2)); dim(toupper(matrix(character(0), 0, 2)))
#-- dims-names-with-dim
m <- matrix(letters[1:4], 2, dimnames = list(c("x", "y"), c("v", "w"))); names(m) <- letters[1:4]
names(is.na(m)); names(format(m)); names(formatC(m)); names(nchar(m)); names(toupper(m)); names(substr(m, 1, 1)); names(trimws(m))
#-- dims-diff-nothing-left
m <- matrix(1:2, 2); names(m) <- c("a", "b"); diff(m, lag = 2)
diff(matrix(1:6, 3), lag = 1.5, differences = 2); diff(1:3, lag = 1.5, differences = 2); diff(1:5, lag = 1.5, differences = 2)
diff(matrix("x", 1, 1)); diff(c(a = "x"))
#-- dims-formatC-numeric-names
m <- matrix(1:4, 2); names(m) <- letters[1:4]; names(formatC(m)); dim(formatC(m))
d <- matrix(c(1.5, 2, 3, 4), 2); names(d) <- letters[1:4]; names(formatC(d)); names(format(d))
#-- dims-print-matrix-names
m <- matrix(1L, 1, 1); names(m) <- "a"; formatC(m); m
d <- matrix(c(1.5, 2, 3, 4), 2, dimnames = list(c("r", "s"), c("u", "v"))); names(d) <- letters[1:4]; print(formatC(d)); nchar(d)
