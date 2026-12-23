# Rill corpus: stop() with any atomic arguments, call. and domain, a message ending in a newline, and the header its caller gets.
# Each case runs in a fresh R session; its recorded output is test_41.out.json (run.py --regen).
#-- stop-pastes
stop("a", 1, c("b", "c"))
#-- stop-vector
stop(c("a", "b"))
#-- stop-numbers
stop(1.5, " x ", 2L, TRUE, NA, 1+2i)
#-- stop-digits
stop(1/3, " ", pi * 1e6, " ", 1e5, " ", 100000L, " ", 1e-20, " ", 0.1 + 0.2, " ", 123456789012)
#-- stop-nonfinite
stop(NaN, Inf, -Inf, NA_character_)
#-- stop-null
stop("a", NULL, character(0), "b")
#-- stop-only-null
f <- function() stop(NULL)
f()
#-- stop-factor-date
stop(factor("z"), as.Date("2020-01-01"))
#-- stop-matrix
stop(matrix(1:4, 2))
#-- stop-in-function
f <- function(x) stop("value ", x, " is bad")
f(3)
#-- stop-long-line
f <- function(x) stop("long message that goes past the width of the line ", x, " and then some")
f(TRUE)
#-- stop-call-false
f <- function(x) { if (x > 2) stop("x is ", x, "; should be <= ", 2, call. = FALSE); x }
f(5)
#-- stop-call-false-top
stop("a", call. = FALSE)
#-- stop-call-na
f <- function() stop("a", call. = NA)
f()
#-- stop-call-zero
f <- function() stop("a", call. = 0)
f()
#-- stop-call-string
f <- function() stop("a", call. = "x")
f()
#-- stop-call-string-false
f <- function() stop("a", call. = "F")
f()
#-- stop-call-null
f <- function() stop("a", call. = NULL)
f()
#-- stop-call-first-of-two
f <- function() stop("a", call. = c(FALSE, TRUE))
f()
#-- stop-call-error
stop("x", call. = stop("call"))
#-- stop-call-partial
stop("a", call = FALSE)
#-- stop-domain-na
f <- function() stop(domain = NA, "a", 1)
f()
#-- stop-domain-string
f <- function() stop("a", domain = "R-base")
f()
#-- stop-dots
f <- function(...) stop("p", ...)
f("a", 2, call. = FALSE)
#-- stop-order-one
stop({cat("A"); "a"}, call. = {cat("C"); FALSE})
#-- stop-order-two
stop({cat("A"); "a"}, {cat("B"); "b"}, call. = {cat("C"); FALSE})
#-- stop-nested
stop(stop("inner"))
#-- stop-coercion-warning
f <- function() stop(as.integer("x"))
f()
#-- stop-coercion-warning-second
tryCatch(suppressWarnings(stop("a", as.integer("x"))), error = function(e) conditionMessage(e))
#-- stop-after-warning
f <- function() { warning("w"); stop("e", 1, call. = FALSE) }
f()
#-- stop-newline
stop("a\n")
#-- stop-newline-calls
f <- function() stop("a\n")
g <- function() f()
g()
#-- stop-two-newlines
stop("a\n\n")
#-- stop-newline-only
stop("\n")
#-- stop-newline-warning
{ warning("w"); stop("a\n") }
#-- stop-caught
tryCatch(stop("a", 1), error = function(e) conditionMessage(e))
x <- try(stop("a", 2), silent = TRUE)
cat(x)
#-- stop-try-no-call
f <- function() stop("a", 2, call. = FALSE)
try(f())
#-- stop-alias
f <- function() { s <- stop; s("a", 1) }
f()
#-- stop-do-call
do.call(stop, list("a", 1))
#-- stop-do-call-name
do.call("stop", list("a", 1))
#-- stop-lapply
lapply(1, stop)
#-- stop-sapply
tryCatch(sapply("a", stop, 1), error = function(e) conditionMessage(e))
#-- stop-map
tryCatch(Map(stop, 1), error = function(e) conditionMessage(e))
#-- stop-in-callback
sapply(1:2, function(i) stop("bad ", i))
#-- stop-local
f <- function() local(stop("a", 1))
f()
#-- stop-on-exit
f <- function() { on.exit(cat("bye\n")); stop("a", 1) }
f()
#-- stop-recursive
f <- function(n) if (n == 0) stop("d", n) else f(n - 1)
f(2)
