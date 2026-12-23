# Rill corpus: tryCatch(finally =), alone or with error =.
# Each case runs in a fresh R session; its recorded output is test_4.out.json (run.py --regen).
#-- values
tryCatch(1, finally = cat("f\n"))
x <- tryCatch({ cat("e\n"); 1 }, finally = cat("f\n")); x
tryCatch(finally = cat("f\n"), 3)
tryCatch(1, finally = 2); tryCatch(1, finally = NULL); tryCatch(1, finally = {})
f <- function(...) tryCatch(..., finally = cat("f\n")); f(4)
f <- function(...) tryCatch(...); f(3, finally = cat("f\n")); f(stop("a"), error = function(e) 7)
#-- visibility
tryCatch(invisible(1), finally = cat("f\n"))
tryCatch(1, finally = invisible(2))
tryCatch({ x <- 5 }, finally = cat("f\n"))
tryCatch(stop("a"), error = function(e) invisible(2), finally = cat("f\n"))
#-- with-an-error-handler
tryCatch({ cat("e\n"); 1 }, error = function(e) 2, finally = cat("f\n"))
tryCatch(stop("a"), error = function(e) { cat("h\n"); 2 }, finally = cat("f\n"))
tryCatch(stop("a"), error = { cat("he\n"); function(e) 7 }, finally = cat("f\n"))
f <- function(x) tryCatch({ if (x) stop("no"); "ok" }, error = function(e) { cat("caught:", conditionMessage(e), "\n"); "recovered" }, finally = cat("cleanup\n"))
f(TRUE); f(FALSE)
#-- error-left-to-an-outer-handler
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(tryCatch(stop("a"), finally = cat("f\n")))
g(tryCatch(stop("a"), finally = stop("b"))); g(tryCatch(1, finally = stop("b")))
g(tryCatch(stop("a"), error = function(e) stop("b"), finally = cat("f\n")))
tryCatch(tryCatch(stop("a"), finally = cat("in\n")), error = function(e) conditionMessage(e), finally = cat("out\n"))
f <- function() { h <- function() { on.exit(cat("h\n")); stop("z") }; tryCatch(h(), finally = cat("f\n")) }; g(f())
#-- return
f <- function() { on.exit(cat("x\n")); tryCatch(return(1), finally = cat("f\n")); 2 }; f()
f <- function() { tryCatch(1, finally = return(5)); 2 }; f()
f <- function() { tryCatch(return(1), finally = return(5)); 2 }; f()
f <- function() colSums(tryCatch(return(1), finally = cat("f\n"))); f()
#-- loops
for (i in 1:3) tryCatch(if (i == 2) break, finally = cat("f", i, "\n")); i
for (i in 1:3) tryCatch({ if (i == 2) next; cat(i, "\n") }, finally = cat("f", i, "\n"))
f <- function(n) if (n == 0) 0 else tryCatch(f(n - 1) + 1, finally = cat(n, "")); f(5)
#-- its-frame
f <- function() { x <- 1; tryCatch(x <- 2, finally = x <- x + 10); x }; f()
f <- function() { tryCatch(on.exit(cat("oe\n")), finally = cat("f\n")); 3 }; f()
f <- function() { on.exit(cat("a\n")); tryCatch(1, finally = print(sys.on.exit())) }; f()
#-- warnings-of-functions
tryCatch(log(-1), finally = cat("f\n"))
h <- function() { warning("hw"); 1 }; tryCatch(h(), finally = cat("f\n"))
#-- in-a-silent-try
try(tryCatch(stop("a"), finally = cat("f\n")), silent = TRUE)
x <- try(tryCatch(stop("a"), finally = cat("f\n")), silent = TRUE); class(x); inherits(x, "try-error"); length(x)
conditionMessage(attr(x, "condition"))
