# Backlog #19127: factor() matches integers and logicals with given numeric or logical levels by value, not by their
# text; doubles, strings and mixed kinds by text; given levels' exclude by value (R 4.5.3).
#-- fac-19127-match-by-value
p <- function(e) tryCatch(print(as.integer(e)), error = function(err) cat("ERR:", conditionMessage(err), "\n"))
p(factor(100000L, levels = 100000)); p(factor(1L, levels = c(1 + 1e-15, 2))); p(factor(0L, levels = FALSE)); p(factor(TRUE, levels = 1)); p(factor(c(1, 2.5), levels = c(2.5, 1L)))
p(factor(-0, levels = 0)); p(factor(NaN, levels = NaN)); p(factor(1e-300, levels = 0)); p(factor(c(NA, 2L), levels = c(2, 3)))
x <- factor(100000L, levels = 100000); print(x); print(levels(x)); x <- factor(1L, levels = c(1 + 1e-15, 2)); print(x)
#-- fac-19127-doubles-by-text
p <- function(e) tryCatch(print(as.integer(e)), error = function(err) cat("ERR:", conditionMessage(err), "\n"))
p(factor(0.1 + 0.2, levels = 0.3)); p(factor(100000, levels = 100000L)); p(factor(c(0, 1), levels = c(FALSE, TRUE))); p(factor(c(1/3, 1/3 + 1e-16))); p(factor(1 + 1e-15, levels = 1))
#-- fac-19127-match-by-text
p <- function(e) tryCatch(print(as.integer(e)), error = function(err) cat("ERR:", conditionMessage(err), "\n"))
p(factor("1", levels = 1)); p(factor("1e+05", levels = 100000)); p(factor("100000", levels = 100000)); p(factor(1, levels = "1")); p(factor(100000, levels = "1e+05")); p(factor(100000, levels = "100000"))
p(factor(TRUE, levels = "TRUE")); p(factor("TRUE", levels = TRUE)); p(factor(1/3, levels = "0.333333333333333")); p(factor(1/3, levels = 1/3))
#-- fac-19127-exclude
p <- function(e) tryCatch(print(as.integer(e)), error = function(err) cat("ERR:", conditionMessage(err), "\n"))
p(factor(c(1, 2, 3), levels = c(3, 1), exclude = 3)); p(factor(0:2, levels = 0:2, exclude = FALSE)); p(factor(c("a", "b"), levels = c("a", "b"), exclude = "a")); p(factor(c(1e5, 2), exclude = 100000L))
p(factor(c(1L, 100000L), levels = c(1, 100000), exclude = 100000L)); print(levels(factor(0:2, levels = 0:2, exclude = FALSE)))
p(factor(c(0, 1, 2), levels = 0:2, exclude = FALSE)); p(factor(c("0", "1", "2"), levels = 0:2, exclude = FALSE)); p(factor(c(1, 2), levels = c(1, 2), exclude = 1 + 1e-15))
p(factor(0:2, exclude = FALSE)); p(factor(c(FALSE, TRUE), exclude = 0L)); p(factor(c(1L, 100000L), exclude = 100000)); p(factor(c(-3L, 5L), exclude = -3)); print(levels(factor(0:2, exclude = FALSE)))
