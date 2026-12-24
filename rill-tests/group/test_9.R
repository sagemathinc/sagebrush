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
#-- tapply-no-columns-other-lengths
w <- function(x) withCallingHandlers(tryCatch(x, error = conditionMessage), warning = function(w) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
z <- data.frame(); r <- data.frame(row.names = 1:3)
w(tapply(z, integer(0), sum)); w(tapply(z, 1:2, sum)); w(tapply(z, factor(character(0), levels = "a"), sum)); w(tapply(r, integer(0), sum)); w(tapply(r, 1:2, sum)); w(tapply(r, 1L, sum)); w(tapply(r, 1:6, sum)); w(tapply(r, list(1:3, 1:3), sum)); w(tapply(r, list(1, integer(0)), sum)); w(tapply(r, 1:3, sum, default = 5))
#-- tapply-empty-index-without-x
m <- function(x) tryCatch(x, error = conditionMessage)
m(tapply(INDEX = list(), FUN = sum)); m(tapply(INDEX = data.frame(), FUN = sum)); m(tapply(INDEX = 1, FUN = sum)); m(tapply(INDEX = list(), FUN = nope)); m(tapply(INDEX = list())); m(tapply(FUN = sum)); m(tapply())
#-- tapply-dates-with-names
tapply(1:2, as.Date(c(a = 1, b = 2)), sum); tapply(1:3, as.Date(c(a = 1, b = 2, c = 1)), sum)
#-- tapply-formula-with-a-variable
x <- data.frame(x = 1:2); g <- 1:2; as.vector(tapply(x, ~ g, sum)); tapply(data.frame(x = 1:2, g = 2:1), ~ g, sum); tapply(x, ~ g + x, nrow); m <- 2:1; tapply(x, ~ m + g, nrow)
g <- c("a", NA); tapply(x, ~ g, sum); g <- as.Date(1:2); tapply(x, ~ g, sum); g <- c(a = 1, b = 2); tapply(x, ~ g, sum); h <- 1:3; suppressWarnings(tapply(x, ~ h, sum))
f <- function(k) { g <- c("s", "t"); tapply(data.frame(x = 1:2), k, sum) }; f(~ g)
#-- tapply-formula-of-a-function
f <- function() { g <- c("s", "t"); tapply(data.frame(x = 1:2), ~ g, sum) }; f()
