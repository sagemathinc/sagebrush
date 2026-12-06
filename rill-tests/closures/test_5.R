# Mixed scalar Reduce accumulation strips atomic attributes on flattening.
#-- reduce-matrix-scalar-left
x <- Reduce(function(a,b) list(z=2L), list(matrix(1L,1),2L), accumulate=TRUE)
names(x)
dim(x[[1]])
x[[1]]
#-- reduce-matrix-scalar-right
x <- Reduce(function(a,b) list(z=2L), list(2L,matrix(1L,1)), right=TRUE, accumulate=TRUE)
names(x)
dim(x[[2]])
x[[2]]
#-- reduce-factor-scalar-left
x <- Reduce(function(a,b) list(z=2L), list(factor("a"),2L), accumulate=TRUE)
names(x)
class(x[[1]])
levels(x[[1]])
x[[1]]
#-- reduce-factor-scalar-right
x <- Reduce(function(a,b) list(z=2L), list(2L,factor("a")), right=TRUE, accumulate=TRUE)
names(x)
class(x[[2]])
levels(x[[2]])
x[[2]]
#-- reduce-initial-matrix-scalar
x <- Reduce(function(a,b) list(z=2L), list(2L), init=matrix(1L,1), accumulate=TRUE)
names(x)
dim(x[[1]])
#-- reduce-nested-list-matrix-preserved
x <- Reduce(function(a,b) list(z=2L), list(list(matrix(1L,1)),2L), accumulate=TRUE)
dim(x[[1]])
#-- reduce-nested-list-factor-preserved
x <- Reduce(function(a,b) list(z=2L), list(list(factor("a")),2L), accumulate=TRUE)
class(x[[1]])
levels(x[[1]])
#-- reduce-without-accumulation-preserves-result
x <- Reduce(function(a,b) matrix(2L,1), list(1L,2L))
dim(x)
#-- local-with-name-is-not-the-builtin
f <- function(){with <- sum; with(1L,2L)}
f()
#-- callable-with-data-binding
with(list(sum=prod),sum(2L,3L))
#-- callable-with-data-string-callback
with(list(sum=prod),lapply(list(2:3),"sum"))
#-- do-call-global-environment-excludes-with-data
g <- environment()
with(list(sum=prod),do.call("sum",list(2L,3L),envir=g))
#-- do-call-global-callback-excludes-with-data
g <- environment()
with(list(sum=prod),do.call("lapply",list(list(2:3),"sum"),envir=g))
#-- do-call-global-environment-restores-with-data
g <- environment()
with(list(sum=prod),c(do.call("sum",list(2L,3L),envir=g),sum(2L,3L)))
#-- closure-transparent-sequence-break-and-exit
f <- function(){on.exit(cat("exit\n"));for(i in 1:3) for(j in sqrt(break)) 0;i}
f()
#-- closure-transparent-sequence-next-and-exit
f <- function(){on.exit(cat("exit\n"));for(i in 1:3) for(j in sqrt(next)) 0;i}
f()
#-- closure-promise-sequence-break-and-exit
f <- function(x){on.exit(cat("exit\n"));x}
i <- 0L
repeat {i <- i+1L;for(j in sqrt(f(break))) 0;if(i>3L) break}
i
#-- caller-promise-break-through-callee-sequence
f <- function(x) for(j in x) 0
for(i in 1:3) f(break)
i
#-- caller-promise-next-through-callee-sequence-cleanup
f <- function(x){on.exit(cat("exit\n"));for(j in x) 0}
for(i in 1:3) f(next)
i
#-- caller-promise-break-through-callee-transparent-sequence
f <- function(x){on.exit(cat("exit\n"));for(j in sqrt(x)) 0}
for(i in 1:3) f(break)
i
