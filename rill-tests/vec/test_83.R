# Rill corpus: range() with finite, na.rm and named arguments, of lists, dates and ordered factors; sum, prod, min, max and
# range of a data frame.  Each case runs in a fresh R session; its recorded output is test_83.out.json (run.py --regen).
#-- range-finite-numbers-only
range(c(1, NA, Inf, 5), finite = TRUE); range(c(1, NA, Inf, 5), na.rm = TRUE)
range(finite = TRUE, as.Date(c(1, NA, 5)), as.Date(Inf)) == as.Date(Inf)
#-- range-na-rm-read-twice
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
f(range(c(1, NA), na.rm = "yes")); f(range(c("b", NA), na.rm = "yes")); f(range(c(TRUE, NA), na.rm = NA)); f(range(c(1, NA), na.rm = NA))
f(range(c("b", NA), na.rm = "yes", finite = TRUE)); f(range(c("a", NA), finite = "yes")); f(range(3, finite = NULL))
#-- range-elements-coerced-alone
i <- data.frame(p = 1:3, q = c(TRUE, FALSE, TRUE))
range("a", i); range("a", list(1, TRUE)); range(c(1, TRUE), "a"); range(9, 10, "5"); range(1/3, "a")
#-- range-list-after-date
f <- function(e) tryCatch(e, error = function(c) cat("error\n"))
f(range(1, as.Date(3), list(7))); f(range(list(as.Date(3)), 9)); f(range(list(1, list(2, 8:9)), finite = TRUE))
#-- range-ordered-finite
f <- function(e) tryCatch(print(e), error = function(c) cat(conditionMessage(c), "\n"))
o <- ordered(c("lo", NA, "hi"), levels = c("lo", "hi"))
f(range(finite = TRUE, o)); f(range(finite = FALSE, o)); f(range(o, finite = TRUE)); f(range(o, na.rm = "yes")); f(max(o, na.rm = "yes"))
f(sum(o, na.rm = "yes")); f(range(finite = TRUE, o, 3)); f(range(finite = TRUE, factor("a"), 3)); f(range(finite = TRUE, factor("a")))
#-- frame-summary-first
d <- data.frame(a = c(1L, 5L, NA), b = c(2.5, NaN, 0)); i <- data.frame(p = 1:3, q = c(TRUE, FALSE, TRUE))
sum(i); typeof(sum(i)); typeof(sum(d, na.rm = TRUE)); range(d); range(d, na.rm = TRUE); range(d, finite = TRUE); max(i, 100); sum(i, as.Date(100))
#-- frame-summary-one-vector
sum(data.frame(x = c(1e16, 1), y = c(-1e16, 1))); sum(c(1e16, 1), c(-1e16, 1)); prod(data.frame(x = c(1e200, 1e200), y = c(1e-200, 1e-200)))
#-- frame-summary-errors
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
i <- data.frame(p = 1:3); s <- data.frame(x = 1:2, y = c("a", "b"))
f(sum(s)); f(max(data.frame(g = factor("a")))); f(range(data.frame(d = as.Date(1)))); f(sum(i, "a")); f(sum(i, factor("a")))
f(sum(i, "a", NULL)); f(sum(i, NULL, "a")); f(range(i, finite = NULL)); f(range(i, finite = "a")); f(range(i, finite = NA))
#-- frame-summary-no-rows
s <- data.frame(x = 1:2, y = c("a", "b"))
sum(s[0, ]); prod(s[0, ]); sum(data.frame()); suppressWarnings(max(s[0, ])); suppressWarnings(range(s[0, ]))
#-- frame-summary-not-first
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
i <- data.frame(p = 1:3); f(sum(1, i)); f(sum("a", i)); f(sum(1, i, "a")); f(max("a", i)); f(max(1i, i)); f(range(100, i)); f(sum(1, i, na.rm = "yes"))
#-- range-is-numeric-given
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
i <- data.frame(p = 1:3); s <- data.frame(y = "a"); dd <- as.Date(1:2) - as.Date(0)
f(range(1, isNumeric = 3)); f(range("a", isNumeric = 3)); f(range(as.Date(1), isNumeric = 3)); f(range(i, isNumeric = 3)); f(range(s, isNumeric = 3))
f(range(1, recursive = 1, isNumeric = 1)); f(range(dd, isNumeric = 3)); f(range(dd, isNumeric = dd)); f(range(factor("a"), isNumeric = 3)); f(range(1, isNumer = 9)); f(max(1, isNumeric = 3))
#-- range-use-names-twice-before-recursive
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
f(range(1, recursive = 1, use.names = 1, use.names = 2)); f(range(1, use.names = 1, use.names = 2, recursive = 1)); f(range(data.frame(p = 1:3), recursive = 1, use.names = 1, use.names = 2))
#-- range-ordered-na-rm-coerced-after-finite
f <- function(e) tryCatch(print(e), error = function(c) cat(conditionMessage(c), "\n"))
o <- ordered(c("lo", NA, "hi"), levels = c("lo", "hi")); f(range(finite = FALSE, o, na.rm = "yes")); f(range(o, na.rm = "yes")); f(range(finite = FALSE, o, na.rm = 1))
#-- frame-summary-no-rows-type
s <- data.frame(x = 1:2, y = c("a", "b")); typeof(sum(s[0, ])); typeof(sum(numeric(0)))
#-- frame-summary-columns-before-na-rm
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
f(sum(data.frame(y = "a"), na.rm = "yes")); f(sum(data.frame(y = 1), na.rm = "yes"))
#-- ordered-level-sets
f <- function(e) tryCatch(print(e), error = function(c) cat(conditionMessage(c), "\n"))
L <- c("lo", "mid", "hi"); o <- ordered(c("mid", "lo"), levels = L)
f(range(o, ordered("lo", levels = c("hi", "mid", "lo")))); f(range(o, factor("lo", levels = L))); f(range(o, ordered("hi", levels = L)))
#-- ordered-level-na-dropped
o <- ordered(c("a", NA), levels = c("a", NA, "b"), exclude = NULL)
max(o); levels(max(o)); as.integer(max(o)); min(o); as.integer(max(ordered(c("a", "b"), levels = c("a", NA, "b"), exclude = NULL)))
