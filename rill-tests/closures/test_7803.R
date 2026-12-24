#-- force-c-p1a
force <- length; aggregate(3:1, list(1:3), "force")$x
#-- force-c-p1b
force <- length; aggregate(v ~ g, data.frame(v = 3:1, g = 1:3), "force")
#-- force-c-p1c
force <- length; aggregate(data.frame(v = 3:1), list(1:3), "force")
#-- force-c-p1d
force <- length; aggregate(3:1, list(1:3), force)$x
#-- force-c-p1e
identity <- length; aggregate(3:1, list(1:3), "identity")$x
#-- force-c-p1f
identity <- length; aggregate(v ~ g, data.frame(v = 3:1, g = 1:3), "identity")
#-- force-c-p1g
identity <- length; aggregate(data.frame(v = 3:1), list(1:3), "identity")
#-- force-c-p1h
aggregate(3:1, list(1:3), "force")$x
#-- force-c-p2a
force(x=, 42)
#-- force-c-p2b
f <- function(...) force(...); f(x=, 42)
#-- force-c-p2c
f <- function(...) tryCatch(force(...), missingArgError=function(e) 1, error=function(e) 2); f(x=)
#-- force-c-p2d
force(x=)
#-- force-c-p2f
force(1, 2)
#-- force-c-p3c
f <- function(x) {force(x); 1}; f(warning("boom"))
#-- force-c-p4c
f <- function(x) force(x); f(break)
#-- force-c-p4d
f <- function(x=x) force(x); f()
#-- force-c-p4e
f <- function(...) force(..1); f()
#-- force-c-p5a
a <- force; f <- function() a(); f()
#-- force-c-p5b
a <- force; f <- function(z) a(z); f()
#-- force-c-p5c
lapply(1, force); sapply(1:3, "force"); do.call(force, list(3)); do.call("force", list(3)); Map(force, 1:2)
#-- force-c-q8
identical(force, force); g <- force; identical(g, force); identical(force, identity)
#-- force-c-q12
force <- 3; force(4); rm(force); force(5)
#-- force-c-q18
with(data.frame(a = 1:3), force(a)); with(data.frame(force = 1:3), force(force))
#-- force-c-q25
f <- function(x) force(x = x); f(3); force(y = 3)
#-- force-c-q27
force.default <- function(x) 9; force(structure(1, class = "k")); force(table(c(1, 1, 2)))
#-- force-c-q28
for (i in 1:3) { force({ if (i == 2) next; print(i) }) }
#-- force-c-q31
apply(matrix(1:4, 2), 1, force); vapply(1:2, force, 1L); tapply(1:4, c(1, 1, 2, 2), force); Filter(force, c(TRUE, FALSE)); mapply(force, 1:2)
#-- force-c-q36
try(force(log(-1))); warning(force("w")); force(stop("a"))
#-- force-c-q41
do.call("force", list(quote(nosuch)))
#-- force-c-u5
g <- function(x) x; f <- function(x=x) g(x); f()
#-- force-c-u6
g <- function(x) x; f <- function(...) g(..1); f()
#-- force-c-u11
g <- function(a) a; h <- function(b) g(b); f <- function(x=x) h(x); f()
#-- force-c-u12
g <- function(a) { a }; h <- function(b) g(b); f <- function(...) h(..3); f(1)
#-- force-c-u14
g <- function(a) a; f <- function(x=y, y=x) g(x); f()
#-- force-c-u19
f <- function(x=x) identity(x); f()
#-- force-c-u20
f <- function(...) identity(..1); f()
#-- force-c-u26
a <- force; aggregate(3:1, list(1:3), a)$x; aggregate(3:1, list(1:3), "a")$x; aggregate(data.frame(v = 3:1), list(1:3), "a"); aggregate(v ~ g, data.frame(v = 3:1, g = 1:3), "a")
#-- force-c-u27
force <- 3; aggregate(3:1, list(1:3), force)$x
#-- force-c-u28
force <- 3; aggregate(data.frame(v = 3:1), list(1:3), force)
#-- force-c-b2
attach(data.frame(force = 1:2)); force(3); force; detach()
#-- force-c-b3
attach(list(force = function(x) 99)); force(3); sapply(1:2, "force"); aggregate(3:1, list(1:3), "force")$x
#-- identity-alias
a <- identity; f <- function() a(); f()
#-- identity-param
f <- function(g) g(); f(identity)
#-- identity-own-name
f <- function() identity(); f()
