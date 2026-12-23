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
