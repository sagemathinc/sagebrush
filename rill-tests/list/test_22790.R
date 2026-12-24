# Rill corpus: unlist() of lists whose names are all empty.  Recorded on R 4.5.3.
#-- unlist-empty-names
x <- list(1, a = 2)[1]; names(x); names(unlist(x)); unlist(x); unlist(x) + 1; paste(unlist(x)); names(unlist(list(1, 2)))
e <- function(x) { names(x) <- rep("", length(x)); x }; M <- function(x) print(names(x))
M(unlist(e(list(1, "a", TRUE)))); M(unlist(list(e(list(1, 2)), 3))); M(unlist(e(list(list(1), 3)))); M(unlist(list(3, e(list(e(list(NULL)))))))
M(unlist(e(list(NULL, 3)))); M(unlist(e(list(NULL)))); M(unlist(e(list(1, 2)), use.names = FALSE)); M(unlist(list(b = e(list(1, 2)))))
M(unlist(e(list(1:3)))); M(unlist(e(list(c(a = 1), 2)))); M(unlist(lapply(e(list(1, 2)), class))); M(unlist(list(1, 2, list(3))))
M(unlist(list(list(a = 1)[-1], 1))); M(unlist(list(1, list(list(a = 1)[-1])))); M(unlist(list(list(a = 1)[-1])))
#-- c-empty-named
M <- function(x) print(names(x)); n0 <- list(a = 1)[-1]; v0 <- c(a = 1)[-1]
M(c(n0, 1)); M(c(1, n0)); M(c(n0, n0)); M(c(n0, list(2))); M(c(n0, NULL)); print(c(n0, 1)); print(c(n0)); M(c(v0, list(2)))
M(c(a = n0, 1)); M(c(a = list(), 1)); M(append(n0, 1)); M(c(list(1), 2)); M(c(a = NULL, list(1))); M(c(list(1), a = NULL)); M(c(NULL, a = NULL, list(1)))
