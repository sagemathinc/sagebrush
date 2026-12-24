# try(): no expression, when silent is evaluated, the text of the call, the number of frames.

#-- try-missing-1
r <- try(silent = TRUE); print(class(r)); cat(r); print(conditionMessage(attr(r, "condition")))

#-- try-missing-2
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
invisible(q(inherits(try(), "try-error"))); q(try(1, silent = stop("s")))
q(try(1, silent = { cat("forced\n"); TRUE }))
q(inherits(try(stop("a"), silent = { cat("forced\n"); TRUE }), "try-error"))

#-- try-order-1
f <- function(x) stop("boom")
r <- try(f(100000), silent = { options(scipen = 9); TRUE }); cat(r); options(scipen = 0)

#-- try-order-2
f <- function(x) stop("boom")
options(scipen = 9); r <- try(f(100000), silent = TRUE); cat(r); options(scipen = 0)
r <- try(f(100000), silent = TRUE); cat(r); r <- try({ options(scipen = 9); f(100000) }, silent = TRUE); cat(r)

#-- try-nframe-1
h <- function() sys.nframe()
try(h()); r <- try(stop("a"), silent = { print(h()); TRUE })
