# Backlog #16984 and #16986 (found reviewing #16964): factor()'s duplicated explicit levels take each value's first
# match and merge by labels; without labels R's error; cut()'s duplicated labels merge intervals (R 4.5.3).
#-- fac-16984-duplicated-levels-labels
f <- function(e) tryCatch({print(e); print(as.integer(e)); print(levels(e))}, error = function(err) cat("ERR:", conditionMessage(err), "\n"))
f(factor(1:3, levels = c(1, 2, 2), labels = c("a", "b", "b")))
f(factor(1:3, levels = c(1, 2, 2), labels = c("a", "b", "c")))
f(factor(c(2, 1, 2), levels = c(1, 2, 1), labels = c("x", "y", "x")))
f(factor(c("a", "b"), levels = c("a", "b", "a"), labels = c("A", "B", "A")))
f(factor(1:3, levels = c(1, 2, 2), labels = c("a", "b", "a")))
f(factor(1:3, levels = c(1, 1), labels = "z"))
f(factor(1:3, levels = c(1, 1, 2), labels = c("p", "p", "q"), ordered = TRUE))
#-- fac-16984-duplicated-levels-error
factor(1:3, levels = c(1, 2, 2))
#-- fac-16984-duplicated-levels-error-later
x <- factor(c("a", "b"), levels = c("a", "b", "a", "b"))
#-- fac-16984-duplicated-levels-match-by-value
f <- function(e) tryCatch({print(e); print(as.integer(e)); print(levels(e))}, error = function(err) cat("ERR:", conditionMessage(err), "\n"))
f(factor(1L, levels = c(1 + 1e-15, 1 + 1e-15, 1), labels = c("a", "b", "c")))
f(factor(100000:100001, levels = c(100000, 100000, 100001), labels = c("a", "b", "c")))
f(factor(0:1, levels = c(FALSE, FALSE, TRUE), labels = c("a", "b", "c")))
f(factor(c(TRUE, NA), levels = c(TRUE, TRUE), labels = "t"))
f(factor(c(1.5, 2), levels = c(1.5, 1.5, 2L), labels = c("p", "q", "r")))
#-- fac-16984-duplicated-levels-doubles-by-text
f <- function(e) tryCatch({print(e); print(as.integer(e)); print(levels(e))}, error = function(err) cat("ERR:", conditionMessage(err), "\n"))
f(factor(0.1 + 0.2, levels = c(0.3, 0.3), labels = "x"))
print(table(factor(c(.1 + .2, .3), c(.3, .3), labels = "x")))
print(as.integer(factor(c(0, 1), c(FALSE, FALSE, TRUE), labels = "x")))
print(as.integer(factor(100000, c(100000L, 100000L, 1L), labels = "x")))
f(factor(c(0, 1), c(0L, 0L, 1L), labels = "y"))
f(factor(1:2, c("1", "1", "2"), labels = "x"))
f(factor(1, c(1, 1, NaN), labels = "x"))
#-- fac-16984-duplicated-levels-error-ordered
ordered(1, c(1, 1))
#-- fac-16984-duplicated-levels-error-in-function
g <- function() factor(1, c(1, 1)); g()
#-- fac-16986-cut-duplicated-labels
f <- function(e) tryCatch({print(e); print(as.integer(e)); print(levels(e))}, error = function(err) cat("ERR:", conditionMessage(err), "\n"))
f(cut(1:3, breaks = 0:3, labels = c("a", "b", "a")))
f(cut(c(0.5, 1.5, 2.5, 3.5), breaks = 0:4, labels = c("lo", "hi", "lo", "hi")))
f(cut(1:3, breaks = 0:3, labels = c("a", "b", "a"), ordered_result = TRUE))
f(cut(1:3, breaks = 0:3, labels = c("a", "b", "c")))
f(cut(c(1, 5, NA), breaks = c(0, 2, 6), labels = c("x", "x")))
f(cut(1:3, breaks = 0:3, labels = FALSE))
table(cut(c(1, 2, 3, 4), breaks = 0:4, labels = c("odd", "even", "odd", "even")))
