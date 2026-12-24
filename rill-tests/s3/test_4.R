#-- dispatch-error-1
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; h(stop("e"))
#-- dispatch-error-2
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; f <- function() h(stop("e")); f()
#-- dispatch-error-3
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; with(list(y = 2), h(stop("e")))
#-- dispatch-error-5
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; with(list(y = 2), h(log(-1)))
#-- dispatch-error-6
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; eval(quote(h(stop("e"))), list(y = 2))
#-- dispatch-error-8
h <- function(x, z) UseMethod("h"); h.default <- function(x, z) x + z; with(list(y = 2), h(1, stop("e")))
#-- dispatch-error-9
h <- function(x) x; with(list(y = 2), h(stop("e")))
#-- dispatch-error-10
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; with(list(y = 2), h(warning("e")))
#-- dispatch-error-11
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; for (i in 1:3) {cat(i); h(break)}
#-- dispatch-error-12
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; for (i in 1:3) {cat(i); h(next); cat("no")}; cat("\n")
#-- dispatch-error-13
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; h(break)
#-- dispatch-error-14
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; h(as.integer("a"))
#-- dispatch-error-15
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; h(warning("w"))
#-- dispatch-error-16
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; h({warning("w"); 1})
#-- dispatch-error-17
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; tryCatch(h(stop("e")), error = function(e) conditionMessage(e))
#-- dispatch-error-18
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; try(h(stop("e")))
#-- dispatch-error-19
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; f <- function(v) h(v); f(stop("e"))
#-- dispatch-error-20
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; g <- function() stop("e"); h(g())
#-- dispatch-error-21
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; h(log("a"))
#-- dispatch-error-22
h <- function(x) UseMethod("h", stop("e")); h.default <- function(x) x + 1; h(1)
#-- dispatch-error-23
h <- function(x) UseMethod(stop("e")); h.default <- function(x) x + 1; h(1)
#-- dispatch-error-24
h <- function(x) UseMethod("h", nope); h(1)
#-- dispatch-error-25
h <- function(x = stop("d")) UseMethod("h"); h.default <- function(x) x + 1; h()
#-- dispatch-error-26
h <- function(x) UseMethod("h", as.integer("a")); h.default <- function(x) x + 1; h(1)
#-- dispatch-error-27
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; with(list(), h(warning("w")))
#-- dispatch-error-28
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; with(list(q = 1), h({warning("w"); 1}))
#-- dispatch-error-29
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; with(list(q = 1), h(as.integer("a")))
#-- dispatch-error-30
h <- function(x) UseMethod("h"); h.default <- function(x) x + 1; f <- function() {warning("w1"); h({warning("w"); 1})}; f()
#-- dispatch-error-32
h <- function(x) UseMethod("h"); h.default <- function(x) stop("in ", x); h(3)
#-- dispatch-error-33
h <- function(x) UseMethod("h"); h.default <- function(x) x; h(match.arg("z", c("a", "b")))
#-- dispatch-error-34
h <- function(x) UseMethod("h"); h.default <- function(x) x; h(stopifnot(FALSE))
#-- dispatch-error-35
h <- function(x) UseMethod("h"); h.default <- function(x) x; sapply(1, function(i) h(stop("e")))
#-- dispatch-error-36
h <- function(x) UseMethod("h"); h.default <- function(x) x; withCallingHandlers(h({warning("w"); 2}), warning = function(w) {cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning")})
