# The times are the machine's: these cases fix a time's shape, names, class, arithmetic and layout, never a value
# (where a value is shown, the program has put it there itself).
#-- time-1
tryCatch({x <- system.time(1); print(class(x)); print(typeof(x)); print(length(x)); print(names(x)); print(is.numeric(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-2
tryCatch({x <- proc.time(); print(class(x)); print(typeof(x)); print(length(x)); print(names(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-3
tryCatch({x <- system.time(1); x <- x * 0 + c(1, 2, 3, 0, 0); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-4
tryCatch({x <- system.time(1); x <- x * 0 + c(1.5, 0.25, 3, 1, 2); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-5
tryCatch({x <- system.time(1); x <- x * 0 + c(1.23456, 0.00049, 100, 0, 0); print(x); print(summary(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-6
tryCatch({x <- system.time(1); x <- x * 0 + c(1, 2, 3, NA, NA); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-7
tryCatch({x <- system.time(1); print(x[["elapsed"]] >= 0); print(names(x[3])); print(class(x[3])); print(class(x["elapsed"]))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-8
tryCatch({x <- system.time(1); print(x["elapsed"] >= 0)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-9
tryCatch({x <- system.time(1); print(x[3] < 5)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-10
tryCatch({x <- system.time(1); print(class(x[1:3])); print(class(unclass(x)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-11
tryCatch({x <- system.time(1); y <- x - x; print(y); print(class(y))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-12
tryCatch({x <- proc.time(); y <- proc.time() - x; print(class(y)); print(y[["elapsed"]] < 5); print(names(y))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-13
tryCatch({x <- system.time({y <- 5}); print(y)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-14
tryCatch({f <- function() {system.time(z <- 3); z}; print(f())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-15
tryCatch({print(class(system.time(for (i in 1:10) i)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-16
cat(gsub("[0-9.]+", "N", capture.output(tryCatch(system.time(), error = function(e) cat("caught\n")), type = "message")), sep = "\n")
#-- time-17
cat(gsub("[0-9.]+", "N", capture.output(tryCatch(system.time(stop("no")), error = function(e) cat("caught\n")), type = "message")), sep = "\n")
#-- time-18
tryCatch({x <- system.time(cat("in\n")); print(is.numeric(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-19
tryCatch({x <- system.time(1, FALSE); print(length(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-20
tryCatch({x <- system.time(1, gcFirst = FALSE); print(length(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-21
tryCatch({x <- system.time(expr = 1, gcFirst = TRUE); print(length(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-22
tryCatch({x <- system.time(1, NA)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-23
tryCatch({x <- system.time(gcFirst = stop("g"), 1)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-24
tryCatch({x <- system.time(stop("e"), stop("g"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-25
tryCatch({x <- system.time(1, "a")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-26
tryCatch({x <- system.time(1, 2, 3)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-27
tryCatch({proc.time(1)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-28
tryCatch({x <- system.time(1); x <- x * 0 + 1:5; s <- summary(x); print(class(s)); print(names(s)); print(unclass(s))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-29
tryCatch({x <- system.time(1); x <- x * 0 + c(1, 2, 3, 0, 0); print(format(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-30
tryCatch({x <- system.time(1); x <- x * 0 + c(1, 2, 3, 0, 0); print(x[3]); print(x["elapsed"]); print(x[["elapsed"]]); print(as.numeric(x)); print(x[1:3])}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-31
tryCatch({x <- system.time(1); x <- x * 0 + c(1, 2, 3, 0, 0); print(round(x[["elapsed"]], 1)); print(sum(x)); print(x * 2); print(round(x, 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-32
tryCatch({x <- system.time(1); x <- x * 0 + c(1, 2, 3, 0, 0); print(list(a = x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-33
tryCatch({x <- system.time(1); x <- x * 0 + c(1, 2, 3, 0, 0); print(x$elapsed)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-34
tryCatch({x <- system.time(1); x <- x * 0 + c(1, 2, 3, 0, 0); print(attributes(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-35
tryCatch({x <- system.time(1); x <- x * 0 + c(1, 2, 3, 0, 0); print(x, digits = 3)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-36
tryCatch({x <- system.time(1); x <- x * 0 + c(12.3456, 2, 1234.5678, 0, 0); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-37
tryCatch({x <- system.time(1); x <- x * 0 + c(0.1, 0, 0.1, 0, 0); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-38
f <- function() {system.time(return(4)); 5}
x <- capture.output(y <- f(), type = "message")
print(y)
cat(gsub("[0-9.]+", "N", x), sep = "\n")
#-- time-39
x <- capture.output(for (i in 1:3) system.time(break), type = "message")
print(i)
cat(gsub("[0-9.]+", "N", x), sep = "\n")
#-- sleep-1
tryCatch({print(Sys.sleep(0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-2
tryCatch({Sys.sleep(0); cat("x\n")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-3
tryCatch({Sys.sleep(-1)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-4
tryCatch({Sys.sleep(NA)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-5
tryCatch({Sys.sleep("a")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-6
tryCatch({Sys.sleep("0")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-7
tryCatch({Sys.sleep()}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-8
tryCatch({Sys.sleep(NULL)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-9
tryCatch({Sys.sleep(c(0, 5))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-10
tryCatch({Sys.sleep(numeric(0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-11
tryCatch({Sys.sleep(NaN)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-12
tryCatch({Sys.sleep(TRUE)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-13
tryCatch({Sys.sleep(list(0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-14
tryCatch({Sys.sleep(time = 0)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-15
tryCatch({Sys.sleep(0, 1)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-16
tryCatch({print(is.null(Sys.sleep(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- sleep-17
tryCatch({Sys.sleep(factor("a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-40
tryCatch({x <- system.time(1); print(x + 1 > 0)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-41
tryCatch({x <- system.time(1); x <- x * 0 + 1:5; print(max(x)); print(range(x)); print(x == 3); print(is.na(x)); print(mean(x)); print(x["elapsed"] * 1000)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-42
tryCatch({x <- system.time(1); x <- x * 0 + 1:5; print(paste("took", x[["elapsed"]], "s")); print(sprintf("%.1f", x)); print(unclass(x)); print(is.numeric(x)); print(inherits(x, "proc_time"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-43
tryCatch({x <- system.time(1); x <- x * 0 + 1:5; print(data.frame(t = x[["elapsed"]])); print(x[[3]]); print(x["user.self"] + x["sys.self"])}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-44
tryCatch({x <- system.time(1); x <- x * 0 + 1:5; l <- list(a = x, b = 1); print(l$a[["elapsed"]]); print(l$a)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-45
tryCatch({x <- system.time(1); x <- x * 0 + 1:5; y <- c(first = x[["elapsed"]], second = 2); print(y)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-46
tryCatch({x <- system.time(1); x <- x * 0 + 1:5; print(x - c(1, 1, 1, 0, 0)); print(round(x + 0.123456, 2)); print(round(x + 0.55)); print(signif(x + 0.123, 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-47
tryCatch({x <- system.time(1); x <- x * 0 + 1:5; x$a}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-48
tryCatch({print.proc_time <- function(x, ...) cat("mine\n"); x <- system.time(1); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-49
tryCatch({t0 <- proc.time()[["elapsed"]]; print(proc.time()[["elapsed"]] - t0 >= 0)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-50
tryCatch({t0 <- proc.time(); s <- 0; for (i in 1:100) s <- s + i; e <- (proc.time() - t0)["elapsed"]; print(names(e)); print(e < 10)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- time-51
tryCatch({print(attributes(system.time(1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- direct-1
Sys.sleep(-1)
#-- direct-2
t0 <- proc.time()
x <- sum(as.numeric(1:1000))
taken <- proc.time() - t0
cat(x, taken[["elapsed"]] >= 0, class(taken), "\n")
#-- direct-3
x <- system.time(for (i in 1:100) i^2)
cat(names(x), sep = "\n")
print(all(x >= 0))
#-- direct-4
f <- function() {on.exit(cat("left\n")); system.time(stop("inside"))}
cat(gsub("[0-9.]+", "N", capture.output(tryCatch(f(), error = function(e) cat("caught\n")), type = "message")), sep = "\n")
#-- direct-5
x <- capture.output(y <- system.time(1 + 1), type = "message")
print(length(x))
#-- direct-6
x <- system.time(Sys.sleep(0.05))
print(x[["elapsed"]] >= 0.04)
#-- empty-1
print(proc.time() + NULL)
#-- empty-2
print(class(NULL - proc.time()))
print(class(proc.time() * integer(0)))
print(class(proc.time() + c(a = 1)))
#-- kept-1
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); print(x/x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-2
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); print(x/0)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-3
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); print(x*Inf)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-4
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); print(x*c(1,1,1,NaN,1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-5
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); print(x*c(NaN,NA,1,4,NaN))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-6
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); print(summary(x/x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-7
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; print(x, digits=3)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-8
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; print(x, digits=-5)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-9
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; print(x, digits="a")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-10
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; print(list(x), digits=3)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-11
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; print(list(1/3, x), digits=3)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-12
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; print(x, 3)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-13
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; print(x, quote=TRUE)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-14
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; print(x, max=2)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-15
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; options(digits=3); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-16
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); print.proc_time <- function(x, ...) {cat("own\n"); print(unclass(x)); invisible(x)}; print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-17
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); as.character.proc_time <- function(x, ...) {"mine"}; print(as.character(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-18
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); as.double.proc_time <- function(x, ...) {77}; print(as.double(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-19
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); as.numeric.proc_time <- function(x, ...) {77}; print(as.numeric(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-20
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); as.numeric.proc_time <- function(x, ...) {77}; print(as.double(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-21
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); as.vector.proc_time <- function(x, mode) {77}; print(as.vector(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-22
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); mean.proc_time <- function(x, ...) {77}; print(mean(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-23
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); Summary.proc_time <- function(..., na.rm) {77}; print(max(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-24
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); Ops.proc_time <- function(e1, e2) {77}; print(x + 1)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-25
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); round.proc_time <- function(x, digits, ...) {77}; print(round(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-26
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); length.proc_time <- function(x) {2}; print(paste(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-27
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); "[.proc_time" <- function(x, i) {"sub"}; print(x[1])}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-28
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); print(round(x / 7, NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-29
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); print(signif(x / 7, NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-30
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); round.proc_time <- function(x, digits, ...) NextMethod(); print(round(x/7, 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-31
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); mean.proc_time <- function(x, ...) NextMethod(); print(mean(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-32
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); Ops.proc_time <- function(e1, e2) NextMethod(); print(x+1)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-33
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0); format.proc_time <- function(x, ...) NextMethod(); print(format(x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-34
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; print(x, FALSE)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- kept-35
tryCatch({x <- system.time(1)*0+c(1,2,3,0,0)+1/3; L <- list(a=x, b=list(x)); print(L, digits=2)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- missing-expr-call
z <- capture.output(r <- try(system.time(), silent = TRUE), type = "message"); cat(r)
#-- mended-print-other-arguments
x <- proc.time() * 0; print(x, digits = stop("D")); print(x, width = 1); print(digits = stop("D"), x = x); summary(x, digits = stop("D")); invisible(lapply(list(x), print, digits = 0)); lapply(list(x), summary, digits = 2)
#-- mended-attribute-order
a <- function(x) names(attributes(x)); a(proc.time()); p <- proc.time(); a(p); a(-p); a(round(p, 1)); a(sqrt(p)); a(p * 2); a(2 * p); a(p - p); a(proc.time() * 2); a(round(proc.time() * 2)); a(proc.time() * c(1, 2, 3, 4, 5))
#-- mended-attribute-order-system-time
a <- function(x) names(attributes(x)); s <- system.time(1); a(s); a(-s); a(s * 2); a(round(s)); a(system.time(1) + proc.time())
#-- mended-print-argument-order
print(digits = {cat("d\n"); 3}, x = {cat("x\n"); pi}); summary(digits = {cat("d\n"); 3}, object = {cat("x\n"); pi})
