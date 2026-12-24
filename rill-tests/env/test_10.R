#-- scope-warning-in-body
f <- function(x) { warning("w1"); x }
y <- 1
with(list(y = 2), print(f(y)))
#-- scope-warning-in-body-transform
f <- function(x) { warning("w1"); x }
y <- 1
print(transform(data.frame(y = 2:3), z = f(y)))
#-- scope-coercion-in-body
f <- function(x) as.integer("a")
y <- 1
with(list(y = 2), print(f(y)))
#-- scope-coercion-in-argument
f <- function(x) x
y <- 1
with(list(y = "a"), print(f(as.integer(y))))
#-- scope-sqrt-in-argument
f <- function(x) x
y <- 1
with(list(y = -1), print(f(sqrt(y))))
#-- scope-method-lazy-argument-warning
mean.foo <- function(x, z, ...) z
o <- structure(3, class = "foo")
with(list(y = -1), print(mean(o, sqrt(y))))
#-- scope-method-body-warning
mean.foo <- function(x, ...) sqrt(-1)
o <- structure(3, class = "foo")
with(list(y = -1), print(mean(o)))
#-- scope-subset-body-warning
f <- function(x) sqrt(-1)
print(subset(data.frame(y = 2:3), y > 2 | is.nan(f(y))))
#-- scope-argument-handed-on
f <- function(x) { g <- function(v) v; g(x) }
with(list(y = -1), print(f(sqrt(y))))
#-- scope-argument-handed-on-two
f <- function(x) { g <- function(v) v; g(x) }
with(list(y = -1), print(f(log(y) + as.numeric("b"))))
#-- scope-error-in-body
f <- function(x) stop("bad")
with(list(y = 2), f(y))
#-- scope-missing-variable-in-argument
e <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) x
e(with(list(y = 2), f(zzz)))
e(with(list(y = 2), f(y)))
#-- scope-stop-in-argument
f <- function(x) x
with(list(y = 2), f(stop("in arg")))
#-- scope-operator-error
f <- function(x) x + "a"
with(list(y = 2), f(y))
#-- scope-error-deeper
f <- function(x) g(x)
g <- function(v) stop("deep")
with(list(y = 2), f(y))
#-- scope-unused-argument
f <- function(x) x
with(list(y = 2), f(y, 3))
#-- scope-missing-argument
f <- function(x) x
with(list(y = 2), f())
#-- scope-no-such-function
f <- function(x) nofun(x)
with(list(y = 2), f(y))
#-- scope-primitive-error
f <- function(x) log(x)
with(list(y = "a"), f(y))
#-- scope-sapply-inner
e <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) sapply(x, function(i) stop("inner"))
e(with(list(y = 2), f(y)))
#-- scope-sapply-of-function
e <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) stop("bad ", x)
e(with(list(y = 2), sapply(y, f)))
#-- scope-method-error
mean.foo <- function(x, ...) stop("bad")
o <- structure(3, class = "foo")
with(list(y = 2), mean(o))
#-- scope-print-method-error
print.foo <- function(x, ...) stop("bad")
o <- structure(3, class = "foo")
with(list(y = 2), print(o))
#-- scope-length-method-error
length.foo <- function(x) stop("bad")
o <- structure(3, class = "foo")
with(list(y = 2), length(o))
#-- scope-operator-method-error
e <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
"+.foo" <- function(e1, e2) stop("bad ", e2)
o <- structure(3, class = "foo")
e(with(list(y = 2), o + y))
#-- scope-loop-in-body
f <- function(x) { for (i in 1:3) if (i == 2) break; i }
with(list(y = 2), print(f(y)))
#-- scope-break-in-argument
f <- function(x) for (i in 1:2) x
with(list(y = 2), f(break))
#-- scope-return-in-argument
f <- function(x) x
with(list(y = 2), { f(return(y)); 3 })
#-- scope-with-in-loop
f <- function(x) x == 2
for (i in 1:3) print(with(list(y = i), if (f(y)) "two" else y))
#-- scope-trycatch
f <- function(x) stop("bad")
h <- function(e) print(conditionMessage(e))
with(list(y = 2), tryCatch(f(y), error = h))
#-- scope-try
f <- function(x) stop("bad")
with(list(y = 2), try(f(y), silent = TRUE))
1
#-- scope-visible
f <- function(x) x
r <- with(list(y = 2), f(y))
r
with(list(y = 2), f(y))
#-- scope-invisible
f <- function(x) invisible(x)
with(list(y = 2), f(y))
with(list(y = 2), (f(y)))
#-- scope-deep
f <- function(n) if (n) f(n - 1) else y
y <- 4
with(list(y = 2), f(500))
#-- scope-closure-of-argument
f <- function(x) function() x
y <- 1
h <- with(list(y = 2), f(y))
y <- 5
h()
#-- scope-closure-of-forced-argument
f <- function(x) { x; function() x }
k <- 0
h <- with(list(y = 2), f({ k <- k + 1; y }))
h()
k
#-- scope-delayed-assign
f <- function(x) delayedAssign("q", x, assign.env = globalenv())
with(list(y = 2), f(y * 10))
q
#-- scope-substitute
f <- function(x) substitute(x)
with(list(y = 2), print(f(y + 1)))
#-- scope-quote-eval
f <- function(x) quote(y)
with(list(y = 2), eval(f(1)))
#-- scope-eval-substitute
f <- function(x) eval(substitute(x), list(y = 40))
y <- 1
with(list(y = 2), f(y + 1))
#-- scope-methods-of-functions
y <- 1
o <- structure(3, class = "foo")
median.foo <- function(x, ...) y
mean.foo <- function(x, z, ...) y + 10 * z
print.foo <- function(x, k = 0, ...) cat("p", y, k, "\n")
format.foo <- function(x, ...) paste0("f", y)
summary.foo <- function(object, ...) y
unique.foo <- function(x, ...) y
rev.foo <- function(x) y
d <- list(y = 2)
with(d, median(o))
with(d, mean(o, y))
with(d, print(o))
with(d, print(o, y))
with(d, o)
with(d, format(o))
with(d, summary(o))
with(d, unique(o))
with(d, rev(o))
y
#-- scope-methods-of-primitives
y <- 1
o <- structure(3, class = "foo")
length.foo <- function(x) y
as.character.foo <- function(x, ...) paste0("c", y)
rep.foo <- function(x, ...) y
"[.foo" <- function(x, i) y + 10 * i
"[[.foo" <- function(x, i) y + 20 * i
"$.foo" <- function(x, name) paste(name, y)
"==.foo" <- function(e1, e2) y + 10 * e2
Ops.foo <- function(e1, e2) paste(.Generic, y)
Math.foo <- function(x, ...) y
Summary.foo <- function(..., na.rm) y
d <- list(y = 2)
with(d, length(o))
with(d, as.character(o))
with(d, rep(o, y))
with(d, o[y])
with(d, o[[y]])
with(d, o$k)
with(d, o == y)
with(d, o * y)
with(d, sqrt(o))
with(d, max(o))
#-- scope-replacement-methods
y <- 1
o <- structure(3, class = "foo")
"[<-.foo" <- function(x, i, value) i + value + 100 * y
"$<-.foo" <- function(x, name, value) value + 100 * y
"names<-.foo" <- function(x, value) paste(value, y)
with(list(y = 2), { o[y] <- y; o })
with(list(y = 2), { o$a <- y; o })
with(list(y = 2), { names(o) <- "k"; o })
"tail<-" <- function(x, value) c(x, value, y)
with(list(y = 2), { tail(y) <- 9; y })
#-- scope-method-verbs
y <- 1
o <- structure(3, class = "foo")
mean.foo <- function(x, z = 0, ...) y + 10 * z
d <- data.frame(y = 2:4)
with(d, mean(o))
with(d, mean(o, y))
within(d, z <- mean(o, y))
transform(d, z = mean(o), w = mean(o, y))
subset(d, y > mean(o) + 1)
subset(d, y > mean(o, 0.2))
with(d, with(list(k = 3), mean(o, y + k)))
y
#-- scope-nextmethod-default-argument
y <- 1
o <- structure(3, class = "foo")
mean.foo <- function(x, z, w = z + y, ...) { y <- 100; w }
median.foo <- function(x, ...) { x <- 9; NextMethod() }
median.default <- function(x, ...) x + y
with(list(y = 2), mean(o, y))
with(list(y = 2), median(o))
#-- scope-method-assigns
y <- 1
o <- structure(3, class = "foo")
mean.foo <- function(x, z, ...) { y <<- y + 1; z }
with(list(y = 20), mean(o, y))
with(list(y = 20), { mean(o, y); y })
median.foo <- function(x, z, ...) { z; y }
with(list(y = 20), { median(o, { y <- 30 }); y })
y
#-- scope-functions
y <- 1
f <- function(x, ...) x + y + sum(...)
g <- function() y
h <- function(x) x + g()
d <- data.frame(y = 2:4)
with(d, f(y))
with(d, f(y, y))
with(d, g())
with(d, h(y))
within(d, z <- f(y))
transform(d, z = f(y))
subset(d, f(y) > 3)
with(d, f(h(y)))
y
#-- scope-functions-of-apply
y <- 1
f <- function(i, k = 0) i + y + 10 * k
d <- list(y = c(2, 5))
with(d, sapply(y, f))
with(d, sapply(y, f, k = sum(y)))
with(d, unlist(lapply(y, f, y[1])))
with(d, vapply(y, f, 0, k = y[2]))
with(d, Reduce(f, y))
with(d, Filter(function2 <- f, y))
with(d, mapply(f, y, y))
with(d, do.call(f, list(y)))
with(d, do.call("f", list(y, 1)))
#-- scope-closures-made-elsewhere
y <- 1
mk <- function(y) function(x) x + y
f <- mk(20)
g <- local({ y <- 300; function(x) x + y })
with(list(y = 2), f(y))
with(list(y = 2), g(y))
with(list(y = 2), mk(y)(1))
with(list(y = 2), (mk(5))(y))
#-- scope-user-generic
y <- 1
area <- function(s, ...) UseMethod("area")
area.default <- function(s, ...) s + y
area.sq <- function(s, k, ...) y + 10 * k
with(list(y = 2), area(y))
with(list(y = 2), area(structure(1, class = "sq"), y))
#-- scope-parent-frame
f <- function(x) parent.frame()$y
y <- 1
with(list(y = 2), f(1))
#-- scope-closure-made-inside
y <- 1
with(list(y = 2), (function(x) x + y)(1))
#-- scope-break-in-print
with(list(y = 2), print(break))
#-- scope-break-handed-on
f <- function(x) x
g <- function(x) f(x)
with(list(y = 2), mean(g(break)))
#-- scope-unused-builtin
with(list(y = 2), nchar(y, foo = 1))
#-- scope-unused-inner
f <- function(x) x
g <- function(x) f(x, 3)
with(list(y = 2), print(g(y)))
#-- scope-warning-two-functions
f <- function(x) x
g <- function(x) { x; f(as.integer("c")) }
with(list(y = "a"), print(g(as.integer(y))))
#-- scope-delayed-warning
delayedAssign("z", as.integer("b"))
f <- function(x) { x; z }
with(list(y = 2), print(f(y)))
#-- scope-delayed-warning-in-argument
delayedAssign("z", as.integer("b"))
f <- function(x) x
with(list(y = 2), print(f(z + y)))
#-- scope-warning-after-function
f <- function(x) x
with(list(y = "a"), print(as.integer(f(y))))
#-- scope-warning-mean-in-argument
f <- function(x) x
with(list(y = "a"), print(f(mean(as.integer(y)))))
#-- scope-break-with-null
f <- function(x) x; with(NULL, { for (i in 1:3) f(break); i })
#-- scope-break-loop-inside
f <- function(x) x; with(list(q = 1), { for (i in 1:3) f(break); i })
#-- scope-late-break-null
F <- function(x) function() x; h <- F(break); with(NULL, { for (i in 1:3) h(); i })
#-- scope-late-break-with
F <- function(x) function() x; h <- F(break); with(list(q = 1), { for (i in 1:3) h(); i })
#-- scope-late-break-with-bare
F <- function(x) function() x
h <- F(break)
with(list(q = 1), for (i in 1:3) h())
#-- scope-late-break-same-with
F <- function(x) function() x; with(list(q = 1), { h <- F(break); for (i in 1:3) h(); i })
#-- scope-late-break-loop-outside
F <- function(x) function() x
h <- with(list(q = 1), F(break))
for (i in 1:3) h()
i
#-- scope-syntax-formal-data
H <- function(quote) quote(y)
with(list(quote = function(x) 7), H(quote))
#-- scope-syntax-formal-global
H <- function(quote) quote(y)
quote <- function(x) 7
with(list(y = 3), H(quote))
#-- scope-syntax-formal
H <- function(quote) quote(y)
with(list(y = 3), H(quote))
#-- scope-late-coercion
F <- function(x) function() x
h <- with(list(y = "a"), F(as.integer(y)))
h()
#-- scope-late-stop
F <- function(x) function() x
h <- with(list(y = 2), F(stop("q")))
h()
#-- scope-late-try
F <- function(x) function() x
h <- with(list(y = 2), F(stop("q")))
cat(try(h(), silent = TRUE))
#-- scope-late-warning
F <- function(x) function() x
h <- with(list(y = 2), F(warning("q")))
r <- h()
#-- scope-late-warning-two
F <- function(x) function() x
h <- with(list(y = 2), F(warning("q")))
g <- function() h()
r <- sapply(1, function(i) g())
#-- scope-late-return
F <- function(x) function() x
h <- with(list(y = 2), F(return(y)))
h()
#-- scope-late-value-other-with
F <- function(x) function() x
h <- with(list(y = 2), F(y + 1))
with(list(y = 5), h())
#-- scope-missing-in-with
y <- 1
with(list(y = 1), missing(y))
with(NULL, missing(y))
#-- scope-null-assigns
with(NULL, zz <- 3)
zz
z <- 1:3
with(NULL, { z[2] <- 9L; for (i in 1:3) i })
z
i
#-- scope-null-superassign
a <- 7
r <- with(list(a = 1), { with(NULL, a <<- 2); a })
r
a
#-- scope-null-in-with
r <- with(list(a = 1), { with(NULL, a <- 2); a })
r
exists("a")
#-- scope-null-rm
a <- 5
with(NULL, rm(a))
exists("a")
#-- scope-null-assign-call
with(NULL, assign("k", 3))
k
with(NULL, eval(quote(m <- 5)))
m
#-- scope-null-function
with(NULL, sq <- function(x) x^2)
sq(3)
with(NULL, sapply(1:3, function(i) i + 1))
#-- scope-null-environment
with(NULL, identical(environment(), globalenv()))
#-- scope-null-method
print.foo <- function(x, ...) cat("foo\n")
with(NULL, print(structure(1, class = "foo")))
#-- scope-data-environment
with(list(a = 1), identical(environment(), globalenv()))
#-- scope-null-break
for (i in 1:3) { cat(i, ""); with(NULL, if (i == 2) break) }; cat("end\n")
#-- scope-null-next
for (i in 1:3) { with(NULL, if (i == 2) next); cat(i, "") }; cat("end\n")
#-- scope-null-break-value
for (i in 1:3) { x <- with(NULL, { if (i == 2) break; i }) }; i; x
#-- scope-null-break-while
i <- 0; while (TRUE) { i <- i + 1; with(NULL, if (i > 3) break) }; i
#-- scope-null-break-print
for (i in 1:3) print(with(NULL, break)); i
#-- scope-null-break-argument
f <- function(x) x; for (i in 1:3) with(NULL, f(break)); i
#-- scope-null-break-nested
with(NULL, for (i in 1:3) with(NULL, break)); i
#-- scope-null-break-in-data
with(list(a = 1), { for (i in 1:3) { with(NULL, if (i == 2) break) }; i })
#-- scope-null-break-two-loops
for (i in 1:3) for (j in 1:3) with(NULL, break); c(i, j)
#-- scope-null-no-loop
tryCatch(with(NULL, break), error = function(e) cat(conditionMessage(e), "\n"))
#-- scope-null-no-loop-argument
f <- function(x) x; with(NULL, f(break))
#-- scope-null-late-break
F <- function(x) function() x; h <- F(break); with(NULL, { for (i in 1:3) h(); i })
#-- scope-method-beside-function-next
library(dplyr, warn.conflicts = FALSE)
o <- structure(1,class="a")
mean.a <- function(x,...)NextMethod()
mean.default <- function(x,...)7
with(list(fn=sum),mean(o))
#-- scope-method-beside-function-use
g <- function(x)UseMethod("g");g.default <- function(x)3;with(list(fn=sum),g(1))
#-- scope-method-beside-function-both
g <- function(x)UseMethod("g");g.numeric <- function(x)NextMethod();g.default <- function(x)3;with(list(fn=sum),g(1))
#-- scope-method-among-data-refused
o <- structure(1,class="a");mean.a <- function(x,...)NextMethod();mean.default <- function(x,...)7;with(list(mean.default=function(x,...)8),mean(o))
#-- scope-null-parent-frame-refused
library(dplyr, warn.conflicts = FALSE)
with(NULL,assign("zz",7,envir=parent.frame()))
exists("zz",inherits=FALSE)
#-- scope-null-nframe-refused
library(dplyr, warn.conflicts = FALSE)
with(NULL,sys.nframe())
#-- scope-null-eval-parent-refused
with(NULL,eval.parent(quote({zz <- 5})));exists("zz",inherits=FALSE)
#-- scope-nargs-with-refused
library(dplyr, warn.conflicts = FALSE)
with(list(x=2),nargs())
#-- scope-on-exit-with-refused
with(list(a=1),on.exit(print(a)));2
#-- scope-late-return-two-with
library(dplyr, warn.conflicts = FALSE)
f <- function(x)function()x
with(list(y=2),{g <- f(return(y));with(list(),g());9})
#-- scope-late-break-two-with
library(dplyr, warn.conflicts = FALSE)
f <- function(x)function()x
with(list(y=2),{g <- f(break);for(i in 1:3)with(list(),g());i})
#-- scope-late-next-two-with
library(dplyr, warn.conflicts = FALSE)
f <- function(x)function()x
with(list(y=2),{g <- f(next);n <- 0;for(i in 1:3){with(list(),g());n <- n+1};c(i,n)})
#-- scope-late-return-null
library(dplyr, warn.conflicts = FALSE)
f <- function(x)function()x
h <- with(NULL,f(return(7)));with(NULL,h())
#-- scope-late-return-null-in-with
library(dplyr, warn.conflicts = FALSE)
f <- function(x)function()x
with(list(y=2),{g <- f(return(y));with(NULL,g());9})
#-- scope-late-return-global-in-with
library(dplyr, warn.conflicts = FALSE)
f <- function(x)function()x
g <- f(return(3))
with(list(),g())
#-- scope-late-return-global-in-null
f <- function(x)function()x;g <- f(return(3));with(NULL,g());4
#-- scope-late-return-global-in-null-twice
f <- function(x)function()x;g <- f(return(3));with(NULL,with(NULL,g())+1);4
#-- scope-late-return-global-through-with
f <- function(x)function()x;g <- f(return(3));with(NULL,{with(list(),g());8});4
#-- scope-late-return-with-null-in-with
f <- function(x)function()x;with(list(y=2),{g <- f(return(y));with(list(),with(NULL,g()));9})
#-- scope-late-return-finally
f <- function(x)function()x;with(list(y=2),{g <- f(return(y));with(list(),tryCatch(g(),finally=cat("fin\n")));9})
#-- scope-null-return-in-loop
with(NULL,{for(i in 1:3)return(i);9})
#-- scope-late-break-two-with-block
f <- function(x)function()x;with(list(y=2),{g <- f(break);for(i in 1:3)with(list(),{g();1});i})
#-- scope-late-break-inner-loop-only
f <- function(x)function()x;with(list(y=2),{g <- f(break);with(list(),for(i in 1:3)g());9})
#-- scope-late-break-inner-and-outer-loop
f <- function(x)function()x;with(list(y=2),{g <- f(break);for(i in 1:3)with(list(),for(j in 1:3)g());c(i)})
#-- scope-late-break-inner-of-two
f <- function(x)function()x;with(list(y=2),{g <- f(break);n <- 0;for(i in 1:3){for(j in 1:3){with(list(),g());n <- n+1};n <- n+10};c(i,j,n)})
#-- scope-late-break-repeat
f <- function(x)function()x;with(list(y=2),{g <- f(break);repeat with(list(),g());9})
#-- scope-late-break-null-loop-outside
f <- function(x)function()x;h <- with(NULL,f(break));for(i in 1:3)h();i
#-- scope-formula-missing
library(dplyr, warn.conflicts = FALSE)
f <- function(x)x
err <- function(e)TRUE
model.frame(~f(tryCatch(missing(y),error=err)),data.frame(y=1))[[1]]
#-- scope-formula-missing-bare
model.frame(~missing(y),data.frame(y=1))[[1]]
#-- scope-formula-missing-null
f <- function(x)x;model.frame(~f(with(NULL,missing(y))),data.frame(y=1))[[1]]
#-- scope-formula-return-refused
model.frame(~return(list(y)),data.frame(y=1))[[1]]
#-- scope-missing-quoted-name
library(dplyr, warn.conflicts = FALSE)
f <- function(x)x
with(list(y=2),f(missing("absent")))
#-- scope-missing-quoted-name-blank
P <- function(e)cat(conditionMessage(e),"\n")
f <- function(x)x;tryCatch(with(list(y=2),f(missing("a b"))),error=P)
#-- scope-missing-quoted-name-top
P <- function(e)cat(conditionMessage(e),"\n")
f <- function(x)x;tryCatch(missing("absent"),error=P)
#-- scope-late-return-subset
library(dplyr, warn.conflicts = FALSE)
f <- function(x)function()x
with(list(y=2),{g <- f(return(y));subset(data.frame(a=1),g());9})
#-- scope-late-return-transform
library(dplyr, warn.conflicts = FALSE)
f <- function(x)function()x
with(list(y=2),{g <- f(return(y));transform(data.frame(a=1),b=g());9})
#-- scope-null-return-in-null-loop
for(i in 1:3)with(NULL,{for(j in 1:3)return(j);9});i
#-- scope-late-return-eval-null
f <- function(x)function()x
g <- f(return(3))
eval(quote(with(NULL,g())))
4
#-- scope-late-return-eval-null-ends
f <- function(x)function()x;g <- f(return(3));eval(quote({with(NULL,g());5}));4
#-- scope-callback-return
sapply(list(list(a=1),list(a=2)),with,return(a))
