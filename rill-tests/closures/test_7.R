# Rill corpus: the function-call frames as values: sys.nframe(), Tailcall() and Exec().
# Each case runs in a fresh R session; its recorded output is test_7.out.json (run.py --regen).
#-- nframe-calls
sys.nframe()
f <- function() sys.nframe(); f(); g <- function() f(); g(); (function() sys.nframe())()
f <- function(n) if (n == 0) sys.nframe() else f(n - 1); f(4)
f <- function(n) if (n == 0) sys.nframe() else Recall(n - 1); f(3)
#-- nframe-promises
h <- function() sys.nframe(); id <- function(x) x
id(sys.nframe()); id(h()); f <- function() id(sys.nframe()); f(); g <- function() id(h()); g()
f <- function(x = sys.nframe()) x; f(); g <- function(y) f(y); g(sys.nframe())
mk <- function() { delayedAssign("p", sys.nframe()); function() p }; mk()()
#-- nframe-callbacks
h <- function() sys.nframe()
sapply(1:2, function(i) sys.nframe()); unlist(lapply(1, function(i) h())); vapply(1, function(i) sys.nframe(), 1L)
do.call(h, list()); do.call("h", list()); Map(function(x) sys.nframe(), 1)[[1]]; mapply(function(x) sys.nframe(), 1)
Reduce(function(a, b) sys.nframe(), 1:3); Filter(function(x) { print(sys.nframe()); TRUE }, 1)
apply(matrix(1:2, 1), 1, function(r) sys.nframe())
#-- nframe-local-handlers
h <- function() sys.nframe()
local(sys.nframe()); local(h()); f <- function() local(sys.nframe()); f()
tryCatch(sys.nframe(), error = function(e) 1); tryCatch(h(), error = function(e) 1)
tryCatch(stop("x"), error = function(e) sys.nframe()); try(h()); suppressWarnings(h())
#-- nframe-builtin-arguments
h <- function() sys.nframe()
paste("n", h()); cat(h(), "\n"); print(h()); -h(); c(h(), sum(h())); mean(h()); identical(h(), 2L); data.frame(a = h())
f <- function() { on.exit(print(h())); print(h()); 1 }; f()
#-- nframe-argument
sys.nframe(1)
#-- tailcall-values
f <- function(n) if (n == 0) "done" else Tailcall(f, n - 1); f(5); f(10000)
f <- function(n, acc = 1) if (n <= 1) acc else Tailcall("f", n - 1, acc * n); f(5)
even <- function(n) if (n == 0) TRUE else Tailcall(odd, n - 1)
odd <- function(n) { if (n == 0) return(FALSE); Tailcall(even, n - 1) }; even(6001)
f <- function(...) Tailcall(g, ...); g <- function(a, b) a - b; f(b = 1, 5); f <- function(h) Tailcall(h, 4); f(sqrt)
Tailcall(sum, 1, 2); f <- function() Tailcall(g); g <- function() invisible(3); f()
#-- tailcall-frame
h <- function() sys.nframe(); f <- function() Tailcall(h); f(); f <- function() { x <- 1; if (x > 0) { Tailcall(h) } }; f()
f <- function() return(Tailcall(h)); f(); f <- function() { x <- Tailcall(h); x }; f(); f <- function() 1 + Tailcall(h); f()
f <- function() { on.exit(1); Tailcall(h) }; f(); f <- function(zz) Tailcall(g); g <- function() ls(parent.frame()); f(1)
#-- tailcall-lazy-on-exit
f <- function(x) { on.exit(cat("bye f\n")); Tailcall(g, x) }; g <- function(y) { cat("in g\n"); y }; f({ cat("arg\n"); 5 })
f <- function(x) Tailcall(g, x); f({ cat("arg\n"); 5 })
f <- function() { Tailcall(g, 1); cat("reached\n"); 2 }; f()
#-- tailcall-match-call
g <- function(x, y) match.call(); f <- function(a) Tailcall(g, a, 2); f(1); f <- function(a) Tailcall("g", y = a, 2); f(1)
f <- function(a) Tailcall(function(x) match.call(), a); f(1)
#-- tailcall-error-calls
h <- function() f(); f <- function() Tailcall(g, 1); g <- function(x) stop("oops"); tryCatch(h(), error = function(e) cat(conditionMessage(e), "\n"))
#-- tailcall-argument-error
f <- function() Tailcall(g, zz); g <- function(x) x; f()
#-- tailcall-primitive-error
w <- function() f(); f <- function() Tailcall(sum, "a"); tryCatch(w(), error = function(e) cat(conditionMessage(e), "\n"))
#-- tailcall-not-found
f <- function() Tailcall(nosuch, 1); f()
#-- tailcall-not-a-function
f <- function() Tailcall(5, 1); f()
#-- exec-values
f <- function(n) if (n == 0) "done" else Exec(quote(f(n - 1))); f(5); f(10000)
f <- function() { e <- new.env(); assign("a", 7, e); Exec(quote(g(a)), e) }; g <- function(x) c(x, sys.nframe()); f()
f <- function(a) Exec(quote({ b <- 2; a + b })); f(2); f <- function() { Exec(quote(return(3))); 4 }; f()
f <- function() { x <- Exec(quote(g(1))); x }; f(); Exec(quote(sum(1, 2)))
#-- exec-not-a-call
f <- function() Exec(5); f()
#-- exec-error-calls
w <- function() f(); f <- function() Exec(quote(g(1))); g <- function(x) stop("oops"); w()
#-- tailcall-loop-memory
f <- function(n) if (n <= 0) "done" else { x <- numeric(1e5); x[1] <- n; Tailcall(f, n - 1) }; f(300)
f <- function(n, x) if (n <= 0) length(x) else { x[1] <- n; Tailcall(f, n - 1, x) }; f(300, numeric(10))
#-- tailcall-missing
g <- function(x) { x; missing(x) }; f <- function(x) Tailcall(g, x); f(1); f <- function(x = 2) Tailcall(g, x); f(); f(1)
k <- function(y) f(y); h <- function(q = 3) k(q); h(); h(1)
g <- function(x) Tailcall(h, x); h <- function(y) { y; missing(y) }; f(); f(1)
#-- tailcall-argument-return
f <- function() Tailcall(g, return(5)); g <- function(x) { x; 6 }; tryCatch(f(), error = function(e) conditionMessage(e))
#-- tailcall-lazy-too-deep
f <- function(n, acc = 1) if (n <= 1) acc else Tailcall(f, n - 1, acc + n); f(1000)
tryCatch(f(6000), error = function(e) "too deep")
#-- tailcall-argument-frame
f <- function(type = c("aa", "bb")) Tailcall(g, match.arg(type, c("aa", "bb"))); g <- function(t) t; f("b")
f <- function(a, b) Tailcall(g, nargs()); f(1, 2); f <- function(a) Tailcall(g, missing(a)); f(); f(1)
#-- exec-elsewhere-ignores-envir
x <- 1; e <- new.env(); e$x <- 2; e$g <- function() "in e"; g <- function() "global"
f <- function() { x <- 9; return(Exec(quote(x + 0), e)) }; f()
f <- function() { x <- 9; if (TRUE) { Exec(quote(x + 0), e) } }; f()
f <- function() { x <- 9; on.exit(cat("bye\n")); Exec(quote(x + 0), e) }; f()
f <- function() { x <- 9; c(Exec(quote(x + 0), e), switch("a", a = Exec(quote(x + 0), e))) }; f()
f <- function() { x <- 9; for (i in 1) y <- Exec(quote(x + 0), e); y }; f()
f <- function() Exec(quote(g()), e); f()
f <- function() c(Exec(quote(g()), e)); f()
Exec(quote(g()), e)
Exec(quote(sum(x)), 5)
sapply(1:2, function(x) Exec(quote(x + 0), e)); sapply(1:2, function(x) c(Exec(quote(x + 0), e)))
f <- function(a = Exec(quote(x + 0), e)) { x <- 5; a }; f()
f <- function() return(Exec({ cat("expr\n"); quote(sum(x)) }, { cat("envir\n"); e })); f()
f <- function() Exec(quote("sum"(1, 2))); f()
#-- exec-envir-still-evaluated
f <- function() return(Exec(quote(sum(1)), stop("env"))); f()
#-- exec-null-envir
f <- function() Exec(quote(sum(1)), NULL); f()
#-- exec-envir-before-the-check
f <- function() Exec(5, { cat("envir\n"); globalenv() }); f()
#-- tailcall-string-at-the-end
f <- function() if (FALSE) 1 else { Tailcall("sum", 1, 2) }; f()
f <- function() Tailcall(quote(sum), 1, 2); f()
sapply(1:2, function(i) Tailcall("sum", i, 1))
f <- function() { on.exit(cat("bye\n")); on.exit(); Tailcall("sum", 1) }; f()
f <- function() { s <- sum; return(Tailcall(s, 1, 2)) }; f()
f <- function() return(Tailcall(function(a, b) a - b, 1, 2)); f()
#-- tailcall-string-top-level
Tailcall("sum", 1, 2)
#-- tailcall-string-in-return
f <- function() return(Tailcall("sum", stop("arg"))); f()
#-- tailcall-string-with-exits
f <- function() { on.exit(cat("bye\n")); Tailcall("sum", 1) }; f()
#-- tailcall-string-in-an-argument
f <- function() c(Tailcall("sum", 1, 2)); f()
#-- tailcall-string-in-switch
f <- function() switch("a", a = Tailcall("sum", 1, 2)); f()
#-- tailcall-symbol-value-in-return
f <- function() return(Tailcall(quote(sum), 1, 2)); f()
#-- tailcall-string-computed
f <- function() Tailcall(paste0("su", "m"), 1, 2); f()
#-- tailcall-from-recall-keeps-its-frame
g <- function() sys.nframe()
f <- function(n) if (n) Recall(n - 1) else Tailcall(g); f(0); f(1); f(2)
f <- function(n) if (n) Recall(n - 1) else Exec(quote(g())); f(1); f(2)
f <- function(n) if (n > 1) Recall(n - 1) else if (n) Tailcall(f, n - 1) else sys.nframe(); f(1); f(3)
g <- function(k) if (k) Tailcall(g, k - 1) else sys.nframe()
f <- function(n) if (n) Recall(n - 1) else Tailcall(g, 3); f(1); f(3)
g <- function() parent.frame()
f <- function(n) { m <- n; if (n) Recall(n - 1) else Tailcall(g) }; f(1)$m
f <- function(n) if (n) c(Recall(n - 1), n) else Tailcall(c, 0); f(3)
f <- function(n) if (n) tryCatch(Recall(n - 1), error = function(e) "caught") else Tailcall("stop", "z"); f(2)
#-- tailcall-target-takes-an-argument-named-FUN
g <- function(FUN, ...) list(FUN, ...)
f <- function(...) Tailcall(g, ...); f(FUN = 4); f(FUN = 4, 5)
f <- function(...) Tailcall(FUN = sum, ...); f(FUN = 2, 3); f(F = 2, 3)
f <- function() Tailcall(sum, FUN = 2, 3); f()
g <- function(...) names(list(...)); f <- function(...) Tailcall(g, ...); f(FUN = 1, 2, FU = 3)
Tailcall(FUN = sum, FUN = 2)
#-- named-empty-forwarded-then-replaced
f <- function(...) round(...); f(1.23, digits = , 1); f(1.23, digits = ); f(1.23, dig = , 1)
f <- function(...) signif(...); f(123.456, digits = , 2)
f <- function(...) log(...); f(8, base = , 2); f(8, base = )
f <- function(...) rep(...); f(1:3, times = , 2); f(1:3, each = , 2); f(1:3, times = ); f(1:2, times = , each = 2)
f(1:2, times = , 2, each = 2); f(1:4, times = , each = , 2)
f <- function(...) paste(...); f("a", sep = , "b"); f(c("a", "b"), collapse = , sep = )
f <- function(...) matrix(...); f(1:4, nrow = , ncol = 2)
f <- function(...) mean(...); f(c(1, 2, 30), trim = , 0.4)
#-- named-empty-forwarded-to-sum
f <- function(...) sum(...); f(1, na.rm = , 2)
#-- parent-frame-through-recall
f <- function(n) if (n) Recall(n - 1) else ls(parent.frame()); f(0); f(3)
h <- function(zz) f(2); h(1)
f <- function(n) if (n) Recall(n - 1) else assign("w", 5, envir = parent.frame()); h <- function(zz) { f(1); w }; h(1)
f <- function(n, e = parent.frame()) if (n) Recall(0) else ls(e); f(1)
#-- named-empty-forwarded-to-a-function-applied
f <- function(...) sapply(1:2, function(x, y = 5) x + y, ...); f(y = , 1); f(y = ); f(1)
f <- function(...) sapply(1:2, function(x, y) missing(y), ...); f(y = ); f()
#-- named-empty-first-in-rep
f <- function(...) rep(...); f(times = , 1:2, 3)
#-- missing-symbol-default
g <- function(a) missing(a)
f <- function(x, y = x) g(y)
f()
f(3)
f(y = 3)
h <- function(x, y = z, z = x) g(y)
h()
k <- function(x = 1, y = x) g(y)
k()
or0 <- function(a) if (missing(a)) 0 else a
p <- function(n, m = n) or0(m)
c(p(), p(4), p(4, 5))
#-- missing-symbol-default-dots-cycle
g <- function(a) missing(a)
d <- function(...) g(...)
f <- function(x, y = x) d(y)
f()
f(2)
cyc <- function(x = y, y = x) g(x)
cyc()
s <- function(x, y = x) { x <- 1; g(y) }
s()
paren <- function(x, y = (x)) g(y)
paren()
