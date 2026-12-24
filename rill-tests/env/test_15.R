# functions, local(), eval() and get() inside with(), subset(), within() and transform(), and the function's own `...` (R 4.5.3)
#-- data-env-within-closure
print(within(data.frame(a=1:3), { h <- function(x) x + a; b <- h(1); rm(h) }))
#-- data-env-within-sapply
f <- function(d, k) within(d, { b <- sapply(a, function(e) e * k); c <- b + 1 })
print(f(data.frame(a=1:3), 10))
#-- data-env-transform-sapply
f <- function(d, k) transform(d, b = sapply(a, function(e) e * k), c = a + k)
print(f(data.frame(a=1:3), 10))
#-- data-env-subset-sapply
f <- function(d, k) subset(d, sapply(a, function(e) e > k))
print(f(data.frame(a=1:3), 1))
#-- data-env-select-sapply
print(subset(data.frame(a=1:3, b=4:6), select = sapply(c("a", "b"), function(n) n == "b")))
#-- data-env-subset-eval-get
print(subset(data.frame(a=1:3, b=4:6), eval(quote(a > 1)), select = get("b")))
#-- data-env-subset-eval-quoted
f <- function(d) { p <- quote(a > 1); subset(d, eval(p)) }
print(f(data.frame(a=1:3)))
#-- data-env-subset-get
f <- function(d) { k <- 2; subset(d, a > get("k")) }; k <- 1
print(f(data.frame(a=1:3)))
#-- data-env-within-environment
f <- function(d) within(d, { e <- environment(); rm(e) })
print(f(data.frame(a=1:3)))
#-- data-env-within-super
print(within(data.frame(a=1:3), { g <- function() a <<- a * 2; g(); rm(g) }))
#-- data-env-within-local-of-closure
a <- 0
print(within(data.frame(a=1:3), { g <- function() { a <- 9; a }; b <- g(); rm(g) }))
print(a)
#-- data-env-within-later-value
print(within(data.frame(a=1:3), { x <- 1:3; g <- function() x; y <- g(); rm(g) }))
#-- data-env-within-assign
print(within(data.frame(a=1:3), { assign("z", a * 2) }))
#-- data-env-within-assign-loop
print(within(data.frame(a=1:3), { for (n in c("p", "q")) assign(n, a) }))
#-- data-env-within-mapply
print(within(data.frame(a=1:3, b=3:1), { m <- mapply(function(x, y) max(x, y), a, b) }))
#-- data-env-tapply
d <- data.frame(g=c("x","y","x"), v=1:3)
print(with(d, tapply(v, g, function(z) sum(z^2))))
#-- data-env-split-sapply
d <- data.frame(g=c("x","y","x"), v=1:3)
print(with(d, sapply(split(v, g), function(z) length(z))))
#-- data-env-map
d <- data.frame(g=c("x","y","x"), v=1:3)
print(with(d, Map(function(a, b) paste(a, b), g, v)))
#-- data-env-closure-kept
g <- with(data.frame(a=1:3), function(x) x + sum(a))
print(g(1))
#-- data-env-counter
h <- with(list(n=0), { function() { n <<- n + 1; n } }); h()
print(h())
print(exists("n"))
#-- data-env-warning-in-closure
with(data.frame(a=1:3), { g <- function(x) warning("careful"); g(1) })
print(1)
#-- data-env-stop-in-closure
r <- tryCatch(with(data.frame(a=1:3), sapply(a, function(e) if (e > 1) stop("big") else e)), error = function(e) conditionMessage(e))
print(r)
#-- data-env-nested
x <- 5
print(with(list(y=2), with(list(z=3), sapply(1:2, function(i) i * x * y * z))))
#-- data-env-nested-assign
x <- 5
print(with(list(y=2), { x <- 7; with(list(z=3), sapply(1:2, function(i) i * x * y * z)) }))
print(x)
#-- data-env-super-global
x <- 5; with(list(y=2), { f <- function() x <<- 9; f() })
print(x)
#-- data-env-super-function
f <- function() { x <- 5; with(list(y=2), { g <- function() x <<- 9; g() }); x }; x <- 1
print(f())
print(x)
#-- data-env-null
print(with(NULL, sapply(1:2, function(i) i))); with(NULL, zf <- function() 3)
print(zf())
#-- data-env-null-in-function
f <- function(v) { with(NULL, w <- sapply(v, function(i) i + 1)); w }
print(f(1:2))
#-- data-env-local
d <- data.frame(a=1:3)
print(with(d, local({ a <- a * 2; sum(a) })))
print(with(d, ls()))
#-- data-env-ls-mget
d <- data.frame(a=1:3, b=4:6)
print(with(d, mget(c("a","b"))))
#-- data-env-sapply-get
d <- data.frame(a=1:3, b=4:6)
print(with(d, sapply(c("a","b"), function(n) sum(get(n)))))
#-- data-env-exists
d <- data.frame(a=1:3, b=4:6)
print(with(d, exists("a")))
print(with(d, exists("a", inherits=FALSE)))
print(with(d, environmentName(environment())))
#-- data-env-reduce
d <- data.frame(a=c(1,4,9))
print(with(d, Reduce(function(x, y) x - y, a, accumulate = TRUE)))
#-- data-env-filter
d <- data.frame(a=1:3)
print(with(d, Filter(function(i) i > 1, a)))
#-- data-env-call-at-once
d <- data.frame(a=1:3)
print(with(d, (function(q) q + a)(1)))
#-- data-env-lambda
d <- data.frame(a=1:3)
print(with(d, (\(q) q + a)(1)))
#-- data-env-on-exit-around
d <- data.frame(a=1:3); f <- function(d) { on.exit(cat("bye\n")); with(d, sapply(a, function(i) i)) }
print(f(d))
#-- data-env-loop
d <- data.frame(a=1:3); f <- function(d) with(d, { for (i in 1:3) { g <- function() i; if (g() == 2) break }; i })
print(f(d))
#-- data-env-return
d <- data.frame(a=1:3); f <- function(d) { r <- with(d, { g <- function() 1; return(a) }); sum(r) }
print(f(d))
#-- data-env-function-named-sum
sum2 <- function(x) sum(x); d <- data.frame(a=1:3)
print(with(d, { sum <- function(x) 0; sum2(a) + sum(a) }))
#-- data-env-column-named-t
c <- 5; d <- data.frame(t=1:3)
print(with(d, sapply(t, function(t) t + c)))
#-- data-env-columns-named-t-f
d <- data.frame(T=c(0,0), F=c(1,1))
print(with(d, sapply(1:2, function(i) c(T[i], F[i]))))
#-- data-env-vapply-list
d <- data.frame(a=1:3, a2=4:6)
print(with(d, sapply(list(a, a2), mean))); m <- with(d, vapply(list(a, a2), function(z) mean(z), numeric(1)))
print(m)
#-- data-env-dots-inside
d <- data.frame(a=1:3); f <- function(d, ...) with(d, sapply(a, function(i) i + sum(...)))
print(f(d, 1, 2))
#-- data-env-function-passed
d <- data.frame(a=1:3); f <- function(d, fun) with(d, sapply(a, fun))
print(f(d, function(i) i * 3))
#-- data-env-names-shared
d <- data.frame(a=1:3); f <- function(d, p) with(d, sapply(a, function(i) i * p)); p <- 100
print(f(d, 3))
print(f(cbind(d, p = 1000), 3))
#-- data-env-closures-made
d <- data.frame(a=1:3); fs <- with(d, lapply(a, function(i) function(x) x + i))
print(fs[[2]](10))
#-- data-env-visible
print(with(data.frame(a=1:3), { cat("hi\n"); invisible(sapply(a, function(i) i)) })); with(data.frame(a=1:3), { g <- function() 1; invisible(3) }); with(data.frame(a=1:3), { g <- function() 1; 3 })
#-- data-env-repeated-names
print(with(list(a = 1, 5, b = 2), sapply(c(a, b), function(i) i)))
#-- data-env-replacement
f <- function(d) with(d, { x <- a; h <- function() { x[1] <<- 100L; x }; h(); x })
print(f(data.frame(a=1:3)))
#-- data-dots-within
f <- function(d, ...) within(d, ...)
print(f(data.frame(a=1:2), b <- a + 1))
#-- data-dots-within-global
f <- function(d, ...) within(d, ...); a <- 10
print(f(data.frame(a=1:2), b <- a + 1))
print(exists("b"))
#-- data-dots-subset-select
f <- function(d, ...) subset(d, ...)
print(f(data.frame(a=1:3, b=4:6), a > 1, select = b))
#-- data-dots-select-only
f <- function(d, ...) subset(d, ...)
print(f(data.frame(a=1:3, b=4:6), select = -b))
#-- data-dots-subset-drop
f <- function(d, ...) subset(d, ...)
print(f(data.frame(a=1:3, b=4:6), a > 1, b, TRUE))
#-- data-dots-vector
f <- function(d, ...) subset(d, ...); a <- c(1, 5, 9)
print(f(a, a > 2))
#-- data-dots-vector-local
f <- function(d, ...) { a <- c(9, 9, 9); subset(d, ...) }; a <- c(1, 5, 9)
print(f(a, a > 2))
#-- data-dots-local-first
f <- function(d, ...) { k <- 1; subset(d, ...) }; k <- 2
print(f(data.frame(a=1:3), a > k))
#-- data-dots-caller-local
f <- function(d, ...) { subset(d, ...) }; g <- function(d) { k <- 1; f(d, a > k) }; k <- 2
print(g(data.frame(a=1:3)))
#-- data-dots-caller-local-unseen
f <- function(d, ...) { subset(d, ...) }; g <- function(d) { kk <- 1; f(d, a > kk) }; r <- tryCatch(g(data.frame(a=1:3)), error = function(e) cat("error\n"))
print(r)
#-- data-dots-twice
f <- function(d, ...) g(d, ...); g <- function(d, ...) { k <- 1; subset(d, ...) }; k <- 2
print(f(data.frame(a=1:3), a > k))
#-- data-dots-all
f <- function(...) subset(...)
print(f(data.frame(a=1:3), a > 1))
#-- data-dots-transform
f <- function(d, ...) transform(d, ...)
print(f(data.frame(a=1:3), b = a * 2, c = 5))
#-- data-dots-transform-global
f <- function(d, ...) transform(d, ...); a <- 7
print(f(data.frame(a=1:3), a = a * 2))
#-- data-dots-transform-more
f <- function(d, ...) transform(d, ..., z = 1)
print(f(data.frame(a=1:3), b = a * 2))
#-- data-dots-transform-none
f <- function(d, ...) transform(d, z = 1, ...)
print(f(data.frame(a=1:3)))
#-- data-dots-with
f <- function(d, ...) with(d, ...)
print(f(data.frame(a=1:3), sum(a)))
#-- data-dots-with-global
f <- function(d, ...) with(d, ...); a <- 100
print(f(data.frame(a=1:3), sum(a)))
#-- data-dots-with-local
f <- function(d, ...) { k <- 5; with(d, ...) }; k <- 1
print(f(data.frame(a=1:3), a * k))
#-- data-dots-forced-before
f <- function(d, ...) { x <- c(...); subset(d, ...) }; a <- 2
print(f(data.frame(a=1:3), a > 1))
#-- data-dots-lapply
f <- function(l, ...) lapply(l, subset, ...)
print(f(list(data.frame(a=1:3)), a > 1))
#-- data-dots-lapply-closure
f <- function(l, ...) lapply(l, function(d) subset(d, ...))
print(f(list(data.frame(a=1:3), data.frame(a=5:6)), a > 1))
#-- data-dots-lapply-handed
f <- function(l, ...) lapply(l, function(d, ...) subset(d, ...), ...)
print(f(list(data.frame(a=1:3), data.frame(a=5:6)), a > 1))
#-- data-dots-first
a <- c(TRUE,FALSE,TRUE); f <- function(d, ...) subset(d, ..1)
print(f(data.frame(a=1:3), a))
#-- data-dots-none
f <- function(d, ...) subset(d, ...)
print(f(data.frame(a=1:3), TRUE))
print(f(data.frame(a=1:3)))
#-- data-dots-among-data
f <- function(d, ...) subset(d, ...)
print(with(list(k = 2), f(data.frame(a=1:3), a > 1)))
#-- data-dots-among-data-local
f <- function(d, ...) subset(d, ...); k <- 1
print(with(list(k = 2), f(data.frame(a=1:3), a > k)))
#-- data-dots-once
f <- function(d, ...) transform(d, ...)
print(f(data.frame(a=1:3), b = {cat("x"); a}))
#-- data-dots-symbol
f <- function(d, ...) subset(d, ...); g <- function(d, cond) f(d, cond); cond <- c(FALSE,FALSE,TRUE)
print(g(data.frame(a=1:3), a > 1))
#-- data-dots-mtcars
f <- function(d, ...) { d <- subset(d, ...); nrow(d) }
print(f(mtcars, cyl == 4 & mpg > 25))
print(f(mtcars, cyl == 6))
#-- data-dots-method
f <- function(d, ...) UseMethod("f"); f.default <- function(d, ...) subset(d, ...)
print(f(data.frame(a=1:3), a > 1))
#-- data-dots-next-method
f <- function(d, ...) UseMethod("f"); f.default <- function(d, ...) subset(d, ...); f.zz <- function(d, ...) { class(d) <- "data.frame"; NextMethod() }
print(f(data.frame(a=1:3), a > 1))
#-- data-dots-list
f <- function(l, ...) within(l, ...); str(f(list(x=1), y <- x + 1))
#-- data-dots-list-changes
x <- 50; f <- function(l, ...) within(l, ...); str(f(list(x=1), { y <- x + 1; x <- 3 }))
print(x)
#-- data-dots-within-local
f <- function(d, ...) { b <- 1; r <- within(d, ...)
print(b); r }
print(f(data.frame(a=1:2), b <- a + 1))
#-- missing-unfound-function
f <- function() missing(zz); r <- tryCatch(f(), error = function(e) conditionMessage(e))
print(r)
#-- missing-unfound-string
f <- function() missing("zz"); r <- tryCatch(f(), error = function(e) conditionMessage(e))
print(r)
#-- missing-unfound-shown
f <- function() missing(zz); f()
#-- missing-unfound-outer
f <- function(x) sapply(1, function(i) missing(x)); print(tryCatch(f(1), error = conditionMessage))
#-- missing-unfound-dots
f <- function(...) missing(...)
print(f()); g <- function() missing(...); r <- tryCatch(g(), error = function(e) conditionMessage(e))
print(r)
#-- missing-unfound-dot-index
g <- function() missing(..1); r <- tryCatch(g(), error = function(e) conditionMessage(e))
print(r)
#-- local-late-return
F <- function(x) function() x
f <- function() { y <- 2; g <- F(return(y)); local(g()); 9 }
print(f())
#-- local-late-return-block
F <- function(x) function() x
f <- function() { y <- 2; g <- F(return(y)); r <- local({ g(); 5 }); r + 100 }
print(f())
#-- local-late-return-eval
F <- function(x) function() x
f <- function() { y <- 2; g <- F(return(y)); r <- eval(quote(g()), new.env()); r + 100 }
print(f())
#-- local-late-return-twice
F <- function(x) function() x
f <- function() { y <- 2; g <- F(return(y)); r <- local(local(g())); r + 100 }
print(f())
#-- local-late-return-inside
F <- function(x) function() x
f <- function() { y <- 2; r <- local({ g <- F(return(y)); local(g()); 5 }); r + 100 }
print(f())
#-- local-late-return-through-function
F <- function(x) function() x
f <- function() { y <- 2; g <- F(return(y)); k <- function() local(g()); r <- k(); r + 100 }
print(f())
#-- local-late-return-envir
F <- function(x) function() x
f <- function() { y <- 2; g <- F(return(y)); r <- local(g(), envir = new.env()); r + 100 }
print(f())
#-- local-late-return-global
F <- function(x) function() x
g <- F(return(3)); local({ g(); 8 }); 4
#-- local-late-return-direct
f <- function() { local(return(5)); 9 }
print(f())
#-- local-late-return-in-with
F <- function(x) function() x
f <- function() { y <- 2; g <- F(return(y)); r <- with(list(q = 1), local(g())); r + 100 }
print(f())
#-- data-loop-around-next
F <- function(x) function() x
f <- function() { for (i in 1:3) { h <- F(next); with(list(x = 4), h()); 9 }; i }
print(f())
#-- data-loop-around-next-global
F <- function(x) function() x
for (i in 1:3) { h <- F(next); with(list(x = 4), h()); 9 }; print(i)
#-- data-loop-around-break
F <- function(x) function() x
f <- function() { for (i in 1:3) { h <- F(break); with(list(x = 4), h()); 9 }; i }
print(f())
#-- data-loop-around-written-inside
F <- function(x) function() x
f <- function() { for (i in 1:3) { with(list(x = 4), F(next)()); 9 }; i }
print(tryCatch(f(), error = conditionMessage))
#-- data-loop-around-made-before
F <- function(x) function() x
f <- function() { h <- F(break); for (i in 1:3) { with(list(x = 4), h()) }; i }
print(tryCatch(f(), error = conditionMessage))
#-- data-loop-around-nested
F <- function(x) function() x
f <- function() { for (i in 1:3) { h <- F(break); with(list(q = 1), with(list(x = 4), h())) }; i }
print(f())
#-- data-loop-around-sapply
F <- function(x) function() x
f <- function() { for (i in 1:3) { h <- F(break); sapply(1, function(i) with(list(x = 4), h())) }; i }
print(f())
#-- data-loop-around-argument
F <- function(x) function() x
f <- function() { for (i in 1:3) { h <- F(break); with(list(x = 4), mean(h())) }; i }
print(f())
#-- data-loop-around-function
F <- function(x) function() x
g <- function(p) with(list(x = 4), p); f <- function() { for (i in 1:3) { g(if (i > 1) break); }; i }
print(f())
#-- data-env-dplyr-cause
suppressWarnings(library(dplyr, warn.conflicts = FALSE))
r <- tryCatch(mutate(data.frame(x = 1), z = with(list(b = 1), missing(x))), error = function(e) cat("error\n"))
