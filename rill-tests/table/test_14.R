# Rill corpus: tables and arrays in less common calls: other arguments of head() and tail(), factors and dates in
# outer(), xtabs() with NAs and past the integers, addmargins()' functions and names, sweep() by a comparison, scale() of
# integers and of large numbers, names beside dimnames, dimnames that are all NULL, ftable()'s arguments. Each case runs in
# a fresh R session; its recorded output is test_14.out.json (run.py --regen).
#-- head-more
head(1:5, 2, keepnums = FALSE)
tail(data.frame(x = 1:4), 2, drop = FALSE)
head(1:5, foo = 1)
m <- matrix(1:4, 2)
tail(m, 1, keepnums = FALSE)
tail(m, 1, FALSE)
tail(m, 1, keepnums = TRUE)
tail(table(1:2, 1:2), 1, keepnums = FALSE)
#-- head-fraction-refused
tail(table(1:2, 1:2), 1.5)
#-- outer-classed
as.vector(outer(table(1:2), factor("a"), paste))
as.vector(outer(table(1:2), as.Date("2020-01-01")))
outer(table(1:2), factor("a"), paste)
outer(as.Date("2020-01-01") + 0:1, table(c(3, 3, 5)))
#-- xtabs-subset-na
x <- 1:2
y <- 2:1
xtabs(~x, subset = c(TRUE, NA), addNA = TRUE)
xtabs(~x, subset = c(TRUE, NA))
xtabs(~x + y, subset = c(NA, TRUE), addNA = TRUE)
xtabs(y ~ x, subset = c(NA, TRUE), addNA = TRUE)
f <- factor(c("a", "b"))
xtabs(~f, subset = c(TRUE, NA), addNA = TRUE)
#-- response-on-the-right
x <- 1:2
y <- 2:1
xtabs(x ~ x + y)
f <- function() xtabs(x ~ x + y)
f()
g <- function() xtabs(x ~ y + x)
g()
#-- sums-past-integers
k <- c(1, 1)
y <- c(2147483647L, 1L)
xtabs(y ~ k)
as.vector(xtabs(y ~ k) + 1L)
margin.table(matrix(c(1L, 1L, 2147483647L, 1L), 2), 2) + 1L
typeof(xtabs(y ~ c(1, 2)))
#-- sums-of-nothing
margin.table(matrix(1, 0, 2), 1)
margin.table(matrix(1L, 0, 2), 1)
margin.table(matrix(1, 0, 2), 2)
#-- xtabs-call-order
d <- data.frame(p = c(1, NA, 2), q = c("a", "b", NA))
summary(xtabs(data = d, formula = ~p + q))$call
summary(xtabs(addNA = TRUE, data = d, ~p + q))$call
summary(xtabs(drop.unused.levels = TRUE, addNA = FALSE, na.rm = TRUE, data = d, formula = ~p + q))$call
summary(xtabs(~p + q, d, p > 0))$call
#-- callback-values
u <- table(A = c("a", "b", "a"), B = c("x", "y", "y"))
f <- function(z) { cat(typeof(z), names(z), "\n"); 1 }
addmargins(u, 1, f)
addmargins(u, 1:2, f, quiet = TRUE)
g <- function(z) z["a"]
addmargins(u, 1, g)
addmargins(table(1:2, 1:2), 1, is.integer)[3, 1]
h <- function(z) { cat(typeof(z), names(z), class(z), "\n"); 1L }
addmargins(table(c(3, 3, 5)), 1, h)
#-- callback-long-name
u <- table(A = c("a", "b", "a"), B = c("x", "y", "y"))
addmargins(u, 1, function(z) { z[1] <- 9L; sum(z) })
addmargins(u, 1, function(z) sum(z) / length(z) + max(z) * min(z) - sum(z^2) + mean(z) * var(z))
#-- margin-names
t <- table(1:2, 1:2)
rownames(addmargins(t, 1, list(A = list(a = sum, b = mean))))
rownames(addmargins(t, 1, list(A = list(sum, mean))))
rownames(addmargins(t, 1, list(list(a = sum, b = mean))))
rownames(addmargins(t, 1, list(list(sum, mean))))
rownames(addmargins(t, 1, list(A = sum)))
rownames(addmargins(t, 1, list(sum)))
fs <- list(sum, mean)
dimnames(addmargins(t, FUN = fs, quiet = TRUE))
fs <- list(p = sum, mean)
dimnames(addmargins(t, FUN = fs, quiet = TRUE))
fs <- list(A = list(a = sum, b = mean))
rownames(addmargins(t, 1, fs))
colnames(addmargins(t, 2, list(function(z) 1)))
#-- sweep-comparison
t <- table(A = c("a", "b", "a"), B = c("x", "y", "y"))
for (op in c(">", ">=", "<", "<=", "==", "!=", "&", "|")) print(class(sweep(t, 1, 0, op)))
attributes(sweep(t, 1, 0, ">"))
attributes(sweep(t, 1, 2, "%%"))
attributes(sweep(t, 1, 2, pmax))
sweep(t, 2, c(1, 2), ">=")
#-- scale-infinite
as.vector(scale(c(1e200, 2e200)))
scale(c(1e200, 2e200), center = FALSE)
scale(c(Inf, 1))
#-- scale-integer
typeof(scale(1:3, center = 1L, scale = FALSE))
typeof(scale(c(TRUE, FALSE), center = 1L, scale = FALSE))
typeof(scale(1:3, center = 1, scale = FALSE))
typeof(scale(1:3, center = FALSE, scale = 2L))
scale(1:3, center = 1L, scale = 2L)
typeof(attr(scale(1:3, center = 1L), "scaled:center"))
typeof(attr(scale(1:3, center = FALSE, scale = 2L), "scaled:scale"))
#-- scale-integer-past-refused
scale(c(-2147483647L, 1L), center = 1L)
#-- scale-attributes
z <- scale(1:3)
attr(z[], "scaled:center")
z[, 1]
m <- matrix(1:4, 2)
m[] <- scale(1:4)
m
z[] <- 0
z
attributes(z + 1)
attributes(1:3 + z)
#-- large-counts
summary(as.table(matrix(c(1, 2, 3, 5) * 1e200, 2)))$p.value
summary(as.table(matrix(c(1, 2, 3, 5) * 1e154, 2)))$statistic
summary(as.table(matrix(-c(1, 2, 3, 5), 2)))$p.value
#-- one-element-by-matrix
t <- table(1:2, 1:2)
a <- array(1:8, c(2, 2, 2))
tryCatch({ t[[cbind(1, 2)]] <- 7; t }, error = function(e) conditionMessage(e))
tryCatch({ a[[cbind(1, 2, 1)]] <- 7L; a }, error = function(e) conditionMessage(e))
tryCatch(t[[cbind(1, 2)]], error = function(e) conditionMessage(e))
t[[matrix(3)]] <- 7
t
#-- empty-label
q <- matrix(1, 1, dimnames = list("", "x"))
tryCatch(q[cbind("", "x")], error = function(e) conditionMessage(e))
tryCatch({ q[cbind("", "x")] <- 7; q }, error = function(e) conditionMessage(e))
#-- perm-empty
m <- matrix(1:4, 2)
aperm(m, integer(0))
aperm(m, character(0))
aperm(table(A = c("a", "b", "a"), B = c("x", "y", "y")), integer(0))
#-- own-names
t <- table(1:2, 1:2)
names(t) <- letters[1:4]
t["b"]
t[["b"]]
t[2:3]
t["zz"]
t[c(TRUE, FALSE)]
names(t)
names(unname(t))
sort(t)
rev(t)
sum(t)
attributes(t[1, ])
a <- array(1:8, c(2, 2, 2))
names(a) <- letters[1:8]
a["c"]
a[["c"]]
#-- own-names-refused
t <- table(1:2, 1:2)
names(t) <- letters[1:4]
sapply(t, identity)
#-- without-dimnames
w <- unname(table(c(3, 3, 5)))
attributes(sort(w))
attributes(rev(w))
attributes(sort(w, decreasing = TRUE))
sort(w)
attributes(rev(unname(table(1))))
attributes(w[2:1])
attributes(w[1])
w[-1]
w[2:1]
#-- quantile-no-names-refused
quantile(table(1:2), names = FALSE)
#-- apply-keeps-tables
t <- table(1:2, 1:2)
class(apply(t, 1, table, simplify = FALSE)[[1]])
apply(t, 1, function(z) table(z), simplify = FALSE)
class(apply(t, 1, sum, simplify = 1))
class(apply(t, 1, sum, simplify = TRUE))
#-- array-titles
x <- 1:2
r <- sapply(1:2, function(i) table(x), simplify = "array")
attributes(r)
attributes(mapply(function(i) table(x), 1:2, SIMPLIFY = "array"))
attributes(sapply(c("p", "q"), function(i) table(Q = x), simplify = "array"))
attributes(sapply(1:2, function(i) array(x, 2, dimnames = list(A = c("a", "b"))), simplify = "array"))
names(dimnames(sapply(1:2, function(i) table(x))))
#-- null-dimnames
a <- array(1:8, c(2, 2, 2), dimnames = list(NULL, NULL, NULL))
b <- array(1:8, c(2, 2, 2), dimnames = list(c("a", "b"), NULL, NULL))
c <- array(1:8, c(2, 2, 2), dimnames = list(A = NULL, B = NULL, C = NULL))
length(dimnames(aperm(a)))
length(dimnames(a[, , ]))
length(dimnames(a[, , 1]))
length(dimnames(a[, , integer(0)]))
length(dimnames(a[, 1, , drop = FALSE]))
dimnames(apply(a, 1:2, sum))
dimnames(apply(b, 2:3, sum))
dimnames(margin.table(a, 1:2))
dimnames(margin.table(a, 1))
dimnames(colSums(a))
dimnames(colSums(b))
dimnames(rowSums(a, dims = 2))
dimnames(c[, , 1])
dimnames(c[1, , ])
dimnames(c[, , ])
margin.table(a, 1)
margin.table(a, 1:2)
#-- ftable-formula-na
d <- data.frame(x = 1:2, y = c(1, NA))
ftable(y ~ x, d)
ftable(x ~ y, d)
ftable(y ~ x, data.frame(x = factor(c("a", "b")), y = c(NA, 1)))
ftable(y ~ x, data.frame(x = 1:2, y = 1:2, z = c(NA, 1)))
#-- ftable-names
x <- 1:2
y <- 2:1
ftable(a = 1:2, b = 1:2)
ftable(a = 1:2, 3:4)
ftable(1:2, b = 1:2)
ftable(a = 1:2, b = 1:2, c = 1:2)
ftable(a = 1:2, b = 1:2, row.vars = 2)
ftable(x, b = y)
ftable(x, y, row.vars = 2)
ftable(y = table(A = c("a", "b", "a"), B = c("x", "y", "y")))
#-- ftable-vars
t <- table(A = c("a", "b", "a"), B = c("x", "y", "y"))
tryCatch(ftable(t, row.vars = "bad"), error = function(e) conditionMessage(e))
tryCatch(ftable(t, col.vars = "bad"), error = function(e) conditionMessage(e))
tryCatch(ftable(t, row.vars = 3), error = function(e) conditionMessage(e))
tryCatch(ftable(t, row.vars = 0), error = function(e) conditionMessage(e))
tryCatch(ftable(table(1:2, 1:2), row.vars = "bad"), error = function(e) conditionMessage(e))
#-- ftable-print-refused
print(ftable(table(1:2, 1:2)), quote = TRUE)
#-- functions-keep-class
x <- 1:2
y <- 1:2
attributes(sin(xtabs(~x + y)))
class(cos(unname(table(1:2, 1:2))))
class(atan(addmargins(table(1:2, 1:2))))
#-- own-scale-refused
scale.integer <- function(x, ...) 42
as.vector(scale(1:3))
#-- own-aperm-refused
aperm.matrix <- function(a, ...) 42
as.vector(aperm(matrix(1:3)))
#-- own-ftable-refused
ftable.data.frame <- function(x, ...) 42
ftable(data.frame(x = 1:2, y = 1:2))
#-- own-implicit-refused
scale.numeric <- function(x, ...) 43
as.vector(scale(matrix(c(1.5, 2))))
#-- zero-print-refused
t <- table(1:2, 1:2)
t[1, 1] <- NA
print(t, zero.print = ".")
#-- zero-print-column-refused
print(table(factor(c("a", "a"), c("a", "b")), factor(c("x", "x"), c("x", "y"))) * 10L, zero.print = ".")
#-- apply-row-names
m <- matrix(1:4, 2)
apply(m, 2, table)
apply(matrix(c(1, 2, 2, 1), 2), 2, table)
apply(m, 2, function(v) structure(v, names = v))
attributes(apply(m, 2, function(v) c(table(v))))
#-- own-head-refused
head.matrix <- function(x, ...) 42
head(matrix(1:4, 2))
#-- own-tail-refused
tail.default <- function(x, ...) 42
tail(5:9)
#-- head-x-later-refused
tail(2, x = 5:9)
#-- ftable-subset-refused
ftable(a ~ b, data.frame(a = 1:2, b = 1:2), subset = b == 1)
#-- tail-keepnums
t <- table(1:2, 1:2); t["1", "2"] <- 5L; tail(data.frame(x = 1:3), 2, FALSE); tail(t, 1, TRUE); tail(t, 1, keepnums = FALSE)
#-- assignment-by-null-refused
t <- table(1:2, 1:2); tryCatch(t[[names(t)[1]]] <- 9, error = function(e) cat(conditionMessage(e), "\n")); t
#-- scale-of-both
x <- scale(1:3, scale = FALSE); y <- scale(1:3, center = FALSE); attributes(x + y); attributes(y + x); z <- scale(1:3); z * x; -x + z; attributes(y / z)
#-- parallel-of-no-rows
m <- matrix(numeric(0), 0, 2); sweep(m, 2, 1:2, pmin); pmin(m, m); pmin(m, 1); pmax(matrix(numeric(0), 2, 0), 2); pmin(numeric(0), matrix(1:4, 2)); pmin(c(a = 1)[0], 1)
#-- ftable-exclude-refused
ftable(c(0, 1), c(1, 2), exclude = c(0, 99))
#-- ftable-dnn-refused
ftable(1:2, 2:1, dnn = c("A", "B"))
#-- ftable-use-na-refused
suppressWarnings(ftable(a = c(1, NA, 1), b = 1:3, useNA = "ifany"))
#-- tail-third-argument-refused
tryCatch(tail(table(c(1, 2, 1), c("p", "q", "q")), n = 1, "z"), error = function(e) cat(conditionMessage(e), "\n"))
#-- tail-third-argument-frame-refused
tryCatch(tail(data.frame(x = 1:3), n = 1, "z"), error = function(e) cat(conditionMessage(e), "\n"))
#-- head-of-nothing-refused
tryCatch(head(), error = function(e) cat(conditionMessage(e), "\n"))
#-- a-flat-table-without-a-subscript-refused
f <- ftable(Titanic, row.vars = 1:2)
print(names(attributes(f[])))
#-- a-flat-table-by-rows
f <- ftable(Titanic, row.vars = 1:2)
print(f[1:2, ])
print(f[, 1:2])
print(f[3, 2])
