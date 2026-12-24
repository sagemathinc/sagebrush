# Rill corpus: tryCatch() with handlers for any classes, and finally = beside them.
# Each case runs in a fresh R session; its recorded output is test_1.out.json (run.py --regen).
#-- classes-taken
tryCatch(stop("a"), condition = function(m) class(m))
tryCatch(warning("a", 1:3), condition = function(m) class(m))
tryCatch(message("a", 1:3), condition = function(m) class(m))
tryCatch(as.integer("x"), condition = function(m) class(m))
tryCatch(stop("a"), simpleError = function(e) "se", error = function(e) "e")
tryCatch(stop("a"), warning = function(e) "w", message = function(e) "m", error = function(e) "e")
tryCatch(stop("a"), interrupt = function(e) "int", error = function(e) "err")
tryCatch(stop("a"), "error" = function(e) "quoted")
#-- order
tryCatch(stop("a"), error = function(e) "e", simpleError = function(e) "se")
tryCatch(stop("a"), condition = function(e) "c", error = function(e) "e")
tryCatch({ warning("first"); stop("second") }, error = function(e) "E", warning = function(w) "W")
tryCatch({ cat("expr\n"); 1 }, error = { cat("H1\n"); function(e) 1 }, finally = cat("F\n"), warning = { cat("H2\n"); function(e) 1 })
tryCatch(error = function(e) "first", stop("a"))
tryCatch(error = function(e) "noexpr")
#-- values
tryCatch({ 1; 2 })
tryCatch(1, error = function(e) 2, warning = function(w) 3)
x <- tryCatch(stop("a"), error = function(e) 5, warning = function(w) 6) + 1; x
tryCatch(stop("a"), warning = function(w) 1, error = function(e) invisible(3))
tryCatch(warning("w"), warning = function(w) invisible(3), finally = cat("fin\n"))
tryCatch(invisible(1), warning = function(w) 2, finally = 7)
tryCatch(1, error = "notfun", warning = NULL)
#-- the-point-of-a-warning
tryCatch({ warning("w"); cat("not reached\n") }, warning = function(w) "W")
tryCatch({ as.integer("x"); cat("not reached\n") }, warning = function(w) conditionMessage(w))
tryCatch({ log(-1); cat("not reached\n") }, warning = function(w) conditionMessage(w), error = function(e) "e")
tryCatch({ 1:3 + 1:2; cat("not reached\n") }, warning = function(w) conditionMessage(w))
tryCatch(max(numeric(0)), warning = function(w) conditionMessage(w))
tryCatch(matrix(1:6, 4, 4), warning = function(w) conditionMessage(w))
tryCatch(mean("a"), warning = function(w) conditionMessage(w))
tryCatch(factor(1:3) + 1, warning = function(w) "facw")
sapply(c("1", "b", "3"), function(s) tryCatch(as.integer(s), warning = function(w) -1L))
k <- function(x) { r <- tryCatch(as.numeric(x), warning = function(w) NA_real_); is.na(r) }; k("a"); k("3")
#-- the-point-of-a-message
tryCatch({ message("hi"); cat("not reached\n") }, message = function(m) cat("got:", conditionMessage(m)))
tryCatch({ message("hi", appendLF = FALSE); 1 }, message = function(m) conditionMessage(m))
k <- function(x) tryCatch({ if (x > 2) stop("big") else if (x < 0) warning("neg") else message("ok"); "plain" }, error = function(e) "E", warning = function(w) "W", message = function(m) "M"); k(3); k(-1); k(1)
#-- nesting
tryCatch(tryCatch(stop("a"), warning = function(e) "w"), error = function(e) "outer")
tryCatch({ tryCatch(warning("w"), error = function(e) "inner E") }, warning = function(w) "outer W")
tryCatch(tryCatch(stop("a"), error = function(e) stop("b"), warning = function(w) "no"), error = function(e) conditionMessage(e))
tryCatch({ tryCatch(stop("a"), warning = function(w) 1, finally = cat("inner\n")) }, error = function(e) cat("outer\n"), finally = cat("last\n"))
tryCatch({ tryCatch(warning("w"), error = function(e) 1, finally = stop("fin err")) }, warning = function(w) "W", error = function(e) conditionMessage(e))
tryCatch(suppressWarnings({ warning("x"); as.integer("x"); "v" }), warning = function(w) "caught")
suppressWarnings(tryCatch(warning("x"), warning = function(w) "caught"))
tryCatch(try(stop("a"), silent = TRUE), error = function(e) "outer"); tryCatch(try(warning("a")), warning = function(e) "outer")
#-- an-error-in-a-handler
k <- function() { tryCatch(stop("a"), warning = function(w) 1, error = function(e) { cat("h\n"); stop("second") }, finally = cat("fin\n")) }
tryCatch(k(), error = function(e) cat("got", conditionMessage(e), "\n"))
#-- an-error-in-a-handler-calls
k <- function() stop("s"); try(tryCatch(stop("a"), error = function(e) k(), warning = function(e) 1, message = function(e) 1))
#-- an-error-in-the-last-handler-calls
k <- function() stop("s"); try(tryCatch(stop("a"), warning = function(e) 1, message = function(e) 1, error = function(e) k()))
#-- an-error-no-handler-takes
k <- function() stop("ss"); m <- function() tryCatch(k(), warning = function(e) 1, message = function(m) 2, finally = cat("fin\n")); try(m())
#-- an-uncaught-error-and-finally
k <- function() stop("ss", call. = FALSE); m <- function() tryCatch(k(), warning = function(e) 1, finally = cat("fin\n")); m(); cat("never\n")
#-- an-error-with-finally-alone
k <- function() stop("boom"); try(tryCatch(k(), finally = message("fin")))
#-- an-error-in-the-handler-argument
k <- function() stop("s"); tryCatch(1, warning = function(w) 1, error = k())
#-- an-error-in-finally
k <- function() stop("ss"); tryCatch(stop("a"), error = function(e) 1, finally = k())
#-- a-warning-in-a-handler
f <- function() warning("in f"); tryCatch(stop("a"), warning = function(w) 2, error = function(e) f(), finally = f())
#-- a-warning-no-handler-takes
k <- function() { warning("ww"); 5 }; tryCatch(k(), message = function(e) 1, error = function(e) 1)
#-- no-expression
try(tryCatch())
#-- return
k <- function() { tryCatch(warning("a"), warning = function(w) return("in"), finally = cat("fin\n")); "after" }; k()
k <- function() { tryCatch(return("in"), warning = function(w) 1, message = function(m) 2, finally = cat("fin\n")); "after" }; k()
k <- function() { tryCatch(warning("a"), warning = function(w) 1, finally = return("fromfin")); "after" }; k()
#-- loops
for (i in 1:4) { tryCatch({ if (i == 2) next; if (i == 4) break; cat(i, "\n") }, warning = function(e) 1, error = function(e) 1, finally = cat("f", i, "\n")) }
for (i in 1:3) tryCatch(if (i == 2) stop("two") else print(i), error = function(e) cat("err", conditionMessage(e), "\n"), warning = function(w) 2)
n <- 0; repeat { n <- n + 1; r <- tryCatch({ if (n < 3) warning("retry") else n }, warning = function(e) NULL); if (!is.null(r)) break }; r
#-- handlers-given-otherwise
hh <- function(e) paste("H", conditionMessage(e)); tryCatch(warning("a"), warning = hh)
f <- function(h) tryCatch(warning("a"), warning = h); f(function(e) "passed")
k <- function(...) tryCatch(warning("a"), ...); k(warning = function(e) "dots", finally = cat("f\n"))
tryCatch(warning("a"), warning = conditionMessage)
tryCatch(warning("a"), warning = function(x, y = 2) y); tryCatch(warning("a"), warning = function(e, ...) "dots")
do.call("tryCatch", list(1, warning = function(e) "do")); tc <- tryCatch; tc(warning("a"), warning = function(e) "alias")
#-- frames-and-scope
k <- function(x) { x <- 5; tryCatch({ x <- 6; warning("a") }, warning = function(e) x) }; k(1)
k <- function() { y <- 1; tryCatch(warning("a"), warning = function(e) y <<- 2, finally = y <- y + 10); y }; k()
h <- function() sys.nframe(); tryCatch(h(), error = function(e) 1, warning = function(e) 2); tryCatch(h(), error = function(e) 1, warning = function(e) 2, message = function(e) 2)
tryCatch(h(), finally = 1); tryCatch(h(), error = function(e) 1, finally = 1); tryCatch(1, finally = print(h()))
tryCatch(stop("a"), warning = function(w) 1, error = function(e) h()); tryCatch(stop("a"), error = function(e) h(), warning = function(e) 1, message = function(e) 1)
#-- exit-expressions
k <- function() { on.exit(cat("k exit\n")); warning("a") }; tryCatch(k(), warning = function(e) cat("h\n"), finally = cat("fin\n"))
k <- function() { on.exit(cat("k exit\n")); tryCatch({ warning("a") }, warning = function(e) cat("h\n"), finally = cat("fin\n")); cat("end\n") }; k()
f <- function(i) { on.exit(cat("out", i, "\n")); if (i == 2) warning("i2"); i }; tryCatch(sapply(1:3, f), warning = function(w) conditionMessage(w))
f <- function(x) { on.exit(cat("f\n")); x }; tryCatch(sum(f(as.integer("z"))), warning = function(w) "W")
#-- an-uncaught-error-before-its-exit-expressions
f <- function() { on.exit(message("bye")); stop("a") }; f()
