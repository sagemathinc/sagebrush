# Rill corpus: conditions raised by clean-up expressions, return() in an argument, long messages and names, calls with
# too few arguments.  Each case runs in a fresh R session; its recorded output is test_4.out.json (run.py --regen).
#-- cleanup-stop-replaces-a-stop
f <- function() { on.exit(g()); stop("a") }; g <- function() { on.exit(return(1)); stop("b") }; tryCatch(f(), error = function(e) conditionMessage(e))
#-- cleanup-warning-replaces-a-warning
f <- function() { on.exit(g()); warning("a") }; g <- function() { on.exit(return(1)); warning("b") }; tryCatch(f(), warning = function(w) conditionMessage(w))
#-- cleanup-warning-of-another-handler
f <- function() { on.exit(g()); stop("a") }; g <- function() { on.exit(return(1)); warning("b") }; tryCatch(f(), error = function(e) conditionMessage(e), warning = function(w) paste("W", conditionMessage(w)))
#-- cleanup-stop-left-by-finally-break
f <- function() for (i in 1) tryCatch(stop("b"), finally = break); g <- function() { on.exit(f()); stop("a") }; tryCatch(g(), error = function(e) conditionMessage(e))
#-- cleanup-stop-replaces-a-stop-in-try
f <- function() { on.exit(g()); stop("a") }; g <- function() { on.exit(return(1)); stop("b") }; r <- try(f(), silent = TRUE); cat(r); conditionMessage(attr(r, "condition"))
#-- cleanup-stop-caught-inside
f <- function() { on.exit(g()); stop("a") }; g <- function() { on.exit(return(1)); tryCatch(stop("b"), error = function(e) 2) }; tryCatch(f(), error = function(e) conditionMessage(e))
#-- cleanup-stop-replaces-a-condition
f <- function() { on.exit(g()); signalCondition(simpleCondition("a")) }; g <- function() { on.exit(return(1)); stop("b") }; tryCatch(f(), condition = function(e) class(e))
#-- cleanup-stop-then-an-outer-handler
f <- function() { on.exit(g()); stop("a") }; g <- function() { on.exit(return(1)); stop("b") }; tryCatch(tryCatch(f(), error = function(e) stop(conditionMessage(e))), error = function(e) paste("outer", conditionMessage(e)))
#-- cleanup-restart-keeps-the-first
f <- function() { on.exit(g()); invokeRestart("r", 1) }; g <- function() { on.exit(return(1)); invokeRestart("r", 2) }; withRestarts(f(), r = function(x) x)
#-- return-in-an-argument-ends-the-loop
for (i in 1:2) { cat(i, ""); identical(return(5), 5) }; for (i in 1:2) { cat(i, ""); rep_len(return(5), 2) }; for (i in 1:2) { cat(i, ""); choose(return(5), 2) }; for (i in 1:2) { cat(i, ""); inherits(return(5), "a") }; for (i in 1:2) { cat(i, ""); is.vector(return(5)) }; for (i in 1:2) { cat(i, ""); match(return(5), 2) }; for (i in 1:2) { cat(i, ""); nchar(return(5)) }; for (i in 1:2) { cat(i, ""); typeof(return(5)) }; cat("after\n")
#-- return-in-an-argument-of-identical
for (i in 1:2) { cat(i, ""); identical(return(5)) }; cat("after\n")
#-- return-in-an-argument-of-rep
for (i in 1:2) { cat(i, ""); rep(return(5)) }; cat("after\n")
#-- return-in-an-argument-of-round
for (i in 1:2) { cat(i, ""); round(return(5)) }; cat("after\n")
#-- return-in-an-argument-of-signif
for (i in 1:2) { cat(i, ""); signif(return(5)) }; cat("after\n")
#-- return-in-an-argument-of-call
for (i in 1:2) { cat(i, ""); call(return(5)) }; cat("after\n")
#-- return-in-an-argument-of-stop
for (i in 1:2) { cat(i, ""); stop(return(5)) }; cat("after\n")
#-- warning-condition-cut
n <- function(s) tryCatch(warning(s), warning = function(w) nchar(conditionMessage(w))); n(strrep("x", 8190)); n(strrep("x", 9000)); n(strrep("\u00e9", 5000)); nchar(suppressWarnings(warning(strrep("x", 9000))))
#-- header-counts-columns-17
f <- function(x) stop(strrep("\u732b", 20)); f("aaaaaaaaaaaaaaaaa")
#-- header-counts-columns-16
f <- function(x) stop(strrep("\u732b", 20)); f("aaaaaaaaaaaaaaaa")
#-- header-counts-columns-in-try
f <- function(x) stop(strrep("\u732b", 20)); cat(try(f("aaaaaaaaaaaaaaaaa"), silent = TRUE))
#-- names-limited
s <- strrep("a", 10001); nchar(as.character(as.name(strrep("a", 10000)))); tryCatch(as.name(s), error = function(e) conditionMessage(e)); tryCatch(assign(s, 1), error = function(e) conditionMessage(e)); tryCatch(get(s), error = function(e) conditionMessage(e)); tryCatch(exists(s), error = function(e) conditionMessage(e)); tryCatch(call(s, 1), error = function(e) conditionMessage(e)); tryCatch(as.name(strrep("\u00e9", 5001)), error = function(e) conditionMessage(e))
#-- operators-called-with-too-few
tryCatch(`(`(), error = function(e) conditionMessage(e)); tryCatch(`(`(1, 2), error = function(e) conditionMessage(e)); tryCatch(`&&`(TRUE), error = function(e) conditionMessage(e)); tryCatch(`||`(), error = function(e) conditionMessage(e)); tryCatch(`&&`(TRUE, 1, 2), error = function(e) conditionMessage(e)); tryCatch(`<-`(x), error = function(e) conditionMessage(e)); tryCatch(`=`(x), error = function(e) conditionMessage(e)); tryCatch(`<<-`(x), error = function(e) conditionMessage(e)); tryCatch(`<-`(), error = function(e) conditionMessage(e)); tryCatch(`!`(), error = function(e) conditionMessage(e)); tryCatch(`!`(1, 2), error = function(e) conditionMessage(e))
#-- formals-with-a-name-twice
p <- formals(function(x, y = 2) x); names(p) <- c("x", "x"); f <- eval(as.call(list(as.name("function"), p, quote(c(x, missing(x)))))); f(1, 2); tryCatch(f(), error = function(e) conditionMessage(e))
#-- formals-without-names
p <- formals(function(x, y = 2) x); names(p) <- NULL; f <- as.call(list(as.name("function"), p, 1)); tryCatch(eval(f), error = function(e) conditionMessage(e))
#-- handlers-nested
f <- function(n) if (n == 0) 0L else withCallingHandlers(as.integer("a"), warning = function(w) f(n - 1)); for (n in c(20, 50, 70, 90)) cat(suppressWarnings(f(n)), "\n")
