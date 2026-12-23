# Rill corpus: data frames as lists and matrices, stack(), expand.grid(), and the order of their attributes. Each case runs in a fresh R session; its
# recorded output is test_73.out.json (run.py --regen).
#-- attrs-1
d <- na.omit(data.frame(a = c(1, NA, 3), b = c("x", "y", "z")))
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
x <- d
x[1, "a"] <- 5
a(x)
x
#-- attrs-2
d <- na.omit(data.frame(a = c(1, NA, 3), b = c("x", "y", "z")))
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
x <- d
x$c <- 1
a(x)
x
#-- attrs-3
d <- na.omit(data.frame(a = c(1, NA, 3), b = c("x", "y", "z")))
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
x <- d
x["a"] <- 1
a(x)
x
#-- attrs-4
d <- na.omit(data.frame(a = c(1, NA, 3), b = c("x", "y", "z")))
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
a(cbind(d, z = 1))
a(d[1, ])
a(d["a"])
a(d[c("b", "a")])
a(d[, c("b", "a")])
a(d[1:2, c("b", "a")])
a(head(d, 1))
a(unique(d))
a(d[["a"]])
a(as.data.frame(d))
a(subset(d, a > 1))
a(transform(d, z = 1))
a(within(d, z <- 1))
a(merge(d, d))
a(na.omit(d))
a(d[order(d$a), ])
a(d + 1 == 2)
#-- attrs-5
e <- expand.grid(p = 1:2, q = c("u", "v"))
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
a(e)
a(e[1:2, ])
a(e["p"])
a(cbind(e, z = 1))
a(rbind(e, e))
x <- e
x$z <- 1
a(x)
x[1, 1] <- 5L
a(x)
a(transform(e, z = p))
a(subset(e, p > 1))
a(within(e, z <- p))
a(head(e))
a(unique(e))
a(merge(e, e))
a(na.omit(e))
a(e[order(e$q), ])
nrow(e)
str(e[1:2, ])
#-- attrs-6
g <- expand.grid(x = seq(0, 1, 0.5), y = 1:2)
g$z <- g$x + g$y
g
aggregate(z ~ y, g, sum)
g[g$x > 0, ]
apply(g, 1, sum)
sapply(g, class)
#-- attrs-7
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
x <- stack(list(a = 1:2, b = 3))
str(x)
levels(x$ind)
aggregate(values ~ ind, x, mean)
stack(list(a = "x", b = "y"))
stack(data.frame(a = 1:2, b = c(1.5, 2)))
stack(list(b = 1, a = 2))$ind
stack(c(a = 1, b = 2))
#-- attrs-8
d <- na.omit(data.frame(a = c(1, NA, 3), b = c("x", "y", "z")))
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
a(rbind(d, d))
rbind(d, d)
a(rbind(data.frame(a = 1, b = "k"), d))
a(rbind(d, list(9, "q")))
a(rbind(d[1, ], d))
str(expand.grid(a = c(1.5, 10), b = c(TRUE, FALSE)))
attr(expand.grid(a = c(1.5, 10), b = c(TRUE, FALSE), f = factor(c("z", "k"))), "out.attrs")
str(expand.grid(1:2, 3:4))
str(expand.grid(a = 1:2, b = 3, KEEP.OUT.ATTRS = FALSE))
str(expand.grid(list(p = 1:2, q = TRUE)))
unstack(data.frame(values = 1:4, ind = factor(c("a", "a", "b", "b"))))
unstack(data.frame(values = 1:3, ind = factor(c("a", "a", "b"))))
unstack(data.frame(v = 1:4, g = c("a", "a", "b", "b")), v ~ g)
#-- attrs-9
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
df <- data.frame(g = c("a", "b", "a"), x = c(1, NA, 3))
df[df == "a"]
df[is.na(df)]
mtcars[1:2, 1:2][mtcars[1:2, 1:2] > 10]
df[!is.na(df)]
#-- attrs-10
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
mean(data.frame(a = 1))
#-- attrs-11
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
df <- data.frame(a = 1:3, b = c(2.5, NA, 1))
colMeans(df, na.rm = TRUE)
rowSums(df)
rowMeans(df, na.rm = TRUE)
colSums(is.na(df))
df[rowSums(is.na(df)) == 0, ]
df[!complete.cases(df), ]
max(df, na.rm = TRUE)
which(is.na(df), arr.ind = TRUE)
round(colMeans(df), 2)
summary(df$a)
cor(df, use = "complete.obs")
df[order(-df$a), ]
#-- attrs-12
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
df <- data.frame(id = 1:2, v = c("a", "b"))
for (r in seq_len(nrow(df))) cat(df[r, "id"], df[r, "v"], "\n")
for (nm in names(df)) print(df[[nm]])
invisible(lapply(split(df, df$v), print))
do.call(rbind, lapply(1:2, function(i) df[i, ]))
Reduce(rbind, lapply(1:2, function(i) data.frame(i = i, sq = i^2)))
mapply(function(a, b) paste(a, b), df$id, df$v)
unlist(lapply(df, class))
invisible(apply(df, 1, function(r) cat(r[["id"]], r[["v"]], "\n")))
#-- attrs-13
df <- data.frame(x = 1:3)
df$y <- df$x^2
df[nrow(df) + 1, ] <- c(4, 16)
df <- rbind(df, data.frame(x = 5, y = 25))
df <- df[-1, ]
rownames(df) <- NULL
df
df[df$x == 3, "y"] <- NA
df
colnames(df)
df[["y"]][is.na(df[["y"]])] <- 0
df
df <- cbind(df, z = letters[1:4])
str(df)
df <- df[, -1]
df
is.data.frame(df[, 1, drop = FALSE])
#-- attrs-14
a <- function(x) cat(is.null(attr(x, "na.action")), is.null(attr(x, "out.attrs")), "\n")
t(data.frame(a = c("x", "y"), b = c(1.5, NA)))
t(t(data.frame(a = 1:2)))
dim(t(mtcars))
#-- lists-15
df <- data.frame(g = c("a", "b"), x = 1:2)
Filter(function(v) is.character(v), df)
Filter(is.numeric, df)$x
Filter(function(v) FALSE, df)
class(Filter(is.numeric, df))
Filter(is.numeric, df[2, ])
#-- lists-16
str(expand.grid(a = 1:2, 3:4))
str(expand.grid(1:2, b = c("k", NA)))
attr(expand.grid(a = c(1.5, NA, 10), b = c(-1L, 10L), l = c(TRUE, NA)), "out.attrs")
data.frame(list(a = data.frame(q = 1:2)))
data.frame(a = data.frame(q = 1:2))
as.data.frame(list(a = data.frame(q = 1:2, r = 3:4), z = 1))
cbind(data.frame(a = 1:2), list(a = data.frame(q = 1:2)), list(b = data.frame(q = 1:2, r = 5:6)))
expand.grid(x = list(1, 2))
expand.grid(d = as.Date("2024-01-01") + 0:1, k = 1:2)
str(expand.grid(d = as.Date("2024-01-01") + 0:1, k = 1:2))
expand.grid(a = c(p = 1, q = 2), b = 1:2)
#-- stack-17
a <- function(x) print(names(attributes(x)))
a(within(data.frame(a=1), b <- 2))
a(within(data.frame(a=1), a <- 2))
a(within(data.frame(a=1,b=2), rm(b)))
#-- stack-18
a <- function(x) print(names(attributes(x)))
a(within(data.frame(a=1,b=2), {b <- NULL; k <- 3}))
#-- stack-19
a <- function(x) print(names(attributes(x)))
x <- data.frame(a=1:2)
x[1,1] <- 5L
a(x)
x$a <- 1
a(x)
x[["b"]] <- 2
a(x)
x[3,1] <- 1
a(x)
x$a <- NULL
a(x)
names(x) <- "z"
a(x)
#-- stack-20
a <- function(x) print(names(attributes(x)))
stack(list(a = as.Date("2024-01-01")))
#-- stack-21
a <- function(x) print(names(attributes(x)))
a(rbind(data.frame(a=1),data.frame(a=2)))
a(rbind(data.frame(a=1),list(2)))
a(rbind(list(a=1),data.frame(a=2)))
a(rbind.data.frame(list(a=1),list(a=2)))
stack(c(a = 1, b = 2))
stack(c(a = "x", b = "y"))
stack(data.frame(a = 1:2, b = c(1.5, 2)), select = b)
stack(data.frame(a = 1:2, b = c(1.5, 2), c = 3:4), select = -b)
stack(data.frame(a = 1:2, b = 5:6, c = 3:4), select = c(a, c))
stack(list(a = c(p = 1, q = 2)))
unstack(data.frame(v = 1:4, g = c("a", "a", "b", "b")), v ~ g)
unstack(data.frame(v = 1:3, g = c("b", "a", "b")), v ~ g)
unstack(data.frame(v = c("x", "y"), g = c("a", "b")), v ~ g)
unstack(PlantGrowth)[1:2, ]
unstack(warpbreaks, breaks ~ tension)[1:3, ]
#-- stack-22
a <- function(x) print(names(attributes(x)))
df <- data.frame(g = c("a", "b", "a"), x = c(1, NA, 3))
df[df == "a"]
df[is.na(df)]
df[!is.na(df)]
#-- stack-23
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:2, b = c(TRUE, NA))
df[df > 0]
df[as.matrix(df) > 0]
df[is.na(df)]
#-- stack-24
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:2, f = factor(c("u", "v")))
df[df == "u"]
df[is.na(df)]
df[cbind(1, 2)]
#-- stack-25
df <- data.frame(d = as.Date(c("2024-01-01", NA)))
df[is.na(df)]
df[!is.na(df)]
#-- stack-26
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:3, b = 4:6)
df[df > 2]
sum(df[df > 2])
length(df[df > 10])
df[df > 10]
df[matrix(TRUE, 1, 1)]
#-- stack-27
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:3, b = 4:6)
df[matrix(TRUE, 2, 2)]
#-- stack-28
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:3, b = 4:6)
df[matrix(c(TRUE, NA), 3, 2)]
#-- stack-29
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:3, b = 4:6)
df[df == 2, ]
#-- stack-30
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:3, b = 4:6)
df[c(TRUE, FALSE)]
df[c(NA, TRUE)]
#-- stack-31
a <- function(x) print(names(attributes(x)))
median(data.frame(a = 1:3))
#-- stack-32
a <- function(x) print(names(attributes(x)))
median(data.frame(a = c("x", "y")))
#-- stack-33
a <- function(x) print(names(attributes(x)))
var(data.frame(a = 1:3, b = c(1, 5, 2)))
sd(data.frame(a = 1:3))
#-- stack-34
a <- function(x) print(names(attributes(x)))
sd(data.frame(a = 1:3, b = 1:3))
#-- stack-35
a <- function(x) print(names(attributes(x)))
unstack(stack(list(a = 1:2, b = 3:4)))
unstack(stack(mtcars[1:2, 1:2]))
unstack(data.frame(v = 1:2, g = factor(c("a", "a"), levels = c("a", "b"))), v ~ g)
unstack(data.frame(v = 1:4, g = c("a b", "a b", "1", "1")), v ~ g)
unstack(data.frame(v = 1:2, g = c("a", "a")), v ~ g)
unstack(data.frame(v = 1:4, g = c("a", "a", NA, "b")), v ~ g)
cor(data.frame(a = c(1, 2, NA, 4), b = c(2, 1, 3, 5)), use = "complete.obs")
cor(data.frame(a = c(1, 2, NA, 4), b = c(2, 1, 3, 5)))
cor(data.frame(a = c(1, 2, NA, 4), b = c(2, 1, 3, 5)), use = "pairwise.complete.obs")
cov(data.frame(a = c(1, 2, NA, 4), b = c(2, 1, 3, 5)), use = "complete.obs")
str(na.omit(data.frame(a = c(1, NA))))
str(airquality[1:3, ])
str(na.omit(airquality))
#-- stack-36
a <- function(x) print(names(attributes(x)))
x <- na.omit(data.frame(a = c(1, NA, 3)))
x$b <- x$a * 2
x
x[x$a > 1, ]
lapply(x, sum)
sapply(x, mean)
colMeans(x)
aggregate(b ~ a, x, sum)
merge(x, x)
t(x)
as.matrix(x)
dim(x)
x[["a"]]
for (n in names(x)) print(x[[n]])
#-- stack-37
a <- function(x) print(names(attributes(x)))
summary(na.omit(data.frame(a = c(1, NA, 3), b = c("x", "y", NA))))
nrow(na.omit(airquality))
summary(na.omit(airquality)$Ozone)
#-- matrix-38
library(tibble)
a <- function(x) print(names(attributes(x)))
x <- tibble(a = 1:2) > 1
dimnames(x)
dimnames(data.frame(a = 1:2) > 1)
x <- tibble(a = 1:2) + 1
class(x)
class(-tibble(a = 1))
class(sqrt(tibble(a = 4)))
class(round(tibble(a = 4.123), 1))
class(!tibble(a = TRUE))
class(abs(tibble(a = -1L)))
#-- matrix-39
a <- function(x) print(names(attributes(x)))
m <- cbind(a = c(1, 2, NA, 4), b = c(2, 1, 3, 5), c = c(3, 9, 4, 1))
cor(m)
cov(m)
cor(m, use = "complete.obs")
cor(m, use = "pairwise.complete.obs")
cov(m, use = "pairwise.complete.obs")
cov(m, use = "na.or.complete")
cor(m[, 1:2])
#-- matrix-40
a <- function(x) print(names(attributes(x)))
m <- cbind(a = c(1, NA, NA, 4), b = c(NA, 1, 3, NA), c = c(3, 9, 4, 1))
cor(m)
cor(m, use = "pairwise.complete.obs")
cov(m, use = "pairwise.complete.obs")
cor(m, use = "na.or.complete")
cor(m, use = "complete.obs")
#-- matrix-41
a <- function(x) print(names(attributes(x)))
m <- cbind(a = c(1, NaN, 2, 4), b = c(2, 1, 3, 7))
cor(m)
cov(m)
#-- matrix-42
a <- function(x) print(names(attributes(x)))
m <- cbind(a = c(NA, NA), b = c(2, 1))
cor(m)
cov(m)
cor(m, use = "pairwise.complete.obs")
#-- matrix-43
a <- function(x) print(names(attributes(x)))
m <- cbind(a = c(1, NA, 5), b = c(2, 1, 2))
cor(m, use = "pairwise.complete.obs")
cor(m)
cov(m, use = "pairwise.complete.obs")
#-- matrix-44
a <- function(x) print(names(attributes(x)))
cor(airquality[1:4], use = "complete.obs")
cor(airquality[1:4], use = "pairwise.complete.obs")
round(cor(airquality), 2)
cov(airquality[1:3], use = "complete.obs")
var(mtcars[1:3])
var(as.matrix(mtcars[1:2]))
var(data.frame(a = c(1, NA, 3), b = 1:3), na.rm = TRUE)
var(data.frame(a = c(1, NA, 3), b = 1:3))
stack(list(a = c(p = 1, q = 2), b = 3))
stack(list(b = 3, a = c(p = 1, q = 2)))
stack(list(a = c(p = 1, q = 2), b = c(p = 3)))
stack(c(a = 1L, a = 2L))
stack(list(a = 1, a = 2))
#-- matrix-45
stack(data.frame())
#-- matrix-46
a <- function(x) print(names(attributes(x)))
median(data.frame(a = 1:3, b = 1:3))
#-- matrix-47
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:3, b = 4:6, c = 7:9)
df[c(TRUE, NA)]
#-- matrix-48
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:3, b = 4:6, c = 7:9)
df[c(NA, TRUE, FALSE)]
#-- matrix-49
a <- function(x) print(names(attributes(x)))
df <- data.frame(a = 1:3, b = 4:6, c = 7:9)
df[c(TRUE, FALSE)]
df[, c(FALSE, TRUE)]
df[TRUE]
df[FALSE]
df[2, c(TRUE, FALSE)]
#-- matrix-50
a <- function(x) print(names(attributes(x)))
f <- data.frame(a = factor(c("u", "v", NA)), b = factor(c("v", "v", "w")))
f == "v"
f != "v"
f == f
#-- matrix-51
a <- function(x) print(names(attributes(x)))
f <- data.frame(a = factor(c("u", "v", NA)), b = c("v", "v", "w"))
f == "v"
f[f == "v"]
f[f == "v" & !is.na(f)]
f == c("u", "v", "w")
f == "zz"
#-- matrix-52
a <- function(x) print(names(attributes(x)))
f <- data.frame(a = factor(c("u", "v")))
f == 1
f == NA
#-- matrix-53
a <- function(x) print(names(attributes(x)))
f <- data.frame(a = factor(c("u", "v")))
f$a[1] == "u"
f == list("u")
f == data.frame(a = c("u", "z"))
sum(f == "u")
#-- matrix-54
a <- function(x) print(names(attributes(x)))
x <- na.omit(data.frame(a = c(1, NA, 3), b = c("x", "y", "z")))
x[2, 1] <- 9
str(x)
str(rbind(x, x))
str(within(x, z <- a))
str(x[1, ])
str(x["a"])
#-- matrix-55
a <- function(x) print(names(attributes(x)))
stack(data.frame(a = 1:2, b = c("u", "v")), select = "b")
stack(mtcars[1:2, ], select = mpg:disp)
stack(data.frame(a = integer(0)))
stack(list(b = 1:2, a = integer(0)))$ind
stack(list(b = 1:2, a = integer(0)), drop = TRUE)$ind
unstack(data.frame(v = 1:3, g = c("a", "b", "c")))
unstack(data.frame(v = 1, g = "a"))
unstack(data.frame(v = 1:2, g = c("a", "b"), k = 1:2), v ~ g)
str(expand.grid(a = 1:30, b = letters[1:12]))
str(expand.grid(aaaaaaaa = letters, b = c(0.123456789, 1000)))
#-- print-56
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4), f = factor(c("u", "v", "u")))
lapply(df, class)
vapply(df, is.factor, TRUE)
Map(function(a) length(a), df)
sapply(df, class)
Map(class, df)
Filter(is.numeric, df)
#-- print-57
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
mapply(function(a, n) paste(n, class(a)), df, names(df))
vapply(df, function(v) length(unique(v)), numeric(1))
lapply(df, unique)
sapply(df, is.numeric)
#-- print-58
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
split(df, df$g)
#-- print-59
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
do.call(rbind, lapply(split(df, df$g), function(d) data.frame(g = d$g[1], m = mean(d$x))))
#-- print-60
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
do.call(rbind, split(df, df$g))
do.call(rbind, by(df, df$g, function(d) d[which.max(d$x), ]))
list(df, 1:2)
list(a = df, b = list(df[1, ], "k"))
#-- print-61
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
Reduce(rbind, split(df, df$g))
unsplit(split(df, df$g), df$g)
sapply(split(df$x, df$g), mean)
sapply(split(df, df$g), nrow)
lapply(split(df, df$g), function(d) colMeans(d["x"]))
split(df$x, df$g)
#-- split-62
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
l <- list(f = factor(c("u", "v")), d = as.Date("2024-01-01"), df = df, t = table(c("a", "b", "a")), m = matrix(1:4, 2))
l
#-- split-63
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
list(df, 1:2)
list(a = df, b = list(df[1, ], "k"))
list(a = list(b = list(df)))
split(df, df$g)
print(split(df, df$g), digits = 3)
invisible(split(df, df$g))
list(df[0, ], df[, 0], data.frame())
list(a = data.frame(a = integer(0)))
list(table(c("a", "b", "a"), c("x", "y", "x")))
list(a = table(df$g))
lapply(split(df, df$g), summary)
lapply(split(df$x, df$g), summary)
#-- split-64
library(tibble)
list(tibble(a = 1:2))
list(a = tibble(a = 1:2), b = 1)
#-- split-65
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
s <- split(df, list(df$g, df$x > 1))
s
names(s)
#-- split-66
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
setNames(list(df, df), c("my name", ""))
list(`a b` = df)
options(width = 40)
list(mtcars[1:2, ])
options(max.print = 6)
list(mtcars[1:4, 1:3])
list(1:10)
list(function(x) x + 1, sum(1:3))
list(TRUE, NULL, NA_character_, 1i)
by(df, df$g, function(d) d)
by(df$x, df$g, summary)
Map(function(d, n) cbind(d, n = n), split(df, df$g), 1:2)
#-- split-67
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
unsplit(lapply(split(df, df$g), function(d) { d$c <- cumsum(d$x); d }), df$g)
Reduce(function(a, b) merge(a, b, by = "g"), list(df, df[1:2, ], df[1:2, ]))
#-- split-68
df <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
do.call(rbind, split(df, df$g))
do.call(rbind, Map(function(d, n) cbind(d, n = n), split(df, df$g), 1:2))
do.call(rbind, by(df, df$g, function(d) d[which.max(d$x), ]))
#-- attributes-69
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
attributes(d)
attributes(d)$names
attributes(mtcars[1:2, 1:2])
attributes(data.frame())
a(d[1, ])
a(d[1:2, ])
a(d["x"])
a(d[c(TRUE, TRUE)])
a(d[, 1:2])
#-- attributes-70
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(d[, "x", drop = FALSE])
a(d[1, "x", drop = FALSE])
a(d[-1])
a(d[, -1, drop = FALSE])
a(d[d$x > 1, ])
a(d[order(d$x), ])
#-- attributes-71
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(d[0, ])
a(d[, 0])
a(head(d))
a(head(d, 1))
a(tail(d, 1))
a(subset(d, x > 1))
#-- attributes-72
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
x <- d
x$y <- 1
a(x)
x <- d
x$x <- NULL
a(x)
x <- d
x[["y"]] <- 1
a(x)
x <- d
x$x <- 5
a(x)
x <- d
x$x[2] <- 5
a(x)
x <- d
x[2, "x"] <- 9
a(x)
x <- d
x["y"] <- 0
a(x)
#-- attributes-73
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
x <- d
names(x) <- c("p", "q")
a(x)
x <- d
names(x)[1] <- "p"
a(x)
x <- d
colnames(x) <- c("p", "q")
a(x)
x <- d
rownames(x) <- c("p", "q", "r")
a(x)
x <- d
row.names(x) <- NULL
a(x)
x <- d
rownames(x) <- NULL
a(x)
#-- attributes-74
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(subset(d, select = x))
a(transform(d, y = 1))
a(transform(d, x = 1))
a(d[["x"]])
a(cbind(d, z = 1))
a(cbind(d, d))
#-- attributes-75
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(rbind(d, d))
a(rbind(d, list("k", 1)))
a(rbind(d, data.frame(g = "k", x = 1)))
a(merge(d, d))
a(merge(d, data.frame(g = "a", w = 1), by = "g"))
a(aggregate(x ~ g, d, sum))
#-- attributes-76
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(aggregate(d$x, list(d$g), sum))
a(as.data.frame(matrix(1:4, 2)))
a(as.data.frame(d))
a(as.data.frame(list(a = 1)))
a(as.data.frame(table(d$g)))
a(as.data.frame(1:3))
#-- attributes-77
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(data.frame(matrix(1:4, 2)))
a(data.frame(d))
a(data.frame(d, z = 1))
a(data.frame(a = 1, row.names = "k"))
a(data.frame(list(a = 1, b = 2)))
a(unique(d))
#-- attributes-78
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(within(d, z <- x))
#-- attributes-79
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(d[!duplicated(d$g), ])
a(na.omit(d))
a(na.omit(data.frame(a = c(1, NA))))
a(expand.grid(a = 1:2, b = 1:2))
a(expand.grid(a = 1:2, KEEP.OUT.ATTRS = FALSE))
a(stack(list(a = 1, b = 2)))
#-- attributes-80
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(unstack(stack(list(a = 1:2, b = 2:3))))
a(split(d, d$g))
a(split(d, d$g)$a)
a(split(d, d$g)[[2]])
a(do.call(rbind, split(d, d$g)))
a(Reduce(rbind, list(d, d)))
#-- attributes-81
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(d + 1 > 2)
#-- attributes-82
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(lapply(d, class))
a(Filter(is.numeric, d))
a(d["x"] + 1)
a(abs(d["x"]))
a(sqrt(d["x"]))
a(-d["x"])
#-- attributes-83
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(round(d["x"], 1))
a(mtcars)
a(iris)
a(airquality)
a(head(mtcars))
a(mtcars[1:2, ])
#-- attributes-84
a <- function(x) print(names(attributes(x)))
a(mtcars["mpg"])
a(ToothGrowth)
a(women)
a(cars)
a(PlantGrowth)
a(faithful)
#-- attributes-85
a <- function(x) print(names(attributes(x)))
a(sleep)
a(InsectSprays)
a(chickwts)
a(warpbreaks)
a(read.csv(text = "a,b\n1,2"))
a(data.frame(a = 1, b = "x", stringsAsFactors = TRUE))
#-- attributes-86
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(model.frame(x ~ g, d))
a(t(d))
a(as.matrix(d))
a(as.list(d))
a(d[[1]])
a(factor(d$g))
#-- attributes-87
library(tibble)
a <- function(x) print(names(attributes(x)))
a(as.data.frame(tibble(a = 1)))
#-- attributes-88
library(tibble)
a <- function(x) print(names(attributes(x)))
a(x)
#-- attributes-89
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(filter(d, x > 1))
#-- attributes-90
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(mutate(d, z = 1))
#-- attributes-91
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(select(d, x))
#-- attributes-92
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(arrange(d, x))
#-- attributes-93
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(summarise(d, m = mean(x)))
#-- attributes-94
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(count(d, g))
#-- attributes-95
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 4))
a <- function(x) print(names(attributes(x)))
a(d |> filter(x > 1) |> mutate(y = 2))
#-- attributes-96
a <- function(x) print(names(attributes(x)))
x <- data.frame(a = c("u", "v"))
names(attributes(x))
y <- x
y[y == "u"] <- "z"
a(y)
y <- x
y[] <- 1
a(y)
y <- x
y[2, ] <- "k"
a(y)
y <- x
y[3, 1] <- "k"
a(y)
y <- x
y["a"] <- 1:2
a(y)
y <- x
y[c("b", "c")] <- 0
a(y)
y <- x
y[, "b"] <- 0
a(y)
y <- x
y[1, "b"] <- 0
a(y)
#-- forms-97
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3), row.names = c("p","q","r"))
d[1, , drop = TRUE]
d[2, 1:2, drop = TRUE]
d[1, "x", drop = TRUE]
str(d[1, , drop = TRUE])
list(d)
list(k = d, z = 1:2)
#-- forms-98
y <- c(1, 3, 2)
x <- 1:3
m <- model.frame(y ~ x)
identical(m, m)
#-- forms-99
e <- data.frame(a = 1:2)
e$l <- list(1, "b")
e
#-- forms-100
e <- data.frame(a = 1:2)
e$l <- list(1, 2:3)
e$l
names(e)
dim(e)
#-- forms-101
e <- data.frame(a = 1:2)
e$l <- list(1, 2:3)
str(e)
#-- forms-102
e <- data.frame(a = 1:2)
e$l <- list(1, 2:3)
e[2, ]
#-- forms-103
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3), row.names = c("p","q","r"))
str(list(k = d))
identical(d, d)
identical(d, data.frame(g = c("a","b","a"), x = c(1, 2, 3)))
split(d, d$g)
attributes(d)
lapply(d, class)
vapply(d, is.factor, TRUE)
#-- forms-104
library(tibble)
str(tibble(a = 1:2, b = c("x", "y")))
#-- forms-105
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3), row.names = c("p","q","r"))
Map(function(x) x, d)
Map(length, d)
sapply(d, class)
do.call(rbind, lapply(split(d, d$g), function(d) data.frame(g = d$g[1], m = mean(d$x))))
