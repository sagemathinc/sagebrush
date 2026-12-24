#-- tapply-list-results
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
f <- function(x) if (x[1] == 1) list(1) else 2
r <- tapply(1:2, 1:2, f); r; dim(r); names(r); r[[2]]
r <- tapply(1:3, list(c(1, 1, 2), c(1, 2, 2)), f); r; attributes(r)
r <- tapply(1:2, list(k = c("u", "v")), function(x) list(x)); r; dim(r)
r <- tapply(1:2, factor(1:2, levels = 1:3), f); r
m(tapply(1:2, 1:2, function(x) if (x == 1) list("a") else as.Date(3)))
m(tapply(1:2, 1:2, function(x) if (x == 1) list(NULL) else factor("z")))
m(tapply(1:2, 1:2, function(x) data.frame(a = x)))
m(tapply(1:2, 1:2, function(x) structure(list(x), class = "q")))
m(tapply(1:3, list(c(1, 1, 2), c(1, 2, 2)), function(x) list(x[1]), default = 0))
#-- tapply-list-results-longer
r <- tapply(1:2, 1:2, function(x) if (x == 1) list(1) else c(2, 3)); r; dim(r)
r <- tapply(1:2, 1:2, function(x) list(x), simplify = FALSE); dim(r)
#-- tapply-missing-arguments
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
m(tapply()); m(tapply(1)); m(tapply(1, FUN = sum)); m(tapply(stop("x"))); m(tapply(1, FUN = stop("f")))
m(tapply(INDEX = 1)); m(tapply(INDEX = 1, FUN = sum)); m(tapply(INDEX = stop("i"), FUN = stop("f"))); m(tapply(INDEX = stop("i")))
#-- tapply-missing-index
tapply(1)
#-- tapply-missing-x
tapply(INDEX = 1)
#-- tapply-options-stop
tapply(1:3, 1:3, mean, simplify = stop("s"))
#-- tapply-options-stop-default
tapply(1:3, 1:3, mean, default = stop("d"))
#-- tapply-no-columns
d <- data.frame(row.names = 1:2)
f <- function(v) { cat("called\n"); 1 }
tapply(d, 1:2, f); tapply(d, 1:2, f, default = 0); tapply(d, 1:2, f, default = "z")
r <- tapply(d, c("a", "b"), f, simplify = FALSE); r; dim(r)
