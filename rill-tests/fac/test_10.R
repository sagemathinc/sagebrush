#-- range-na-rm-as-if-condition
# (#3149 item 1: range()'s na.rm for numbers is .rangeNum's if (na.rm), whatever its kind)
f <- function(e) tryCatch(e, error = function(c) conditionMessage(c))
f(range(c(2, NA), na.rm = list())); f(range(c(2, NA), na.rm = list(TRUE))); f(range(c(2, NA), na.rm = list(TRUE, FALSE)))
f(range(c(2, NA), na.rm = data.frame())); f(range(c(2, NA), na.rm = data.frame(a = TRUE))); f(range(c(2, NA), na.rm = list("yes")))
f(range(1:3, na.rm = list())); f(range(c(2, NA), na.rm = list(NA))); f(range(c(2, NA), na.rm = c(TRUE, FALSE)))
f(range(c(2, NA), na.rm = logical(0))); f(range(c(2, NA), na.rm = 1)); f(range(c(2, NA), na.rm = "T")); f(range(c(2, NA), na.rm = NA))
f(range(c(2, NA), na.rm = NULL)); f(range(c(2, NA), na.rm = 0)); f(range(c(2, NA, 5L), na.rm = "yes")); f(range(c(a = 2, b = NA), na.rm = 2))
range(c(2, NA), na.rm = list(TRUE, FALSE))
#-- summary-factor-call-named-codes
# (#3149 items 3, 6 and 7: Summary.factor's error call writes each argument as R's dput does)
sum(factor(c(a = "a", b = NA)))
#-- summary-factor-call-run-drops-names
sum(factor(c(a = "a", b = "b")), factor(c(x = "q")))
#-- summary-factor-call-matrix-as-data
sum(factor("a"), matrix(1:4, 2, dimnames = list(c("r", "s"), NULL)))
#-- summary-factor-call-outer
sum(factor("a"), 2 %o% 3)
#-- summary-factor-call-data-frame-as-list
sum(factor("a"), data.frame(x = 1:2, y = c("u", "v")))
#-- summary-factor-call-nested-list
max(factor("a"), list(a = list(b = 1:3), 4.5))
#-- summary-factor-call-named-vector-with-na
sum(factor("a"), c(p = NA, q = 2))
#-- summary-factor-call-all-na
sum(factor("a"), c(p = NA_real_, q = NA), c(NA_integer_, NA))
#-- summary-factor-call-empty-and-runs
sum(factor("a"), integer(0), list(), 5:3, c(3L, 1L), c(4L, NA, 6L), c("u", NA))
#-- summary-factor-call-long
sum(factor("a"), 1:300, as.list(1:300))
#-- math-cumulative-any-argument-name
# (#3149 item 4: the cumulative functions take their argument whatever its name; Math.factor's error keeps it)
cumsum(z = 1); cummax(q = c(1, 3, 2)); cummin(x = c(3, 1, 2)); cumprod(w = 1:4)
cumsum(z = factor("a"))
#-- math-abs-still-checks-its-name
abs(z = 1)
#-- summary-data-frame
# (#3149 item 8: Summary.data.frame, a frame of number-like columns as all its values)
f <- function(e) tryCatch(print(e), error = function(c) cat("ERR:", conditionMessage(c), "\n"))
d <- data.frame(a = 1:2, b = 3:4)
f(sum(d)); f(prod(d)); f(max(d)); f(min(d)); f(range(d))
f(sum(data.frame(a = c(1.5, NA), b = 3:4))); f(sum(data.frame(a = c(1.5, NA), b = 3:4), na.rm = TRUE))
f(sum(data.frame(a = factor("u")))); f(sum(data.frame(a = c(TRUE, FALSE))))
f(sum(d, 1)); f(sum(d, d)); f(max(data.frame(a = c(1L, NA)))); f(max(data.frame(a = c(1L, NA)), na.rm = TRUE))
f(sum(data.frame(a = 1:2, row.names = c("r", "s")))); f(max(data.frame(a = c("b", "a"))))
f(range(data.frame(a = c(2, NA, 5), b = c(1L, 7L, 3L)), na.rm = TRUE)); f(min(data.frame(a = c(TRUE, FALSE), b = 2:3)))
f(prod(data.frame(a = c(1.5, 2), b = c(TRUE, TRUE)))); f(sum(data.frame(a = 2147483647L, b = 1L)))
sum(data.frame(a = 1:2, b = c("x", "y")))
#-- math-cumulative-date-and-difftime-errors
# (#16668: Math.Date's and Math.difftime's errors, the argument as written whatever its name)
f <- function(e) tryCatch(e, error = function(c) cat(conditionMessage(c), "\n"))
f(cumsum(as.Date("2024-01-01"))); f(cummax(x = as.Date("2024-01-01"))); f(cumprod(as.Date("2024-01-05") - as.Date("2024-01-01")))
cummin(q = as.Date("2024-01-05") - as.Date("2024-01-01"))
#-- summary-factor-call-named-run-single
sum(factor(c(a = "a", b = "b")))
#-- summary-factor-call-named-integer-run-in-list
sum(factor("a"), list(c(p = 2L, q = 1L)))
#-- summary-factor-call-typed-na
sum(factor(c(x = NA)))
#-- summary-factor-call-na-before-a-value
sum(factor("a"), matrix(c(rep(NA_real_, 100), 1)))
#-- summary-factor-call-runs-share-the-line
sum(factor("a"), data.frame(a = 1:100, b = 1:100))
#-- summary-factor-call-na-name
x <- c(1, 2); names(x) <- c("a", NA); sum(factor("a"), x)
#-- summary-factor-call-named-empty
v <- integer(0); names(v) <- character(0); sum(factor("a"), list(v))
#-- summary-factor-call-large-run
sum(factor("a"), matrix(100000:100001))
#-- integer-colon-written-by-a-user-keeps-l
# (#16668: only an error call's runs drop L; a user's 1L:3L keeps it, in quote() and in data.frame()'s names)
names(data.frame(1L:3L)); d <- data.frame(1L:3L); sum(d$X1L.3L)
nrow(merge(data.frame(1L:3L), data.frame(1:3)))
quote(f(1L:3L, 2:5))
