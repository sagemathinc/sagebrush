# Rill corpus: tables of logicals, empty tables, tables without their dim or dimnames, and summary()'s value in
# !, rev(), rep(), unname(), outer(), is.vector() and [<-. Each case runs in a fresh R session; its recorded output is
# test_12.out.json (run.py --regen).
#-- not-logical
x <- as.table(matrix(c(TRUE, FALSE, NA, TRUE), 2))
!x
!!x
attributes(!x)
sum(!x, na.rm = TRUE)
#-- not-logical-one
x <- table(c("a", "b", "a")) == 1
!x
attributes(!as.table(array(c(TRUE, FALSE), 2)))
#-- not-counts
x <- xtabs(~ a + b, data.frame(a = c("p", "q", "p"), b = c("u", "v", "v")))
!x
attributes(!x)
!(x > 0)
#-- empty
e <- table(character(0))
rev(e)
attributes(rev(e))
rep(e, 2)
rep(times = 2, x = e)
attributes(rep(e, 2))
sort(e)
#-- empty-rep-length-refused
rep(table(character(0)), length.out = 3)
#-- empty-outer
e <- table(character(0))
outer(e, 1:2)
attributes(outer(e, 1:2))
#-- no-dimnames
u <- table(c("a", "b", "a"))
dimnames(u) <- NULL
u
attributes(u)
rev(u)
attributes(rev(u))
rep(u, 2)
sort(u)
u * 2L
u == 1
!u
unname(u)
prop.table(u)
is.table(u)
#-- no-dimnames-two
v <- table(1:2, 1:2)
dimnames(v) <- NULL
v
t(v)
v[1, 2] <- 5L
v
apply(v, 1, sum)
addmargins(v)
#-- no-dimnames-again
u <- table(c("a", "b", "a"))
dimnames(u) <- NULL
dimnames(u) <- list(c("x", "y"))
u
u["x"]
#-- no-dimnames-print
u <- unname(table(c("a", "b", "a"), c("x", "y", "y")))
u / 3
u * 100000L
print(u, zero.print = ".")
print(u / 3, right = TRUE)
as.table(u)
unname(as.table(matrix(1:22, 11)))
unname(as.table(matrix(c(1.5, NA, 22, NaN), 2)))
#-- no-dimnames-three
u <- unname(table(c("a", "b", "a"), c("x", "y", "y"), c("u", "u", "v")))
u
u / 3
sum(u)
rev(u)
u * 2L
as.table(u)
u[] <- 1:2
u
#-- one-dimnames
x <- table(A = c("a", "b", "a"), B = c("x", "y", "y"))
dimnames(x) <- list(NULL, c("p", "q"))
x
x / 3
dimnames(x) <- list(c("p", "q"), NULL)
x / 3
dimnames(x) <- list(A = NULL, B = NULL)
x / 3
attributes(x)
#-- xtabs-three
x <- xtabs(~ a + b + c, data.frame(a = c("p", "q", "p"), b = c("u", "v", "v"), c = c("x", "x", "y")))
sum(x)
max(x)
mean(x)
order(x)
which.max(x)
range(x)
x * 2
prop.table(x, 3)
apply(x, 3, sum)
#-- replace-all
x <- table(A = c("a", "b", "a"), B = c("x", "y", "y"), C = c("u", "u", "v"))
x[] <- 0
x
x[] <- 1:8 / 2
x
a <- array(1:8, c(2, 2, 2))
a[] <- "a"
a
tryCatch(a[] <- character(0), error = function(e) conditionMessage(e))
#-- unname-order
attributes(unname(prop.table(table(c("a", "b", "a")))))
#-- lost-dim-subscripts
x <- table(c("a", "b", "a"))
x["q"] <- 5L
tryCatch(x[[1, 1]] <- 1L, error = function(e) conditionMessage(e))
#-- no-dimnames-refused
u <- table(c("a", "b", "a"))
dimnames(u) <- NULL
u[1]
#-- lost-dim-vector
x <- table(c("a", "b", "a"))
x["q"] <- 5L
is.vector(x)
is.vector(x, "integer")
is.vector(table(1:2))
is.vector(c(x))
#-- lost-dim-tail-refused
x <- table(c("a", "b", "a"))
x["q"] <- 5L
tail(x, 1)
#-- subscripts-two
a <- array(1:8, c(2, 2, 2))
tryCatch(a[1, 1] <- 1L, error = function(e) conditionMessage(e))
tryCatch(a[1, ] <- 1L, error = function(e) conditionMessage(e))
tryCatch(a[1, 1, 1, 1] <- 1L, error = function(e) conditionMessage(e))
tryCatch(a[[1, 1]] <- 1L, error = function(e) conditionMessage(e))
tryCatch(a[[1, 1, 1, 1]] <- 1L, error = function(e) conditionMessage(e))
a[2, 2, 2] <- 0L
a[[1, 1, 1]] <- 9L
a[, , 2]
a[, , 1]
#-- summary-outer
s <- summary(c(1, 2, 4))
outer(s, 1:2)
1:2 %o% s
s %o% s
#-- summary-unname
s <- summary(c(1, 2, 4))
unname(s)
names(s) <- NULL
s
#-- outer-titles
x <- matrix(1:4, 2, dimnames = list(a = NULL, b = NULL))
attributes(outer(x, 1:2))
attributes(outer(1:2, x, "+"))
#-- filter-table
x <- table(c("a", "a", "b", "b", "c"))
Filter(function(n) n > 1, x)
as.data.frame(Filter(function(n) n > 1, x))
Filter(function(n) FALSE, x)
Filter(function(n) n == 1, x)
Filter(function(n) c(TRUE, TRUE), x)
Filter(function(n) n > 0, table(c(1, 1, 2), c("u", "v", "v")))
#-- addmargins-unnamed
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))
addmargins(m, 1)
dimnames(addmargins(m, 1))
addmargins(m)
addmargins(matrix(1:4, 2), 2)
addmargins(array(1:8, c(2, 2, 2)), 3)
attributes(addmargins(array(1:8, c(2, 2, 2)), 1))
#-- marginsums-vector
marginSums(1:3)
margin.table(c(a = 1.5, b = 2))
margin.table(table(c("a", "b", "a")))
tryCatch(margin.table(c(TRUE, NA)), error = function(e) conditionMessage(e))
