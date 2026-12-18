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
