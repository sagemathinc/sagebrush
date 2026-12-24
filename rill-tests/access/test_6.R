# Rill corpus: `[` with drop = on vectors, lists, NULL, Dates and matrices with one subscript: the first drop = changes
# nothing, a second one is a subscript.
#-- drop-any-value
x <- c(a = 1, b = 2, c = 3)
x[2, drop = NA]
x[2, drop = "yes"]
x[2, drop = NULL]
x[2, drop = c(TRUE, FALSE)]
x[2, drop = list(1)]
x[2, drop = ]
x[2, drop = c(z = FALSE)]
x[drop = 2]
x[drop = NA]
x[drop = "b"]
x[drop = 99]
x[drop = 3, 2]
x[drop = FALSE, ]
#-- drop-value-evaluated
x <- 1:3
x[{cat("i "); 2}, drop = {cat("d "); TRUE}]
x[drop = {cat("d "); TRUE}, {cat("i "); 2}]
tryCatch(x[2, drop = stop("ran")], error = function(e) conditionMessage(e))
#-- drop-repeated
x <- c(a = 1, b = 2, c = 3)
x[drop = TRUE, drop = TRUE]
x[drop = FALSE, drop = 2]
x[drop = 2, drop = 3]
x[drop = 2, drop = FALSE]
x[drop = , drop = 2]
x[drop = 2, drop = ]
x[drop = , drop = ]
tryCatch(x[2, drop = 1, drop = 2], error = function(e) conditionMessage(e))
tryCatch(x[, drop = 1, drop = 2], error = function(e) conditionMessage(e))
tryCatch(x[drop = 1, 2, drop = 3], error = function(e) conditionMessage(e))
tryCatch(x[drop = 1, drop = 2, drop = 3], error = function(e) conditionMessage(e))
#-- drop-two-subscripts
x <- c(10, 20)
tryCatch(x[1, 2, drop = TRUE], error = function(e) conditionMessage(e))
#-- drop-list-and-null
l <- list(a = 1, b = "u")
l[drop = 2]
l[2, drop = "z"]
l[drop = 1, drop = 2]
tryCatch(l[2, drop = 1, drop = 2], error = function(e) conditionMessage(e))
NULL[1, drop = TRUE]
NULL[drop = TRUE]
NULL[1, drop = 1, drop = 2]
NULL[NULL, drop = 1, drop = 2]
#-- drop-matrix-one-subscript
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))
m[2, drop = TRUE]
m[2, drop = FALSE]
m[drop = TRUE]
m[drop = 1, drop = 2]
m[, drop = FALSE]
#-- drop-date
d <- as.Date(c("2020-01-01", "2020-01-02"))
d[2, drop = TRUE]
d[drop = 2]
tryCatch(d[drop = 1, drop = 2], error = function(e) conditionMessage(e))
#-- drop-difftime
t <- as.difftime(1:2, units = "secs")
t[2, drop = TRUE]
tryCatch(t[drop = 1, drop = 2], error = function(e) conditionMessage(e))
#-- drop-table
x <- table(c(1, 1, 2))
tryCatch(x[1, drop = TRUE, drop = FALSE], error = function(e) conditionMessage(e))
tryCatch(x[drop = 1, drop = 2], error = function(e) conditionMessage(e))
m <- as.table(matrix(1:4, 2))
tryCatch(m[1.9, drop = TRUE, drop = FALSE], error = function(e) conditionMessage(e))
#-- drop-null-any-subscript
NULL[list(1), dro = FALSE]
NULL[list(1), 1]
NULL[list(1), drop = FALSE]
#-- drop-repeated-computed
m <- matrix(1:6, 2)
i <- 1:2
m[1:2, drop = FALSE, drop = 2]
m[i, drop = FALSE, drop = 2]
m[1, drop = TRUE, drop = 2]
NULL[1:2, drop = TRUE, drop = 2]
x <- 1:3
k <- function(v) { cat("ran "); v }
tryCatch(x[k(1), drop = TRUE, drop = k(TRUE)], error = function(e) conditionMessage(e))
m[k(1), drop = FALSE, drop = k(2)]
#-- drop-repeated-forwarded
do.call("[", list(1:3, drop = TRUE, drop = 2))
x <- 1:3
f <- function(...) x[...]
f(drop = FALSE, drop = 2)
tryCatch(f(2, drop = 1, drop = 2), error = function(e) conditionMessage(e))
#-- drop-data-frame
d <- data.frame(a = 1, b = 2)
tryCatch(d[drop = FALSE, drop = TRUE], error = function(e) conditionMessage(e))
tryCatch(d[1, drop = FALSE, drop = TRUE], error = function(e) conditionMessage(e))
tryCatch(d[1, 1, drop = FALSE, drop = TRUE], error = function(e) conditionMessage(e))
#-- drop-forwarded-scaled
cols <- function(x, ..., simplify = FALSE) x[, ..., drop = simplify]
picks <- function(x, ...) x[...]
x <- scale(matrix(1:6, 3))
y <- cols(x, drop = FALSE)
c(dim(y), sum(y^2))
cols(x, drop = TRUE, simplify = TRUE)
picks(x, drop = FALSE, drop = 2)
x[drop = FALSE, drop = ]
x[drop = , drop = ]
picks(x, 1, drop = FALSE, drop = 1)
tryCatch(picks(x, 1, 1, drop = TRUE, drop = FALSE), error = function(e) conditionMessage(e))
x[, drop = FALSE]
#-- drop-forwarded-matrix
cols <- function(x, ..., simplify = FALSE) x[, ..., drop = simplify]
rows <- function(x, ..., simplify = FALSE) x[..., drop = simplify]
m <- matrix(1:6, 3)
cols(m, drop = FALSE)
cols(m, drop = TRUE)
rows(m, drop = FALSE)
rows(m, drop = TRUE)
rows(m, 2, drop = FALSE)
rows(m, 2, drop = TRUE)
tryCatch(rows(m, 1, 1, drop = FALSE), error = function(e) conditionMessage(e))
#-- drop-forwarded-array
cols <- function(x, ..., simplify = FALSE) x[, ..., drop = simplify]
rows <- function(x, ..., simplify = FALSE) x[..., drop = simplify]
a <- array(1:8, c(2, 2, 2))
tryCatch(cols(a, drop = FALSE), error = function(e) conditionMessage(e))
dim(rows(a, 1, 1, drop = FALSE))
rows(a, 1, 1, drop = TRUE)
rows(a, drop = FALSE)
#-- drop-forwarded-factor
picks <- function(x, ...) x[...]
f <- factor(c("a", "b"))
tryCatch(picks(f, 1, drop = TRUE, drop = FALSE), error = function(e) conditionMessage(e))
tryCatch(picks(f, drop = TRUE, drop = 2), error = function(e) conditionMessage(e))
#-- drop-forwarded-factor-computed
cols <- function(x, ..., simplify = FALSE) x[, ..., drop = simplify]
tryCatch(cols(factor(c("a", "b")), drop = FALSE), error = function(e) conditionMessage(e))
#-- drop-forwarded-data-frame
picks <- function(x, ...) x[...]
d <- data.frame(a = 1:2, b = 3:4)
tryCatch(picks(d, 1, drop = TRUE, drop = FALSE), error = function(e) conditionMessage(e))
tryCatch(picks(d, , 1, drop = TRUE, drop = FALSE), error = function(e) conditionMessage(e))
#-- drop-forwarded-data-frame-computed
cols <- function(x, ..., simplify = FALSE) x[, ..., drop = simplify]
tryCatch(cols(data.frame(a = 1:2, b = 3:4), drop = FALSE), error = function(e) conditionMessage(e))
#-- drop-assign-matrix
put <- function(x, ..., value) { x[...] <- value; x }
m <- matrix(1:6, 3)
put(m, 1, drop = 2, value = 9L)
put(m, drop = 2, value = 9L)
put(m, , drop = FALSE, value = 9L)
put(scale(m), 1, drop = 2, value = 9)
tryCatch(put(m, 1, drop = 1, drop = 1, value = 9L), error = function(e) conditionMessage(e))
#-- drop-assign-array
put <- function(x, ..., value) { x[...] <- value; x }
a <- array(1:8, c(2, 2, 2))
put(a, 1, drop = 2, drop = 1, value = 9L)
tryCatch(put(a, 1, drop = 1, value = 9L), error = function(e) conditionMessage(e))
#-- drop-assign-factor
f <- factor(c("a", "b"))
f[drop = 1] <- "b"
f
#-- drop-assign-factor-twice
f <- factor(c("a", "b"))
tryCatch({ f[drop = 1, drop = 2] <- "b"; f }, error = function(e) conditionMessage(e))
#-- drop-assign-data-frame
d <- data.frame(a = 1:2, b = 3:4)
tryCatch({ d[1, 1, drop = FALSE] <- 9L; d }, error = function(e) conditionMessage(e))
#-- drop-assign-difftime
t <- as.difftime(1:2, units = "secs")
tryCatch({ t[drop = 1] <- 9; t }, error = function(e) conditionMessage(e))
#-- assign-difftime-named
t <- as.difftime(1:3, units = "secs")
t[x = 2] <- 9
t
t[i = 1] <- 7
t
#-- drop-twice-unforced
m <- function(v) tryCatch(v, error = conditionMessage)
c <- function(...) { cat("own c\n"); 1 }
for (x in list(factor("a"), as.Date("2024-01-02"), as.difftime(1, units = "days"), data.frame(a = 1), table(1))) {
  print(m(x[drop = -"a", drop = TRUE]))
  print(m(x[1, drop = TRUE, drop = c(1)]))
  print(m(x[{ cat("i\n"); 1 }, drop = TRUE, drop = stop("e")]))
}
#-- drop-twice-runs
m <- function(v) tryCatch(v, error = conditionMessage)
for (x in list(1, matrix(1), list(1), noquote("a"), NULL)) {
  print(m(x[drop = -"a", drop = TRUE]))
  print(m(x[drop = TRUE, drop = { cat("A\n"); TRUE }]))
}
#-- drop-twice-x-computed
m <- function(v) tryCatch(v, error = conditionMessage)
f <- function(...) factor("a")[...]
m(f(drop = { cat("A\n"); 1 }, drop = 2))
f(1, drop = { cat("A\n"); TRUE })
m({ cat("x\n"); factor("a") }[drop = { cat("A\n"); 1 }, drop = 2])
m(stop("x")[drop = 1, drop = 2])
