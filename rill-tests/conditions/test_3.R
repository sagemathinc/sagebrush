# Rill corpus: withCallingHandlers(), withRestarts(), computeRestarts(), invokeRestart() and geterrmessage().
# Each case runs in a fresh R session; its recorded output is test_3.out.json (run.py --regen).
#-- a-warning
f <- function() { warning("a"); cat("after\n"); 5 }
withCallingHandlers(f(), warning = function(w) cat("W:", conditionMessage(w), "\n"))
withCallingHandlers(f(), warning = function(w) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
f <- function(x) { warning("w1"); warning("w2"); x * 2 }; ws <- character(); r <- withCallingHandlers(f(4), warning = function(w) { ws <<- c(ws, conditionMessage(w)); invokeRestart("muffleWarning") }); r; ws
k <- function(w) { print(w); print(class(w)); invokeRestart("muffleWarning") }; f <- function(x) warning("a"); withCallingHandlers(f(2), warning = k)
k <- function(w) invokeRestart("muffleWarning"); withCallingHandlers(warning("v"), warning = k); x <- withCallingHandlers(warning("v"), warning = k); x
k <- function(w) cat("K\n"); g <- function() withCallingHandlers(warning("a"), warning = k); g()
#-- a-warning-call
k <- function(w) { print(conditionCall(w)); invokeRestart("muffleWarning") }; f <- function(x) warning("a"); x <- withCallingHandlers(f(2), warning = k)
#-- a-message
withCallingHandlers({ message("a"); cat("after\n"); 5 }, message = function(m) { cat("M:", conditionMessage(m)); invokeRestart("muffleMessage") })
withCallingHandlers({ message("a"); cat("after\n"); 5 }, message = function(m) cat("M:", conditionMessage(m)))
y <- withCallingHandlers(message("v"), message = function(m) invokeRestart("muffleMessage")); is.null(y)
f <- function() { message("one"); message("two"); "v" }; k <- function(m) { cat("LOG", conditionMessage(m)); invokeRestart("muffleMessage") }; withCallingHandlers(f(), message = k)
#-- warnings-of-builtins
k <- function(w) { cat("[", conditionMessage(w), "]\n"); invokeRestart("muffleWarning") }
withCallingHandlers({ x <- as.integer("z"); x }, warning = k)
withCallingHandlers({ x <- sum(log(-1), as.integer("z"), na.rm = TRUE); x }, warning = k)
withCallingHandlers({ 1:3 + 1:2 }, warning = k); withCallingHandlers(matrix(1:6, 4, 4), warning = k); withCallingHandlers(max(numeric(0)), warning = k); withCallingHandlers(mean("a"), warning = k)
withCallingHandlers({ x <- 1:3; x[1:2] <- 1:3; x }, warning = k); withCallingHandlers(sqrt(c(-1, 4)), warning = k); withCallingHandlers(factor(1:2) + 1, warning = k)
r <- withCallingHandlers(sapply(c("1", "x", "3"), as.integer), warning = k); r
f <- function(x) as.integer(x)
withCallingHandlers(f("z"), warning = function(w) message("note: ", conditionMessage(w)))
k <- function(w) { tryCatch(stop("x"), error = function(e) cat("in", conditionMessage(e), "\n")); invokeRestart("muffleWarning") }; withCallingHandlers(f(c("1", "z")), warning = k)
k <- function(w) invokeRestart("mine", 7L); withRestarts(withCallingHandlers(f("z") + 1L, warning = k), mine = function(v) v)
k <- function(w) stop("from ", conditionMessage(w), call. = FALSE); tryCatch(withCallingHandlers(f("z"), warning = k), error = function(e) conditionMessage(e)); withCallingHandlers(f("z"), warning = k)
#-- warnings-of-builtins-call
f <- function(x) as.integer(x); x <- withCallingHandlers(f("a"), warning = function(w) { print(conditionCall(w)); invokeRestart("muffleWarning") })
#-- an-error
f <- function() stop("a"); a <- function(e) cat("1\n"); b <- function(e) cat("2\n"); try(withCallingHandlers(f(), error = a, condition = b)); try(withCallingHandlers(stop("a"), error = a), silent = TRUE)
tryCatch(withCallingHandlers(f(), error = a), error = function(e) cat("outer\n"))
f <- function() { on.exit(cat("f exit\n")); stop("a") }; tryCatch(withCallingHandlers(f(), error = function(e) cat("calling\n")), error = function(e) cat("exiting\n"), finally = cat("fin\n"))
#-- an-error-call
f <- function(x) stop("a"); try(withCallingHandlers(f(2), error = function(w) print(conditionCall(w))), silent = TRUE)
#-- an-error-goes-on
f <- function() stop("a"); a <- function(w) cat("E\n"); g <- function() withCallingHandlers(f(), error = a); g()
#-- an-error-of-a-primitive-goes-on
f <- function() log("a"); a <- function(w) cat("E\n"); g <- function() withCallingHandlers(f(), error = a); g()
#-- an-error-of-no-function-goes-on
f <- function() nofun(); a <- function(w) cat("E\n"); g <- function() withCallingHandlers(f(), error = a); g()
#-- an-error-directly
k <- function(w) cat("K\n"); g <- function() withCallingHandlers(stop("a"), error = k); g()
#-- the-order-of-handlers
f <- function() warning("a"); a <- function(w) cat("1\n"); b <- function(w) cat("2\n"); d <- function(w) cat("3\n"); withCallingHandlers(f(), warning = a, warning = b, condition = d)
withCallingHandlers(withCallingHandlers(f(), warning = a), warning = function(w) { cat("outer\n"); invokeRestart("muffleWarning") })
withCallingHandlers(withCallingHandlers(warning("a"), warning = function(w) { cat("inner\n"); warning("b") }), warning = function(w) { cat("outer", conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
f <- function(n) { if (n > 0) { withCallingHandlers(f(n - 1), warning = function(w) cat("level", n, "\n")) } else warning("deep") }; suppressWarnings(f(3))
#-- the-handlers-while-one-runs
f <- function() warning("a"); g <- function(m) message("from w"); k <- function(w) { cat("m handler\n"); invokeRestart("muffleMessage") }; withCallingHandlers(f(), warning = g, message = k)
withCallingHandlers(f(), message = k, warning = g)
f <- function() warning("w"); k <- function(w) { f2 <- function() warning("w2"); f2(); cat("k", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }; withCallingHandlers(f(), warning = k)
#-- with-exiting-handlers
withCallingHandlers(tryCatch(stop("a"), error = function(e) cat("inner\n")), error = function(e) cat("outer\n"))
withCallingHandlers(tryCatch(warning("a"), error = function(e) cat("inner\n")), warning = function(e) { cat("outer\n"); invokeRestart("muffleWarning") })
withCallingHandlers(try(stop("a"), silent = TRUE), error = function(e) cat("outer\n")); cat("next\n")
withCallingHandlers(suppressWarnings({ warning("a"); 3 }), warning = function(e) cat("outer\n"))
suppressWarnings(withCallingHandlers({ warning("a"); 3 }, warning = function(e) cat("inner\n")))
tryCatch(withCallingHandlers({ warning("a"); 3 }, warning = function(w) stop("up: ", conditionMessage(w))), error = function(e) conditionMessage(e))
tryCatch(withCallingHandlers({ warning("a"); 3 }, warning = function(w) cat("calling\n")), warning = function(w) "exiting")
#-- other-classes
withCallingHandlers({ warning("a"); 1 }, simpleWarning = function(w) { cat("sw\n"); invokeRestart("muffleWarning") })
withCallingHandlers({ signalCondition(simpleCondition("s")); cat("on\n") }, condition = function(c) cat("C", conditionMessage(c), "\n"))
withCallingHandlers({ signalCondition(errorCondition("s", class = "k")); cat("on\n") }, k = function(c) cat("K", conditionMessage(c), "\n"))
#-- arguments-and-values
withCallingHandlers(5); withCallingHandlers(invisible(5), warning = identity); withCallingHandlers(1, warning = 5)
withCallingHandlers({ cat("body\n"); 1 }, warning = { cat("h1\n"); function(w) 1 }, error = { cat("h2\n"); function(e) 1 }, finally = cat("fin\n"))
f <- function(...) withCallingHandlers(warning("a"), ...); f(warning = function(w) { cat("dots\n"); invokeRestart("muffleWarning") })
f <- function() warning("w"); withCallingHandlers(f(), warning = message); cat("k\n")
withCallingHandlers()
#-- loops-and-return
for (i in 1:3) withCallingHandlers({ if (i == 2) warning("two"); print(i) }, warning = function(w) { cat("w", i, "\n"); invokeRestart("muffleWarning") })
for (i in 1:3) withCallingHandlers({ if (i == 2) next; print(i) }, warning = function(w) 1)
i <- 0; repeat { i <- i + 1; withCallingHandlers({ if (i > 3) break; warning("n", i) }, warning = function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }) }; i
f <- function() { withCallingHandlers({ return("early"); "end" }, warning = function(w) 1); "after" }; f()
retry <- function(f, n) { for (i in 1:n) { r <- tryCatch(withCallingHandlers(f(i), error = function(e) cat("attempt", i, "failed\n")), error = function(e) NULL); if (!is.null(r)) return(r) }; "gave up" }; retry(function(i) if (i < 3) stop("no") else i * 10, 5)
f <- function() { withCallingHandlers({ warning("x"); "end" }, warning = function(w) return("from handler")); }; f()
#-- a-log
with_log <- function(expr) { log <- character(); v <- withCallingHandlers(expr, warning = function(w) { log <<- c(log, conditionMessage(w)); invokeRestart("muffleWarning") }, message = function(m) { log <<- c(log, conditionMessage(m)); invokeRestart("muffleMessage") }); list(value = v, log = log) }; with_log({ warning("w1"); message("m1"); 42 })
#-- an-error-in-a-handler
f <- function() stop("a"); h <- function() stop("deep"); g <- function() withCallingHandlers(f(), error = function(e) h()); g()
#-- an-error-in-a-handler-of-a-primitives-error
f <- function() log("a"); h <- function() stop("deep"); try(withCallingHandlers(f(), error = function(e) h()))
#-- an-error-in-a-handler-of-a-subscript-error
f <- function(x) list(1)[[x]]; k <- function(e) h(); h <- function() stop("deep"); withCallingHandlers(f(3), error = k)
#-- an-error-in-a-handler-of-a-missing-argument
f <- function(x) x; k <- function(e) h(); h <- function() stop("deep"); withCallingHandlers(f(), error = k)
#-- an-error-in-a-handler-of-a-condition
f <- function(x) if (x) 1; k <- function(e) h(); h <- function() stop("deep"); try(withCallingHandlers(f(NA), error = k))
#-- an-error-in-a-handler-of-a-warning
f <- function() warning("a"); h <- function() stop("deep"); withCallingHandlers(f(), warning = function(e) h())
#-- an-error-in-a-handler-of-a-builtins-warning
f <- function() as.integer("a"); h <- function() stop("deep"); withCallingHandlers(f(), warning = function(e) h())
#-- an-error-in-a-handler-of-a-message
f <- function() message("a"); h <- function() stop("deep"); try(withCallingHandlers(f(), message = function(e) h()))
#-- a-warning-in-a-handler
f <- function() warning("a"); h <- function() warning("deep"); withCallingHandlers(f(), warning = function(e) h())
#-- a-warning-made-an-error
f <- function(x) { warning("x"); cat("on\n") }; a <- function(w) stop(w); withCallingHandlers(f(), warning = a)
#-- handlers-of-both
f <- function() { warning("one"); stop("three") }; k <- function(w) { cat("W", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }; j <- function(e) cat("E", conditionMessage(e), "\n"); withCallingHandlers(f(), warning = k, error = j)
#-- frames-of-handlers
h <- function() sys.nframe(); withCallingHandlers(h(), warning = identity); withCallingHandlers(h())
withCallingHandlers({ warning("a"); 1 }, warning = function(w) { print(h()); invokeRestart("muffleWarning") })
withCallingHandlers({ message("a"); 1 }, message = function(w) { print(h()); invokeRestart("muffleMessage") })
k <- function(e) print(h())
f <- function() stop("a"); tryCatch(withCallingHandlers(f(), error = k), error = function(e) h())
f <- function() log("a"); tryCatch(withCallingHandlers(f(), error = k), error = function(e) h())
f <- function(x) list(1)[[x]]; try(withCallingHandlers(f(3), error = k), silent = TRUE)
f <- function(x) x; try(withCallingHandlers(f(), error = k), silent = TRUE)
f <- function(x) if (x) 1; try(withCallingHandlers(f(NA), error = k), silent = TRUE)
f <- function(x) nofun(x); try(withCallingHandlers(f(1), error = k), silent = TRUE)
f <- function(x) novar; try(withCallingHandlers(f(1), error = k), silent = TRUE)
#-- restarts
withRestarts({ cat("a\n"); invokeRestart("myR", 5); cat("not\n") }, myR = function(x) x * 2)
withRestarts({ cat("a\n"); 7 }, myR = function(x) x * 2)
withRestarts(invokeRestart("r", 1, 2), r = function(a, b) a + b * 10); withRestarts(invokeRestart("r", b = 1, a = 2), r = function(a, b) a + b * 10); withRestarts(invokeRestart("r"), r = function(x) missing(x))
withRestarts(invokeRestart("r"), r = function() invisible(4)); withRestarts(invokeRestart("r"), r = function() 4); withRestarts(invisible(3), r = function() 4)
withRestarts({ cat("b\n"); 1 }, r = { cat("r\n"); function() 1 }, q = { cat("q\n"); function() 2 })
f <- function() { on.exit(cat("bye\n")); invokeRestart("r", { cat("arg\n"); 1 }) }; withRestarts(f(), r = function(x) { cat("in\n"); x })
f <- function() tryCatch(invokeRestart("r"), finally = cat("fin\n")); withRestarts(f(), r = function() cat("r\n"))
f <- function(...) withRestarts(invokeRestart("r"), ...); f(r = function() "dots")
wr <- withRestarts; ir <- invokeRestart; wr(ir("r", 2), r = function(x) x); do.call("withRestarts", list(5, r = function() 1))
withRestarts()
#-- restarts-within-restarts
withRestarts(withRestarts(invokeRestart("a"), a = function() "inner"), a = function() "outer")
withRestarts(withRestarts(invokeRestart("a"), a = function() { invokeRestart("a") }), a = function() "outer")
withRestarts(invokeRestart("a"), a = function() invokeRestart("b"), b = function() "bb")
withRestarts(invokeRestart("a"), a = function() invokeRestart("b"), b = function() invokeRestart("d", 3), d = function(x) x)
try(withRestarts(invokeRestart("b"), a = function() "aa", b = function() invokeRestart("a")))
#-- restarts-invoked-by-handlers
f <- function(x) { warning("bad"); withRestarts(stop("err"), skip = function() "skipped") }; withCallingHandlers(f(1), error = function(e) invokeRestart("skip"), warning = function(w) invokeRestart("muffleWarning"))
f <- function(x) if (x < 0) withRestarts(stop("neg"), useValue = function(v) v) else sqrt(x); withCallingHandlers(sapply(c(4, -1, 9), f), error = function(e) invokeRestart("useValue", NA))
f <- function(x) withRestarts({ if (x < 0) stop("neg"); sqrt(x) }, zero = function() 0, value = function(v) v); withCallingHandlers(f(-4), error = function(e) invokeRestart("value", -1)); withCallingHandlers(f(-4), error = function(e) invokeRestart("zero")); f(9)
f <- function() { tryCatch(stop("a"), error = function(e) invokeRestart("r", conditionMessage(e))) }; withRestarts(f(), r = function(m) paste("got", m))
f <- function() withRestarts({ warning("w"); "body" }, done = function() "restarted"); tryCatch(f(), warning = function(w) "caught"); suppressWarnings(f())
#-- restarts-in-loops
for (i in 1:3) withRestarts({ if (i == 2) invokeRestart("skip"); print(i) }, skip = function() cat("skipping", i, "\n"))
for (i in 1:3) withRestarts({ if (i == 2) next; print(i) }, skip = function() 1)
i <- 0; while (i < 3) { i <- i + 1; withRestarts({ if (i == 2) invokeRestart("nxt"); cat("i", i, "\n") }, nxt = function() NULL) }
f <- function() { withRestarts(return("early"), r = function() 1); "late" }; f()
#-- restarts-computed
r <- computeRestarts(); length(r); class(r); class(r[[1]]); r[[1]]$name; r[[1]]; names(r[[1]]); length(r[[1]])
withRestarts(withRestarts({ r <- computeRestarts(); sapply(r, function(x) x$name) }, a = function() 1, b = function() 2), a = function() 3)
withRestarts({ r <- computeRestarts()[[1]]; print(r); print(names(r)); print(r$description); print(is.null(r$interactive)); r$handler }, a = function(x) x + 1)
withRestarts({ r <- computeRestarts()[[1]]; invokeRestart(r, 5) }, a = function(x) x + 1)
k <- function(w) { print(sapply(computeRestarts(w), function(r) r$name)); r <- computeRestarts(w)[[1]]; invokeRestart(r) }; withCallingHandlers(warning("a"), warning = k); withCallingHandlers(message("a"), message = k); withCallingHandlers(as.integer("a"), warning = k)
f <- function() { nm <- unlist(lapply(computeRestarts(), function(r) r$name)); if ("skip" %in% nm) invokeRestart("skip") else "none" }; withRestarts(f(), skip = function() "skipped"); f()
r <- withRestarts(computeRestarts()[[1]], a = function() 1); r; invokeRestart(r)
#-- no-restart
tryCatch(invokeRestart("nope"), error = function(e) conditionMessage(e)); f <- function() invokeRestart("nope", cat("x\n")); f()
#-- no-restart-in-a-handler
f <- function() warning("a"); a <- function(w) invokeRestart("muffleMessage"); withCallingHandlers(f(), warning = a)
#-- no-restart-of-a-signalled-warning
f <- function() signalCondition(simpleWarning("s")); a <- function(w) invokeRestart("muffleWarning"); withCallingHandlers(f(), warning = a)
#-- an-error-with-restarts
f <- function() stop("s"); try(withRestarts(f(), r = function() 1))
#-- an-error-with-two-restarts
f <- function() stop("s"); try(withRestarts(f(), r = function() 1, q = function() 2))
#-- an-error-in-a-restart
f <- function() stop("s"); try(withRestarts(invokeRestart("r"), r = function() f()))
#-- an-error-in-the-first-restart
f <- function() stop("s"); try(withRestarts(invokeRestart("r"), r = function() f(), q = function() 1))
#-- an-error-in-the-last-restart
f <- function() stop("s"); try(withRestarts(invokeRestart("q"), r = function() 1, q = function() f()))
#-- an-error-in-a-restarts-argument
f <- function() stop("s"); try(withRestarts(invokeRestart("r", f()), r = function(x) 1))
#-- an-error-naming-the-restart
f <- function() stop("s"); try(withRestarts(invokeRestart(f()), r = function(x) 1))
#-- an-error-making-a-restart
f <- function() stop("s"); try(withRestarts(1, r = f()))
#-- frames-of-restarts
h <- function() sys.nframe(); withRestarts(h(), r = function() 1); withRestarts(h(), r = function() 1, q = function() 2); withRestarts(h())
withRestarts(invokeRestart("r"), r = function() h()); withRestarts(invokeRestart("r"), r = function() h(), q = function() 2); withRestarts(invokeRestart("q"), r = function() h(), q = function() h())
withRestarts(h(), a = function() 1, b = function() 2, c = function() 3); withRestarts(invokeRestart("c", h()), a = function() 1, b = function() 2, c = function(x) c(x, h()))
#-- abort
f <- function() { on.exit(cat("bye\n")); warning("x"); tryCatch(invokeRestart("abort"), error = function(e) "e", finally = cat("fin\n")) }; f(); cat("no\n")
#-- abort-computed
r <- computeRestarts(); try(invokeRestart(r[[1]])); cat("no\n")
#-- abort-in-a-builtin
sum(sapply(1:2, function(i) invokeRestart("abort"))); cat("no\n")
#-- geterrmessage
geterrmessage()
f <- function(x) stop("bad ", x); try(f(1), silent = TRUE); geterrmessage(); cat(geterrmessage()); try(f(4), silent = TRUE); geterrmessage()
tryCatch(f(2), error = function(e) 1); geterrmessage()
try(withCallingHandlers(f(3), error = function(e) print(geterrmessage())), silent = TRUE); geterrmessage()
f <- function(x) stop("bad ", x, call. = FALSE); try(f(1), silent = TRUE); geterrmessage()
f <- function(x) log(x); a <- function(e) print(geterrmessage()); try(withCallingHandlers(f("a"), error = a), silent = TRUE); geterrmessage()
f <- function() stop(simpleError("obj")); try(withCallingHandlers(f(), error = a), silent = TRUE); geterrmessage()
try(stopifnot(FALSE), silent = TRUE); geterrmessage()
f <- function(x) stop("bad ", x); g <- function() { on.exit(print(geterrmessage())); f(1) }; tryCatch(g(), error = function(e) geterrmessage())
g()
#-- a-handlers-error-goes-to-later-handlers
f <- function() stop("a")
g <- function() stop("b")
tryCatch(f(), error = function(e) g(), error = function(e) conditionMessage(e))
tryCatch(tryCatch(f(), error = function(e) conditionMessage(e), warning = function(w) 1), error = function(e) "outer")
tryCatch(f(), warning = function(w) 1, simpleError = function(e) g(), condition = function(c) cat("condition", conditionMessage(c), "\n"), error = function(e) 2)
#-- a-handlers-error-and-earlier-handlers
f <- function() warning("a")
g <- function() stop("b")
tryCatch(tryCatch(f(), error = function(e) "before", warning = function(w) g()), error = function(e) "outer")
try(tryCatch(f(), error = function(e) "before", warning = function(w) g()))
#-- a-handlers-conditions-go-to-later-handlers
fe <- function() stop("e")
fw <- function() warning("w")
fm <- function() message("m")
tryCatch(fe(), error = function(e) fw(), warning = function(w) fm(), message = function(m) cat("got", conditionMessage(m)))
r <- tryCatch(fe(), error = function(e) { signalCondition(e); "on" }, message = function(m) 1, condition = function(c) "last")
r
tryCatch(fw(), message = function(m) "no", warning = function(w) { fm(); "said" })
#-- finally-after-later-handlers
f <- function() stop("a")
g <- function() stop("b")
try(tryCatch(f(), error = function(e) g(), finally = cat("done\n"), error = function(e) { cat("second\n"); 2 }))
try(tryCatch(f(), error = function(e) g(), error = function(e) g(), finally = cat("done\n")))
#-- frames-of-later-handlers
h <- function() sys.nframe()
f <- function() warning("w")
g <- function() stop("s")
tryCatch(f(), warning = function(w) g(), error = function(e) h())
tryCatch(f(), warning = function(w) g(), error = function(e) h(), message = function(m) 1)
#-- try-of-a-signalled-error
try(signalCondition(simpleError("a")))
cat(geterrmessage())
x <- try(message(simpleError("b", quote(f(1)))), silent = TRUE)
cat(x)
class(attr(x, "condition"))
f <- function() stop("c")
try(tryCatch(f(), error = function(e) signalCondition(e)))
x <- try(warning(simpleError("d")), silent = TRUE)
cat(x)
#-- a-builtins-warning-handlers-error-is-offered-once
f <- function() as.integer("x")
g <- function() stop("s")
k <- function(w) g()
try(withCallingHandlers(f(), warning = k, error = function(e) cat("no\n")))
try(withCallingHandlers(tryCatch(f(), error = function(e) "no"), warning = k))
withCallingHandlers(try(withCallingHandlers(f(), warning = k)), error = function(e) cat("outer", conditionMessage(e), "\n"))
#-- stop-of-a-warning-passes-try
f <- function() warning("x", call. = FALSE)
try(withCallingHandlers(try(f()), warning = function(w) stop(w)))
#-- eigen-errors-caught-in-callbacks
tryCatch(sapply(1, eigen, only.values = NA), error = function(e) 42)
tryCatch(lapply(1, eigen, symmetric = stop("s")), error = function(e) 42)
tryCatch(mapply(eigen, 1, only.values = "x"), error = function(e) 42)
tryCatch(do.call(eigen, list(1, only.values = NA)), error = function(e) 42)
lapply(2, eigen, only.values = TRUE)
#-- eval-return
f <- function(x) { x; eval(quote(return(5))); 6 }; f(1)
#-- eval-return-past-finally
f <- function() { tryCatch(eval(quote(return(5))), finally = cat("fin\n")); 6 }; f()
#-- eval-on-exit-of-the-function
f <- function() { eval(quote(on.exit(cat("bye\n")))); cat("body\n"); 1 }; f()
#-- eval-on-exit-of-its-own
f <- function() { r <- eval(quote({ on.exit(cat("bye\n")); cat("in\n"); 7 })); cat("body\n"); r }; f()
#-- eval-on-exit-then-error
f <- function() { eval(quote({ on.exit(cat("bye\n")); stop("a") })) }; tryCatch(f(), error = function(e) cat(conditionMessage(e), "\n"))
#-- eval-warning-muffled
f <- function() { warning("w"); 3 }; withCallingHandlers(eval(quote(f())), warning = function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
#-- eval-warning-muffled-call
f <- function() { warning("w"); 3 }; x <- withCallingHandlers(eval(quote(f())), warning = function(w) { print(conditionCall(w)); invokeRestart("muffleWarning") })
#-- eval-restart-past-on-exit
withRestarts(eval(quote({ on.exit(cat("bye\n")); invokeRestart("r", 4); 5 })), r = function(x) x * 2)
#-- eval-callcc-past-on-exit
callCC(function(k) { eval(quote({ on.exit(cat("bye\n")); k(3) })); 4 })
#-- eval-error-in-a-loop
f <- function() for (i in 1:3) { r <- tryCatch(eval(quote(if (i == 2) stop("two") else i)), error = function(e) -1); print(r) }; f()
#-- eval-nested-deep
f <- function(n) if (n == 0) stop("deep") else eval(quote(f(n - 1))); tryCatch(f(20), error = function(e) conditionMessage(e))
#-- eval-environment-after-an-error
e <- new.env(); tryCatch(eval(quote({ y <- 5; stop("s") }), e), error = function(c) cat("err\n")); get("y", envir = e)
#-- eval-try-return
f <- function() { r <- try(eval(quote(return(8))), silent = TRUE); cat("after\n"); r }; f()
#-- eval-data-seen-by-a-handler
x <- 3; eval(quote(tryCatch({ x <- 9; stop("e") }, error = function(e) x)), list(x = 1))
#-- eval-warning-in-the-callers-frame
f <- function() { g <- function() { eval(quote(warning("w")), parent.frame()); 1 }; g() }; r <- withCallingHandlers(f(), warning = function(w) { cat("W\n"); invokeRestart("muffleWarning") }); r
#-- eval-exit-expression-replaces-an-error
f <- function() { on.exit(eval(quote(return(9)))); stop("a") }; r <- tryCatch(f(), error = function(e) "E"); r
#-- eval-on-exit-and-finally
f <- function() { tryCatch({ eval(quote(on.exit(cat("bye\n")))); cat("b\n") }, finally = cat("fin\n")); 2 }; f()
#-- eval-next-past-trycatch
for (i in 1:3) tryCatch(eval(quote(if (i == 2) next else print(i))), error = function(e) cat("E\n"))
#-- eval-break-past-finally
f <- function() { for (i in 1:3) tryCatch({ if (i == 2) break; print(i) }, finally = cat("f", i, "\n")); "end" }; f()
#-- eval-dots-error
f <- function(...) eval(quote(list(...))); str(tryCatch(f(1, stop("dot")), error = function(e) conditionMessage(e)))
#-- eval-handlers-in-lapply
lapply(list(quote(stop("a")), quote(1)), function(e) tryCatch(eval(e), error = function(c) conditionMessage(c)))
#-- eval-do-call
do.call("eval", list(quote(tryCatch(stop("d"), error = function(e) "got"))))
