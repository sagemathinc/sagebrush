# Rill corpus: conditions as values (simpleError() and the rest), and stop(), warning(), message() and
# signalCondition() given one; stop() with several arguments and other than strings.
# Each case runs in a fresh R session; its recorded output is test_2.out.json (run.py --regen).
#-- made
e <- simpleError("boom"); class(e); conditionMessage(e); names(e); e
e <- simpleError("boom", quote(f(x))); e; e$message; e$call; e[["message"]]
w <- simpleWarning("ww"); w; class(w); m <- simpleMessage("mm\n"); m; class(m); conditionMessage(m)
s <- simpleCondition("cc"); class(s); conditionMessage(s); s
s <- simpleCondition("cc", quote(g(1))); s
length(simpleError("a")); is.list(simpleError("a")); inherits(simpleError("a"), "error"); inherits(simpleError("a"), c("warning", "error"), which = TRUE)
print(simpleError("a", quote(f(x)))); invisible(simpleError("a")); x <- print(simpleError("z")); class(x)
do.call("simpleError", list("a")); do.call(simpleError, list("a", quote(f(1))), quote = TRUE); try(do.call(simpleError, list("a", quote(f(1))))); lapply(c("a", "b"), simpleError)
simpleError(mess = "a"); simpleError(c = quote(f(1)), "m"); simpleError("a\nb")
#-- made-call
conditionCall(simpleError("boom")); conditionCall(simpleError("boom", quote(f(x))))
s <- simpleCondition("cc", quote(g(1))); conditionCall(s)
conditionCall(errorCondition("custom", class = "myError", data = 1:3, call = quote(h(2))))
#-- made-with-fields
e <- errorCondition("custom", class = "myError", data = 1:3, call = quote(h(2))); class(e); e$data; names(e); conditionMessage(e); e
w <- warningCondition("cw", class = c("a", "b")); class(w); names(w); w
errorCondition("x"); class(errorCondition("x")); class(warningCondition("x")); errorCondition("a", cl = "x"); names(errorCondition("a", cla = "x"))
#-- the-order-arguments-run-in
simpleError(call = { cat("call\n"); NULL }, message = { cat("msg\n"); "m" })
simpleCondition(call = { cat("call\n"); NULL }, message = { cat("msg\n"); "m" })
simpleWarning(call = { cat("call\n"); NULL }, message = { cat("msg\n"); "m" })
simpleMessage(call = { cat("call\n"); NULL }, message = { cat("msg\n"); "m" })
errorCondition(call = { cat("call\n"); NULL }, class = { cat("class\n"); "k" }, foo = { cat("foo\n"); 1 }, message = { cat("msg\n"); "m" })
warningCondition(call = { cat("call\n"); NULL }, class = { cat("class\n"); "k" }, foo = { cat("foo\n"); 1 }, message = { cat("msg\n"); "m" })
#-- messages-that-are-not-strings
simpleError(c("a", "b")); conditionMessage(simpleError(c("a", "b"))); conditionMessage(simpleError(1:3)); conditionMessage(simpleMessage(1:3))
conditionMessage(simpleCondition(12.5)); conditionMessage(simpleCondition(TRUE)); conditionMessage(simpleError(factor("a"))); conditionMessage(simpleError(NA)); conditionMessage(simpleError(NULL))
#-- as-text-and-in-lists
as.character(simpleError("a")); paste(simpleError("a", quote(f(x)))); identical(simpleError("a"), simpleError("a")); identical(simpleError("a"), simpleError("b"))
list(simpleError("a"), 2); list(a = list(b = simpleError("a", quote(f(1))), 3), c = simpleWarning("w"))
f <- function(i) stop("no ", i); lapply(1:2, function(i) tryCatch(f(i), error = function(e) e))
sapply(list(simpleError("a"), simpleWarning("b")), conditionMessage)
#-- caught
f <- function() stop("inner"); e <- tryCatch(f(), error = function(e) e); e; class(e); names(e); e$message
f <- function(...) stop("a"); e <- tryCatch(f(1, b = 2), error = function(e) e); e; paste("E", e)
f <- function() warning("hey"); w <- tryCatch(f(), warning = function(w) w); w; class(w)
f <- function() message("hi ", 3); m <- tryCatch(f(), message = function(m) m); class(m); conditionMessage(m)
f <- function() stop("a", call. = FALSE); e <- tryCatch(f(), error = function(e) e); e
f <- function() as.integer("x"); w <- tryCatch(f(), warning = function(w) w); w
f <- function(x) x + "a"; e <- tryCatch(f(1), error = function(e) e); e
e <- tryCatch(undefined_fun(1), error = function(e) e); conditionMessage(e); class(e)
f <- function() stop("a"); tryCatch(f(), error = function(e) message("Got: ", e)); tryCatch(f(), error = function(e) message(e)); cat("\n")
f <- function(x) stop("bad ", x); x <- try(f(2), silent = TRUE); conditionMessage(attr(x, "condition"))
#-- caught-call
f <- function() stop("inner"); conditionCall(tryCatch(f(), error = function(e) e))
g <- function(...) stop("a"); conditionCall(tryCatch(g(1, b = 2), error = function(e) e))
f <- function() warning("hey"); conditionCall(tryCatch(f(), warning = function(w) w))
f <- function() stop("a", call. = FALSE); conditionCall(tryCatch(f(), error = function(e) e))
f <- function() undefined_var; tryCatch(f(), error = function(e) print(conditionCall(e)))
f <- function(x) stop("bad ", x); x <- try(f(2), silent = TRUE); conditionCall(attr(x, "condition"))
#-- a-failing-stopifnot
f <- function(x) stopifnot(x > 0); tryCatch(f(-1), error = function(e) { print(conditionMessage(e)); print(class(e)) })
f <- function(x) x; tryCatch(f(stopifnot("must be pos" = 1 < 0)), error = function(e) print(conditionMessage(e)))
#-- a-failing-stopifnot-call
tryCatch(stopifnot(FALSE), error = function(e) conditionCall(e))
f <- function(x) stopifnot(x > 0); tryCatch(f(-1), error = function(e) conditionCall(e))
g <- function() tryCatch(stopifnot(FALSE), error = function(e) print(conditionCall(e))); invisible(g())
f <- function(x) x; tryCatch(f(stopifnot("must be pos" = 1 < 0)), error = function(e) conditionCall(e))
#-- a-failing-stopifnot-no-handler-takes
tryCatch(stopifnot(FALSE), warning = function(e) 1)
#-- signalled
r <- signalCondition(simpleCondition("s")); is.null(r); signalCondition(simpleCondition("s"))
tryCatch(signalCondition(simpleCondition("s")), condition = function(c) "caught")
tryCatch({ signalCondition(simpleError("s")); cat("went on\n") }, warning = function(c) "caught")
tryCatch(signalCondition(errorCondition("s", class = "zz")), zz = function(c) conditionMessage(c))
signalCondition("just text"); tryCatch(signalCondition("just text"), condition = function(c) conditionMessage(c))
#-- raised-and-caught
withdraw <- function(b, a) { if (a > b) stop(errorCondition("insufficient funds", class = "bankError", data = list(b = b, a = a))); b - a }; tryCatch(withdraw(10, 20), bankError = function(e) cat("short by", e$data$a - e$data$b, "\n"))
tryCatch(stop(simpleWarning("w")), warning = function(w) "W", error = function(e) "E")
tryCatch(warning(simpleError("e")), warning = function(w) "W", error = function(e) "E")
tryCatch(message(simpleError("e")), message = function(w) "M", error = function(e) "E")
tryCatch(message(simpleMessage("msg\n")), message = function(m) cat("got", conditionMessage(m)))
f <- function() { on.exit(cat("bye\n")); stop("a", 1) }; tryCatch(f(), error = function(e) conditionMessage(e))
#-- stop-of-a-condition
stop(simpleError("top"))
#-- stop-of-a-condition-with-a-call
stop(errorCondition("cust", class = "k", call = quote(h(1))))
#-- stop-of-a-condition-in-a-function
f <- function() stop(simpleError("in f")); f()
#-- stop-of-a-warning
stop(simpleWarning("w"))
#-- stop-of-a-condition-and-more
stop(simpleError("a"), "b")
#-- raised-again
f <- function() stop("one"); g <- function() tryCatch(f(), error = function(e) stop(e)); try(g())
#-- raised-again-in-other-words
f <- function() stop("one"); g <- function() tryCatch(f(), error = function(e) stop("wrapped: ", conditionMessage(e), call. = FALSE)); g()
#-- a-warning-raised-again-as-an-error
f <- function() warning("one", call. = FALSE); g <- function() tryCatch(f(), warning = function(w) stop(w)); g()
#-- warning-and-message-of-a-condition
warning(simpleWarning("wtop")); cat("next\n"); x <- warning(simpleWarning("v")); x
warning(simpleError("e")); warning(simpleCondition("c", quote(f(2)))); cat("k\n")
f <- function() warning("one"); g <- function() tryCatch(f(), warning = function(w) warning(w)); g()
f <- function() stop("one"); g <- function() tryCatch(f(), error = function(w) warning(w)); g()
message(simpleMessage("msg\n")); message(simpleMessage("no newline")); cat("x\n")
warning(simpleWarning("a"), "b")
message(simpleError("a"), "b")
#-- try-of-a-condition
try(stop(simpleError("a"))); try(stop(simpleError("a", quote(f(1)))))
x <- try(stop(simpleError("a", quote(f(1)))), silent = TRUE); cat(x); class(x); class(attr(x, "condition"))
#-- stop-of-several
stop("a", "b", 1:3, TRUE, NA, 2.5)
#-- stop-of-numbers
stop(1e5, " ", 100000L, " ", 0.1, " ", 1/3, " ", 1e-20)
#-- stop-of-nothing
f <- function() stop(); f()
#-- stop-of-a-factor
stop(factor("lev"), NULL, list(1, "b"), quote(sym))
#-- stop-without-the-call
f <- function(msg, ...) { stop(sprintf(msg, ...), call. = FALSE) }; f("%d bad", 3L)
#-- stop-through-dots
f <- function(...) stop("x: ", ...); f("a", 1:2)
#-- stop-the-order-arguments-run-in
stop({ cat("x\n"); "a" }, { cat("y\n"); "b" }, call. = { cat("z\n"); FALSE })
#-- stop-of-lines
x <- 3; f <- function() stop("x is ", x, "\n", "second line\n"); g <- function() f(); g()
#-- stop-by-another-name
s <- stop; f <- function() s("a"); f()
#-- stop-by-another-name-of-a-condition
s <- stop; s(simpleError("a", quote(f(1))))
#-- stop-called-by-lapply
f <- function() lapply(1:2, stop); f()
#-- stop-called-by-do.call
do.call(stop, list("a"))
#-- an-error-in-the-message
g <- function() stop("s"); try(simpleError(g()))
#-- an-error-in-the-call
g <- function() stop("s"); try(warningCondition("a", call = g()))
#-- an-error-in-a-field
g <- function() stop("s"); f <- function() errorCondition("a", data = g()); try(f())
#-- an-error-in-an-accessor
g <- function() stop("s"); conditionMessage(g())
#-- an-error-in-signalCondition
g <- function() stop("s"); signalCondition(g())
#-- no-message
f <- function() errorCondition(class = "a"); try(f())
#-- frames
h <- function() sys.nframe(); conditionMessage(simpleError(h())); simpleError("a", h())$call; signalCondition(h())
h <- function() sys.nframe(); conditionMessage(errorCondition(h())); errorCondition("a", x = h())$x; errorCondition("a", call = h())$call
h <- function() sys.nframe(); f <- function() tryCatch(stop(simpleError("a")), error = function(c) h()); f()
