# Rill corpus: eigen() of symmetric matrices (lib/_rill/mat.py), against R 4.5.3: values, and for sizes 1 and 2
# the eigenvectors with LAPACK's signs.
# Each case runs in a fresh R session; its recorded output is test_21.out.json (run.py --regen).
#-- eigen-intro
Sm <- matrix(c(2, 1, 1, 2), nrow = 2); ev <- eigen(Sm); ev; evals <- eigen(Sm)$values; evals; eigen(Sm)
evals <- eigen(Sm, only.values = TRUE)$values; evals; eigen(Sm, only.values = TRUE)
#-- eigen-list
ev <- eigen(matrix(c(2, 1, 1, 2), 2)); class(ev); names(ev); length(ev); ev[[1]]; ev[["vectors"]]; ev$vec; ev$values[1]
ev$vectors %*% diag(ev$values) %*% t(ev$vectors)
#-- eigen-signs-2x2
eigen(matrix(c(-2, 1, 1, -2), 2)); eigen(matrix(c(1, 2, 2, 1), 2)); eigen(matrix(c(0, 1, 1, 0), 2)); eigen(matrix(c(0, -2, -2, 0), 2))
eigen(matrix(c(-0.51, -1.568, -1.568, 0.416), 2)); eigen(matrix(c(-1.846, -0.636, -0.636, 0), 2)); eigen(matrix(c(0.444, 1.117, 1.117, -1.318), 2))
#-- eigen-signs-diagonal
eigen(diag(2)); eigen(matrix(0, 2, 2)); eigen(matrix(c(5, 0, 0, 3), 2)); eigen(matrix(c(3, 0, 0, 5), 2)); eigen(matrix(c(-3, 0, 0, 5), 2))
eigen(matrix(c(TRUE, FALSE, FALSE, TRUE), 2))
#-- eigen-digits
e <- eigen(matrix(c(0.5, -1, -1, 3), 2)); print(e$values, digits = 17); print(e$vectors, digits = 17)
e <- eigen(matrix(c(1e5, 0.5, 0.5, -1e5), 2)); print(e$values, digits = 17); print(e$vectors, digits = 17)
e <- eigen(matrix(c(1, 1e-17, 1e-17, 2), 2), only.values = TRUE); print(e$values, digits = 17)
e <- eigen(matrix(c(-0.748, 0, 0, -0.789), 2), only.values = TRUE); print(e$values, digits = 17)
print(eigen(matrix(c(2, 1, 1, 2), 2)), digits = 3); eigen(matrix(c(1e70, 1e70, 1e70, 1e70), 2))
#-- eigen-one
eigen(4); eigen(c(a = 3)); eigen(matrix(-2.5, dimnames = list("a", "b")))
#-- eigen-input-kinds
eigen(matrix(c(2L, 1L, 1L, 2L), 2)); eigen(matrix(c(2, 1, 1, 2), 2, dimnames = list(c("a", "b"), c("c", "d"))))
eigen(matrix(c(4, 1, 2, 3), 2), symmetric = TRUE); eigen(matrix(c(2, 1, 5, 2), 2), symmetric = 1)
#-- eigen-arguments
m <- matrix(c(2, 1, 1, 2), 2); eigen(m, only.values = "TRUE"); eigen(m, only.values = 0); eigen(m, symmetric = "TRUE")
eigen(m, sym = TRUE, only = 1); eigen(m, TRUE, TRUE); eigen(m, EISPACK = TRUE); eigen(m, symmetric = "T", only.values = "F")
#-- eigen-split-bound
a <- -0.748; cc <- -0.789
for (f in c(0.9, 1.1)) { b <- f * 2^-53 * sqrt(abs(a)) * sqrt(abs(cc)); print(eigen(matrix(c(a, b, b, cc), 2), only.values = TRUE)$values, digits = 17) }
#-- eigen-larger-refused
eigen(matrix(c(4, 1, 2, 1, 5, 3, 2, 3, 6), 3), only.values = TRUE)
#-- eigen-lazy-arguments
z <- 0; eigen(diag(2), EISPACK = (z <- 1))$values; z; eigen(diag(2), only.values = 1i); eigen(diag(2), symmetric = 1i)$values
for (i in 1:2) { eigen(diag(2), only.values = { cat("forced\n"); TRUE }); cat("after\n") }
for (i in 1:2) { eigen(diag(2), symmetric = { break; TRUE }); cat("after") }; eigen(diag(2), symmetric = invisible(TRUE))
#-- eigen-factor-shape-first
eigen(factor(c("a", "b")))
#-- eigen-values-before-symmetric
eigen(matrix(c(Inf, 0, 0, 2), 2), symmetric = absent)
#-- eigen-forcing-warning
eigen(1, symmetric = as.numeric(c("1", "x"))[1]); with(list(a = 1), eigen(a, symmetric = as.numeric(c("1", "x"))[1]))
#-- eigen-only-values-after-x
eigen(matrix(c(NA, 1, 1, 2), 2), only.values = { cat("forced\n"); TRUE })
#-- eigen-forcing-inner-warnings
eigen(1, only.values = outer(1e20, 1, "%%"))$values; eigen(diag(2), only.values = is.na(mean("a")))$values
with(list(), eigen(1, only.values = outer(1e20, 1, "%%"))$values)
eigen(diag(2), only.values = { as.numeric("x"); eigen(1, only.values = TRUE); TRUE })$values
#-- eigen-forcing-error-with-if
with(list(), eigen(1, symmetric = mean(if (NA) TRUE)))
#-- eigen-forcing-error-with
with(list(a = 1), eigen(a, symmetric = absent))
#-- eigen-forcing-error-with-only-values
with(list(a = 1), eigen(a, only.values = absent))
#-- eigen-nonsymmetric-refused
eigen(matrix(c(2, 1, 1.5, 2), 2))
#-- eigen-range-refused
eigen(matrix(c(3, 1e-300, 1e-300, 3), 2))
#-- eigen-nonsquare
eigen(matrix(1:6, 2))
#-- eigen-vector-nonsquare
eigen(1:4)
#-- eigen-empty
eigen(matrix(numeric(0), 0, 0))
#-- eigen-missing-values
eigen(matrix(c(NA, 1, 1, 2), 2))
#-- eigen-infinite-values
eigen(matrix(c(Inf, 1, 1, 2), 2), only.values = NA)
#-- eigen-character
eigen(matrix(c("1", "2", "2", "1"), 2))
#-- eigen-factor
eigen(factor(1))
#-- eigen-only-values-invalid
eigen(matrix(c(2, 1, 1, 2), 2), only.values = "yes")
#-- eigen-only-values-na
eigen(matrix(c(2, 1, 1, 2), 2), only.values = NA)
#-- eigen-unused-argument
eigen(matrix(c(2, 1, 1, 2), 2), foo = 1)
#-- eigen-forcing-deep-recursion
f <- function(n) { if (n == 0) return(1); eigen(1, only.values = f(n - 1) > 0)$values }
f(600)
g <- function(n) { if (n == 0) return(TRUE); eigen(1, symmetric = g(n - 1))$values > 0 }
g(600)
#-- eigen-called-by-builtin
tryCatch(outer(NA_real_, 1, eigen), error = function(e) 42)
tryCatch(sapply(NA_real_, eigen), error = function(e) 42)
tryCatch(lapply(list(NA_real_), eigen), error = function(e) 42)
tryCatch(mapply(eigen, NA_real_), error = function(e) 42)
tryCatch(Map(eigen, NA_real_), error = function(e) 42)
tryCatch(Reduce(function(a, b) eigen(b), list(1, NA_real_)), error = function(e) 42)
tryCatch(Reduce(eigen, list(NA_real_, 1)), error = function(e) 42)
tryCatch(Filter(function(x) eigen(x)$values > 0, list(1, NA_real_)), error = function(e) 42)
tryCatch(do.call(eigen, list(NA_real_)), error = function(e) 42)
tryCatch(do.call("eigen", list(NA_real_)), error = function(e) 42)
tryCatch(apply(matrix(NA_real_), 1, eigen), error = function(e) 42)
tryCatch(tapply(NA_real_, 1, eigen), error = function(e) 42)
tryCatch(match.fun("eigen")(NA_real_), error = function(e) 42)
tryCatch(sapply(1, eigen, only.values = NA), error = function(e) 42)
tryCatch(lapply(1, eigen, symmetric = stop("s")), error = function(e) 42)
tryCatch(mapply(eigen, 1, only.values = "x"), error = function(e) 42)
tryCatch(do.call(eigen, list(1, only.values = NA)), error = function(e) 42)
lapply(2, eigen, only.values = TRUE)
#-- eigen-called-by-builtin-values
mapply(function(v) eigen(v)$values, c(2, 3))
Reduce(function(a, b) a + eigen(b, only.values = TRUE)$values, 1:3, 0)
Filter(function(x) eigen(x)$values > 1, list(1, 2, 3))
apply(matrix(c(1, 2), 2), 1, function(v) eigen(v)$values)
do.call(eigen, list(matrix(c(2, 1, 1, 2), 2), only.values = TRUE))
vapply(c(2, 3), function(v) eigen(v)$values, 1)
#-- eigen-outer-result-length
tryCatch(outer(1, 1, eigen), error = function(e) 42)
tryCatch(outer(1:2, 1, eigen, only.values = TRUE), error = function(e) 42)
tryCatch(outer(matrix(1), 1, eigen), error = function(e) 42)
tryCatch(outer(1, matrix(1), eigen), error = function(e) 42)
tryCatch(outer(list(1), 1, eigen), error = function(e) 42)
tryCatch(with(list(f = eigen), outer(matrix(1), 1, f)), error = function(e) 42)
tryCatch(with(list(), { f <- eigen; outer(matrix(1), 1, f) }), error = function(e) 42)
`dim<-.eigen` <- function(x, value) stop("dimension rejected")
tryCatch(outer(1, 1, eigen), error = function(e) 42)
#-- eigen-aggregate-fun
tryCatch(aggregate(c(7, 8, 9), list(c(1, 2, 2)), eigen), error = function(e) 42)
tryCatch(aggregate(x ~ g, data.frame(x = c(7, 8, 9), g = c(1, 2, 2)), eigen), error = function(e) 42)
marker <- 0
tryCatch(aggregate(8:9, list(c(1, 1)), eigen, EISPACK = { marker <<- 1; TRUE }), error = function(e) 42)
tryCatch(aggregate(8:9, list(c(1, 1)), eigen, only.values = { marker <<- 1; TRUE }), error = function(e) 42)
marker
#-- eigen-aggregate-fun-rebound
eigen <- sum
aggregate(data.frame(x = 7:9), list(g = c(1, 2, 2)), FUN = "eigen")
