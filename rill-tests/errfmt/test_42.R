# Rill corpus: a long error message, cut where R's report and its condition message cut it.
# Each case runs in a fresh R session; its recorded output is test_42.out.json (run.py --regen).
#-- stop-long
s <- function(x, n) paste(rep(x, n), collapse = "")
stop(s("x", 1500))
#-- stop-long-over
s <- function(x, n) paste(rep(x, n), collapse = "")
stop(s("x", 994), 1)
#-- stop-long-call
s <- function(x, n) paste(rep(x, n), collapse = "")
f <- function() stop(s("x", 1500))
g <- function() f()
g()
#-- stop-long-line
s <- function(x, n) paste(rep(x, n), collapse = "")
f <- function() stop("e\n", s("x", 1500))
f()
#-- stop-long-wide
s <- function(x, n) paste(rep(x, n), collapse = "")
f <- function() stop(s("\u00e9", 1500))
f()
#-- stop-long-newline
s <- function(x, n) paste(rep(x, n), collapse = "")
stop(s("x", 1500), "\n")
#-- stop-long-no-call
s <- function(x, n) paste(rep(x, n), collapse = "")
f <- function() stop(s("x", 1500), call. = FALSE)
f()
#-- stop-long-message
s <- function(x, n) paste(rep(x, n), collapse = "")
m <- function(...) tryCatch(stop(...), error = function(e) nchar(conditionMessage(e)))
m(s("x", 8191))
m(rep("ab", 9000))
m("a", s("\u00e9", 9000))
m(s("x", 8190))
