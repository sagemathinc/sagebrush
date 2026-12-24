# Conditions: finally's expression left out, handlers that aren't functions, methods seen from R's own calls, and the
# classes of a missing argument's error.  Every case ends its own errors: conditionMessage() of them, or a word.

#-- finally-left-out
tryCatch({
  f <- function(expr, end) tryCatch(expr, finally = end)
  cat(f(1), "\n")
  g <- function(b) f(3, b)
  cat(g(), "\n")
  h <- function(...) tryCatch(4, finally = ..1)
  cat(h(), h(, 2), "\n")
  k <- function(a = b, b) tryCatch(5, finally = a)
  cat(k(), "\n")
  d <- function(a = cat("default\n")) tryCatch(6, finally = a)
  cat(d(), "\n")
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- finally-left-out-and-an-error
f <- function(a) tryCatch(stop("x"), finally = a)
tryCatch(f(), error = function(e) cat(conditionMessage(e), "\n"))
g <- function(b) f(b)
tryCatch(g(), error = function(e) cat(conditionMessage(e), "\n"))
h <- function(a) tryCatch(warning("w"), finally = a)
tryCatch(h(), warning = function(w) cat("W", conditionMessage(w), "\n"), error = function(e) cat(conditionMessage(e), "\n"))
k <- function(a) tryCatch(stop("x"), error = function(e) 7, finally = a)
tryCatch(cat(k(), "\n"), error = function(e) cat(conditionMessage(e), "\n"))

#-- finally-left-out-and-a-jump
f <- function(a) { tryCatch(return(5), finally = a); 6 }
tryCatch(cat(f(), "\n"), error = function(e) cat(conditionMessage(e), "\n"))
g <- function(a) { for (i in 1:3) tryCatch(break, finally = a); i }
tryCatch(cat(g(), "\n"), error = function(e) cat(conditionMessage(e), "\n"))

#-- finally-missing-inside
f <- function(a) tryCatch(3, finally = (a))
tryCatch(cat(f(), "\n"), error = function(e) cat(conditionMessage(e), "\n"))
g <- function(a) tryCatch(3, finally = { a })
tryCatch(cat(g(), "\n"), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(tryCatch(cat("body\n"), finally = nosuch), error = function(e) cat(conditionMessage(e), "\n"))

#-- handler-not-a-function-then-another
tryCatch({
  tryCatch(warning("a"), warning = NULL, error = function(e) cat("second", conditionMessage(e), "\n"))
  tryCatch(stop("a"), error = NULL, error = function(e) cat("second", conditionMessage(e), "\n"))
  tryCatch(message("a"), message = 3, condition = function(e) cat("second", conditionMessage(e), "\n"))
  tryCatch(stop("a"), error = NULL, error = function(e) cat("second\n"), finally = cat("fin\n"))
  D <- function(...) tryCatch(..., error = function(e) "in")
  cat(D(error = NULL), D(stop("a"), error = NULL), "\n")
  tryCatch(stop("a"), warning = function(w) 1, error = "x")
}, error = function(e) cat("E", conditionMessage(e), "\n"))

#-- calling-handler-not-a-function
tryCatch(withCallingHandlers(stop("a"), error = NULL), error = function(e) cat("E\n"))

#-- calling-handler-not-a-function-unused
tryCatch(cat(withCallingHandlers(1, error = NULL), "\n"), error = function(e) cat("E\n"))

#-- message-function-as-a-handler
tryCatch({
  e <- simpleError("q")
  f <- function() {
    conditionMessage.simpleError <- function(c) "local"
    cat(tryCatch(stop("a"), error = conditionMessage), sapply(list(e), conditionMessage), Map(conditionMessage, list(e))[[1]], "\n")
    cat(do.call("conditionMessage", list(e)), do.call(conditionMessage, list(e)), conditionMessage(e), "\n")
  }
  f()
  conditionMessage.condition <- function(c) "mine"
  cat(tryCatch(stop("a"), error = conditionMessage), sapply(list(e), conditionMessage), conditionMessage(e), "\n")
  conditionMessage.simpleError <- function(c) paste0("<", NextMethod(), ">")
  cat(tryCatch(stop("a"), error = conditionMessage), conditionMessage(e), "\n")
}, error = function(e) cat("E", e$message, "\n"))

#-- message-method-of-condition-next
tryCatch({
  conditionMessage.condition <- function(c) paste0("[", NextMethod(), "]")
  tryCatch(cat(conditionMessage(simpleCondition("a")), "\n"), error = function(e) cat("E", e$message, "\n"))
  conditionCall.condition <- function(c) { NextMethod(); 1 }
  tryCatch(cat(conditionCall(simpleCondition("a")), "\n"), error = function(e) cat("E", e$message, "\n"))
  conditionMessage.default <- function(c) "default"
  cat(conditionMessage(simpleCondition("a")), "\n")
}, error = function(e) cat("E", e$message, "\n"))

#-- missing-argument-is-an-error
f <- function(x) x + 1
tryCatch(f(), error = function(e) cat(inherits(e, "error"), inherits(e, "simpleError"), inherits(e, "missingArgError"), e$message, "\n"))
tryCatch(f(), missingArgError = function(e) cat("M", conditionMessage(e), "\n"))

#-- missing-argument-first-class
k <- function(x) tryCatch(x, error = function(e) class(e)[1])
f <- function(x) x + 1
cat(k(f()), k(f()), k(f()), "\n")

#-- missing-argument-first-class-loop
f <- function(x) repeat x
cat(tryCatch(f(), error = function(e) class(e)[1]), "\n")
