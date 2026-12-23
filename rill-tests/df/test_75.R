# Rill corpus: row.names<-, dimnames<-, droplevels(), as.data.frame() of a table, transform() and summary(). Each case runs in a fresh R session; its
# recorded output is test_75.out.json (run.py --regen).
#-- names-1
`foo<-` <- function(x, y = 3, value) x - y + value
a <- 1
foo(y = a, 5) <- 2
a
#-- names-2
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
rownames(d) <- c("r1", "r2", "r3")
d
d["r2", ]
#-- names-3
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
row.names(d) <- c("r1", "r2", "r3")
d
attributes(d)
#-- names-4
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
row.names(d) <- 11:13
d
attributes(d)
#-- names-5
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
rownames(d) <- 11:13
d
attributes(d)
#-- names-6
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
rownames(d) <- c(1.5, 2, 3)
d
#-- names-7
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
row.names(d) <- NULL
attributes(d)
#-- names-8
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
rownames(d) <- c("a", "b")
#-- names-9
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
row.names(d) <- c("a", NA, "b")
#-- names-10
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
rownames(d) <- factor(c("a", "c", "b"))
d
#-- names-11
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
rownames(d) <- d$x * 2
d
#-- names-12
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
x <- d[d$x > 1, ]
rownames(x) <- NULL
x
attributes(x)
#-- names-13
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
dimnames(d)
dimnames(d) <- list(c("p", "q", "r"), c("A", "B"))
d
#-- names-14
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
row.names(d)[2] <- "zz"
d
#-- names-15
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
rownames(d)[2] <- "zz"
d
#-- names-16
m <- matrix(1:4, 2)
rownames(m) <- 1:2
m
colnames(m) <- c(TRUE, FALSE)
m
#-- names-17
m <- matrix(1:4, 2)
rownames(m) <- factor(c("k", "j"))
m
#-- names-18
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
colnames(d) <- 1:2
d
#-- names-19
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
colnames(d)[2] <- "xx"
d
#-- names-20
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
y <- f
y$k <- droplevels(y$k)
levels(y$k)
#-- names-21
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
droplevels(f)
levels(droplevels(f)$k)
attributes(droplevels(f))
droplevels(d)
identical(droplevels(d), d)
droplevels(f[f$k == "v", ])
levels(droplevels(f[f$k == "v", ])$k)
droplevels(f, except = 1)$k
droplevels(f$k, exclude = "u")
droplevels(subset(f, n > 1))
as.data.frame(table(c("a", "b", "a")))
#-- names-22
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
t <- table(d$g)
names(t)
data.frame(t)
data.frame(k = names(t), n = as.vector(t))
#-- names-23
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
x <- as.data.frame(table(d$g))
names(x) <- c("g", "n")
x[order(-x$n), ]
#-- names-24
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
a <- transform(d, y = x * 2, x = NULL)
a
#-- names-25
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
as.data.frame(table(d$g))
str(as.data.frame(table(d$g)))
as.data.frame(table(g = d$g), responseName = "n")
as.data.frame(table(d$g, d$x > 1))
as.data.frame(table(d$g), stringsAsFactors = FALSE)
as.data.frame(table(d))
as.data.frame(table(d[c("g", "x")]))
transform(d, x = NULL)
transform(d, g = factor(g), z = as.Date("2024-01-01") + x)
#-- names-26
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
transform(d, z = 1)
tryCatch(transform(d, z = 1:2), error = function(e) conditionMessage(e))
#-- names-27
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
summary(f)
summary(d)
summary(data.frame(d = as.Date("2024-01-01") + 0:3))
summary(data.frame(k = factor(c("a", "b", NA)), l = c(TRUE, FALSE, NA), s = c("x", "y", "z"), n = c(1.5, NA, 3)))
summary(transform(d, g = factor(g)))
#-- names-28
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
a <- function(x) attributes(x)
rownames(d) <- c("a", "a")
#-- names-29
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
a <- function(x) attributes(x)
row.names(d) <- c(1, 2, 3, 4)
a(d)
d
#-- names-30
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
a <- function(x) attributes(x)
row.names(d) <- 1:4
a(d)
#-- names-31
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
a <- function(x) attributes(x)
row.names(d) <- c(p = "a", q = "b", r = "c", s = "d")
a(d)
#-- names-32
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
row.names(d) <- character(0)
#-- names-33
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
a <- function(x) attributes(x)
x <- d[0, ]
row.names(x) <- character(0)
a(x)
row.names(x) <- "a"
#-- names-34
a <- function(x) attributes(x)
m <- matrix(1:4, 2)
row.names(m) <- c("a", "b")
m
row.names(m)
row.names(m)[1] <- "z"
m
#-- names-35
v <- 1:3
row.names(v) <- letters[1:3]
#-- names-36
v <- 1:3
rownames(v) <- letters[1:3]
#-- names-37
v <- 1:3
colnames(v) <- letters[1:3]
#-- names-38
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
rownames(d) <- 101:104
d["103", ]
d[d$x > 2, ]
#-- names-39
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
rownames(d) <- d$x
d$x <- NULL
d
#-- names-40
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
rownames(d) <- paste0("s", 1:4)
t(d)
d["s2", "x"] <- 9
d
#-- names-41
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
rownames(d) <- paste(d$g, d$x)
d
#-- names-42
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
dimnames(d) <- list(letters[1:4], NULL)
#-- names-43
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
dimnames(d) <- list(letters[1:4], c("A", "B", "C"))
#-- names-44
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
dimnames(d) <- NULL
#-- names-45
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
a <- function(x) attributes(x)
dimnames(d) <- list(1:4, 5:6)
d
a(d)
#-- names-46
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
dimnames(d)[[1]] <- letters[1:4]
d
dimnames(d)[[2]][1] <- "G"
d
#-- names-47
a <- function(x) attributes(x)
m <- matrix(1:4, 2)
dimnames(m) <- list(c("a", "b"), NULL)
m
dimnames(m) <- NULL
m
dimnames(m) <- list(NULL, 1:2)
m
#-- names-48
a <- function(x) attributes(x)
m <- matrix(1:4, 2)
dimnames(m) <- list("a", NULL)
#-- names-49
a <- function(x) attributes(x)
m <- matrix(1:4, 2)
dimnames(m) <- list(c("a", "b"))
#-- names-50
a <- function(x) attributes(x)
m <- matrix(1:4, 2)
dimnames(m) <- c("a", "b")
#-- names-51
a <- function(x) attributes(x)
m <- matrix(1:4, 2)
dimnames(m) <- list(c("a", "b"), c("x", "y"))
dimnames(m)[[2]] <- c("k", "l")
m
#-- names-52
v <- 1:3
dimnames(v) <- list(letters[1:3])
#-- names-53
a <- function(x) attributes(x)
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y")))
rownames(m)[2] <- "zz"
colnames(m)[1] <- "q"
m
rownames(m) <- NULL
m
#-- names-54
library(tibble)
a <- function(x) attributes(x)
t <- tibble(a = 1:2)
colnames(t) <- "b"
t
names(t)
#-- names-55
o <- factor(c("lo", "hi"), levels = c("lo", "mid", "hi"), ordered = TRUE)
droplevels(o)
droplevels(data.frame(o = o))$o
droplevels(o, exclude = "lo")
#-- names-56
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
x <- f
x <- droplevels(x)
str(x)
table(droplevels(f[f$k != "v", ])$k)
summary(droplevels(f))
tapply(f$n, droplevels(f)$k, sum)
#-- names-57
library(tibble)
a <- function(x) attributes(x)
t <- tibble(a = factor("u", levels = c("u", "w")), b = 1)
levels(droplevels(t)$a)
class(droplevels(t))
#-- names-58
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
t <- table(d$g)
str(data.frame(t))
data.frame(k = t)
data.frame(t, stringsAsFactors = FALSE)$Var1
data.frame(t, z = 1)
#-- names-59
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
t <- table(d$g, d$x)
head(as.data.frame(t), 3)
str(as.data.frame(t))
#-- names-60
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
a <- function(x) attributes(x)
t <- table(d$g)
a(as.data.frame(t))
as.data.frame(t, stringsAsFactors = FALSE)$Var1
as.data.frame(t, responseName = "n")
#-- names-61
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
a <- function(x) attributes(x)
a(droplevels(d))
a(droplevels(f))
a(droplevels(f["n"]))
droplevels(f, exclude = "u")$k
droplevels(factor(c("a", NA), levels = c("b", "a")))
droplevels(f$k, exclude = character(0))
as.data.frame(table(cyl = mtcars$cyl, gear = mtcars$gear))
as.data.frame(table(mtcars$cyl))[2, ]
as.data.frame(table(factor(c("a", NA)), useNA = "always"))
as.data.frame(table(factor(character(0), levels = "a")))
as.data.frame(prop.table(table(d$g)))
as.data.frame(table(d$g) / 4)
transform(d, x = x + 1, z = x)
transform(d, z = x[1])
transform(d, z = c(1, 2))
a(transform(d, x = NULL))
a(transform(d, z = 1, x = NULL))
a(transform(d, x = 2))
#-- names-62
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
tryCatch(transform(d, q = NULL), error = function(e) conditionMessage(e))
transform(d, g = NULL, x = NULL)
tryCatch(transform(d, q = NULL, z = 1), error = function(e) conditionMessage(e))
#-- names-63
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
tryCatch(transform(d, z = 1:3), error = function(e) conditionMessage(e))
#-- names-64
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
a <- function(x) attributes(x)
transform(d, z = c(a = 1, b = 2, c = 3, d = 4))
transform(d, z = g == "a", w = as.difftime(x, units = "mins"))
#-- rownames-65
mtcars$car <- row.names(mtcars)
head(mtcars[c("car", "mpg")], 2)
#-- rownames-66
d <- data.frame(g = c("a","b","a","b"), x = c(1, 2, 3, 4))
t <- table(d$g)
row.names(d)
row.names(mtcars)[1:2]
row.names(1:3)
row.names(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)))
row.names(data.frame(a = 1:2)[2, , drop = FALSE])
as.vector(t)
as.vector(table(d$g, d$x))
as.vector(t / 2)
data.frame(k = names(t), n = as.vector(t))
is.vector(as.vector(t))
attributes(as.vector(t))
data.frame(n = row.names(d), d)
cbind(id = row.names(d), d)
row.names(list(1))
row.names(NULL)
row.names("a")
#-- summary-67
D <- as.Date("2024-01-01") + 0:5
summary(data.frame(d = D, x = 1:6))
summary(data.frame(d = c(D, NA), x = 1:7, y = c(1.5, NA, 3:7)))
summary(data.frame(a_long_date_name = D, l = c(TRUE, FALSE)))
summary(data.frame(d = D, x = 1:6), digits = 3)
