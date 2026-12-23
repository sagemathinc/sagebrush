# Rill corpus: grouping: arrays of one dimension as x, index and count, and the order arguments are read in. Each case runs in a fresh R session; its
# recorded output is test_2.out.json (run.py --regen).
#-- order-1
mE <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"))
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
d <- data.frame(a = 1:3, b = 4:6)
mE(tapply(d, 1:2))
mE(tapply(d, 1:6))
mE(tapply(d, list(1:2, 1:2)))
mE(tapply(d, 1, nrow))
mE(tapply(d, c(a = 1), nrow))
mE(tapply(d, "k", nrow))
mE(tapply(d, character(0), nrow))
mE(tapply(d, list(1:2, character(0)), nrow))
mE(tapply(d[0, ], 1:2, nrow))
mE(tapply(d[0, ], character(0), nrow))
#-- order-2
s <- function(t, v) { cat(t, ""); v }
mE <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"))
g <- addNA(factor(c("a", NA, "b", NA)))
d <- data.frame(a = 1:3, b = 4:6)
mE(tapply(1:6, 1:2, sum))
mE(tapply(1:6, list(1:6, 1:2), sum))
mE(tapply(1:6, list(1:2, 1:6)))
mE(tapply(1:6, 1:2))
mE(by(1, rep(list(factor(1, levels = 1:10)), 10), sum))
mE(by(data.frame(a = 1), rep(list(factor(1, levels = 1:10)), 10), nrow))
mE(rowsum(s("x", 1:2), s("g", 1:2), s("r", TRUE), s("n", FALSE)))
mE(rowsum(s("x", d), s("g", 1:2), s("r", TRUE), s("n", FALSE)))
mE(rowsum(s("x", 1:2), s("g", 1:2), s("r", FALSE), s("n", FALSE)))
mE(rowsum(s("x", d), s("g", 1:2), s("r", FALSE), s("n", FALSE)))
#-- order-3
s <- function(t, v) { cat(t, ""); v }
mE <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"))
g <- addNA(factor(c("a", NA, "b", NA)))
d <- data.frame(a = 1:3, b = 4:6)
mE(rowsum(s("x", 1:2), s("g", 1), s("r", FALSE), s("n", FALSE)))
mE(rowsum(s("x", d), s("g", 1), s("r", FALSE), s("n", FALSE)))
mE(rowsum(s("x", "a"), s("g", 1), s("r", FALSE), s("n", FALSE)))
mE(rowsum(s("x", "a"), s("g", 1:2), s("r", FALSE), s("n", FALSE)))
mE(rowsum(s("x", data.frame(a = "u")), s("g", 1), s("r", FALSE), s("n", FALSE)))
mE(rowsum(s("x", data.frame(a = "u")), s("g", 1:2), s("r", FALSE), s("n", FALSE)))
#-- order-4
s <- function(t, v) { cat(t, ""); v }
mE <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"))
g <- addNA(factor(c("a", NA, "b", NA)))
d <- data.frame(a = 1:3, b = 4:6)
mE(rowsum(s("x", d), s("g", c(1, NA)), s("r", TRUE), s("n", FALSE)))
mE(rowsum(s("x", matrix(1:4, 2)), s("g", 2:1), s("r", TRUE), s("n", TRUE)))
mE(rowsum(s("x", matrix("a", 2)), s("g", 2:1), s("r", TRUE), s("n", TRUE)))
mE(rowsum(s("x", TRUE), s("g", 1)))
mE(rowsum(s("x", NULL), s("g", 1)))
mE(rowsum(s("x", list(1)), s("g", 1)))
mE(rowsum(s("x", factor("a")), s("g", 1)))
mE(rowsum("a"))
mE(rowsum(1))
mE(rowsum(d))
mE(rowsum(data.frame(a = "u")))
mE(rowsum(d, c(1, NA), stop("r")))
mE(rowsum(data.frame(a = "u", b = 1), 1, stop("r")))
#-- order-5
f <- factor(c("x", "y", "z", "x"))
levels(f) <- list(A = character(0), B = c("x", "z"), C = character(0))
f
as.integer(f)
#-- order-6
f <- factor(c("x", "y", "z", "x"))
levels(f) <- list(A = "q", B = "x")
f
as.integer(f)
levels(f)
#-- order-7
f <- factor(c("x", "y", "z", "x"))
levels(f) <- list(A = c("q", "x"), B = "y")
f
levels(f)
#-- order-8
f <- factor(c("x", "y", "z", "x"))
levels(f) <- list(A = character(0))
f
levels(f)
#-- order-9
f <- factor(c("x", "y", "z", "x"))
levels(f) <- list(A = NULL, B = "x")
f
levels(f)
#-- order-10
f <- factor(c("x", "y", "z", "x"))
levels(f) <- list(B = "z", A = "x")
f
as.integer(f)
#-- order-11
o <- ordered(c("lo", "hi"), c("lo", "hi"))
levels(o) <- list(n = character(0), H = "hi", L = "lo")
o
#-- order-12
i <- 0
ave({ i <- 1; 1:2 }, FUN = function(v) i)
i
#-- order-13
f <- factor(c("x", "y", "z", "x"))
g <- addNA(factor(c("a", NA, "b", NA)))
split(1:4, g, drop = TRUE)
split(1:4, g)
split(1:4, list(g), drop = TRUE)
unsplit(split(1:4, g, drop = TRUE), g, drop = TRUE)
unsplit(split(1:4, g), g)
unsplit(split(1:4, g), list(g), drop = TRUE)
ave({ cat("x "); 1:2 }, FUN = function(v) { cat("f "); v + 1L })
ave({ cat("x "); 1:2 }, FUN = function(v) { cat("f "); 7 })
ave({ cat("x "); 1:2 }, FUN = { cat("F "); function(v) v })
ave({ cat("x "); 1:2 }, c({ cat("g "); 1 }, 1), FUN = { cat("F "); function(v) { cat("f "); v } })
#-- order-14
h <- function(z) ave(z, FUN = function(v) v * 2)
h(1:3)
x <- 5
ave({ x <- 6; x }, FUN = function(v) x + v)
x
#-- order-15
n <- tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) 1L else 2.5, default = "e")
n
#-- order-16
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
tn <- tapply(1:2, list(k = 1:2), sum)
ave(c(a = 1, b = 3))
ave(c(a = 1, b = 3), FUN = rev)
ave(matrix(1:4, 2))
ave(1:4, FUN = max)
ave(c(1, NA))
ave(1:2, FUN = function(v) "z")
ave(TRUE)
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) 1i else 2.5, default = "e")
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) TRUE else 3L, default = "e")
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) TRUE else 2, default = 1i)
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) TRUE else "a", default = 0)
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) TRUE else 0.1, default = "e")
tapply(1:2, 1:2, function(v) v / 3, default = "e")
tapply(1:3, c(1, 1, 3), function(v) v > 1 & NA, default = NaN)
tapply(1:2, factor(1:2, levels = 1:3), function(v) as.Date("2024-01-01") + v, default = "e")
sort(decreasing = TRUE, t1)
sort(decreasing = one > 0, t1)
sort(c(3, 1), decreasing = one > 0)
sort(na.last = TRUE, tn)
#-- order-17
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
x <- tapply(c(FALSE, TRUE), list(k = c("x", "y")), mean)
unlist(x)
#-- order-18
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
tn <- tapply(1:2, list(k = 1:2), sum)
names(sort(tn))
dim(sort(tn))
dim(sort(-tn))
sort(tn)
sort(-tn)
dim(sort(tapply(c(1.5, 2), 1:2, sum)))
y <- sort(tapply(c(2, 1), 1:2, sum))
dim(y)
dim(y[1:2])
dim(sort(y[1:2]))
#-- order-19
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
tl <- tapply(1:2, 1:2, range)
tn <- tapply(1:2, list(k = 1:2), sum)
list(1, 2, 3)[t1]
list(a = 1, b = 2)[t1]
list(a = 1, b = 2)[tn]
tl[t1]
tl[one]
tn[t1]
tn[tn]
tn[tn > 1]
tn[tapply(c("1", "2"), 1:2, max)]
factor(c("a", "b", "c"))[t1]
(as.Date("2024-01-01") + 0:2)[t1]
letters[one]
letters[-t1][1:3]
letters[tl[[2]]]
rep(1:2, one)
rep(1:2, times = t1)
rep(1:2, each = tapply(2, 1, sum))
rep(t1, t1)
rep("a", tapply(3, 1, sum))
rep(1:2, length.out = tapply(3, 1, sum))
rep(tl, times = t1)
rep(tl, one)
rep(tl, each = 2)
rep(tl, length.out = 3)
as.list(t1)
as.list(tn)
as.list(tl)
dim(as.list(tl))
lapply(tl, sum)
sapply(tl, sum)
lapply(t1, function(v) v)
sapply(t1, function(v) v)
Map(function(a, b) a + b, t1, tn)
unlist(lapply(tl, max))
#-- item-20
g <- addNA(factor(c("a", NA, "b", NA)))
split(1:4, g, drop = TRUE)
split(1:4, g)
split(1:4, list(g), drop = TRUE)
unsplit(split(1:4, g, drop = TRUE), g, drop = TRUE)
unsplit(split(1:4, g), g)
unsplit(split(1:4, g), list(g), drop = TRUE)
#-- item-21
g <- addNA(factor(c("a", NA, "b", NA)))
interaction(g, drop = TRUE)
interaction(g)
interaction(list(g), drop = TRUE)
unsplit(list(1:2, 3:4), factor(c("a", "b", "a", "b"), levels = c("a", "u", "b")), drop = TRUE)
tapply(1:4, g, sum)
by(1:4, g, sum)
#-- item-22
i <- 0
ave({ i <- 1; 1:2 }, FUN = function(v) i)
#-- item-23
h <- function(z) ave(z, FUN = function(v) v * 2)
h(1:3)
#-- item-24
h <- function(z) ave(z, FUN = function(v) v * 2)
x <- 5
ave({ x <- 6; x }, FUN = function(v) x + v)
#-- item-25
h <- function(z) ave(z, FUN = function(v) v * 2)
x <- 5
x
#-- item-26
g <- addNA(factor(c("a", NA, "b", NA)))
i <- 0
ave(1:4, g)
split(1:4, ordered(c("a", "b", "a", "b"), c("b", "z", "a")), drop = TRUE)
i
ave(c(a = 1, b = 3))
ave(c(a = 1, b = 3), FUN = rev)
ave(matrix(1:4, 2))
#-- item-27
ave(1:4, FUN = max)
ave(c(1, NA))
ave(1:2, FUN = function(v) "z")
ave(TRUE)
ave(1:3, FUN = function(v, ...) length(list(...)))
ave(1:3, FUN = function(v = 2) missing(v))
#-- item-28
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) 1i else 2.5, default = "e")
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) TRUE else 3L, default = "e")
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) TRUE else 2, default = 1i)
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) TRUE else "a", default = 0)
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) TRUE else 0.1, default = "e")
tapply(1:2, 1:2, function(v) v / 3, default = "e")
#-- item-29
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
mm <- matrix(1:6, 2, dimnames = list(c("a", "b"), NULL))
tapply(1:3, c(1, 1, 3), function(v) v > 1 & NA, default = NaN)
mm[t1, ]
mm[, t1]
mm[one, one]
mm[t1, one]
mm[-one, ]
#-- item-30
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
mm <- matrix(1:6, 2, dimnames = list(c("a", "b"), NULL))
d <- data.frame(a = 1:3, b = 4:6)
mm[t1 > 1, ]
mm[one, , drop = FALSE]
mm[tapply(c("a", "b"), 1:2, max), ]
d[t1, ]
d[one, "a"]
d[["a"]][t1]
#-- item-31
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
d <- data.frame(a = 1:3, b = 4:6)
d$a[t1]
d[tapply(1:3, 1:3, sum) > 1, ]
d[-one, ]
d[t1, , drop = FALSE]
head(d, one)
tail(d, one)
#-- item-32
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
tn <- tapply(1:2, list(k = 1:2), sum)
tail(1:4, -one)
head(t1, n = one)
tail(tn, one)
sort(decreasing = TRUE, t1)
sort(decreasing = one > 0, t1)
sort(c(3, 1), decreasing = one > 0)
#-- item-33
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
tl <- tapply(1:2, 1:2, range)
tn <- tapply(1:2, list(k = 1:2), sum)
sort(na.last = TRUE, tn)
list(1, 2, 3)[t1]
list(a = 1, b = 2)[t1]
list(a = 1, b = 2)[tn]
tl[t1]
tl[one]
#-- item-34
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
t1 <- tapply(1:2, 1:2, sum)
tn <- tapply(1:2, list(k = 1:2), sum)
tn[t1]
tn[tn]
tn[tn > 1]
tn[tapply(c("1", "2"), 1:2, max)]
factor(c("a", "b", "c"))[t1]
(as.Date("2024-01-01") + 0:2)[t1]
#-- item-35
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
tl <- tapply(1:2, 1:2, range)
letters[one]
letters[-t1][1:3]
letters[tl[[2]]]
rep(1:2, one)
rep(1:2, times = t1)
rep(1:2, each = tapply(2, 1, sum))
#-- item-36
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
tl <- tapply(1:2, 1:2, range)
rep(t1, t1)
rep("a", tapply(3, 1, sum))
rep(1:2, length.out = tapply(3, 1, sum))
rep(tl, times = t1)
rep(tl, one)
rep(tl, each = 2)
#-- item-37
t1 <- tapply(1:2, 1:2, sum)
tl <- tapply(1:2, 1:2, range)
rep(tl, length.out = 3)
tl[0, drop = FALSE]
tl[1, drop = FALSE]
tl[]
t1[]
t1[0, drop = FALSE]
#-- item-38
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
t1 <- tapply(1:2, 1:2, sum)
tn <- tapply(1:2, list(k = 1:2), sum)
tn[0, drop = FALSE]
tn[drop = FALSE]
tn[]
dim(tn[0, drop = FALSE])
unlist(t1)
unlist(tn)
#-- item-39
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
t1 <- tapply(1:2, 1:2, sum)
tl <- tapply(1:2, 1:2, range)
tn <- tapply(1:2, list(k = 1:2), sum)
unlist(tl)
unlist(tn, use.names = FALSE)
unlist(tl, use.names = FALSE)
unlist(tn, recursive = FALSE)
dim(unlist(tn))
as.list(t1)
#-- item-40
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
t1 <- tapply(1:2, 1:2, sum)
tl <- tapply(1:2, 1:2, range)
tn <- tapply(1:2, list(k = 1:2), sum)
as.list(tn)
as.list(tl)
dim(as.list(tl))
lapply(tl, sum)
sapply(tl, sum)
lapply(t1, function(v) v)
#-- item-41
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
t1 <- tapply(1:2, 1:2, sum)
tl <- tapply(1:2, 1:2, range)
tn <- tapply(1:2, list(k = 1:2), sum)
sapply(t1, function(v) v)
Map(function(a, b) a + b, t1, tn)
unlist(lapply(tl, max))
names(sort(tn))
dim(sort(tn))
dim(sort(-tn))
#-- item-42
y <- sort(tapply(c(2, 1), 1:2, sum))
dim(y)
#-- item-44
y <- sort(tapply(c(2, 1), 1:2, sum))
dim(y[1:2])
#-- item-45
y <- sort(tapply(c(2, 1), 1:2, sum))
dim(sort(y[1:2]))
#-- item-48
k <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
tn <- tapply(1:2, list(k = 1:2), sum)
sort(tn)
sort(-tn)
dim(sort(tapply(c(1.5, 2), 1:2, sum)))
#-- sorted-49
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1, 2, 5))
A(sort(x))
A(sort(x))
#-- sorted-50
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1, 2, 2))
A(sort(x))
#-- sorted-51
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1, 1, 2))
A(sort(x))
#-- sorted-52
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1L, 1L, 2L))
A(sort(x))
x <- f(c(3L, 3L))
A(sort(x))
#-- sorted-53
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1, 2, 5))
A(sort(x + 0))
A(sort(x * 2))
A(sort(round(x)))
A(sort(sqrt(x)))
A(sort(-x))
y <- x
A(sort(y))
#-- sorted-54
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1, 2, 5))
A(sort(x[1:2]))
A(sort(x[1:3]))
A(sort(x[]))
A(sort(x[x > 1]))
A(sort(x[order(x)]))
#-- sorted-55
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1L, 2L, 5L))
A(sort(x[1:2]))
A(sort(x + 1L))
A(sort(x[c(1, 3)]))
A(sort(x[2:3]))
#-- sorted-56
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- tapply(c(1, 5, 9), c("a", "b", "c"), mean)
A(sort(x))
x <- tapply(1:4, c(1, 1, 2, 2), length)
A(sort(x))
x <- tapply(1:4, c(1, 1, 2, 2), mean)
A(sort(x))
#-- sorted-57
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- tapply(c(1, 2, 3, 4), c(1, 1, 2, 2), max)
A(sort(x))
x <- tapply(mtcars$mpg, mtcars$am, mean)
A(sort(x))
x <- tapply(mtcars$mpg, mtcars$cyl, mean)
A(sort(x))
x <- tapply(mtcars$hp, mtcars$cyl, mean)
A(sort(x))
#-- sorted-58
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- array(c(1, 2, 3), 3, list(c("a", "b", "c")))
A(sort(x))
x <- array(c(1, 1), 2, list(c("a", "b")))
A(sort(x))
x <- array(1:3, 3, list(c("a", "b", "c")))
A(sort(x[1:2]))
A(sort(x[2:3] + 0))
#-- sorted-59
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- sapply(split(c(1, 2), 1:2), sum)
A(sort(x))
x <- unlist(f(c(1, 2)))
A(sort(x))
x <- f(c(1, 2)) > 0
A(sort(x))
x <- f(c(-2, -1))
A(sort(x))
A(sort(abs(x)))
#-- sorted-60
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1, 2, 5))
y <- x[1:2]
x1 <- y[1]
A(sort(y))
z <- x[-1]
A(sort(z))
w <- head(x, 2)
A(sort(w))
u <- tail(x, 2)
A(sort(u))
#-- sorted-61
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- tapply(1:3, factor(1:3, levels = 1:4), sum)
A(sort(x))
x <- tapply(c(1, 2), list(k = 1:2), sum)
A(sort(x))
x <- tapply(1:40, 1:40, sum)
A(sort(x))
x <- tapply(1:40, 40:1, sum)
A(sort(x))
#-- sorted-62
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1, 2, NaN))
A(sort(x))
x <- f(c(NA, 1, 2))
A(sort(x))
x <- f(c(1, Inf))
A(sort(x))
x <- f(c(1, NA, 1))
A(sort(x))
#-- resorted-63
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
y <- sort(f(c(3, 1, 2)), decreasing = TRUE)
A(sort(y))
A(sort(y, decreasing = TRUE))
A(sort(rev(y)))
#-- resorted-64
A <- function(x) if (is.null(dim(x))) "named" else "array"
y <- sort(tapply(c("b", "a"), 1:2, function(v) v))
A(y)
A(sort(y))
y <- sort(tapply(c("a", "b"), 1:2, function(v) v))
A(y)
A(sort(y))
#-- resorted-65
A <- function(x) if (is.null(dim(x))) "named" else "array"
y <- sort(tapply(c(TRUE, FALSE), 1:2, function(v) v))
A(y)
A(sort(y))
#-- resorted-66
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(1:3)
A(sort(x, decreasing = FALSE))
A(sort(x, na.last = NA))
A(sort(x, na.last = TRUE))
A(sort(x, na.last = FALSE))
A(sort(x, decreasing = TRUE))
A(sort(x, FALSE))
A(sort(x, FALSE, NA))
#-- resorted-67
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(3:1)
A(sort(x, decreasing = FALSE))
A(sort(x, na.last = NA))
A(sort(x, na.last = TRUE))
A(sort(x, na.last = FALSE))
A(sort(x, decreasing = TRUE))
A(sort(x, TRUE))
A(sort(x))
#-- resorted-68
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1L, 1L))
A(sort(x, decreasing = TRUE))
A(sort(x))
x <- f(c(5L, 3L, 3L))
A(sort(x, decreasing = TRUE))
x <- f(c(NA, 1L, 2L))
A(sort(x))
x <- f(c(1L, 2L, NA))
A(sort(x))
A(sort(x, na.last = TRUE))
x <- f(c(1L, NA))
A(sort(x))
A(sort(x, na.last = TRUE))
#-- resorted-69
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(1)
A(sort(x))
A(sort(x, decreasing = TRUE))
A(sort(x, na.last = TRUE))
x <- f(NA_real_)
A(sort(x))
A(sort(x, na.last = TRUE))
x <- f(1L)
A(sort(x))
A(sort(x, decreasing = TRUE))
A(sort(x, na.last = TRUE))
#-- resorted-70
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(1, NA))
A(sort(x))
A(sort(x, na.last = TRUE))
A(sort(x, na.last = FALSE))
A(sort(x, decreasing = TRUE))
x <- f(c(2, NA, 1))
A(sort(x))
A(sort(x, na.last = TRUE))
#-- resorted-71
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(NA, NA, 1))
x <- x[0]
A(x)
A(sort(x))
length(sort(x))
#-- resorted-72
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(NA_real_, NA))
length(sort(x))
A(sort(x))
x <- f(c(NA_integer_, NA))
A(sort(x))
length(sort(x))
#-- resorted-73
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(3:1)
y <- sort(x)
A(sort(y))
A(sort(y, decreasing = TRUE))
y <- sort(x, decreasing = TRUE)
A(sort(y))
A(sort(y, decreasing = TRUE))
A(sort(y, na.last = TRUE))
#-- resorted-74
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- tapply(c(1L, 2L, 3L), list(k = 1:3), sum)
A(sort(x))
sort(x)
names(sort(x))
#-- resorted-75
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- f(c(TRUE, TRUE))
A(sort(x))
A(sort(x > 1))
x <- tapply(1:3, 1:3, function(v) v + 0L)
A(sort(x))
x <- tapply(1:3, 1:3, length)
A(sort(x))
A(sort(-x))
A(sort(x * 2L))
A(sort(3L - f(3:1)))
#-- resorted-76
f <- function(v) tapply(v, seq_along(v), sum)
A <- function(x) if (is.null(dim(x))) "named" else "array"
x <- tapply(c(1, 2), 1:2, function(v) as.integer(v))
A(sort(x))
x <- c(f(1:2))
A(sort(x))
x <- f(1:3)[c(1, 1)]
A(sort(x))
x <- rank(f(c(1, 2)))
A(sort(x))
x <- cumsum(f(1:2))
A(sort(x))
#-- index-77
t1 <- tapply(1:2, 1:2, sum)
x <- 1:4
x[t1]
#-- index-78
t1 <- tapply(1:2, 1:2, sum)
x <- c(a = 1, b = 2, c = 3)
x[t1]
#-- index-79
t1 <- tapply(1:2, 1:2, sum)
x <- list("p", "q")
x[t1]
#-- index-80
one <- tapply(1, 1, sum)
x <- list("p", "q")
x[[one]]
#-- index-81
one <- tapply(1, 1, sum)
x <- 11:14
x[[one]]
#-- index-82
t1 <- tapply(1:2, 1:2, sum)
m <- matrix(1:6, 2)
m[t1, ]
#-- index-83
t1 <- tapply(1:2, 1:2, sum)
m <- matrix(1:6, 2)
m[, t1]
#-- index-84
one <- tapply(1, 1, sum)
m <- matrix(1:6, 2)
m[one, one]
#-- index-85
one <- tapply(1, 1, sum)
m <- matrix(1:6, 2)
m[[one]]
#-- index-86
t1 <- tapply(1:2, 1:2, sum)
d <- data.frame(a = 1:3, b = 4:6)
d[t1, ]
#-- index-87
one <- tapply(1, 1, sum)
d <- data.frame(a = 1:3, b = 4:6)
d[[one]]
#-- index-88
one <- tapply(1, 1, sum)
d <- data.frame(a = 1:3, b = 4:6)
head(d, one)
#-- index-89
d <- data.frame(a = 1:3, b = 4:6)
d[tapply(1:3, 1:3, sum) > 1, ]
#-- index-90
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
letters[t1]
head(1:4, one)
tail(1:4, one)
rep(5, one)
rep(5, times = one)
rep(1:2, t1)
#-- index-91
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
rep(1:2, each = one)
rep(1:2, length.out = one)
rep(t1, 2)
rep(t1, each = 2)
rep(t1, times = 1:2)
rep(t1, length.out = 3)
#-- index-92
t1 <- tapply(1:2, 1:2, sum)
t0 <- tapply(c(3, 1, 2), c("c", "a", "b"), sum)
seq_along(t1)
head(letters, tapply(2, 1, sum))
tail(letters, tapply(2, 1, sum))
head(t1, 1)
tail(t1, 1)
head(t0, 2)
#-- index-93
t1 <- tapply(1:2, 1:2, sum)
f <- factor(c("a", "b", "c"))
f[t1]
#-- index-94
t1 <- tapply(1:2, 1:2, sum)
l <- as.Date("2024-01-01") + 0:2
l[t1]
#-- index-95
x <- c(a = 1, b = 2)
x[tapply(c("a", "b"), 1:2, function(v) v)]
#-- index-96
t1 <- tapply(1:2, 1:2, sum)
t0 <- tapply(c(3, 1, 2), c("c", "a", "b"), sum)
t2 <- tapply(1:4, list(c("a", "a", "b", "b"), c("x", "y", "x", "y")), sum)
one <- tapply(1, 1, sum)
letters[t1 > 1]
letters[tapply(c("a", "b"), 1:2, function(v) v == "a")]
letters[t2]
letters[t0]
matrix(0, one, one)
matrix(1:4, nrow = tapply(2, 1, sum))
#-- index-97
t1 <- tapply(1:2, 1:2, sum)
one <- tapply(1, 1, sum)
array(1:2, t1)
paste(t1)
paste0("g", t1)
round(t1 / 3, one)
round(tapply(1.2345, 1, sum), 2)
signif(1.2345, tapply(2, 1, sum))
#-- index-98
t1 <- tapply(1:2, 1:2, sum)
t0 <- tapply(c(3, 1, 2), c("c", "a", "b"), sum)
one <- tapply(1, 1, sum)
sample(5)[one] > 0
which(t1 > 1)
which.max(t0)
t0[which.max(t0)]
which(t0 == 3)
names(which(t0 > 1))
#-- index-99
t1 <- tapply(1:2, 1:2, sum)
t0 <- tapply(c(3, 1, 2), c("c", "a", "b"), sum)
one <- tapply(1, 1, sum)
t0[t0 > 1]
t0[order(t0)]
t0[c("a", "b")]
t0[["a"]]
if (one) "yes"
ifelse(t1 > 1, "hi", "lo")
while (one > 5) 1
!t1
if (one) "yes"
ifelse(t1 > 1, "hi", "lo")
while (one > 5) 1
isTRUE(one == 1)
#-- index-100
t1 <- tapply(1:2, 1:2, sum)
t0 <- tapply(c(3, 1, 2), c("c", "a", "b"), sum)
one <- tapply(1, 1, sum)
switch(one, "a", "b")
switch(tapply(2, 1, sum), "a", "b")
for (i in t1) print(i)
rev(t1)
cumsum(t1)
range(t0)
#-- index-101
t1 <- tapply(1:2, 1:2, sum)
max.col <- 1
sapply(t1, function(v) v * 2)
#-- index-102
tl <- tapply(1:2, 1:2, range)
max.col <- 1
lapply(tl, sum)
#-- index-103
t0 <- tapply(c(3, 1, 2), c("c", "a", "b"), sum)
max.col <- 1
vapply(t0, function(v) v, 1)
#-- index-104
tl <- tapply(1:2, 1:2, range)
max.col <- 1
unlist(tl)
#-- index-105
t1 <- tapply(1:2, 1:2, sum)
t0 <- tapply(c(3, 1, 2), c("c", "a", "b"), sum)
order(t0)
rank(t0)
sort(t0)
sort(t0, decreasing = TRUE)
rownames(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)))[t1]
month.abb[t1]
#-- index-106
t0 <- tapply(c(3, 1, 2), c("c", "a", "b"), sum)
one <- tapply(1, 1, sum)
LETTERS[t0]
c("x", "y")[one]
(1:10)[tapply(1:3, c(1, 1, 2), length)]
round(5.5, one)
strsplit("a b", " ")[[one]]
c(1, 2, 3)[-one]
#-- index-107
one <- tapply(1, 1, sum)
(1:3)[0 * one]
#-- more-108
i <- 0
ave({ i <- 1; 1:2 }, FUN = function(v) i)
#-- more-109
i <- 0
ave({ i <- 1; 1:2 }, c(1, 2), FUN = function(v) i)
#-- more-110
i <- 0
ave(1:2, { i <- i + 1; 1:2 }, { i <- i * 10; 1:2 }, FUN = function(v) i)
#-- more-111
g <- addNA(factor(c("a", NA)))
split(1:2, g, drop = TRUE)
split(1:2, g)
unsplit(list(1, 2), g, drop = TRUE)
#-- more-112
g <- addNA(factor(c("a", "b")))
split(1:2, g, drop = TRUE)
split(1:2, g)
tapply(1:2, g, sum)
unsplit(split(1:2, g), g)
unsplit(split(1:2, g, drop = TRUE), g, drop = TRUE)
#-- more-113
f <- factor(c("x", "y"))
levels(f) <- list(A = character(0), B = "x", C = "y")
as.integer(f)
f
#-- more-114
f <- factor(c("x", "y"))
levels(f) <- list(A = "x", B = character(0))
as.integer(f)
f
f <- factor(c("x", "y"))
levels(f) <- list(A = NULL, B = "x", C = "y")
as.integer(f)
f
#-- more-115
f <- factor(c("x", "y"))
levels(f) <- c("p", "p")
as.integer(f)
f
f <- factor(c("x", "y"))
levels(f) <- c("p", NA)
as.integer(f)
f
f <- factor(c("x", "y"))
levels(f) <- c("p", "q", "r")
f
f <- factor(c("x", "y"))
levels(f) <- c("", "q")
as.integer(f)
#-- more-116
ave(1:4)
ave(1:4, FUN = sum)
ave(c(a = 1, b = 3))
ave(c(1, NA))
ave(1:4, c("a", "a", "b", NA))
ave(1:3, FUN = function(v) v * 2)
ave({ cat("x "); 1:2 }, { cat("g "); 1:2 }, FUN = { cat("f "); sum })
ave({ cat("x "); 1:2 }, FUN = { cat("f "); sum })
factor("NaN") == NaN
factor(c("a", "b")) != c(1, NaN)
NaN == factor("NaN")
factor("NaN") == NA
factor("NA") == NA
factor("NaN") == "NaN"
factor("NA") == "NA"
factor(c("1", "2")) == 1
factor(c("1", "2")) == c(1, NA)
factor(c("1.5", "2")) != 1.5
factor("TRUE") == TRUE
factor("a") == NA_character_
factor(c("1e+05", "100000")) == 1e5
factor("Inf") == Inf
factor("0.1") == 0.1
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) TRUE else 2, default = "empty")
tapply(1:2, factor(1:2, levels = 1:3), function(v) v > 1, default = 0L)
tapply(1:2, factor(1:2, levels = 1:3), function(v) v > 1, default = "e")
tapply(1:2, factor(1:2, levels = 1:3), function(v) if (v == 1) "k" else 2.5, default = TRUE)
#-- more-117
tapply(1:2, 1:2, function(v) if (v == 1) TRUE else 2)
tapply(1:2, 1:2, function(v) if (v == 1) TRUE else "a")
tapply(1:2, factor(1:2, levels = 1:3), sum, simplify = FALSE)
tapply(1:2, factor(1:2, levels = 1:3), sum, default = "e", simplify = FALSE)
tapply(1, rep(list(factor(1, levels = 1:10)), 9))
tapply(1:3, c(1, 2, 1))
tapply(1:2, list(1:2, 2:1))
interaction(rep(list(factor(1, levels = 1:2)), 3))
interaction(rep(list(factor(1, levels = 1:100)), 5), drop = TRUE)
split(1, rep(list(factor(1, levels = 1:100)), 5), drop = TRUE)
tapply(data.frame(x = 1:4), 1:2, nrow)
tapply(data.frame(x = 1:4, y = 5:8), c("a", "a", "b", "b"), nrow)
tapply(data.frame(x = 1:4), c("a", "a", "b", "b"), function(d) sum(d$x))
tapply(data.frame(x = 1:4), list(c(1, 1, 2, 2), 1:2), nrow)
#-- more-118
rowsum({ cat("x "); 1:2 }, { cat("g "); c(1, 1) }, { cat("r "); TRUE }, na.rm = { cat("n "); FALSE })
#-- message-119
mE <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"))
f <- factor(c("x", "y"))
big <- rep(list(factor(1, levels = 1:10)), 10)
mE(tapply(1, big))
mE(tapply(1, big, sum))
mE(tapply(1:2, big, sum))
mE(tapply(stop("x"), big, sum))
mE(tapply(1, big, stop("f")))
#-- message-120
mE <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"))
big <- list(factor(1, levels = 1:65536), factor(1, levels = 1:32768))
mE(tapply(1, big))
mE(tapply(data.frame(a = 1), big, nrow))
mE(tapply(data.frame(a = 1:2), big, nrow))
#-- message-121
mE <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"))
big <- list(factor(1, levels = 1:46340), factor(1, levels = 1:46340))
mE(tapply(1, big))
mE(by(1, rep(list(factor(1, levels = 1:10)), 10), sum))
mE(by(data.frame(a = 1), rep(list(factor(1, levels = 1:10)), 10), nrow))
#-- message-122
mE <- function(e) tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n"))
mE(rowsum("a", stop("group")))
mE(rowsum(1:2, 1, reorder = stop("reorder")))
mE(rowsum(data.frame(a = "x"), stop("group")))
mE(rowsum(data.frame(a = 1:2), stop("group")))
mE(rowsum(data.frame(a = 1:2), 1, reorder = stop("r")))
mE(rowsum(1:2, 1:2, reorder = stop("r")))
mE(rowsum(1:2, 1:2, na.rm = stop("n")))
mE(rowsum(1:2, 1:2, TRUE, stop("n")))
mE(rowsum(factor("a"), 1))
mE(rowsum(NULL, 1))
mE(rowsum(1:2))
mE(rowsum(1:2, 1:3))
rowsum(1:2, c("b", "a"), reorder = FALSE)
rowsum(c(1, NA, 3), c(1, 1, 2), na.rm = TRUE)
rowsum(matrix(1:4, 2), c("a", "a"))
mE(tapply(data.frame(x = 1:4, y = 5:8), c("a", "a", "b", "b"), nrow))
tapply(data.frame(x = 1:4), list(c(1, 1, 2, 2), 1:2), nrow)
tapply(data.frame(x = 1:4), 1:2, function(p) sum(p$x))
tapply(data.frame(x = 1:4), 1:2)
mE(tapply(data.frame(x = 1:4), character(0), nrow))
mE(tapply(1:4, 1:2, sum))
mE(tapply(1:4, list(1:4, 1:2)))
tapply(data.frame(x = 1:4)[0, , drop = FALSE], 1:2, nrow)
#-- ave-error-in-x
f <- function() ave(stop("no"), FUN = function(v) v); tryCatch(f(), error = function(e) conditionMessage(e)); tryCatch(ave(stop("x"), FUN = function(v) 3), error = function(e) conditionMessage(e))
#-- unlist-logical-title
x <- tapply(c(FALSE, TRUE), list(k = c("x", "y")), mean); unlist(x)
#-- order-everywhere
s <- function(t, v) { cat(t, ""); v }; g <- c("x", "y", "x", "y")
ave(s("x", 1:4), s("g", g), s("h", c(1, 1, 2, 2)), FUN = s("F", sum)); ave(s("x", 1:4), FUN = s("F", sum)); relevel(ref = s("r", "y"), s("x", factor(g)))
tapply(FUN = s("F", sum), INDEX = s("i", g), X = s("x", 1:4)); unsplit(s("v", list(1:2, 3:4)), s("f", factor(c(1, 2, 1, 2))), s("d", TRUE)); by(s("x", 1:4), s("i", g), s("F", function(p) { cat("in "); sum(p) }), simplify = s("s", TRUE))
interaction(s("a", 1:2), s("b", 3:4), drop = s("d", FALSE), sep = s("s", "-"), lex.order = s("l", TRUE)); rowsum(group = s("g", g), s("x", 1:4)); addNA(ifany = s("i", FALSE), s("x", factor("a")))
#-- tapply-own-wrappers
f <- function(...) tapply(...); g <- c("x", "y", "x", "y"); f(1:4, g, sum); f(1:4, INDEX = g, FUN = function(v, ...) sum(v, ...), 10)
h <- function(v, g) { r <- tapply(v, g, function(e) { v <<- 0; sum(e) }); c(r, v) }; h(1:4, g); i <- 0; tapply(1:4, g, function(v) { i <<- i + 1; i })
#-- one-1
f <- factor(c(u = "b", v = "a", w = "c"))
x <- c(a = "a", b = "b")
f == "b"
"b" == f
f[1] == "b"
f == x["b"]
x["b"] == f
f[1] == x["b"]
#-- one-2
g <- factor(c("b", NA, "c"))
k <- factor(c(p = "k", q = NA, r = "k"))
z <- factor(c("a", "b"), levels = character(0))
x <- c(a = "a", b = "b")
s <- c(z = "k")
g == x["b"]
k == "k"
k == s
s != k
k[1] == s
k[2] == s
#-- one-3
k <- factor(c(p = "k", q = NA, r = "k"))
k0 <- factor(c("k", "k"))
z <- factor(c("a", "b"), levels = character(0))
s <- c(z = "k")
k0 == s
k0 == NA
k0 == c(y = NA)
k0[0] == s
z == s
z == "a"
#-- one-4
f <- factor(c(u = "b", v = "a", w = "c"))
k <- factor(c(p = "k", q = NA, r = "k"))
z <- factor(c("a", "b"), levels = character(0))
x <- c(a = "a", b = "b")
s <- c(z = "k")
n <- c(m = 1)
num <- factor(c(1, 1))
z[0] == s
num == n
n == num
num == c(m = NaN)
f == c(a = "b", b = "a", c = "c")
f[1:2] == x
#-- one-5
f <- factor(c(u = "b", v = "a", w = "c"))
g <- factor(c("b", NA, "c"))
f == c(d = "b", e = "a", h = "c")
g == c(d = "b", e = "a", h = "c")
f == factor("b", levels = c("a", "b", "c"))
f == f[1]
f[1] == f
f[1] == g
#-- one-6
z <- factor(c("a", "b"), levels = character(0))
o <- ordered(c("lo", "hi"), c("lo", "hi"))
o == c(z = "lo")
o[1] == c(z = "lo")
o < c(z = "hi")
o[1] < c(z = "hi")
ordered("a") < c(z = "a")
ordered(c("a", "a")) <= c(z = "a")
ordered(c("a", "a")) == c(z = "a")
ordered(c(q = "a", r = "a")) <= "a"
#-- one-7
o <- ordered(c(a = "lo", b = "hi"), c("lo", "hi"))
o == "lo"
o < "hi"
o[1] == o
#-- one-8
f <- factor(c(u = "b", v = "a", w = "c"))
k <- factor(c(p = "k", q = NA, r = "k"))
k0 <- factor(c("k", "k"))
z <- factor(c("a", "b"), levels = character(0))
x <- c(a = "a", b = "b")
s <- c(z = "k")
k == k[1]
k0 == k[1]
k[1] == k0
k[1] == factor(c("k", "k"))
f[1] == factor("k")
which(k0 == s)
ifelse(k0 == s, 1, 0)
k0[k0 == s]
sapply(names(x), function(z) x[z] == f[2])
#-- one-9
b <- tapply(1:2, c("a", "b"), sum)
-b
+b
-(b * 1.5)
!b
#-- one-10
f <- factor(c(u = "b", v = "a", w = "c"))
k <- factor(c(p = "k", q = NA, r = "k"))
k0 <- factor(c("k", "k"))
z <- factor(c("a", "b"), levels = character(0))
x <- c(a = "a", b = "b")
n <- c(m = 1)
num <- factor(c(1, 1))
f == c("b", "a", "c")
f == c("b", "a", "z")
f[c(1, 2, 1, 2)] == x
k0 == c(a = "k", b = "l")
k[1:2] == c(a = "k", b = "l")
k0[1] == c(a = "k", b = "l")
f[1] == c(a = "b", b = "l")
tapply(ordered(c("a", "b", "a")), 1, length)
tapply(ordered(c("a", "b", "a")), c(1, 1, 2, 2))
tapply(factor("a")[0], c(1, 1, 2, 2), length)
tapply(factor(c("a", "b", "a", "b")), 1:2, function(v) paste(v, collapse = ""))
tapply(as.Date("2024-01-01") + 0:3, list(1:2, c("p", "p", "q", "q")), length)
tapply(as.Date("2024-01-01") + 0:3, 1:2, max)
tapply(factor(c("a", "b", "a", "b")), 1:4, as.integer)
tapply(factor("a")[0], character(0), length)
tryCatch(tapply(factor("a"), character(0), length), error = function(e) conditionMessage(e))
tryCatch(tapply(1:3, 1:2, length), error = function(e) conditionMessage(e))
num[1] == n
#-- one-11
k <- factor(c(p = "k", q = NA, r = "k"))
k0 <- factor(c("k", "k"))
z <- factor(c("a", "b"), levels = character(0))
num <- factor(c(1, 1))
num == c(m = 1, q = 2)
factor(c(1, 2)) == c(a = 1, b = 2)
k0 == c(z = "u")
k0 == c(z = NA_character_)
factor(c(TRUE, TRUE)) == c(t = TRUE)
k0 == c(t = TRUE)
#-- one-12
f <- factor(c(u = "b", v = "a", w = "c"))
g <- factor(c("b", NA, "c"))
x <- c(a = "a", b = "b")
d <- data.frame(g = f, v = 1:3)
d$g[2] == x["a"]
d[d$g == x["a"], "v"]
sum(d$g == "a")
subset(d, g == x["a"])$v
#-- one-13
tapply(addNA(factor(c("a", NA, "b"))), 1:3, length)
#-- mix-14
paste("m" == ordered(c("lo","hi"),c("lo","hi")))
(c(x="NA") == factor("a")) & TRUE
unlist(list(factor(c("b","a","c")) != TRUE))
tapply(ordered(c("x","y")), factor(1:2,levels=1:3), function(v) paste(v, collapse = "-"))
sum(factor("b",levels=c("a","b")) == 1, na.rm = TRUE)
tapply(factor(c("p",NA,"p","q")), factor(1:2,levels=1:3), function(v) class(v)[1], default = 0)
#-- mix-15
is.na("k" == factor(c(TRUE,FALSE,NA)))
tapply(factor("a")[0], 1:4, function(v) paste(v, collapse = "-"), default = 0)
factor(c(1,2,1)) != "m"
(factor("b",levels=c("a","b")) != "k") & TRUE
which(c(z="k") == factor(c(1,1)))
(factor("a") != c(x="NA")) & TRUE
#-- mix-16
ifelse(ordered(c("lo","hi"),c("lo","hi")) != "k", "y", "n")
(factor(c(u="b",v="a")) == factor(c(u="b",v="a"))) & TRUE
which(factor(character(0)) == c(z="k"))
tapply(as.Date("2024-01-01")+0:3, 1:4, function(v) class(v)[1], default = 0)
c(factor("NaN") == NA, TRUE)
which(factor("NaN") != factor(c("k",NA,"k")))
#-- mix-17
c(c(z="a") != factor(c(TRUE,FALSE,NA)), TRUE)
!(factor(c("1","x")) == c(a="a",b="b"))
table(factor(c(TRUE,FALSE,NA)) == NA_character_)
names(factor(c(1,1)) != NaN)
tapply(factor(c("p",NA,"p","q")), c("a","b","a","b"), as.character, simplify = FALSE)
!(factor("a") == 1)
#-- mix-18
names(c(w=2L) == factor(c(TRUE,FALSE,NA)))
tapply(factor("a")[0], c("a","b","a","b"), length)
which(addNA(factor(c("a",NA,"b"))) == TRUE)
c(c(p="b",q="a",r="c") != factor(c("b","a","c")), TRUE)
unlist(list(factor(c(1,1)) == character(0)))
table(c(z="lo") == ordered(c("m","m")))
#-- mix-19
table(factor(c("b","a","c")) == "NaN")
table(c("a","b","c") == factor(c(1,2,1)))
!(c(x="NA") == factor(c(TRUE,FALSE,NA)))
c(factor(c("k",NA,"k")) == factor(c("k","k","k")), TRUE)
unlist(list(addNA(factor(c("a",NA,"b"))) != c(m=1)))
(factor(c("b","a","c")) == NA) & TRUE
#-- mix-20
tapply(factor("a")[0], c("a","b","a","b"), as.character)
tapply(factor("a")[0], 1:4, as.character, simplify = FALSE)
sum(c(e="x") != factor(c("k","k","k")), na.rm = TRUE)
!(factor("a") != c(p="b",q="a",r="c"))
paste(NA_character_ == ordered(c("lo","hi"),c("lo","hi")))
names(factor(c(1,1)) == c(m=1))
#-- mix-21
is.na(factor(character(0)) == "k")
tapply(factor("a")[0], character(0), function(v) v[1])
unlist(list(NA_character_ != ordered(c("m","m"))))
unlist(list(c(w=2L) == factor(c(TRUE,FALSE,NA))))
is.na(c(m=1,n=2) != factor(character(0)))
ifelse(c(a="a",b="b") == ordered(c("m","m")), "y", "n")
#-- mix-22
rev(factor("b",levels=c("a","b")) == c(z="lo"))
(c(e="x") != factor(c(1,1))) & TRUE
!(c(m=1,n=2) == factor(c(u="b",v="a")))
is.na(factor(c(TRUE,FALSE,NA)) == c(a=1,b=2,c=3))
unlist(list(addNA(factor(c("a",NA,"b"))) == c(t=TRUE)))
c(a="a",b="b") == ordered(c("lo","hi"),c("lo","hi"))
#-- mix-23
unlist(list(factor("NaN") == NA))
ifelse(factor(c(1,1)) == c(m=1,n=2), "y", "n")
tapply(as.Date("2024-01-01")+0:3, 1:4, function(v) sum(is.na(v)))
(factor(character(0)) == NA) & TRUE
tapply(factor(c("p",NA,"p","q")), 1, function(v) class(v)[1], simplify = FALSE)
!(c(z="lo") == factor(c("k",NA,"k")))
#-- mixb-24
!(c(x="NA") != factor(c("b","a","c")))
rev(c(x="NA") != addNA(factor(c("a",NA,"b"))))
paste(factor(c("1","x")) != "m")
tapply(factor(c("p",NA,"p","q")), 1:4, as.character)
tapply(as.Date("2024-01-01")+0:3, c("a","b","a","b"), length)
which(factor(character(0)) == "k")
#-- mixb-25
tapply(as.Date("2024-01-01")+0:3, 1, length)
names(c(e="x") != factor(c(TRUE,FALSE,NA)))
c(c(z="a") == factor(c(u="b",v="a")), TRUE)
is.na(character(0) == factor(character(0)))
table(factor(c("b","a","c")) == 1)
ifelse(factor(c("k","k","k")) == c(p="b",q="a",r="c"), "y", "n")
#-- mixb-26
names(factor(character(0)) == c(z="a"))
is.na(ordered(c("m","m")) == c(e="x"))
tapply(factor(c("p",NA,"p","q")), list(a=c("u","v"),b=c(1,1,2,2)), as.integer)
(NA_character_ == factor(c("k","k","k"))) & TRUE
tapply(factor("a")[0], factor(1:2,levels=1:3), as.character)
!(c(a="a",b="b") != factor(c("1","x")))
#-- mixb-27
names(factor("NaN") != 1:3)
unlist(list(factor("a") == "k"))
tapply(as.Date("2024-01-01")+0:3, list(1:2,1), function(v) sum(is.na(v)))
tapply(factor("a")[0], factor(1:2,levels=1:3), as.character, default = 0)
ifelse(ordered(c("lo","hi"),c("lo","hi")) == "NaN", "y", "n")
c(factor("NaN") == c(w=2L), TRUE)
#-- mixb-28
tapply(as.Date("2024-01-01")+0:3, list(a=c("u","v"),b=c(1,1,2,2)), length)
tapply(factor("a")[0], 1:6, length, simplify = FALSE)
tapply(factor(c("p",NA,"p","q")), c(1,NA), function(v) paste(v, collapse = "-"), default = 0)
!(c(m=1,n=2) == ordered(c("m","m")))
tapply(factor(c("p",NA,"p","q")), c(1,NA), function(v) sum(is.na(v)), default = 0)
tapply(as.Date(NA), 1, function(v) sum(is.na(v)))
#-- mixb-29
tapply(factor("a")[0], c("a","b","a","b"), function(v) class(v)[1], simplify = FALSE)
ifelse(c(t=TRUE) == factor(c(u="b",v="a")), "y", "n")
is.na(factor(c("1","x")) == "m")
is.na(c(t=TRUE) != ordered(c("lo","hi"),c("lo","hi")))
factor("a") != character(0)
sum(factor("NaN") != c(t=TRUE), na.rm = TRUE)
#-- mixb-30
unlist(list("m" != factor(c("b","a","c"))))
is.na(factor("NaN") != NaN)
tapply(factor("a")[0], factor(1:2,levels=1:3), function(v) paste(v, collapse = "-"), simplify = FALSE)
names(factor("a") == TRUE)
ifelse(c(x="NA") == factor(c("k",NA,"k")), "y", "n")
sum(factor("a") == c(z="a"), na.rm = TRUE)
#-- mixb-31
tapply(as.Date("2024-01-01")+0:3, c("a","b","a","b"), function(v) sum(is.na(v)))
tapply(factor(c("p",NA,"p","q")), factor(1:2,levels=1:3), function(v) sum(is.na(v)), default = 0)
table(c(t=TRUE) == ordered(c("lo","hi"),c("lo","hi")))
tapply(as.Date("2024-01-01")+0:3, c("a","b","a","b"), function(v) paste(v, collapse = "-"), simplify = FALSE)
c(z="lo") != factor("a")
table(factor(c("1","x")) == "m")
#-- mixb-32
factor(c("b","a","c")) == c(a=1,b=2,c=3)
rev("k" != factor(c("1","x")))
table(factor(c("1","x")) == c(m=1,n=2))
sum(factor("NaN") == factor(c("b","a","c")), na.rm = TRUE)
ifelse(factor("a") == NaN, "y", "n")
!(c("a","b","c") == factor("a"))
#-- mixb-33
names(factor(c("b","a","c")) == c(a=1,b=2,c=3))
names(factor(c("k","k","k")) == c(a=1,b=2,c=3))
unlist(list(1 != factor(c(u="b",v="a"))))
tapply(factor("a")[0], 1:2, function(v) sum(is.na(v)), default = 0)
!(c(e="x") == factor(c("k",NA,"k")))
