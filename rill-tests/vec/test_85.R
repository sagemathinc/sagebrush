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
#-- factor-beside-a-vector
f <- factor(c(u = "b", v = "a", w = "b"), levels = c("a", "b", "c")); o <- ordered(c("x", "y")); d <- diff(factor("a"))
unlist(list(7L, d)); unlist(list(7, f)); unlist(list(k = "s", f = f)); unlist(list(1.5, o, list(f))); unlist(list(a = f, NULL)); unlist(list(TRUE, d))
#-- factor-beside-a-factor
unlist(list(factor("a"), factor(c("b", "a"))))
#-- matrix-and-bind-of-a-factor
f <- factor(c(u = "b", v = "a", w = "b"), levels = c("a", "b", "c")); o <- ordered(c("x", "y")); d <- diff(factor("a"))
matrix(f, 1); matrix(o, 2, 2); matrix(factor(c("a", NA)), 1); dim(matrix(d, nrow = 0)); matrix(f, ncol = 1, dimnames = list(NULL, "k"))
rbind(f, 1:3); cbind(f, c(1.5, 2, 3)); cbind(o, c("s", "t")); cbind(f); cbind(o, f); rbind(1:3, k = f); dim(rbind(d, integer(0)))
#-- summary-factor-call-nested-ordered
sum(factor("a"), list(ordered("x")))
#-- diff-of-an-empty-quotient
suppressWarnings(diff(ordered(character()) / factor(character())))
#-- diff-lag-with-a-class
m <- function(x) tryCatch(x, error = conditionMessage); d <- function(x, u = "days") as.difftime(x, units = u)
diff(1:4, lag = I(2)); diff(1:4, lag = I(c(a = 2))); diff(1:4, differences = I(1)); diff(NULL, lag = I(1)); diff(1:4, lag = d(1)); diff(1:4, differences = d(2, "mins")); diff(c(1, 4, 9), lag = I(TRUE)); diff(as.Date(1:3), lag = I(1)); diff(1:4, lag = I(5L)); diff(1:4, differences = I(2.5))
m(diff(1:4, lag = as.Date(2))); m(diff(1:4, lag = d(1), differences = d(1))); m(diff(1:4, lag = d(0.5))); m(diff(1:4, lag = I("a"))); m(diff(1:4, lag = I(1:2))); m(diff(1:4, lag = I(0))); m(diff(1:4, lag = I(NA_real_)))
#-- diff-lag-in-order
m <- function(x) tryCatch(x, error = conditionMessage)
m(diff(NULL, lag = 1i)); m(diff(NULL, lag = NA)); m(diff(NULL, lag = "a")); m(diff(NULL, lag = "")); m(diff(NULL, lag = NULL)); m(diff(NULL, lag = 1:2)); m(diff(NULL, lag = NaN)); m(diff(NULL, lag = NA_character_)); m(diff(NULL, lag = -Inf)); m(diff(c(1, 5), lag = "10")); m(diff(c(1, 5), differences = 0i)); m(diff(c(1, 5), differences = "1"))
m(diff(NULL, lag = 1i, differences = NA)); m(diff(NULL, lag = NA, differences = 1i)); m(diff(NULL, lag = 0, differences = NA)); m(diff(NULL, lag = NA, differences = 1:2)); m(diff(NULL, lag = 1:2, differences = 1i)); m(diff(NULL, lag = 0, differences = 1i))
#-- na-rm-alone-as-is
m <- function(x) tryCatch(x, error = conditionMessage)
sum(na.rm = I(TRUE)); sum(na.rm = I(c(a = TRUE))); prod(na.rm = I(FALSE)); max(na.rm = I(TRUE)); min(na.rm = I(1)); any(na.rm = I(TRUE)); m(sum(na.rm = I("a"))); m(prod(na.rm = I(NA))); m(max(na.rm = I(c(TRUE, FALSE)))); m(min(na.rm = I(logical(0))))
#-- ordered-na-rm-among-the-codes
o <- ordered(c("a", "b", "c"), levels = c("c", "a", "b")); n <- ordered(c("a", NA))
max(o, na.rm = c(drop = TRUE)); max(o, na.rm = c(a = 5)); max(o, na.rm = c(a = NA)); max(o, na.rm = NULL); max(o, na.rm = 1:3); max(n, na.rm = c(a = 1)); max(n, na.rm = logical(0))
min(o, na.rm = c(a = TRUE)); min(o, na.rm = c(rm = FALSE)); min(o, na.rm = c(TRUE, FALSE)); min(n, na.rm = NULL); range(o, na.rm = c(a = 0)); range(o, na.rm = c(a = 5)); range(o, na.rm = NULL); range(n, na.rm = c(a = 0))
#-- difftime-na-rm-among-the-values
d <- as.difftime(c(5, 7), units = "days"); n <- as.difftime(c(5, NA), units = "hours")
sum(d, na.rm = c(drop = TRUE)); sum(d, na.rm = c(drop = FALSE)); sum(n, na.rm = c(a = 1)); sum(d, na.rm = NULL); sum(d, na.rm = c(TRUE, FALSE)); sum(n, na.rm = 8); sum(d, na.rm = numeric(0))
max(d, na.rm = c(a = 9)); max(d, na.rm = c(a = NA)); min(d, na.rm = c(rm = FALSE)); min(n, na.rm = "TRUE"); range(d, na.rm = c(a = 1)); range(n, na.rm = 8); range(d, na.rm = character(0)); max(d, as.difftime(1, units = "hours"), na.rm = c(a = 7))
#-- na-rm-without-values
d <- data.frame(x = 1:2); e <- data.frame(x = c(1.5, NA), y = c(TRUE, FALSE)); s <- function(x) { cat(typeof(x), ""); x }
s(range(d, na.rm = character(0))); s(sum(d, na.rm = character(0))); s(sum(d, na.rm = double(0))); s(prod(d, na.rm = complex(0))); s(max(d, na.rm = NULL)); s(min(d, na.rm = list())); s(sum(e, na.rm = logical(0))); s(sum(d, na.rm = I(character(0)))); s(max(d, 5.5, na.rm = character(0)))
#-- bind-warns-once
w <- function(x) withCallingHandlers(x, warning = function(w) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
w(cbind(1:3, c(2, 4, 6, 8), factor(3:1))); w(rbind(1:5, 1:2, 1:3)); w(cbind(matrix(1:4, 2), 1:3, 1:5)); w(rbind(1:2, matrix(1:3, 1), 1:4))
