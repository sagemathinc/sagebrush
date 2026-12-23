# Rill corpus: what try() asks of a condition with methods of the program's own, and the classes of a missing argument's
# error in round(), log() and a loop.  Recorded on R 4.5.3.
#-- try-asks-message-again
conditionMessage.mine <- function(c) { cat("message\n"); "custom" }
conditionCall.mine <- function(c) { cat("call\n"); quote(h(1)) }
e <- errorCondition("b", class = "mine")
r <- try(stop(e), silent = TRUE)
cat("then a method that gives no call\n")
conditionCall.mine <- function(c) { cat("call\n"); NULL }
r <- try(stop(e), silent = TRUE)
#-- missing-argument-round
f <- function(x) round(x)
tryCatch(f(), MathMissingError = function(e) "MathMissingError", error = function(e) "another error")
#-- missing-argument-log
f <- function(x) log(x)
tryCatch(f(), log1Error = function(e) "log1Error", error = function(e) "another error")
#-- missing-argument-loop
f <- function(x) { for (i in 1) i; x }
tryCatch(f(), getvarError = function(e) "getvarError", error = function(e) "another error")
#-- missing-argument-other-class
f <- function(x) round(x); g <- function(x) log(x)
tryCatch(f(), simpleError = function(e) "simpleError", error = function(e) "another error"); tryCatch(g(), mine = function(e) "mine", error = function(e) "another error")
#-- finally-dot-number-without-dots
m <- function(x) tryCatch(x, error = function(e) cat("error:", conditionMessage(e), "\n"))
f <- function(e) tryCatch(e, finally = ..1); m(f(1))
g <- function(e, z) tryCatch(e, finally = z); f <- function(e) g(e, ..1); m(f(1))
f <- function(e, ...) tryCatch(e, finally = ..1); f(1); f(1, 2); f(1, )
f <- function(e, ...) g(e, ..1); f(1)
g <- function(...) tryCatch(5, finally = ..1); h <- function(a) g(a); h()
#-- missing-dot-number-without-dots
f <- function(e, z) missing(z)
g <- function(e) f(e, ..1); g(1)
g <- function(e, ...) f(e, ..1); g(1); g(1, 2)
