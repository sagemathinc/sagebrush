# Rill corpus: match.fun's errors for a callback that isn't a function, through lapply(), sapply(), vapply(), Map(), mapply(), Reduce(), Filter(), outer(), apply() and eapply() (#16661).
#-- lapply-name-not-found
lapply(1, "noFun")
#-- lapply-number
lapply(1, 3)
#-- sapply-null
sapply(1, NULL)
#-- vapply-list
vapply(1, list(1, "a"), 1)
#-- map-number
Map(3, 1)
#-- map-name-not-found
Map("noFun", 1)
#-- mapply-na
mapply(NA, 1)
#-- reduce-call
Reduce(1 + 2, 1:3)
#-- filter-symbol-not-a-function
y <- c("a", "b"); Filter(y, 1:3)
#-- outer-null
outer(1:2, 1:2, NULL)
#-- apply-empty-name
apply(matrix(1:4, 2), 1, "")
#-- eapply-name-not-found
e <- new.env(); eapply(e, "noFun")
#-- aliased-sapply
s <- sapply; s(1, "noFun")
#-- inside-closure
g <- function(h) lapply(1, h); g(3)
#-- through-do-call
do.call(Map, list(3, 1))
#-- masked-builtin-found
sum <- 3; sapply(1:2, sum)
#-- caught
f <- function(e) cat(conditionMessage(e), "\n")
x <- 5
tryCatch(lapply(1, x), error = f)
tryCatch(vapply(1, NA_character_, 1), error = f)
tryCatch(Reduce(NULL, 1:3), error = f)
tryCatch(Filter(3, 1:3), error = f)
tryCatch(mapply("noFun", 1), error = f)
tryCatch(apply(matrix(1:4, 2), 1, c("sum", "max")), error = f)
tryCatch(outer(1:2, 1:2, 3), error = f)
#-- symbol-callback
print(lapply(1:2, quote(sum)))
s <- quote(sqrt); print(sapply(c(4, 9), s))
print(apply(matrix(1:4, 2), 1, quote(sum)))
print(vapply(1:2, quote(sqrt), 0))
print(mapply(quote(rep), 1:2, 2:1))
print(outer(1:2, 1:2, quote(paste)))
print(Filter(quote(is.numeric), list(1, "a")))
#-- symbol-callback-not-found
lapply(1, quote(noFun))
#-- callback-before-arguments-map
f <- 1; Map(f, { f <- sum; 2 })
#-- callback-before-arguments-filter
f <- 1; Filter(f, { f <- is.na; 2 })
#-- callback-before-arguments-reduce
f <- 1; Reduce(f, 1:2, init = { f <- sum; 0 })
#-- callback-forcing-order
p <- function(s, v) { cat(s, ""); v }
print(Reduce(p("f", sum), p("x", 1:3), init = p("i", 0), right = p("r", FALSE), accumulate = p("a", FALSE)))
print(Reduce(p("f", sum), p("x", list()), init = p("i", 0), right = p("r", FALSE), accumulate = p("a", FALSE)))
print(Reduce(3, list()))
print(Filter(p("f", is.numeric), p("x", list(1, "a"))))
print(Map(p("f", sum), p("a", 1:2), p("b", 3:4)))
e <- new.env(); e$x <- 4
print(eapply(p("e", e), p("F", sqrt), all.names = p("a", FALSE), USE.NAMES = p("u", TRUE)))
f <- function(x) 9
print(eapply({ f <- sqrt; e }, quote(f)))
#-- callback-before-env-eapply
e <- new.env(); e$x <- 4; eapply({ f <- sqrt; e }, quote(f))
#-- non-function-before-argument-error
f <- function(e) tryCatch(e, error = function(err) cat("Error:", conditionMessage(err), "\n"))
f(Map(3, stop("x")))
f(Filter(3, stop("x")))
f(Reduce(3, 1, init = stop("x")))
f(eapply(stop("x"), 3))
#-- argument-error-map
Map(sum, stop("x"))
#-- argument-error-filter
Filter(sum, stop("x"))
#-- argument-error-reduce
g <- function() Reduce(sum, stop("x")); g()
#-- outer-masking-function
sum <- prod; print(outer(3, 2, quote(sum))); print(outer(3, 2, "sum"))
f <- paste; print(outer(3, 2, quote(f)))
#-- outer-null-binding-passed-over
sum <- NULL; print(outer(1, 1, sum))
#-- outer-null-name-not-found
x <- NULL; outer(1, 1, x)
#-- na-named-function
`NA` <- function(x) 17; print(sapply(1, NA_character_))
#-- do-call-na
do.call(NA_character_, list(1))
