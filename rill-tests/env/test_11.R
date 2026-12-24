# with() in a function of the user's: the data's variables first, then the function's own and those around it.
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
