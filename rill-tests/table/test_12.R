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
#-- summary-unname-refused
unname(summary(c(1, 2, 4)))
#-- outer-titles
x <- matrix(1:4, 2, dimnames = list(a = NULL, b = NULL))
attributes(outer(x, 1:2))
attributes(outer(1:2, x, "+"))
