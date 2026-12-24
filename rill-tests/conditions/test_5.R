# Rill corpus: conditions of the user's own classes, made with structure() and class<-, their S3 methods, and
# UseMethod() and NextMethod() under handlers and exit expressions.  Each case runs in a fresh R session; its recorded
# output is test_5.out.json (run.py --regen).
#-- structure-class-first
e <- structure(class = c("mine", "condition"), list(message = "hi", call = NULL)); print(e); class(e); conditionMessage(e); withCallingHandlers(signalCondition(e), mine = function(c) cat("got", conditionMessage(c), "\n"))
#-- structure-error-with-data
e <- structure(class = c("mine", "error", "condition"), list(message = "hi", call = NULL, data = 1:3)); r <- tryCatch(stop(e), mine = function(c) c$data); r; stop(e)
#-- class-assigned-to-an-error
e <- simpleError("a"); class(e) <- c("mine", class(e)); class(e); e; tryCatch(stop(e), mine = function(e) cat("M", conditionMessage(e), "\n"))
#-- structure-warning
e <- structure(class = c("mine", "warning", "condition"), list(message = "hi", call = NULL)); withCallingHandlers({ warning(e); cat("on\n") }, mine = function(w) { cat("w\n"); invokeRestart("muffleWarning") }); warning(e)
#-- structure-message
e <- structure(class = c("mine", "message", "condition"), list(message = "hi\n", call = NULL)); message(e); tryCatch(message(e), mine = function(m) cat("m", conditionMessage(m)))
#-- structure-other-orders
x <- structure(class = "a", 1:3, k = 2); x; structure(names = c("a", "b"), 1:2); structure(k = 1, .Data = 5)
#-- condition-to-a-restart
mk <- function(msg, class) structure(class = c(class, "condition"), list(message = msg, call = NULL)); withRestarts({ withCallingHandlers({ signalCondition(mk("a", "s")); "end" }, s = function(c) invokeRestart("r", 5)) }, r = function(v) v * 2)
#-- conditionmessage-method
conditionMessage.mine <- function(c) paste("mine:", c$message); e <- errorCondition("x", class = "mine", call = NULL); conditionMessage(e); tryCatch(stop("a"), error = conditionMessage)
#-- conditionmessage-nextmethod
conditionMessage.mine <- function(c) paste("mine:", NextMethod()); e <- errorCondition("x", class = "mine", call = NULL); conditionMessage(e)
#-- conditionmessage-method-fails
conditionMessage.mine <- function(c) stop("no"); e <- errorCondition("x", class = "mine", call = NULL); conditionMessage(e)
#-- print-method
print.mine <- function(x, ...) { cat("<mine>\n"); invisible(x) }; e <- errorCondition("x", class = "mine", call = NULL); e; print(e); list(e, 1); tryCatch(stop(e), error = function(e) e)
#-- print-nextmethod
print.mine <- function(x, ...) { cat("<mine>\n"); NextMethod() }; e <- errorCondition("x", class = "mine", call = NULL); e; print(e)
#-- own-class-default-functions
e <- errorCondition("x", class = "mine", call = NULL); length(e); names(e); inherits(e, "error"); inherits(e, "mine"); is.list(e); identical(e, e)
#-- try-own-class
e <- errorCondition("x", class = "mine", call = NULL); try(stop(e)); cat("on\n"); list(a = e)
#-- generic-on-conditions
g <- function(x) UseMethod("g"); g.mine <- function(x) "g.mine"; g.error <- function(x) "g.error"; g.default <- function(x) "d"; g(errorCondition("x", class = "mine", call = NULL)); g(simpleError("a")); tryCatch(stop("u"), error = g); tryCatch(warning("u"), warning = g)
#-- method-error-caught
g <- function(x) UseMethod("g"); g.mine <- function(x) stop("in method"); f <- function() tryCatch(g(errorCondition("x", class = "mine", call = NULL)), error = function(e) conditionMessage(e)); f()
#-- generic-on-exit-and-handlers
g <- function(x) { on.exit(cat("bye\n")); UseMethod("g") }; g.a <- function(x) stop("in method"); tryCatch(g(structure(1, class = "a")), error = function(e) cat("H\n"), finally = cat("F\n")); r <- withCallingHandlers(g(structure(1, class = "a")), error = function(e) cat("C\n"))
#-- nextmethod-under-handlers
g <- function(x) UseMethod("g"); g.b <- function(x) { withCallingHandlers(NextMethod(), warning = function(w) { cat("W\n"); invokeRestart("muffleWarning") }) }; g.default <- function(x) { warning("z"); 4 }; g(structure(1, class = "b"))
#-- nextmethod-in-trycatch
g <- function(x) UseMethod("g"); g.b <- function(x) tryCatch(NextMethod(), error = function(e) "caught"); g.default <- function(x) stop("z"); g(structure(1, class = "b"))
#-- print-method-in-a-list-under-handlers
x <- structure(1, class = "a"); print.a <- function(x, ...) { warning("w"); cat("A\n") }; withCallingHandlers(print(list(x, x)), warning = function(w) { cat("W\n"); invokeRestart("muffleWarning") })
#-- print-method-fails
x <- structure(1, class = "a"); print.a <- function(x, ...) stop("p"); tryCatch(print(x), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(print(list(x)), error = function(e) cat(conditionMessage(e), "\n"))
#-- replacement-method-fails
x <- structure(1, class = "a"); "[<-.a" <- function(x, i, value) { cat("set\n"); y <- unclass(x); y[i] <- value; structure(y, class = "a") }; x[2] <- 5; unclass(x); tryCatch({ x[stop("i")] <- 1 }, error = function(e) cat("E\n"))
#-- methods-in-eval
x <- structure(list(1), class = "a"); length.a <- function(x) 99L; length(x); eval(quote(length(x))); do.call("length", list(x)); "$.a" <- function(x, name) paste("F", name); eval(quote(x$zz))
#-- operator-method-in-eval
"+.m" <- function(e1, e2) { cat("add\n"); structure(unclass(e1) + unclass(e2), class = "m") }; a <- structure(1, class = "m"); e <- quote(a + a); r <- eval(e); do.call("+", list(a, a)) -> z; unclass(z)
#-- generic-on-language
g <- function(x, ...) UseMethod("g"); g.call <- function(x, ...) "call"; g.name <- function(x, ...) "name"; g.default <- function(x, ...) "default"; g(quote(a + b)); g(quote(a)); g(expression(a))
#-- method-substitute-and-match-call
g <- function(x, ...) UseMethod("g"); g.a <- function(x, ...) substitute(x); y <- structure(1, class = "a"); g(y); g.a <- function(x, ...) match.call(); g(y, 3)
#-- method-unused-argument
g <- function(x, ...) UseMethod("g"); g.a <- function(x) 1; g(structure(1, class = "a"), sqrt(4))
#-- method-unused-argument-through-dots
g <- function(x, ...) UseMethod("g"); g.a <- function(x) 1; h <- function(...) g(structure(1, class = "a"), ..., 1 + 1); h(k = sqrt(4))
#-- nextmethod-unused-argument
g <- function(x, b) UseMethod("g"); g.a <- function(x, b) NextMethod(); g.default <- function(x) 1; g(structure(1, class = "a"), sqrt(4))

#-- handler-sees-list-comparison-warnings-in-order
tryCatch(list("a", 2, 3) == c(1, 2), warning = function(w) cat(conditionMessage(w), "\n"))
r <- withCallingHandlers(list("a", 2, 3) == c(1, 2), warning = function(w) { cat("W", conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
print(r)
tryCatch(list(list(1, 2), 2, 3) == c(1, 2), warning = function(w) cat("W", conditionMessage(w), "\n"), error = function(e) cat("E", conditionMessage(e), "\n"))
f <- function() { r <- list("a", 2, 3) == c(1, 2); r }
w <- tryCatch(f(), warning = function(w) w)
print(conditionCall(w))
x <- withCallingHandlers(suppressWarnings(list("a", 2, 3) == c(1, 2)), warning = function(w) cat("not reached\n"))
print(x)
x <- suppressWarnings(withCallingHandlers(list("a", 2, 3) == c(1, 2), warning = function(w) cat("reached\n")))
print(x)

#-- handler-called-once-for-rep-times
tryCatch(withCallingHandlers(rep(1:2, times = c("a", "b")), warning = function(w) { cat("W", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }), error = function(e) cat("E", conditionMessage(e), "\n"))

#-- error-in-with-under-suppressWarnings
r <- suppressWarnings(tryCatch(with(data.frame(a = 1), a + "b"), error = function(e) "caught"))
print(r)
r <- tryCatch(suppressWarnings(with(list(a = 1), nosuch)), error = function(e) conditionMessage(e))
print(r)
suppressWarnings(try(with(data.frame(a = 1), a + "b"), silent = TRUE))
print("on")

#-- tapply-missing-function-not-caught
r <- tryCatch(tapply(c(1, 2, 4), c(1, 1, 2), "anyNA"), error = function(e) "no")
print(as.vector(r))

#-- tapply-unknown-function-caught
r <- tryCatch(tapply(c(1, 2, 4), c(1, 1, 2), "noSuchFun"), error = function(e) conditionMessage(e))
print(r)
