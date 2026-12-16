# Convergence repair: ordinary callback values, names and lexical removal.
#-- apply-simplify-before-x
flag <- TRUE
typeof(apply({flag <- FALSE; matrix(1:4,2)}, 1L, sum, simplify=flag))
#-- apply-simplify-false-before-x
flag <- FALSE
typeof(apply({flag <- TRUE; matrix(1:4,2)}, 1L, sum, simplify=flag))
#-- apply-callback-error-before-na-condition
tryCatch(apply(matrix(1:4,2), 1L, function(x) {cat("callback\n"); stop("callback")}, simplify=NA), error=function(e) "caught")
#-- apply-na-condition-after-callback-effects
apply(matrix(1:4,2), 1L, function(x) {cat("callback\n"); sum(x)}, simplify=NA)
#-- apply-simplify-exact-true-not-coercion
for (s in list(TRUE,FALSE,NA,1L,0L,"TRUE","array",c(TRUE,FALSE),logical(0),NULL)) print(typeof(apply(matrix(1:4,2),1L,sum,simplify=s)))
#-- reduce-mixed-accumulator-name-level
x <- Reduce(function(a,b) list(t=2L), list(c(a=1L),2L), accumulate=TRUE)
names(x)
names(x[[1]])
names(x[[2]])
#-- reduce-right-mixed-name-level
x <- Reduce(function(a,b) list(t=2L), list(1L,c(b=2L)), right=TRUE, accumulate=TRUE)
names(x)
names(x[[1]])
names(x[[2]])
#-- sapply-missing-parent-with-unnamed-result
is.na(names(sapply(c(NA_character_, "b"), function(x) if (is.na(x)) 1L else c(t=2L))))
#-- sapply-missing-parent-named-result-neighbor
names(sapply(c(NA_character_, "b"), function(x) c(t=x)))
#-- sapply-unequal-length-missing-name
is.na(names(sapply(c(NA_character_, "b"), function(x) if (is.na(x)) 1:2 else c(t=2L))))
#-- rm-local-shadow-not-global
x <- 7L
f <- function() {x <- 9L; rm(x); x}
f()
x
#-- rm-local-list-and-neighbor
x <- 7L
f <- function() {x <- 9L; y <- 3L; rm(list="x"); c(x,y)}
f()
x
#-- rm-does-not-delete-enclosing-binding
x <- 7L
f <- function() {rm(x); x}
f()
x
