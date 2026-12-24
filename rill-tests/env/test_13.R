# with(), subset(), within() and transform() in a function of the user's: the data's variables first, then the function's own and those around it.
#-- with-in-function-column
f <- function(d) with(d, mean(a))
f(data.frame(a=1:3))
#-- with-in-function-column-over-formal
f <- function(d, a) with(d, a)
f(list(a=2), 7)
f(list(b=2), 7)
#-- with-in-function-formal-default
f <- function(d, k=10) with(d, a*k)
f(data.frame(a=1:3))
#-- with-in-function-formal-default-global
f <- function(d, k=a) with(d, k)
a <- 5
f(list(a=1))
#-- with-in-function-local-hidden
f <- function(d) {a <- 100; with(d, a)}
f(data.frame(a=1:2))
#-- with-in-function-assign-stays-inside
f <- function(d) {a <- 100; r <- with(d,{a <- a+1; a}); c(r, a)}
f(list(a=1))
#-- with-in-function-assign-local-kept
f <- function(d) {z <- 0; with(d, z <- a); z}
f(list(a=1))
#-- with-in-function-super-assign-local
f <- function(d) {z <- 0; with(d, z <<- a); z}
f(list(a=1)); exists("z")
#-- with-in-function-super-assign-new
f <- function(d) {with(d, zz <<- a)}
f(list(a=1)); zz
#-- with-in-function-super-assign-column
f <- function(d) {z <- 0; with(d,{a <<- 9; z <<- a}); c(z, d$a)}
f(list(a=1)); a
#-- with-in-function-argument-expression
f <- function(d, e) with(d, e)
a <- 7
f(list(a=1), a+1)
#-- with-in-function-dots
f <- function(d,...) with(d, sum(a,...))
f(list(a=1), 2, 3)
#-- with-in-function-dots-same-name
f <- function(...) with(list(b=1), sum(b,...))
b <- 10
f(b)
#-- with-in-function-dots-first
f <- function(...) with(list(b=1),..1+b)
b <- 10
f(b)
#-- with-in-function-return-ends-with
f <- function(d) {with(d, return(a)); 9}
f(list(a=4))
#-- with-in-function-return-early
f <- function(d) {x <- with(d,{if(a>1)return("big");"small"}); paste(x, "!")}
f(list(a=4)); f(list(a=0))
#-- with-in-function-loop-inside
f <- function(d) {for(i in 1:3) with(d,{for(j in 1:3)if(j==2)break; j}); c(i)}
f(list(a=1))
#-- with-in-function-missing-column
f <- function(d) with(d, missing(a))
f(list(a=1))
#-- with-in-function-missing-column-named-as-formal
f <- function(d, q) with(d, if(missing(q))1 else 2)
f(list(q=1))
#-- with-in-function-error-caught-outside
f <- function(d)tryCatch(with(d, stop("bad ", a)), error=function(e)conditionMessage(e))
f(list(a=1))
#-- with-in-function-error-caught-inside
f <- function(d) with(d, tryCatch(stop("bad ", a), error=conditionMessage))
f(list(a=1))
#-- with-in-function-sapply-over-frames
sapply(list(data.frame(a=1:3), data.frame(a=4:6)), function(d) with(d, mean(a)))
#-- with-in-function-sapply-split
sapply(split(mtcars, mtcars$cyl), function(d) with(d, mean(mpg/wt)))
#-- with-in-function-lapply-split
lapply(split(iris, iris$Species), function(s) with(s, c(mean(Sepal.Length), sd(Petal.Width))))
#-- with-in-function-sapply-index-and-global
k <- 2
sapply(1:3, function(i) with(list(a=1:3), a[i]*k))
#-- with-in-function-sapply-inside-with-argument
f <- function(d, g) with(d, sapply(a, g))
f(list(a=1:3), function(x)x^2)
#-- with-in-function-sapply-inside
f <- function(d) with(d, sapply(a, sqrt))
f(list(a=c(1, 4)))
#-- with-in-function-local-function
f <- function(d) {g <- function(x)x+a; a <- 10; with(d, g(a))}
f(list(a=1))
#-- with-in-function-local-function-sapply
f <- function(d) {g <- function(x)x+a; a <- 10; with(d, sapply(a, g))}
f(list(a=1:2))
#-- with-in-function-local-function-global
f <- function(d) {g <- function()a; with(d, g())}
a <- 3; f(list(a=1))
#-- with-in-function-tapply
f <- function(d) with(d, tapply(y, g, mean))
f(data.frame(y=1:4, g=c("a", "b", "a", "b")))
#-- with-in-function-data-itself
f <- function(d, v) with(d, d[[v]])
f(list(a=1), "a")
#-- with-in-function-cat
f <- function(d) with(d, print(a))
f(list(a=1:3))
#-- with-in-function-invisible
f <- function(d) with(d, z <- a)
f(list(a=1:3))
x <- f(list(a=2))
x
#-- with-in-function-assignment-invisible
f <- function(d) with(d,{b <- a*2; data.frame(a, b)}); f(list(a=1:3))
#-- with-in-function-data-frame-inside
f <- function(d) {d$b <- with(d, a*2); d}
f(data.frame(a=1:3))
#-- with-in-function-column-added
f <- function(d) with(d, ifelse(a>1, a, 0))
f(data.frame(a=1:3))
#-- with-in-function-enclosing-function
f <- function() {d <- list(a=1); g <- function() with(d, a+b); b <- 5; g()}
f()
#-- with-in-function-nested
f <- function(d) with(d, with(list(b=2), a+b))
f(list(a=1))
#-- with-in-function-nested-local
f <- function(d) {b <- 3; with(d, with(list(q=2), a+b+q))}
f(list(a=1))
#-- with-in-function-nested-super-assign
f <- function(d) with(d, with(d,{a <<- 5; a})+a); f(list(a=1)); exists("a")
#-- with-in-function-formal-passed-on
f <- function(d, x) with(d, x)
g <- function(a)f(list(a=9), a)
g(3)
#-- with-in-function-recursion
f <- function(n)if(n==0)0 else with(list(m=n), m+f(n-1))
f(4)
#-- with-in-function-recursion-factorial
fact <- function(n)if(n<=1)1 else with(list(k=n), k*fact(k-1))
fact(5)
#-- with-in-function-dots-call
w <- with; f <- function(d) {x <- 2; w(d, x+a)}
f(list(a=1))
#-- with-in-function-alias
f <- function(d)do.call(with, list(d, quote(a)))
f(list(a=1))
#-- with-in-function-do-call
f <- function(d) {x <- 2; with(d, x[a] <- 9); x}
f(list(a=1))
#-- with-in-function-part-assigned-outside
f <- function(d) {x <- 2; with(d,{x[a] <- 9; x})}
f(list(a=2))
#-- with-in-function-part-assigned-inside
f <- function(d) {with(d,{a[2] <- 9; a})}
f(list(a=1:3))
#-- with-in-function-on-exit-of-function
f <- function(d) {on.exit(cat("bye\n")); with(d, a)}
f(list(a=1))
#-- with-in-function-match-arg-before
f <- function(d, type=c("u", "v")) {type <- match.arg(type); with(d, paste(type, a))}
f(list(a=1))
#-- with-in-function-substitute-before
f <- function(d, x) {n <- deparse(substitute(x)); with(d, paste(n, a))}
f(list(a=1), q+r)
#-- with-in-function-column-named-as-function
f <- function(d) {sum <- function(...)"mine";with(d, sum(a))}
f(list(a=1:3))
#-- with-in-function-function-in-data
f <- function(d) with(d, sum(a))
f(list(a=1:3, sum=5))
#-- with-in-function-local-method
f <- function(d) with(d, g(2))
f(list(g=function(x)x*10))
#-- with-in-function-loop-around
f <- function(d) {mean.zz <- function(x,...)"mzz";with(d, mean(a))}
f(list(a=structure(1, class="zz")))
#-- with-in-function-while-condition
f <- function(d) {r <- NULL; for(i in 1:3)r <- c(r, with(d, a+i)); r}
f(list(a=1))
#-- with-in-function-loop-super-assign
f <- function(d) {i <- 0; while(with(d, i<a))i <- i+1; i}
f(list(a=3))
#-- with-in-function-default-from-local
f <- function(d, p=q) {q <- 3; with(d, a^p)}
f(list(a=2, q=9))
#-- with-in-function-default-unused
f <- function(d, p=stop("no")) with(d, a)
f(list(a=2))
#-- with-in-function-in-local
eval(quote(with(list(a=1), a+k)), list(k=2))
#-- with-in-function-in-eval
f <- function(d, g) {h <- function(v) with(d, tapply(v, g, sum)); h(d$y)}
f(data.frame(y=1:4), c(1, 1, 2, 2))
#-- with-in-function-two-functions
f <- function(m) {apply(m, 1, function(r) with(as.list(r), a+b))}
f(cbind(a=1:2, b=3:4))
#-- with-in-function-apply-rows
Map(function(d, k) with(d, a*k), list(list(a=1), list(a=2)), 3:4)
#-- with-in-function-map
do.call(rbind, lapply(split(mtcars, mtcars$gear), function(d) with(d, data.frame(gear=gear[1], m=mean(mpg)))))
#-- with-in-function-reduce
f <- function(d) with(d, plot)
is.function(f(list(a=1)))
#-- with-in-function-forced-formal
f <- function(d) with(d,{f <- 3; f+a}); f(list(a=1))
#-- with-in-function-null-formal
f <- function(d, x) with(d, is.null(x))
f(list(a=1), NULL)
f(list(x=1), NULL)
#-- with-in-function-null-assigns
f <- function(x) {with(NULL, x <- 3); x}
f(1)
#-- with-in-function-null-missing
f <- function(x) {with(NULL, missing(x))}
f()
f(2)
#-- with-in-function-null-super-assign
f <- function(x) {with(NULL, x <<- 3); x}
f(1); x
#-- with-in-function-null-return
f <- function(x) {with(NULL, return(3)); 4}
f(1)
#-- with-in-function-null-break
f <- function(x) {for(i in 1:3) with(NULL, break); i}
f(1)
#-- with-in-function-null-function
f <- function(x) {with(NULL, function()x)()}
f(1)
#-- with-in-function-null-default
f <- function(x) {x <- 2; g <- function(y=x) with(NULL, y); x <- 3; g()}
f(1)
#-- with-in-function-null-assign-call
f <- function(x) {with(NULL, assign("x", 5)); x}
f(1)
#-- with-in-function-null-around-data
f <- function(x) with(NULL, with(list(q=1),{x <<- x+q; x}))+x
f(1)
#-- with-in-function-null-inside-data
f <- function(x) with(list(q=1), with(NULL,{x <- x+q; x}))+x
f(1)
#-- with-in-function-null-as-data
f <- function(d=NULL) with(d, 3)
f()
#-- with-in-function-null-late-function
f <- function(x) {g <- function()x; with(NULL,{x <- 7; g()})}
f(1)
#-- with-in-function-super-assign-nearest
f <- function(d) {x <- 1; g <- function(d) {x <- 2; with(d,{x <<- x+a; x})}; r <- g(d); c(r, x)}
f(list(a=10))
#-- with-in-function-function-as-formal
f <- function(d, F) with(d, F(a))
f(list(a=1:3), rev)
#-- with-in-function-aggregate
f <- function(d) with(d, aggregate(a, list(g=b), mean))
f(data.frame(a=c(1, 2, 3, 4), b=c(2, 4, 4, 7)))
#-- with-in-function-formal-and-column
f <- function(d, cut) {n <- with(d, sum(a>cut)); paste0(n, " above ", cut)}
f(data.frame(a=c(1, 2, 3, 4)), 2)
#-- with-in-function-generic-in-function
f <- function(d) {g <- function(x,...)UseMethod("g"); g.default <- function(x,...)k; k <- 4; with(d, g(a))}
f(list(a=1, k=9))
#-- with-in-function-in-mutate
library(dplyr, warn.conflicts = FALSE)
f <- function(d, k)mutate(d, z=with(list(m=k), x+m+k))
f(data.frame(x=1:2), 3)
f <- function(d, k) with(d, mutate(data.frame(q=1:2), z=q+k+a))
f(list(a=100), 3)
#-- with-in-function-subset
f <- function(d) subset(d, a>1)
f(data.frame(a=1:3, b=4:6))
#-- with-in-function-subset-formal
f <- function(d, n) subset(d, a>n)
f(data.frame(a=1:3, b=4:6), 1)
#-- with-in-function-subset-column-over-formal
f <- function(d, a) subset(d, a>1)
f(data.frame(a=1:3, b=4:6), 0)
#-- with-in-function-subset-select
f <- function(d, n) subset(d, a>n, select=b)
f(data.frame(a=1:3, b=4:6), 1)
#-- with-in-function-subset-select-minus
f <- function(d, n) subset(d, select=-a)
f(data.frame(a=1:3, b=4:6), 1)
#-- with-in-function-subset-select-formal
f <- function(d, cols) subset(d, select=cols)
f(data.frame(a=1:3, b=4:6), "b")
#-- with-in-function-subset-select-column-over-formal
f <- function(d, b) subset(d, select=b)
f(data.frame(a=1:3, b=4:6), "a")
#-- with-in-function-subset-select-names
f <- function(d, cols) subset(d, a>1, cols)
f(data.frame(a=1:3, b=4:6), c("b", "a"))
#-- with-in-function-subset-select-range
f <- function(d) subset(d, select=a:b)
f(data.frame(a=1:3, b=4:6, c=7:9))
#-- with-in-function-subset-condition-passed
f <- function(d, cond) subset(d, cond)
f(data.frame(a=1:3, b=4:6), c(TRUE, FALSE, TRUE))
#-- with-in-function-subset-condition-global
a <- c(3, 0, 3)
f <- function(d, cond) subset(d, cond)
f(data.frame(a=1:3, b=4:6), a>1)
#-- with-in-function-subset-vector
f <- function(x) subset(x, x>2)
f(1:5)
#-- with-in-function-subset-vector-named
f <- function(x, k) subset(x, x>k)
f(c(a=1, b=5, c=7), 2)
#-- with-in-function-subset-local
f <- function(d) {m <- mean(d$a); subset(d, a>m)}
f(data.frame(a=1:3, b=4:6))
#-- with-in-function-subset-function-passed
f <- function(d, g) subset(d, g(a))
f(data.frame(a=1:3, b=4:6), function(x)x>2)
#-- with-in-function-subset-local-function
f <- function(d) {g <- function(x)x>k; k <- 1; subset(d, g(a))}
f(data.frame(a=1:3, b=4:6))
#-- with-in-function-subset-in-sapply
sapply(1:3, function(i)nrow(subset(mtcars, cyl==2*i+2)))
#-- with-in-function-subset-in-lapply
lapply(split(mtcars, mtcars$cyl), function(s) subset(s, mpg==max(mpg), select=c(mpg, wt)))
#-- with-in-function-subset-drop
f <- function(d, drop) subset(d, select=a, drop=drop)
f(data.frame(a=1:3, b=4:6), TRUE)
#-- with-in-function-subset-local-changed-later
f <- function(d, k) {d <- subset(d, a>k); k <- 0; d}
f(data.frame(a=1:3, b=4:6), 2)
#-- with-in-function-transform-formal
f <- function(d, k) transform(d, z=a*k)
f(data.frame(a=1:3), 5)
#-- with-in-function-transform-old-column
f <- function(d, k) transform(d, a=a*k, z=a)
f(data.frame(a=1:3), 5)
#-- with-in-function-transform-formal-named-as-column
f <- function(d, a) transform(d, z=a)
f(data.frame(a=1:3), 5)
#-- with-in-function-transform-local
f <- function(d) {k <- 7; transform(d, z=k)}
f(data.frame(a=1:3))
#-- with-in-function-transform-super-assign
f <- function(d) {transform(d, z={k <<- a[1];a}); exists("k")}
f(data.frame(a=1:3))
#-- with-in-function-transform-remove
f <- function(d) transform(d, a=NULL)
f(data.frame(a=1:3, b=1))
#-- with-in-function-transform-in-lapply
do.call(rbind, lapply(split(mtcars[1:6, 1:3], mtcars$cyl[1:6]), function(s) transform(s, m=mean(mpg))))
#-- with-in-function-within-formal
f <- function(d, k) within(d, z <- a*k)
f(data.frame(a=1:3), 5)
#-- with-in-function-within-remove
f <- function(d, k) within(d,{z <- a*k; a <- NULL}); f(data.frame(a=1:3, b=1), 5)
#-- with-in-function-within-rm
f <- function(d, k) within(d,{z <- a*k; rm(a)}); f(data.frame(a=1:3, b=1), 5)
#-- with-in-function-within-local-kept
f <- function(d) {z <- 0; d <- within(d, z <- a); z}
f(data.frame(a=1:3))
#-- with-in-function-within-super-assign
f <- function(d) {z <- 0; d <- within(d, z <<- a); z}
f(data.frame(a=1:3))
#-- with-in-function-within-formal-named-as-column
f <- function(d, b) within(d, z <- b)
f(data.frame(a=1:3), 9)
#-- with-in-function-within-part
f <- function(d) within(d,{a[a>1] <- 0}); f(data.frame(a=1:3))
#-- with-in-function-within-factor-levels
f <- function(d, lev) within(d, g <- factor(g, levels=lev))
str(f(data.frame(g=c("x", "y")), c("y", "x")))
#-- with-in-function-within-list
f <- function(l, k) within(l, z <- a*k)
f(list(a=2), 5)
#-- with-in-function-within-two
f <- function(d) within(d,{b <- a+1; c <- b*2}); f(data.frame(a=1:3))
#-- with-in-function-transform-of-subset
f <- function(d, e) transform(subset(d, a>e), q=a-e)
f(data.frame(a=1:3, b=1), 1)
#-- with-in-function-with-of-subset
f <- function(d, e) with(subset(d, a>e), sum(a))
f(data.frame(a=1:3, b=1), 1)
#-- with-in-function-with-of-within
f <- function(d, e) with(within(d, q <- a*e), sum(q))
f(data.frame(a=1:3, b=1), 2)
#-- with-in-function-subset-inside-with
f <- function(d) {x <- with(d, subset(d, a>1)); x}
f(data.frame(a=1:3, b=1))
#-- with-in-function-subset-enclosing-function
f <- function(d) {g <- function(k) subset(d, a>k); g(2)}
f(data.frame(a=1:3, b=1))
#-- with-in-function-subset-recursion
f <- function(n)if(n==0)NULL else rbind(subset(data.frame(a=1:3), a==n), f(n-1))
f(3)
#-- with-in-function-subset-two-formals
f <- function(d, from, to) subset(d, a>=from&a<=to)
f(data.frame(a=1:5), 2, 4)
#-- with-in-function-subset-missing-values
f <- function(d) subset(d, a>1)
f(data.frame(a=c(1, NA, 3)))
#-- with-in-function-subset-duplicated
f <- function(x) subset(x, !duplicated(x))
f(c(1, 1, 2))
#-- with-in-function-subset-dataset
f <- function(x) subset(airquality, Temp>x, select=c(Ozone, Temp))
f(95)
#-- with-in-function-subset-column-by-name
f <- function(d, col, v) subset(d, d[[col]]==v)
f(data.frame(a=1:3, b=4:6), "b", 5)
#-- with-in-function-null-late-break
F <- function(x) function() x
f <- function() with(NULL, { g <- F(break); for (i in 1:3) g(); i })
print(f())
#-- with-in-function-null-late-break-while
F <- function(x) function() x
f <- function() { h <- F(break); with(NULL, { i <- 0; while (i < 3) { i <- i + 1; h() }; i }) }
print(f())
#-- with-in-function-null-late-break-promise
F <- function(x) function() x
f <- function() { h <- F(break); z <- F({ for (j in 1:3) h(); j }); with(NULL, z()) }
print(tryCatch(f(), error = function(e) conditionMessage(e)))
#-- with-in-function-null-late-break-recursion
F <- function(x) function() x
f <- function(n) { h <- F(break); if (n == 0) { for (j in 1:3) h(); j } else with(NULL, f(n - 1)) }
print(tryCatch(f(1), error = function(e) conditionMessage(e)))
#-- with-in-function-transform-self
f <- function(d) transform(d, d = a * nrow(d))
print(f(data.frame(a = 1:2)))
#-- with-in-function-within-self
f <- function(d) { d <- within(d, d <- a * 2); d }
print(f(data.frame(a = 1:2)))
#-- with-in-function-subset-condition-global-again
a <- c(5, 0)
f <- function(d, cond) subset(d, cond)
print(f(data.frame(a = 1:2), a > 1))
#-- with-in-function-subset-dots-values
f <- function(d, ...) subset(d, a %in% c(...))
print(f(data.frame(a = 1:3), 1, 3))
#-- with-in-function-within-super-column
f <- function(d) { a <- 5; e <- within(d, { a <<- 7 }); print(e); a }
print(f(data.frame(a = 1:2)))
#-- with-in-function-subset-default
f <- function(d, k = 2) subset(d, a > k)
print(f(data.frame(a = 1:3)))
print(f(data.frame(a = 1:3, k = 0)))
#-- with-in-function-pipe
f <- function(d) d |> subset(a > 1) |> transform(b = a * 2)
print(f(data.frame(a = 1:3)))
