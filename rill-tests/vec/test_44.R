# rep_len() of a factor.

#-- rep-len-factor-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
f <- factor(c("a", "b"))
g <- factor(c(p = "a", q = "b"))
q(rep_len(f, Inf)); q(rep_len(f, -Inf)); q(rep_len(f, NA)); q(rep_len(f, NaN)); q(rep_len(f, NA_integer_))
q(rep_len(g, Inf)); q(rep_len(g, 3)); q(rep_len(f, 2.9)); q(rep_len(factor(character(0)), Inf))
q(rep_len(ordered(c("x", "y")), Inf)); q(rep_len(f, 0)); q(rep(f, length.out = Inf)); q(rep_len(1:2, Inf))

#-- rep-len-factor-text-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
f <- factor(c("a", "b"))
q(rep_len(f, -0.5)); q(rep_len(f, TRUE))
