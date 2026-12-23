# as.table(), is.table() and `dimnames<-` of a table, a matrix and an array, tables of three factors and more, tables
# without factor names, and tables of strings and of TRUE and FALSE (R 4.5.3).
#-- astable-vector
as.table(1:3)
as.table(c(1.5, 2, NA))
as.table(c(a = 1, b = 2))
as.table(c(a = 1, 2))
as.table(5)
as.table(1:3 / 7)
as.table(c(Inf, -Inf, NaN, 1))
as.table(c(1e10, 1, 1e-5))
#-- astable-names-past-26
as.table(1:28)
names(as.table(1:105))
names(as.table(1:800))[700:710]
dimnames(as.table(matrix(1:60, 30)))
#-- astable-empty
as.table(numeric(0))
dimnames(as.table(numeric(0)))
as.table(matrix(numeric(0), 0, 3))
dimnames(as.table(matrix(numeric(0), 0, 3)))
as.table(array(integer(0), c(2, 2, 0)))
#-- astable-matrix
as.table(matrix(1:6, 2))
as.table(matrix(c(1.5, NA, 3, 4), 2))
as.table(cbind(a = 1:3, b = 4:6))
as.table(rbind(a = c(x = 762, y = 327), b = c(484, 239)))
#-- astable-matrix-dimnames
as.table(matrix(1:6, 2, dimnames = list(c("r", "s"), NULL)))
as.table(matrix(1:6, 2, dimnames = list(NULL, c("x", "y", "z"))))
as.table(matrix(1:6, 2, dimnames = list(g = c("r", "s"), NULL)))
as.table(matrix(1:6, 2, dimnames = list(g = NULL, h = NULL)))
as.table(matrix(1:4, 2, dimnames = list(c("a", NA), c("", "b"))))
as.table(matrix(1:4, 2, dimnames = list(c("a", "long name"), c("very long name", "b"))))
#-- astable-one-extent
as.table(array(1:3, 3))
as.table(array(1:3, 3, dimnames = list(c("a", "b", "c"))))
as.table(array(1:3, 3, dimnames = list(q = c("a", "b", "c"))))
#-- astable-three-extents
as.table(array(1:8, c(2, 2, 2)))
as.table(array(1:12, c(2, 3, 2), dimnames = list(sex = NULL, NULL, z = c("u", "v"))))
as.table(array(1:8, c(2, 2, 2), dimnames = list(NULL, NULL, c(NA, "z"))))
#-- astable-four-extents
as.table(array(1:16, c(2, 2, 2, 2)))
as.table(array(1:16, c(2, 2, 2, 2), dimnames = list(a = NULL, b = NULL, NULL, d = c("x", "y"))))
#-- astable-slices-missing
as.table(array(c(NA, NA, NA, NA, 1, 2, 3, 100), c(2, 2, 2)))
as.table(array(c(1.5, NA, NaN, Inf, -Inf, 1e10, 0, 3), c(2, 2, 2)))
#-- astable-logical
as.table(matrix(c(TRUE, FALSE, NA, TRUE), 2))
as.table(array(c(TRUE, FALSE, NA), 3))
as.table(array(c(TRUE, TRUE, FALSE, NA), c(1, 2, 2), dimnames = list(a = NULL, b = NULL, c = NULL)))
print(as.table(matrix(c(TRUE, FALSE), 1)), right = TRUE)
sum(as.table(matrix(c(TRUE, FALSE, TRUE, TRUE), 2)))
#-- astable-character
as.table(matrix(c("a", "bbb", "cc", NA), 2))
as.table(matrix(c("a", "bbb", "cc", NA), 2, dimnames = list(p = c("x", "y"), qq = c("u", "v"))))
as.table(array(c("a", "bbb", NA), 3))
as.table(array(c("a", "bbb", NA, "d", "eeeee", "f", "g", "h"), c(2, 2, 2)))
print(as.table(matrix(c("a", "b", "c", "d"), 2)), print.gap = 3)
#-- astable-of-table
as.table(table(c("a", "b", "a")))
as.table(as.table(matrix(1:4, 2)) * 2)
#-- astable-refused-kinds
m <- function(x) tryCatch(as.table(x), error = function(e) cat(conditionMessage(e), "\n"))
m(c("a", "b"))
m(c(TRUE, NA))
m(NA)
m(NULL)
m(list(1, 2))
m(factor(c("a", "b")))
m(as.Date("2024-01-01"))
m(data.frame(a = 1:2, b = 3:4))
m(1i)
m(quote(a))
#-- astable-error
as.table(c("a", "b"))
#-- astable-error-in-function
f <- function(x) as.table(x)
f(1:2)
f("a")
#-- astable-dots-unevaluated
as.table(1:3, stop("no"))
as.table(1:3, 2, foo = nosuch)
#-- astable-is-table
is.table(as.table(1:3))
is.table(table(1:3))
is.table(1:3)
is.table(NULL)
is.table(matrix(1:4, 2))
is.table(list(1))
is.table(summary(c(1, 2, 3)))
sapply(list(1:3, table(1:3)), is.table)
#-- astable-is-table-missing
is.table()
#-- astable-is-table-two
is.table(1, 2)
#-- astable-values
t <- as.table(matrix(1:6, 2))
dim(t)
length(t)
class(t)
typeof(t)
names(t)
dimnames(t)
names(as.table(1:3))
is.array(t)
#-- astable-arith
t <- as.table(matrix(1:6, 2))
t / sum(t)
t * 2
100 * t / sum(t)
round(t / sum(t), 2)
-t
t - t
u <- as.table(array(1:8, c(2, 2, 2)))
u / sum(u)
round(u / 3, 1)
prop.table(u, 3)
#-- astable-chisq
M <- as.table(rbind(c(762, 327, 468), c(484, 239, 477)))
M
dimnames(M) <- list(gender = c("F", "M"), party = c("Democrat", "Independent", "Republican"))
M
M / sum(M)
dimnames(M)
names(dimnames(M))
sum(M)
#-- astable-assign-dimnames
t <- table(c("a", "b", "a"), c("x", "y", "y"))
dimnames(t) <- list(g = c("one", "two"), h = 1:2)
t
names(dimnames(t)) <- c("row", "col")
t
u <- as.table(1:3)
dimnames(u) <- list(k = c("x", "y", "z"))
u
v <- as.table(array(1:8, c(2, 2, 2)))
dimnames(v) <- list(x = c("a", "b"), y = c("c", "d"), z = c("e", "f"))
v
#-- astable-wrap
options(width = 30)
as.table(matrix(1000001:1000020, 2))
as.table(array(1000001:1000020, c(1, 10, 2)))
options(width = 42)
as.table(matrix(1:26, 1))
as.table(matrix(1:26, 1, dimnames = list(r = NULL, c = NULL)))
options(width = 21)
as.table(matrix(letters, 1, dimnames = list(r = NULL, c = NULL)))
#-- astable-print-args
t <- as.table(matrix(c(1, 10, 100, 2, 3, 4, 5, 6), 2))
print(t, right = FALSE)
print(t, print.gap = 3)
print(t, max = 4)
u <- as.table(array(c(1.23456789, 10, 3, 4), c(2, 1, 2)))
print(u, digits = 3)
print(u, right = FALSE)
print(u, print.gap = 3)
#-- astable-table-no-names
table(mtcars$cyl, mtcars$gear, dnn = NULL)
table(mtcars$cyl, mtcars$gear, mtcars$am, dnn = NULL)
#-- astable-table-three
table(mtcars$cyl, mtcars$gear, mtcars$am)
t <- table(cyl = mtcars$cyl, gear = mtcars$gear, am = mtcars$am)
t
dim(t)
prop.table(t, c(1, 3))
table(c(1, NA), c(1, NA), c(1, NA), useNA = "ifany")
#-- astable-factor-name-raw
table("a\\b" = c(1, 1), "c\\d" = c(1, 2))
table("\\" = c(1, 1))
table("\u00e9" = c(1, 1), c = c(1, 2))
as.table(array(1:4, c(1, 2, 2), dimnames = list("a\\b" = NULL, "c" = NULL, "\u00e9" = c("\u00fc", "z"))))
#-- setdimnames-matrix
x <- matrix(1:4, 2)
y <- x
dimnames(x) <- list(c("a", "b"), NULL)
x
y
dimnames(x) <- list(c("a", "b"), c("c", "d"))
x["a", "d"]
names(dimnames(x)) <- c("r", "k")
x
dimnames(x) <- NULL
x
`dimnames<-`(x, list(c("a", "b")))
#-- setdimnames-values
g <- function(v) { x <- matrix(1:4, 2); dimnames(x) <- v; dimnames(x) }
g(list(1:2, c(TRUE, FALSE)))
g(list(c(1.5, 2), c(NA, "b")))
g(list(factor(c("u", "v")), NULL))
g(list(a = character(0), b = c("a", "b")))
g(list(a = c("x", "y")))
g(list(NULL, NULL))
g(list())
#-- setdimnames-array
x <- array(1:3, 3)
dimnames(x) <- list(q = c("a", "b", "c"))
x
names(x)
x <- array(1:8, c(2, 2, 2))
dimnames(x) <- list(c("a", "b"), c("c", "d"), c("e", "f"))
x
dimnames(x) <- list(p = c("a", "b"), q = c("c", "d"), r = c("e", "f"))
x * 2
dimnames(x)
array(1:4, c(1, 2, 2), dimnames = list(a = "x", b = c("y", "z"), c = NULL))
#-- setdimnames-errors
h <- function(x, v) tryCatch({ dimnames(x) <- v; x }, error = function(e) cat(conditionMessage(e), "\n"))
m <- matrix(1:4, 2)
h(m, c("a", "b"))
h(m, list(c("a", "b", "c"), NULL))
h(m, list(NULL, c("a", "b", "c")))
h(m, list(NULL, NULL, NULL))
h(as.table(m), list(c("a", "b"), "c"))
h(1:4, list(letters[1:4]))
h(1:4, "a")
h(list(1, 2), list("a"))
h(factor("a"), list("a"))
h(NULL, list("a"))
h(NULL, NULL)
h(1:2, NULL)
#-- setdimnames-error-call
x <- 1:4
dimnames(x) <- list(letters[1:4])
