#-- na-rm-with-names
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
d <- data.frame(a = 1:2, b = 3:4); e <- data.frame(a = c(1, NA), b = 3:4)
m(sum(d, na.rm = c(k = TRUE))); m(sum(d, na.rm = c(k = 2.5))); m(sum(d, na.rm = c(k = NA))); m(sum(e, na.rm = c(k = TRUE)))
m(prod(d, na.rm = c(k = 2))); m(min(d, na.rm = c(k = -1))); m(max(d, na.rm = c(k = 9))); m(max(d, na.rm = c(k = "x")))
m(range(d, na.rm = c(k = 9))); m(range(e, na.rm = c(k = 1))); m(range(d, na.rm = c(k = "x")))
m(sum(d, na.rm = c(k = "x"))); m(max(d, na.rm = c(k = 1i))); m(sum(d[0, ], na.rm = c(k = 1)))
#-- na-rm-of-other-lengths
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
d <- data.frame(a = 1:2, b = 3:4); e <- data.frame(a = c(1, NA), b = 3:4)
m(sum(d, na.rm = c(TRUE, FALSE))); m(max(d, na.rm = c(7, 8))); m(sum(d, na.rm = integer(0))); m(sum(e, na.rm = c(TRUE, TRUE)))
#-- na-rm-without-names
d <- data.frame(a = 1:2, b = c(3, NA))
sum(d, na.rm = matrix(TRUE)); sum(d, na.rm = matrix(2)); max(d, na.rm = array(9, 1, list("k")))
sum(data.frame(a = 1), na.rm = structure(2, names = "")); sum(data.frame(a = 1), na.rm = structure(2, names = NA))
#-- na-rm-alone
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
m(sum(na.rm = as.Date(1))); m(range(na.rm = as.Date(1))); m(sum(na.rm = factor("a")))
#-- finite-alone
suppressWarnings(range(finite = as.Date(1)))
#-- diff-arguments-of-other-types
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
m(diff(1:3, lag = factor(1))); m(diff(1:3, 1i)); m(diff(1:3, "1")); m(diff(NULL, lag = 1i))
#-- diff-empty-factor-of-doubles
suppressWarnings(diff(ordered(character()) / factor(character())))
#-- diff-factor-joined
unlist(list(7L, diff(factor("a"))))
#-- summary-factor-call-negative
sum(factor("a"), -1)
#-- summary-factor-call-negative-integers
sum(factor("a"), -1L, c(5L, -3L))
#-- summary-factor-call-negative-run
sum(factor("a"), -1:1)
#-- summary-factor-call-negative-run-down
sum(factor("a"), -(1:3))
#-- summary-factor-call-infinite
sum(factor("a"), c(-1, 2.5, Inf), -Inf)
#-- summary-factor-call-nan
sum(factor("a"), NaN, c(k = NaN))
#-- summary-factor-call-empty-strings
sum(factor("a"), character(0), logical(0))
#-- summary-factor-call-complex
sum(factor("a"), 1i, c(1i, -2))
#-- summary-factor-call-empty-complex
sum(factor("a"), complex(0))
#-- summary-factor-call-list
sum(factor("a"), list(-1, k = Inf))
#-- summary-factor-call-nested-factor
sum(factor("a"), list(factor("b")))
#-- difftime-na-rm-with-names
x <- as.difftime(c(3, 1, 2), units = "hours")
sum(x, na.rm = c(k = TRUE)); sum(x, na.rm = c(TRUE, FALSE)); max(x, na.rm = c(k = 9)); range(x, na.rm = c(k = 9))
#-- difftime-na-rm-without-names
x <- as.difftime(c(3, NA, 2), units = "hours")
sum(x, na.rm = TRUE); sum(x, na.rm = matrix(TRUE)); max(x, na.rm = structure(TRUE, names = "")); range(x, na.rm = TRUE)
#-- date-na-rm-with-names
d <- as.Date(c(3, NA, 2)); max(d, na.rm = c(k = TRUE)); max(d, na.rm = c(k = FALSE)); min(d, na.rm = c(k = 9)); range(d, na.rm = c(k = TRUE))
#-- ordered-na-rm-with-names
max(ordered(c("a", NA)), na.rm = c(k = TRUE))
