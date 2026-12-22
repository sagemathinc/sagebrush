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
h <- function() f(); f <- function() Tailcall(g, 1); g <- function(x) stop("oops"); h()
#-- tailcall-argument-error
f <- function() Tailcall(g, zz); g <- function(x) x; f()
#-- tailcall-primitive-error
w <- function() f(); f <- function() Tailcall(sum, "a"); w()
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
