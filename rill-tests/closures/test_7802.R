#-- force-f3
x <- 5; force(x)
#-- force-f4
f <- function(x) { force(x); function() x }; g <- list(); for (i in 1:3) g[[i]] <- f(i); g[[1]](); g[[3]]()
#-- force-f5
f <- function(x) { force(x); invisible(NULL) }; f(stop("boom"))
#-- force-f6
f <- function(x) { force(x); 1 }; f()
#-- force-f7
force()
#-- force-f8
force(1, 2)
#-- force-f10
force(y = 2)
#-- force-f11
f <- function(x) force(x); f(invisible(3))
#-- force-f13
force(x <- 3); x
#-- force-f16
f <- function(...) force(...); f(4, 5)
#-- force-f17
f <- function(...) force(..1); f(4, 5)
#-- force-f18
sapply(1:3, force)
#-- force-f21
do.call(force, list(7))
#-- force-f22
do.call("force", list(7))
#-- force-f23
x <- 1; f <- function(a) { x <- 2; force(a) }; f(x)
#-- force-f24
f <- function(a, b = a * 2) { force(b); a <- 100; b }; f(1)
#-- force-f25
adders <- lapply(1:3, function(i) { force(i); function(x) x + i }); adders[[2]](10)
#-- force-f33
force <- 3; force(4)
#-- force-f34
force <- function(x) x + 1; force(4)
#-- force-f37
f <- function(x) { force(x); missing(x) }; f()
#-- force-f38
f <- function(x) { force(x); substitute(x) }; f(a <- 1 + 1); a
#-- force-f40
library(dplyr, warn.conflicts=FALSE); mutate(data.frame(a = 1:2), b = force(a) * 2)
#-- force-f49
compose <- function(f, g) { force(f); force(g); function(x) g(f(x)) }; compose(sqrt, abs)(16)
#-- force-f58
Reduce(function(f, g) { force(f); force(g); function(x) g(f(x)) }, list(sqrt, exp))(0)
#-- force-f62
f <- function() { force(return(3)); 4 }; f()
#-- force-f63
for (i in 1:3) { force(break) }; i
#-- force-p1
f <- function(x) { force(x); 1 }; g <- function(y) f(y); g(stop("deep"))
#-- force-p2
f <- function(x) { force(x); 1 }; g <- function(y) f(y); g()
#-- force-p5
f <- function(x) force(x); f(as.integer("a"))
#-- force-p6
force(factor(c("a", "b")))
#-- force-p9
force(table(c("a", "b", "a"), c("x", "y", "y")))
#-- force-p14
print.foo <- function(x, ...) cat("<foo>\n"); x <- structure(1:2, class = "foo"); force(x)
#-- force-p15
x <- structure(1:2, myattr = "z"); attributes(force(x))
#-- force-p28
f <- function(x, y) { force(y); force(x); 0 }; f({cat("x "); 1}, {cat("y "); 2})
#-- force-p29
f <- function(x) { force(x); force(x); x }; f({cat("once\n"); 1})
#-- force-p33
i <- 0; f <- function(x) { force(x); i <<- 10; x }; f(i)
#-- force-p35
f <- function(x) tryCatch(force(x), error = function(e) "caught"); f(stop("s"))
#-- force-p37
f <- function(expr) { force(expr); cat("after\n") }; f(cat("before\n"))
#-- force-p50
a <- force; a(stop("z"))
#-- force-r3
aggregate(1:4, list(c(1, 2, 3, 4)), identity)
#-- force-r8
ave(1:4, c(1, 1, 2, 2), FUN = force)
