#-- simplify-na-factor-level
f <- function(i) matrix(i, 2)
how <- factor(NA, exclude = NULL)
dim(sapply(1:2, f, simplify = how))
dim(mapply(f, 1:2, SIMPLIFY = how))
tryCatch(sapply(1:2, f, simplify = factor(NA)), error = function(e) cat(conditionMessage(e), "\n"))
#-- simplify-na-text
f <- function(i) matrix(i, 2)
T <- function(expr) tryCatch(print(expr), error = function(e) cat(conditionMessage(e), "\n"))
T(dim(sapply(1:2, f, simplify = list(NA_character_))))
T(dim(sapply(1:2, f, simplify = expression(NA_character_))))
T(dim(mapply(f, 1:2, SIMPLIFY = list(NA_character_))))
T(dim(sapply(1:2, f, simplify = list(NA))))
T(dim(sapply(1:2, f, simplify = list(NA_real_))))
#-- class-without-own-length
f <- function(i) structure(i, class = "foo")
sapply(1:2, f)
mapply(f, 1:2)
length.other <- function(x) 9L
dim.other <- function(x) c(3L, 3L)
sapply(1:2, f)
is.list(Reduce(function(a, b) f(unclass(a) + b), 1:3, accumulate = TRUE))
#-- outer-class-without-own-dim
`dim<-.other` <- function(x, value) 99
r <- outer(1, 2, function(x, y) structure(x + y, class = "foo"))
unclass(r)
class(r)
#-- outer-attached-function
attach(list(sum = function(a, b) a - b, prod = 5), warn.conflicts = FALSE)
outer(3, 1, "sum")
outer(3, 1, quote(sum))
outer(3, 1, "prod")
#-- outer-attribute-order-empty
f <- function(x, y) {
  print(names(attributes(x)))
  print(names(attributes(y)))
  x
}
r <- outer(factor("a"), numeric(), f)
r <- outer(numeric(), factor("a"), f)
r <- outer(factor(character()), 1:2, f)
r <- outer(factor(c(q = "a")), numeric(), f)
